mod support;

use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use serde_json::{Value, json};
use sqlx::PgPool;
use support::{app, create_playlist, fake_audio_key, fake_image_key, insert_user, send};

const UPLOADER: i32 = 1 | 2 | 4;

fn url_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.as_bytes() {
        out.push_str(&format!("%{b:02X}"));
    }
    out
}

fn render_segments(segments: &Value) -> String {
    segments
        .as_array()
        .unwrap()
        .iter()
        .map(|s| {
            let text = s["text"].as_str().unwrap();
            if s["highlight"].as_bool().unwrap() {
                format!("[{text}]")
            } else {
                text.to_owned()
            }
        })
        .collect()
}

#[sqlx::test]
async fn cross_script_search_across_songs_lyrics_and_playlists(pool: PgPool) {
    let (router, state) = app(pool.clone());
    let owner = insert_user(&pool, "search@test.koiro", UPLOADER).await;

    let (status, song) = send(
        &router,
        "POST",
        "/songs",
        Some((&state, owner)),
        Some(json!({
            "song": {
                "title": "桜の楽園",
                "description": "",
                "coverObjectId": fake_image_key(),
                "staff": [{ "role": "作曲", "names": ["澤野弘之"] }],
                "versions": [{
                    "name": "主版本",
                    "objectId": fake_audio_key(),
                    "isDefault": true,
                    "lyricsName": "原词",
                }],
                "lyrics": [{
                    "name": "原词",
                    "isDefault": true,
                    "languages": ["ja"],
                    "lines": [
                        { "startMs": 0, "endMs": 2000, "spans": [{ "type": "text", "text": "君の聲を聴かせて" }] },
                        { "startMs": 2000, "endMs": 4000, "spans": [{ "type": "text", "text": "さくら舞う夜に黒猫と臺灣" }] },
                    ],
                }],
            },
            "playlistIds": [],
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "创建歌曲失败: {song}");
    let song_id = song["id"].as_str().unwrap().to_owned();

    // 标题：简/繁/日新字体互通，且高亮原文字符
    for q in ["樱", "櫻", "桜", "乐园", "樂園", "楽園"] {
        let (status, body) = send(
            &router,
            "GET",
            &format!("/search?q={}", url_encode(q)),
            Some((&state, owner)),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["total"], 1, "标题搜索 {q} 应命中 1 首: {body}");
        assert!(
            body["items"][0]["matched"]
                .as_array()
                .unwrap()
                .iter()
                .any(|m| m == "title")
        );
    }
    let (_, body) = send(
        &router,
        "GET",
        &format!("/search?q={}", url_encode("乐园")),
        Some((&state, owner)),
        None,
    )
    .await;
    assert_eq!(render_segments(&body["items"][0]["title"]), "桜の[楽園]");

    // Staff：泽野 -> 澤野弘之，高亮原文
    let (status, body) = send(
        &router,
        "GET",
        &format!("/search?q={}", url_encode("泽野")),
        Some((&state, owner)),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["total"], 1, "Staff 搜索「泽野」应命中: {body}");
    assert_eq!(
        render_segments(&body["items"][0]["staff"][0]["names"][0]),
        "[澤野]弘之"
    );

    // 歌词：简/繁/日新字体/片假名 -> 平假名
    for (q, expected_highlight) in [
        ("声", "君の[聲]を聴かせて"),
        ("听", "君の聲を[聴]かせて"),
        ("サクラ", "[さくら]舞う夜に黒猫と臺灣"),
        ("黑猫", "さくら舞う夜に[黒猫]と臺灣"),
        ("台湾", "さくら舞う夜に黒猫と[臺灣]"),
    ] {
        let (status, body) = send(
            &router,
            "GET",
            &format!("/search?q={}", url_encode(q)),
            Some((&state, owner)),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["total"], 1, "歌词搜索 {q} 应命中 1 首: {body}");
        assert_eq!(
            render_segments(&body["items"][0]["lyricsExcerpt"]),
            expected_highlight
        );
    }

    // 超出页码时走 count_matches / songs::count 分支，total 仍准确
    let (status, body) = send(
        &router,
        "GET",
        &format!("/search?q={}&page=99", url_encode("樱")),
        Some((&state, owner)),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["total"], 1);
    assert!(body["items"].as_array().unwrap().is_empty());

    // 列表筛选 GET /songs?q=（含越界页码）
    let (status, body) = send(
        &router,
        "GET",
        &format!("/songs?q={}", url_encode("樱")),
        Some((&state, owner)),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["total"], 1, "/songs?q=樱 应命中: {body}");

    let (status, body) = send(
        &router,
        "GET",
        &format!("/songs?q={}&page=99", url_encode("樱")),
        Some((&state, owner)),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["total"], 1);

    // 原字精确命中排序加分（+5）：再建一首「樱の乐园」，搜「樱の乐园」时简体原字排第一，搜「桜の楽園」时日文原字排第一
    let (status, _) = send(
        &router,
        "POST",
        "/songs",
        Some((&state, owner)),
        Some(json!({
            "song": {
                "title": "樱の乐园",
                "description": "",
                "coverObjectId": fake_image_key(),
                "staff": [],
                "versions": [{
                    "name": "主版本",
                    "objectId": fake_audio_key(),
                    "isDefault": true,
                    "lyricsName": null,
                }],
                "lyrics": [],
            },
            "playlistIds": [],
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let (_, body) = send(
        &router,
        "GET",
        &format!("/search?q={}", url_encode("桜の楽園")),
        Some((&state, owner)),
        None,
    )
    .await;
    assert_eq!(body["total"], 2);
    assert_eq!(body["items"][0]["song"]["title"], "桜の楽園");

    // PUT /songs/{id} 替换后，title_norm 同步更新
    let (status, _) = send(
        &router,
        "PUT",
        &format!("/songs/{song_id}"),
        Some((&state, owner)),
        Some(json!({
            "title": "故郷の鉄路",
            "description": "",
            "coverObjectId": fake_image_key(),
            "staff": [{ "role": "作曲", "names": ["澤野弘之"] }],
            "versions": [{
                "name": "主版本",
                "objectId": fake_audio_key(),
                "isDefault": true,
                "lyricsName": null,
            }],
            "lyrics": [],
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, body) = send(
        &router,
        "GET",
        &format!(
            "/songs?q={}",
            url_encode("故乡的铁路").replace("%E7%9A%84", "%E3%81%AE")
        ),
        Some((&state, owner)),
        None,
    )
    .await;
    assert_eq!(body["total"], 1, "PUT 更新后的 title_norm 应生效: {body}");

    // 歌单筛选 GET /playlists?q= 及 PATCH 更新 name_norm / description_norm
    let pl = create_playlist(&router, &state, owner, "櫻花與樂園").await;
    let pl_id = pl["id"].as_str().unwrap();
    for q in ["樱花", "楽園", "与乐"] {
        let (status, body) = send(
            &router,
            "GET",
            &format!("/playlists?q={}", url_encode(q)),
            Some((&state, owner)),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["total"], 1, "/playlists?q={q} 应命中: {body}");
    }
    let (status, _) = send(
        &router,
        "PATCH",
        &format!("/playlists/{pl_id}"),
        Some((&state, owner)),
        Some(json!({ "description": "收錄臺灣與東京的黒膠唱片" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, body) = send(
        &router,
        "GET",
        &format!("/playlists?q={}", url_encode("黑胶")),
        Some((&state, owner)),
        None,
    )
    .await;
    assert_eq!(body["total"], 1, "PATCH 后的 description_norm 应生效: {body}");

    // 验证 backfill_missing 与 reindex_all 不破坏历史 updated_at 时间戳
    let old_ts: DateTime<Utc> = "2025-01-01T00:00:00Z".parse().unwrap();
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("SELECT set_config('koiro.skip_updated_at', 'on', true)")
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("UPDATE songs SET updated_at = $1, title_norm = '', staff_norm = '{}'")
        .bind(old_ts)
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("UPDATE playlists SET updated_at = $1, name_norm = '', description_norm = ''")
        .bind(old_ts)
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();

    koiro_server::cjk::backfill_missing(&pool).await.unwrap();

    let song_ts: DateTime<Utc> = sqlx::query_scalar("SELECT updated_at FROM songs WHERE id = $1::uuid")
        .bind(&song_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    let pl_ts: DateTime<Utc> = sqlx::query_scalar("SELECT updated_at FROM playlists WHERE id = $1::uuid")
        .bind(pl_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(song_ts, old_ts, "backfill_missing 不应改写 songs.updated_at");
    assert_eq!(pl_ts, old_ts, "backfill_missing 不应改写 playlists.updated_at");

    koiro_server::cjk::reindex_all(&pool).await.unwrap();
    let song_ts_after: DateTime<Utc> = sqlx::query_scalar("SELECT updated_at FROM songs WHERE id = $1::uuid")
        .bind(&song_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(song_ts_after, old_ts, "reindex_all 不应改写 songs.updated_at");

    let (status, body) = send(
        &router,
        "GET",
        &format!("/search?q={}", url_encode("故乡")),
        Some((&state, owner)),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["total"], 1, "回填后搜索应恢复命中: {body}");
}
