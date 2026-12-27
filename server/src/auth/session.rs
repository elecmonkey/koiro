//! 会话 = JWT（HS256，claims 含 sub / iat / exp / ver）。
//! 浏览器放在 HttpOnly cookie 里（默认 180 天，活跃访问自动续签）；
//! 命令行用 `Authorization: Bearer` 携带同一种 token。

use crate::{api::UserId, state::AppState};
use axum::http::{HeaderMap, header};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use chrono::{DateTime, Duration, Utc};
use jsonwebtoken::{Algorithm, Header, Validation, decode, encode};
use serde::{Deserialize, Serialize};

pub const COOKIE_NAME: &str = "koiro_session";

/// 网页与客户端会话统一有效期（天）
pub const SESSION_TTL_DAYS: i64 = 180;

/// Cookie 会话签发超过此时长（或剩余有效期不足 179 天）后，活跃访问自动续签到 now + 180 天
const RENEW_INTERVAL_SECS: i64 = 24 * 60 * 60;

#[derive(Serialize, Deserialize)]
struct Claims {
    sub: UserId,
    iat: i64,
    exp: i64,
    /// 与 `users.token_version` 比对；旧 token 未携带此字段时按 0 处理，无缝兼容部署前已签发的会话
    #[serde(default)]
    ver: i32,
}

pub struct IssuedToken {
    pub token: String,
    pub expires_at: DateTime<Utc>,
}

pub struct VerifiedSession {
    pub user_id: UserId,
    pub token_version: i32,
    pub from_cookie: bool,
    pub should_renew: bool,
}

pub fn issue_token(
    state: &AppState,
    user_id: UserId,
    token_version: i32,
    ttl_days: i64,
) -> anyhow::Result<IssuedToken> {
    let now = Utc::now();
    let expires_at = now + Duration::days(ttl_days);
    let claims = Claims {
        sub: user_id,
        iat: now.timestamp(),
        exp: expires_at.timestamp(),
        ver: token_version,
    };
    let token = encode(&Header::new(Algorithm::HS256), &claims, &state.jwt.encoding)?;
    Ok(IssuedToken { token, expires_at })
}

pub fn issue_cookie(
    state: &AppState,
    user_id: UserId,
    token_version: i32,
    ttl_days: i64,
) -> anyhow::Result<Cookie<'static>> {
    let issued = issue_token(state, user_id, token_version, ttl_days)?;
    let mut cookie = build_cookie(state, issued.token);
    cookie.set_max_age(time::Duration::days(ttl_days));
    Ok(cookie)
}

pub fn removal_cookie(state: &AppState) -> Cookie<'static> {
    let mut cookie = build_cookie(state, String::new());
    cookie.make_removal();
    cookie
}

fn build_cookie(state: &AppState, value: String) -> Cookie<'static> {
    Cookie::build((COOKIE_NAME, value))
        .path("/")
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(state.config.cookie_secure)
        .build()
}

/// 从 `Authorization: Bearer` 或会话 cookie 中解出已验签的会话信息（Bearer 优先）；
/// token 缺失、签名不符或已过期都视为未登录
pub fn session_from_headers(headers: &HeaderMap, state: &AppState) -> Option<VerifiedSession> {
    let bearer = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "));
    let jar;
    let (token, from_cookie) = match bearer {
        Some(token) => (token, false),
        None => {
            jar = CookieJar::from_headers(headers);
            (jar.get(COOKIE_NAME)?.value(), true)
        }
    };
    let validation = Validation::new(Algorithm::HS256);
    let claims = decode::<Claims>(token, &state.jwt.decoding, &validation)
        .ok()?
        .claims;
    let now = Utc::now().timestamp();
    let target_ttl = Duration::days(SESSION_TTL_DAYS).num_seconds();
    let should_renew = from_cookie
        && (now - claims.iat >= RENEW_INTERVAL_SECS || claims.exp - now <= target_ttl - RENEW_INTERVAL_SECS);
    Some(VerifiedSession {
        user_id: claims.sub,
        token_version: claims.ver,
        from_cookie,
        should_renew,
    })
}
