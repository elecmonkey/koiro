use axum::{
    Router,
    body::Bytes,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    routing::{get, patch, post},
};
use axum_extra::extract::CookieJar;

use super::extract::{Json, Path, Query};
use crate::{
    api::{Page, PageQuery, ProfilePatch, User, UserFilter, UserId, UserInput, UserPatch},
    auth::{Admin, Auth, LoggedIn, Permissions, session},
    db::like_pattern,
    error::{AppError, AppResult},
    images::MAX_IMAGE_BYTES,
    media::store_image,
    state::AppState,
    users::{Account, AccountRow},
};

const MIN_PASSWORD_LEN: usize = 6;
const MAX_DISPLAY_NAME_LEN: usize = 50;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/users", get(list).post(create))
        .route("/users/{id}", patch(update).delete(remove))
        .route("/profile", get(profile).patch(update_profile))
        .route(
            "/profile/avatar",
            post(upload_avatar).layer(DefaultBodyLimit::max(MAX_IMAGE_BYTES)),
        )
}

fn check_password(password: &str) -> AppResult<()> {
    if password.chars().count() < MIN_PASSWORD_LEN {
        return Err(AppError::BadRequest(format!("密码至少 {MIN_PASSWORD_LEN} 位")));
    }
    Ok(())
}

fn checked_display_name(name: &str) -> AppResult<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::BadRequest("昵称不能为空".into()));
    }
    if name.chars().count() > MAX_DISPLAY_NAME_LEN {
        return Err(AppError::BadRequest(format!(
            "昵称不能超过 {MAX_DISPLAY_NAME_LEN} 个字符"
        )));
    }
    Ok(name.to_owned())
}

/// 按注册时间从新到旧；`q` 匹配邮箱或昵称
async fn list(
    State(state): State<AppState>,
    _auth: Auth<Admin>,
    Query(page): Query<PageQuery>,
    Query(filter): Query<UserFilter>,
) -> AppResult<Json<Page<User>>> {
    let pattern = like_pattern(filter.q.as_deref().unwrap_or_default());
    let total = sqlx::query_scalar!(
        r#"SELECT count(*) AS "n!" FROM users WHERE email ILIKE $1 OR display_name ILIKE $1"#,
        pattern
    )
    .fetch_one(&state.pool)
    .await?;
    let rows = sqlx::query_as::<_, AccountRow>(
        "SELECT id, email, display_name, avatar_object_id, permissions, \
                token_version, created_at, updated_at \
         FROM users \
         WHERE email ILIKE $1 OR display_name ILIKE $1 \
         ORDER BY created_at DESC, id LIMIT $2 OFFSET $3",
    )
    .bind(&pattern)
    .bind(page.limit())
    .bind(page.offset())
    .fetch_all(&state.pool)
    .await?;
    let users = rows
        .into_iter()
        .map(|row| Account::from(row).to_api(&state))
        .collect();
    Ok(Json(Page::new(users, &page, total)))
}

async fn create(
    State(state): State<AppState>,
    _auth: Auth<Admin>,
    Json(body): Json<UserInput>,
) -> AppResult<(StatusCode, Json<User>)> {
    let email = body.email.trim();
    if email.is_empty() {
        return Err(AppError::BadRequest("邮箱不能为空".into()));
    }
    let display_name = checked_display_name(&body.display_name)?;
    check_password(&body.password)?;
    let password_hash = state.hasher.hash(body.password).await?;
    // 新用户不在缓存中，首次访问时按需加载
    let row = sqlx::query_as::<_, AccountRow>(
        "INSERT INTO users (email, display_name, password_hash, permissions) VALUES ($1, $2, $3, $4) \
         ON CONFLICT (email) DO NOTHING \
         RETURNING id, email, display_name, avatar_object_id, permissions, \
                   token_version, created_at, updated_at",
    )
    .bind(email)
    .bind(&display_name)
    .bind(&password_hash)
    .bind(Permissions::from_list(&body.permissions).bits())
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::Conflict("该邮箱已被注册".into()))?;
    Ok((StatusCode::CREATED, Json(Account::from(row).to_api(&state))))
}

async fn update(
    State(state): State<AppState>,
    auth: Auth<Admin>,
    Path(id): Path<UserId>,
    Json(body): Json<UserPatch>,
) -> AppResult<Json<User>> {
    let permissions = body.permissions.as_deref().map(Permissions::from_list);
    if permissions.is_some() && id == auth.id {
        return Err(AppError::BadRequest("不能修改自己的权限".into()));
    }
    let display_name = body
        .display_name
        .as_deref()
        .map(checked_display_name)
        .transpose()?;
    let password_hash = match body.password {
        Some(password) => {
            check_password(&password)?;
            Some(state.hasher.hash(password).await?)
        }
        None => None,
    };
    // 什么都不改时不写库，避免无意义地刷新 updated_at
    if display_name.is_none() && password_hash.is_none() && permissions.is_none() {
        let user = state.users.get(id).await?.ok_or(AppError::NotFound)?;
        return Ok(Json(user.to_api(&state)));
    }
    let pool = state.pool.clone();
    let user = state
        .users
        .write(id, || async move {
            let row = sqlx::query_as::<_, AccountRow>(
                "UPDATE users SET \
                     display_name = COALESCE($2, display_name), \
                     password_hash = COALESCE($3, password_hash), \
                     token_version = CASE WHEN $3 IS NOT NULL THEN token_version + 1 ELSE token_version END, \
                     permissions = COALESCE($4, permissions) \
                 WHERE id = $1 \
                 RETURNING id, email, display_name, avatar_object_id, permissions, \
                           token_version, created_at, updated_at",
            )
            .bind(id)
            .bind(display_name)
            .bind(password_hash)
            .bind(permissions.map(Permissions::bits))
            .fetch_optional(&pool)
            .await?;
            Ok(row.map(Account::from))
        })
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(user.to_api(&state)))
}

async fn remove(
    State(state): State<AppState>,
    auth: Auth<Admin>,
    Path(id): Path<UserId>,
) -> AppResult<StatusCode> {
    if id == auth.id {
        return Err(AppError::BadRequest("不能删除自己".into()));
    }
    // songs/playlists 的 created_by 不允许为空，有内容的用户不能删，否则违反这条约束
    let has_content = sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM songs WHERE created_by = $1
               UNION ALL
               SELECT 1 FROM playlists WHERE created_by = $1
           ) AS "exists!""#,
        id as UserId
    )
    .fetch_one(&state.pool)
    .await?;
    if has_content {
        return Err(AppError::Conflict(
            "该用户还有自己创建的歌曲或歌单，请先转移或删除后再操作".into(),
        ));
    }
    let pool = state.pool.clone();
    let mut deleted = false;
    state
        .users
        .write(id, || async {
            deleted = sqlx::query!("DELETE FROM users WHERE id = $1", id as UserId)
                .execute(&pool)
                .await?
                .rows_affected()
                > 0;
            Ok(None)
        })
        .await?;
    if !deleted {
        return Err(AppError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn profile(State(state): State<AppState>, auth: Auth<LoggedIn>) -> Json<User> {
    Json(auth.to_api(&state))
}

/// 修改自己的昵称，或验证当前密码后修改密码；修改密码会递增 `token_version` 使其他设备立即失效，
/// 并为当前使用 Cookie 的浏览器顺手换发新会话 Cookie
async fn update_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
    mut jar: CookieJar,
    auth: Auth<LoggedIn>,
    Json(body): Json<ProfilePatch>,
) -> AppResult<(CookieJar, Json<User>)> {
    let id = auth.id;
    let display_name = body
        .display_name
        .as_deref()
        .map(checked_display_name)
        .transpose()?;
    let password_hash = match body.password {
        Some(change) => {
            let stored = sqlx::query_scalar!("SELECT password_hash FROM users WHERE id = $1", id as UserId)
                .fetch_one(&state.pool)
                .await?;
            if !state.hasher.verify(change.current, stored).await? {
                return Err(AppError::BadRequest("当前密码错误".into()));
            }
            check_password(&change.new)?;
            Some(state.hasher.hash(change.new).await?)
        }
        None => None,
    };
    let password_changed = password_hash.is_some();
    if display_name.is_none() && !password_changed {
        return Ok((jar, Json(auth.to_api(&state))));
    }
    let pool = state.pool.clone();
    let user = state
        .users
        .write(id, || async move {
            let row = sqlx::query_as::<_, AccountRow>(
                "UPDATE users SET \
                     display_name = COALESCE($2, display_name), \
                     password_hash = COALESCE($3, password_hash), \
                     token_version = CASE WHEN $3 IS NOT NULL THEN token_version + 1 ELSE token_version END \
                 WHERE id = $1 \
                 RETURNING id, email, display_name, avatar_object_id, permissions, \
                           token_version, created_at, updated_at",
            )
            .bind(id)
            .bind(display_name)
            .bind(password_hash)
            .fetch_optional(&pool)
            .await?;
            Ok(row.map(Account::from))
        })
        .await?
        .ok_or(AppError::NotFound)?;
    if password_changed && session::session_from_headers(&headers, &state).is_some_and(|s| s.from_cookie) {
        let cookie = session::issue_cookie(&state, user.id, user.token_version, session::SESSION_TTL_DAYS)?;
        jar = jar.add(cookie);
    }
    Ok((jar, Json(user.to_api(&state))))
}

/// 上传并设为自己的头像；请求体即图片原始字节。和歌曲/歌单封面一样存进公开的 img/ 前缀，
/// 不要求 UPLOAD 权限——头像是个人资料的一部分，任何登录用户都能设置
async fn upload_avatar(
    State(state): State<AppState>,
    auth: Auth<LoggedIn>,
    body: Bytes,
) -> AppResult<Json<User>> {
    let image = store_image(&state, body.to_vec()).await?;
    let id = auth.id;
    let pool = state.pool.clone();
    let user = state
        .users
        .write(id, || async move {
            let row = sqlx::query_as::<_, AccountRow>(
                "UPDATE users SET avatar_object_id = $2 WHERE id = $1 \
                 RETURNING id, email, display_name, avatar_object_id, permissions, \
                           token_version, created_at, updated_at",
            )
            .bind(id)
            .bind(image.object_id)
            .fetch_optional(&pool)
            .await?;
            Ok(row.map(Account::from))
        })
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(user.to_api(&state)))
}
