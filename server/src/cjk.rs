//! 简/台繁/港繁/日语新字体/平片假名同字混搜归一化（严格 1:1 字符映射，保证高亮与摘录索引一一对应）。

use sqlx::{PgPool, types::Json as SqlJson};

use crate::{api::StaffCredit, cjk_table::CJK_FOLD_TABLE};

/// 单字符 1:1 归一化：
/// 1. 全角空格/全角 ASCII → 半角 + 小写
/// 2. 片假名（ァ–ヶ、ヽ/ヾ）→ 平假名（ぁ–ゖ、ゝ/ゞ）
/// 3. 繁/台/港/日语新字体汉字 → 统一简体代表字（基于 OpenCC 单字表）
/// 4. 其它非 ASCII 字母若小写后仍为单字符则转小写
#[inline]
pub fn normalize_char(c: char) -> char {
    if c == '\u{3000}' {
        return ' ';
    }
    let code = c as u32;
    // 全角 ASCII（！～）→ 半角
    if (0xFF01..=0xFF5E).contains(&code) {
        let half = char::from_u32(code - 0xFEE0).unwrap_or(c);
        return half.to_ascii_lowercase();
    }
    if c.is_ascii() {
        return c.to_ascii_lowercase();
    }
    // 片假名 ァ(30A1)..ヶ(30F6) → 平假名 ぁ(3041)..ゖ(3096)
    if (0x30A1..=0x30F6).contains(&code) {
        return char::from_u32(code - 0x60).unwrap_or(c);
    }
    // 片假名叠字记号 ヽ(30FD)/ヾ(30FE) → 平假名 ゝ(309D)/ゞ(309E)
    if code == 0x30FD || code == 0x30FE {
        return char::from_u32(code - 0x60).unwrap_or(c);
    }
    if let Ok(idx) = CJK_FOLD_TABLE.binary_search_by_key(&c, |&(from, _)| from) {
        return CJK_FOLD_TABLE[idx].1;
    }
    // 保留严格 1:1 长度，仅在 lowercase 后仍是单个字符时转换（如 É -> é）
    let mut lower = c.to_lowercase();
    match (lower.next(), lower.next()) {
        (Some(ch), None) => ch,
        _ => c,
    }
}

/// 将文本按字符 1:1 归一化为统一检索底稿
pub fn normalize(text: &str) -> String {
    text.chars().map(normalize_char).collect()
}

/// 提取并归一化全部 staff 姓名（不含角色名）
pub fn normalize_staff(staff: &[StaffCredit]) -> Vec<String> {
    staff
        .iter()
        .flat_map(|credit| credit.names.iter())
        .map(|name| normalize(name))
        .collect()
}

/// 补齐尚未生成 `*_norm` 底稿的历史记录（服务启动时自动执行；已补齐时仅做轻量空检查）
pub async fn backfill_missing(pool: &PgPool) -> anyhow::Result<()> {
    reindex(pool, false).await
}

/// 重建全部 `*_norm` 检索底稿（供字表更新后手动运行 `koiro-server songs reindex`）
pub async fn reindex_all(pool: &PgPool) -> anyhow::Result<()> {
    reindex(pool, true).await
}

async fn reindex(pool: &PgPool, force_all: bool) -> anyhow::Result<()> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT set_config('koiro.skip_updated_at', 'on', true)")
        .execute(&mut *tx)
        .await?;

    let song_rows: Vec<(uuid::Uuid, String, SqlJson<Vec<StaffCredit>>)> = if force_all {
        sqlx::query_as("SELECT id, title, staff FROM songs")
            .fetch_all(&mut *tx)
            .await?
    } else {
        sqlx::query_as("SELECT id, title, staff FROM songs WHERE title <> '' AND title_norm = ''")
            .fetch_all(&mut *tx)
            .await?
    };
    for (id, title, staff) in &song_rows {
        let title_norm = normalize(title);
        let staff_norm = normalize_staff(&staff.0);
        sqlx::query("UPDATE songs SET title_norm = $2, staff_norm = $3 WHERE id = $1")
            .bind(id)
            .bind(&title_norm)
            .bind(&staff_norm)
            .execute(&mut *tx)
            .await?;
    }

    let lyrics_rows: Vec<(uuid::Uuid, String)> = if force_all {
        sqlx::query_as("SELECT id, plain_text FROM lyrics")
            .fetch_all(&mut *tx)
            .await?
    } else {
        sqlx::query_as("SELECT id, plain_text FROM lyrics WHERE plain_text <> '' AND plain_text_norm = ''")
            .fetch_all(&mut *tx)
            .await?
    };
    for (id, plain_text) in &lyrics_rows {
        let plain_text_norm = normalize(plain_text);
        sqlx::query("UPDATE lyrics SET plain_text_norm = $2 WHERE id = $1")
            .bind(id)
            .bind(&plain_text_norm)
            .execute(&mut *tx)
            .await?;
    }

    let playlist_rows: Vec<(uuid::Uuid, String, String)> = if force_all {
        sqlx::query_as("SELECT id, name, description FROM playlists")
            .fetch_all(&mut *tx)
            .await?
    } else {
        sqlx::query_as("SELECT id, name, description FROM playlists WHERE name <> '' AND name_norm = ''")
            .fetch_all(&mut *tx)
            .await?
    };
    for (id, name, description) in &playlist_rows {
        let name_norm = normalize(name);
        let description_norm = normalize(description);
        sqlx::query("UPDATE playlists SET name_norm = $2, description_norm = $3 WHERE id = $1")
            .bind(id)
            .bind(&name_norm)
            .bind(&description_norm)
            .execute(&mut *tx)
            .await?;
    }

    tx.commit().await?;

    if !song_rows.is_empty() || !lyrics_rows.is_empty() || !playlist_rows.is_empty() {
        tracing::info!(
            songs = song_rows.len(),
            lyrics = lyrics_rows.len(),
            playlists = playlist_rows.len(),
            "backfilled normalized search columns"
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn table_is_strictly_sorted() {
        for pair in CJK_FOLD_TABLE.windows(2) {
            assert!(pair[0].0 < pair[1].0, "table not sorted at {:?}", pair);
        }
    }

    #[test]
    fn folds_four_way_cjk_variants() {
        // 简 / 台繁 / 港繁 / 日语新字体
        assert_eq!(normalize("桜の楽園"), normalize("櫻の樂園"));
        assert_eq!(normalize("桜の楽園"), normalize("樱の乐园"));
        assert_eq!(normalize("臺灣・台灣・台湾"), "台湾・台湾・台湾");
        assert_eq!(normalize("裡裏里"), "里里里");
        assert_eq!(normalize("發髮発髪发"), "发发发发发");
        assert_eq!(normalize("黒歩姫"), normalize("黑步姬"));
        assert_eq!(
            normalize("澤鐵氣広辺転実絵駅聴剣読涙"),
            normalize("泽铁气广边转实绘驿听剑读泪")
        );
        assert_eq!(normalize("衛衞啟啓真眞為爲"), normalize("卫卫启启真真为为"));
        assert_eq!(
            normalize("郷鄕鄉鉱鑛礦闘鬭鬪鬥挙舉渋澀"),
            "乡乡乡矿矿矿斗斗斗斗举举涩涩"
        );
    }

    #[test]
    fn folds_kana_and_fullwidth_ascii() {
        assert_eq!(normalize("サクラ"), normalize("さくら"));
        assert_eq!(normalize("アイウエオ"), "あいうえお");
        assert_eq!(normalize("ＡＢＣ　１２３"), "abc 123");
    }

    #[test]
    fn preserves_exact_char_count() {
        for sample in [
            "桜の楽園 / 櫻の樂園",
            "夜に駆ける YOASOBI",
            "サクラ・さくら・ＡＢＣ",
            "İstanbul & Straße",
        ] {
            assert_eq!(sample.chars().count(), normalize(sample).chars().count());
        }
    }
}
