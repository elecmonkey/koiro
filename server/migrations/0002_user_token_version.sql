-- 修改密码时递增，使所有已签发的旧 JWT 立即失效
ALTER TABLE users ADD COLUMN token_version integer NOT NULL DEFAULT 0;
