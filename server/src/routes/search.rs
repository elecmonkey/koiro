//! 全文搜索：标题 > staff 姓名（不含角色名）> 歌词，支持简/台繁/港繁/日语新字体/平片假名与大小写混搜。
//! 用基于 `*_norm` 底稿列的子串匹配而不是 pg_trgm：trgm 对中日文与 1–2 字的关键词基本无效，
//! 而曲库规模下全表扫描只需毫秒级。

use std::collections::HashMap;

use axum::{Router, extract::State, routing::get};
use sqlx::types::Json as SqlJson;

use super::extract::{Json, Query};
use crate::{
    api::{
        MatchField, Page, PageQuery, SearchHit, SearchQuery, SongId, StaffCredit, StaffHighlight, TextSegment,
    },
    auth::CanView,
    cjk,
    error::AppResult,
    songs,
    state::AppState,
};

/// 歌词摘录在关键字前后各取的字符数
const EXCERPT_CONTEXT: usize = 15;

pub fn router() -> Router<AppState> {
    Router::new().route("/search", get(search))
}

#[derive(sqlx::FromRow)]
struct SearchRow {
    id: SongId,
    title: String,
    staff: SqlJson<Vec<StaffCredit>>,
    title_matched: bool,
    staff_matched: bool,
    lyrics_match: Option<String>,
    total: i64,
}

async fn search(
    State(state): State<AppState>,
    _view: CanView,
    Query(page): Query<PageQuery>,
    Query(query): Query<SearchQuery>,
) -> AppResult<Json<Page<SearchHit>>> {
    let trimmed = query.q.trim();
    let keyword = cjk::normalize(trimmed);
    if keyword.is_empty() {
        return Ok(Json(Page::new(Vec::new(), &page, 0)));
    }
    let raw_lower = trimmed.to_lowercase();

    let rows: Vec<SearchRow> = sqlx::query_as(
        "WITH scored AS (
             SELECT s.id, s.title, s.staff, s.updated_at,
                    CASE WHEN strpos(s.title_norm, $1) > 0
                         THEN 100 + CASE WHEN s.title_norm = $1 THEN 50 ELSE 0 END
                                  + CASE WHEN starts_with(s.title_norm, $1) THEN 30 ELSE 0 END
                                  + CASE WHEN strpos(lower(s.title), $4) > 0 THEN 5 ELSE 0 END
                         ELSE 0 END AS title_score,
                    (SELECT max(CASE WHEN n = $1 THEN 75 ELSE 50 END)
                     FROM unnest(s.staff_norm) n
                     WHERE strpos(n, $1) > 0) AS staff_score,
                    (SELECT l.plain_text FROM lyrics l
                     WHERE l.song_id = s.id AND strpos(l.plain_text_norm, $1) > 0
                     ORDER BY l.is_default DESC, l.position LIMIT 1) AS lyrics_match
             FROM songs s
         )
         SELECT id, title, staff,
                title_score > 0 AS title_matched, staff_score IS NOT NULL AS staff_matched,
                lyrics_match, count(*) OVER () AS total
         FROM scored
         WHERE title_score > 0 OR staff_score IS NOT NULL OR lyrics_match IS NOT NULL
         ORDER BY title_score + COALESCE(staff_score, 0) + CASE WHEN lyrics_match IS NULL THEN 0 ELSE 20 END DESC,
                  updated_at DESC, id
         LIMIT $2 OFFSET $3",
    )
    .bind(&keyword)
    .bind(page.limit())
    .bind(page.offset())
    .bind(&raw_lower)
    .fetch_all(&state.pool)
    .await?;

    let total = match rows.first() {
        Some(row) => row.total,
        // 这一页为空时窗口函数拿不到总数，单独数一次
        None => count_matches(&state, &keyword).await?,
    };
    let ids: Vec<SongId> = rows.iter().map(|row| row.id).collect();
    let mut summaries: HashMap<SongId, _> = songs::summaries(&state, &ids)
        .await?
        .into_iter()
        .map(|song| (song.id, song))
        .collect();
    let hits = rows
        .into_iter()
        .filter_map(|row| {
            let song = summaries.remove(&row.id)?;
            let matched = [
                (row.title_matched, MatchField::Title),
                (row.staff_matched, MatchField::Staff),
                (row.lyrics_match.is_some(), MatchField::Lyrics),
            ]
            .into_iter()
            .filter_map(|(hit, field)| hit.then_some(field))
            .collect();
            Some(SearchHit {
                song,
                matched,
                title: highlights(&row.title, &keyword),
                staff: row
                    .staff
                    .0
                    .iter()
                    .map(|credit| StaffHighlight {
                        role: credit.role.clone(),
                        names: credit
                            .names
                            .iter()
                            .map(|name| highlights(name, &keyword))
                            .collect(),
                    })
                    .collect(),
                lyrics_excerpt: row
                    .lyrics_match
                    .as_deref()
                    .map(|text| highlights(&excerpt(text, &keyword), &keyword)),
            })
        })
        .collect();
    Ok(Json(Page::new(hits, &page, total)))
}

async fn count_matches(state: &AppState, keyword: &str) -> AppResult<i64> {
    Ok(sqlx::query_scalar(
        "SELECT count(*) FROM songs s
         WHERE strpos(s.title_norm, $1) > 0
            OR EXISTS (SELECT 1 FROM unnest(s.staff_norm) n WHERE strpos(n, $1) > 0)
            OR EXISTS (SELECT 1 FROM lyrics l WHERE l.song_id = s.id AND strpos(l.plain_text_norm, $1) > 0)",
    )
    .bind(keyword)
    .fetch_one(&state.pool)
    .await?)
}

/// 关键字所在的那一行，前后各取 [`EXCERPT_CONTEXT`] 个字符（`keyword` 需已归一化）
fn excerpt(text: &str, keyword: &str) -> String {
    let (line, norm_line) = text
        .lines()
        .find_map(|line| {
            let norm = cjk::normalize(line);
            norm.contains(keyword).then_some((line, norm))
        })
        .unwrap_or_else(|| (text, cjk::normalize(text)));
    let chars: Vec<char> = line.chars().collect();
    let norm: Vec<char> = norm_line.chars().collect();
    let needle: Vec<char> = keyword.chars().collect();
    let index = if !needle.is_empty() && norm.len() == chars.len() {
        norm.windows(needle.len())
            .position(|window| window == needle.as_slice())
            .unwrap_or(0)
    } else {
        0
    };
    let start = index.saturating_sub(EXCERPT_CONTEXT);
    let end = (index + needle.len() + EXCERPT_CONTEXT).min(chars.len());
    let mut out = String::new();
    if start > 0 {
        out.push('…');
    }
    out.extend(&chars[start..end]);
    if end < chars.len() {
        out.push('…');
    }
    out
}

/// 按归一化关键字切分为命中 / 未命中的原文片段（支持简/繁/日新字体/假名/大小写混搜）
fn highlights(text: &str, keyword: &str) -> Vec<TextSegment> {
    let chars: Vec<char> = text.chars().collect();
    let norm: Vec<char> = cjk::normalize(text).chars().collect();
    let needle: Vec<char> = keyword.chars().collect();
    let plain = |text: String| TextSegment {
        text,
        highlight: false,
    };
    if needle.is_empty() || norm.len() != chars.len() {
        return vec![plain(text.to_owned())];
    }
    let mut segments = Vec::new();
    let (mut cursor, mut i) = (0, 0);
    while i + needle.len() <= norm.len() {
        if norm[i..i + needle.len()] == needle[..] {
            if i > cursor {
                segments.push(plain(chars[cursor..i].iter().collect()));
            }
            segments.push(TextSegment {
                text: chars[i..i + needle.len()].iter().collect(),
                highlight: true,
            });
            i += needle.len();
            cursor = i;
        } else {
            i += 1;
        }
    }
    if cursor < chars.len() || segments.is_empty() {
        segments.push(plain(chars[cursor..].iter().collect()));
    }
    segments
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render(segments: &[TextSegment]) -> String {
        segments
            .iter()
            .map(|s| {
                if s.highlight {
                    format!("[{}]", s.text)
                } else {
                    s.text.clone()
                }
            })
            .collect()
    }

    #[test]
    fn highlights_case_insensitive() {
        assert_eq!(
            render(&highlights("Love me Love", &cjk::normalize("love"))),
            "[Love] me [Love]"
        );
        assert_eq!(render(&highlights("君の声", &cjk::normalize("声"))), "君の[声]");
        assert_eq!(render(&highlights("abc", &cjk::normalize("x"))), "abc");
    }

    #[test]
    fn highlights_cross_script_cjk_and_kana() {
        assert_eq!(
            render(&highlights("桜の楽園", &cjk::normalize("樱"))),
            "[桜]の楽園"
        );
        assert_eq!(
            render(&highlights("桜の楽園", &cjk::normalize("樂園"))),
            "桜の[楽園]"
        );
        assert_eq!(
            render(&highlights("君の聲を聴かせて", &cjk::normalize("声"))),
            "君の[聲]を聴かせて"
        );
        assert_eq!(
            render(&highlights("君の聲を聴かせて", &cjk::normalize("听"))),
            "君の聲を[聴]かせて"
        );
        assert_eq!(
            render(&highlights("さくら舞う夜", &cjk::normalize("サクラ"))),
            "[さくら]舞う夜"
        );
        assert_eq!(
            render(&highlights("臺灣・黒猫", &cjk::normalize("台湾"))),
            "[臺灣]・黒猫"
        );
        assert_eq!(
            render(&highlights("臺灣・黒猫", &cjk::normalize("黑"))),
            "臺灣・[黒]猫"
        );
    }

    #[test]
    fn excerpts_stay_on_the_matching_line() {
        assert_eq!(excerpt("第一行\n短歌词\n第三行", &cjk::normalize("歌")), "短歌词");
        assert_eq!(
            excerpt("第一行\n桜が咲く夜\n第三行", &cjk::normalize("樱")),
            "桜が咲く夜"
        );
        let long = "一二三四五六七八九十一二三四五六七八九十关键一二三四五六七八九十一二三四五六七八九十";
        assert_eq!(
            excerpt(long, &cjk::normalize("關鍵")),
            "…六七八九十一二三四五六七八九十关键一二三四五六七八九十一二三四五…"
        );
    }
}
