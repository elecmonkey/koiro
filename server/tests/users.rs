mod support;

use axum::{
    body::Body,
    http::{Request, StatusCode, header},
};
use http_body_util::BodyExt;
use koiro_server::auth::{hash_password, session};
use serde_json::{Value, json};
use sqlx::PgPool;
use support::{app, create_playlist, insert_user, send};
use tower::ServiceExt;

const VIEW: i32 = 1;
const DOWNLOAD: i32 = 2;
const UPLOAD: i32 = 4;
const ADMIN: i32 = 8;
const UPLOADER: i32 = VIEW | DOWNLOAD | UPLOAD;
const FULL_ADMIN: i32 = VIEW | DOWNLOAD | UPLOAD | ADMIN;

#[sqlx::test]
async fn cannot_delete_a_user_who_still_owns_content(pool: PgPool) {
    let (router, state) = app(pool.clone());
    let admin = insert_user(&pool, "admin@test.koiro", FULL_ADMIN).await;
    let target = insert_user(&pool, "target@test.koiro", UPLOADER).await;
    create_playlist(&router, &state, target, "target 的歌单").await;

    let (status, body) = send(
        &router,
        "DELETE",
        &format!("/users/{target}"),
        Some((&state, admin)),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "还有自己创建的歌单，不能删");
    assert_eq!(body["code"], "conflict");
}

#[sqlx::test]
async fn deleting_a_user_without_content_succeeds(pool: PgPool) {
    let (router, state) = app(pool.clone());
    let admin = insert_user(&pool, "admin@test.koiro", FULL_ADMIN).await;
    let target = insert_user(&pool, "target@test.koiro", UPLOADER).await;

    let (status, _) = send(
        &router,
        "DELETE",
        &format!("/users/{target}"),
        Some((&state, admin)),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
}

#[sqlx::test]
async fn admin_cannot_delete_self(pool: PgPool) {
    let (router, state) = app(pool.clone());
    let admin = insert_user(&pool, "admin@test.koiro", FULL_ADMIN).await;

    let (status, _) = send(
        &router,
        "DELETE",
        &format!("/users/{admin}"),
        Some((&state, admin)),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[sqlx::test]
async fn session_auto_renews_aging_cookie_to_180_days(pool: PgPool) {
    let (router, state) = app(pool.clone());
    let user_id = insert_user(&pool, "alice@test.koiro", VIEW).await;

    // 1. Fresh 180-day cookie should NOT re-issue Set-Cookie
    let fresh = session::issue_token(&state, user_id, 0, session::SESSION_TTL_DAYS)
        .expect("issue fresh token")
        .token;
    let resp = router
        .clone()
        .oneshot(
            Request::builder()
                .uri("/auth/session")
                .header(header::COOKIE, format!("{}={fresh}", session::COOKIE_NAME))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert!(resp.headers().get(header::SET_COOKIE).is_none());

    // 2. Cookie with <179 days remaining (e.g. legacy 7-day cookie) auto-renews to 180 days
    let old = session::issue_token(&state, user_id, 0, 7)
        .expect("issue short token")
        .token;
    let resp = router
        .clone()
        .oneshot(
            Request::builder()
                .uri("/auth/session")
                .header(header::COOKIE, format!("{}={old}", session::COOKIE_NAME))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let set_cookie = resp
        .headers()
        .get(header::SET_COOKIE)
        .expect("should renew cookie")
        .to_str()
        .unwrap();
    assert!(set_cookie.contains("Max-Age=15552000"), "{set_cookie}");
}

#[sqlx::test]
async fn password_change_invalidates_old_tokens_and_refreshes_current_cookie(pool: PgPool) {
    let (router, state) = app(pool.clone());
    let old_hash = hash_password("oldpass123");
    let user_id = sqlx::query_scalar::<_, koiro_server::api::UserId>(
        "INSERT INTO users (email, display_name, password_hash, permissions) \
         VALUES ($1, $1, $2, $3) \
         RETURNING id",
    )
    .bind("bob@test.koiro")
    .bind(&old_hash)
    .bind(VIEW)
    .fetch_one(&pool)
    .await
    .unwrap();

    let old_token = session::issue_token(&state, user_id, 0, session::SESSION_TTL_DAYS)
        .expect("issue token")
        .token;

    // Change own password via cookie-authenticated PATCH /profile
    let resp = router
        .clone()
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri("/profile")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, format!("{}={old_token}", session::COOKIE_NAME))
                .body(Body::from(
                    serde_json::to_vec(&json!({
                        "password": { "current": "oldpass123", "new": "newpass456" }
                    }))
                    .unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    // Current browser receives a fresh cookie with incremented token_version
    let new_cookie_header = resp
        .headers()
        .get(header::SET_COOKIE)
        .expect("should re-issue cookie")
        .to_str()
        .unwrap()
        .to_owned();
    let new_cookie_pair = new_cookie_header.split(';').next().unwrap();

    // Old token from another device is immediately rejected
    let old_resp = router
        .clone()
        .oneshot(
            Request::builder()
                .uri("/profile")
                .header(header::AUTHORIZATION, format!("Bearer {old_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(old_resp.status(), StatusCode::UNAUTHORIZED);

    // New cookie continues to work
    let new_resp = router
        .clone()
        .oneshot(
            Request::builder()
                .uri("/profile")
                .header(header::COOKIE, new_cookie_pair)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(new_resp.status(), StatusCode::OK);
    let body: Value =
        serde_json::from_slice(&new_resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["email"], "bob@test.koiro");
}

#[sqlx::test]
async fn cli_refresh_renews_bearer_token_and_rejects_cookie_or_revoked_sessions(pool: PgPool) {
    let (router, state) = app(pool.clone());
    let user_id = insert_user(&pool, "cli@test.koiro", VIEW).await;
    let bearer = session::issue_token(&state, user_id, 0, 7)
        .expect("issue short cli token")
        .token;

    // 1. Valid Bearer token succeeds, returns a fresh 30-day token, and sets Cache-Control: no-store
    let resp = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/auth/cli/refresh")
                .header(header::AUTHORIZATION, format!("Bearer {bearer}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers()
            .get(header::CACHE_CONTROL)
            .and_then(|v| v.to_str().ok()),
        Some("no-store")
    );
    let body: Value = serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    let refreshed_token = body["token"].as_str().expect("token string");
    assert!(!refreshed_token.is_empty());
    let expires_at =
        chrono::DateTime::parse_from_rfc3339(body["expiresAt"].as_str().expect("expiresAt string"))
            .expect("valid RFC3339 expiresAt");
    let remaining_days = (expires_at.with_timezone(&chrono::Utc) - chrono::Utc::now()).num_days();
    assert!(
        (29..=30).contains(&remaining_days),
        "remaining_days={remaining_days}"
    );
    assert_eq!(body["user"]["email"], "cli@test.koiro");

    // 2. Cookie-only request is rejected
    let cookie_resp = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/auth/cli/refresh")
                .header(header::COOKIE, format!("{}={bearer}", session::COOKIE_NAME))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(cookie_resp.status(), StatusCode::UNAUTHORIZED);

    // 3. Stale token_version is rejected
    let stale_bearer = session::issue_token(&state, user_id, 99, 7)
        .expect("issue stale token")
        .token;
    let stale_resp = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/auth/cli/refresh")
                .header(header::AUTHORIZATION, format!("Bearer {stale_bearer}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(stale_resp.status(), StatusCode::UNAUTHORIZED);

    // 4. Disabled account is rejected with 403
    let disabled_id = insert_user(&pool, "disabled@test.koiro", 0).await;
    let disabled_bearer = session::issue_token(&state, disabled_id, 0, 7)
        .expect("issue disabled token")
        .token;
    let disabled_resp = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/auth/cli/refresh")
                .header(header::AUTHORIZATION, format!("Bearer {disabled_bearer}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(disabled_resp.status(), StatusCode::FORBIDDEN);
}
