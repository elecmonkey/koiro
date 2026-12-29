-- 简/台繁/港繁/日语新字体/平片假名同字混搜用的归一化底稿列（由服务端 Rust 写入与维护）
ALTER TABLE songs
    ADD COLUMN title_norm text NOT NULL DEFAULT '',
    ADD COLUMN staff_norm text[] NOT NULL DEFAULT '{}';

ALTER TABLE lyrics
    ADD COLUMN plain_text_norm text NOT NULL DEFAULT '';

ALTER TABLE playlists
    ADD COLUMN name_norm text NOT NULL DEFAULT '',
    ADD COLUMN description_norm text NOT NULL DEFAULT '';

-- 回填/重建检索底稿时通过事务级 GUC 跳过 updated_at 刷新，避免破坏历史排序时间戳
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
    IF current_setting('koiro.skip_updated_at', true) IS DISTINCT FROM 'on' THEN
        NEW.updated_at = now();
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
