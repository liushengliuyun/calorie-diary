use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

use chrono::{Datelike, NaiveDate};
use rusqlite::types::Value;
use rusqlite::{params, Connection, OptionalExtension};
use tauri::State;

use crate::models::*;
use crate::AppState;

const MEALS: [&str; 4] = ["breakfast", "lunch", "dinner", "snack"];
const MAX_DATE_RANGE_DAYS: i64 = 3660;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

fn escape_like(s: &str) -> String {
    s.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")
}

fn validate_date(date: &str) -> Result<NaiveDate, String> {
    let d =
        NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| format!("日期格式无效：{date}"))?;
    // Reject non-canonical forms such as "2026-3-5" that chrono would accept.
    if d.format("%Y-%m-%d").to_string() != date {
        return Err(format!("日期格式无效：{date}"));
    }
    Ok(d)
}

fn validate_meal(meal: &str) -> Result<(), String> {
    if MEALS.contains(&meal) {
        Ok(())
    } else {
        Err(format!("餐次无效：{meal}"))
    }
}

fn validate_grams(grams: f64) -> Result<(), String> {
    if grams.is_finite() && grams > 0.0 && grams <= 50_000.0 {
        Ok(())
    } else {
        Err("份量需在 0~50000 克之间".into())
    }
}

// ───────────────────────────── Categories ─────────────────────────────

pub fn list_categories_impl(conn: &Connection) -> Result<Vec<Category>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT c.id, c.name, c.sort, c.builtin,
                    (SELECT COUNT(*) FROM foods f WHERE f.category_id = c.id AND f.archived = 0)
             FROM categories c ORDER BY c.sort, c.id",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Category {
                id: r.get(0)?,
                name: r.get(1)?,
                sort: r.get(2)?,
                builtin: r.get::<_, i64>(3)? != 0,
                food_count: r.get(4)?,
            })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)
}

pub fn add_category_impl(conn: &Connection, name: &str) -> Result<Category, String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 20 {
        return Err("分类名称需为 1~20 个字".into());
    }
    conn.execute(
        "INSERT INTO categories (name, sort, builtin) VALUES (?1, 1000, 0)",
        params![name],
    )
    .map_err(|e| match e {
        rusqlite::Error::SqliteFailure(e2, _) if e2.code == rusqlite::ErrorCode::ConstraintViolation => {
            "已存在同名分类".to_string()
        }
        other => err(other),
    })?;
    Ok(Category {
        id: conn.last_insert_rowid(),
        name: name.to_string(),
        sort: 1000,
        builtin: false,
        food_count: 0,
    })
}

pub fn rename_category_impl(conn: &Connection, id: i64, name: &str) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 20 {
        return Err("分类名称需为 1~20 个字".into());
    }
    let changed = conn
        .execute("UPDATE categories SET name = ?1 WHERE id = ?2", params![name, id])
        .map_err(|e| match e {
            rusqlite::Error::SqliteFailure(e2, _)
                if e2.code == rusqlite::ErrorCode::ConstraintViolation =>
            {
                "已存在同名分类".to_string()
            }
            other => err(other),
        })?;
    if changed == 0 {
        return Err("分类不存在".into());
    }
    Ok(())
}

pub fn delete_category_impl(conn: &Connection, id: i64) -> Result<(), String> {
    let tx = conn.unchecked_transaction().map_err(err)?;
    tx.execute("UPDATE foods SET category_id = NULL WHERE category_id = ?1", params![id])
        .map_err(err)?;
    let changed = tx
        .execute("DELETE FROM categories WHERE id = ?1", params![id])
        .map_err(err)?;
    if changed == 0 {
        return Err("分类不存在".into());
    }
    tx.commit().map_err(err)
}

// ───────────────────────────── Foods ─────────────────────────────

fn load_tags_map(conn: &Connection) -> Result<HashMap<i64, Vec<String>>, String> {
    let mut map: HashMap<i64, Vec<String>> = HashMap::new();
    let mut stmt = conn
        .prepare("SELECT food_id, tag FROM food_tags ORDER BY tag")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
        .map_err(err)?;
    for row in rows {
        let (fid, tag) = row.map_err(err)?;
        map.entry(fid).or_default().push(tag);
    }
    Ok(map)
}

fn load_food(conn: &Connection, id: i64) -> Result<Food, String> {
    let mut food = conn
        .query_row(
            "SELECT f.id, f.name, f.category_id, c.name, f.kcal, f.protein, f.fat, f.carbs,
                    f.note, f.builtin, (SELECT COUNT(*) FROM logs l WHERE l.food_id = f.id)
             FROM foods f LEFT JOIN categories c ON c.id = f.category_id
             WHERE f.id = ?1",
            params![id],
            |r| {
                Ok(Food {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    category_id: r.get(2)?,
                    category_name: r.get(3)?,
                    kcal: r.get(4)?,
                    protein: r.get(5)?,
                    fat: r.get(6)?,
                    carbs: r.get(7)?,
                    note: r.get(8)?,
                    builtin: r.get::<_, i64>(9)? != 0,
                    tags: Vec::new(),
                    log_count: r.get(10)?,
                })
            },
        )
        .optional()
        .map_err(err)?
        .ok_or_else(|| "食材不存在".to_string())?;
    let mut stmt = conn
        .prepare("SELECT tag FROM food_tags WHERE food_id = ?1 ORDER BY tag")
        .map_err(err)?;
    food.tags = stmt
        .query_map(params![id], |r| r.get::<_, String>(0))
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    Ok(food)
}

pub fn list_foods_impl(
    conn: &Connection,
    query: Option<&str>,
    category_id: Option<i64>,
    tag: Option<&str>,
) -> Result<Vec<Food>, String> {
    let mut sql = String::from(
        "SELECT f.id, f.name, f.category_id, c.name, f.kcal, f.protein, f.fat, f.carbs, f.note,
                f.builtin, (SELECT COUNT(*) FROM logs l WHERE l.food_id = f.id) AS log_count
         FROM foods f LEFT JOIN categories c ON c.id = f.category_id
         WHERE f.archived = 0",
    );
    let mut p: Vec<Value> = Vec::new();
    if let Some(q) = query.map(str::trim).filter(|q| !q.is_empty()) {
        sql.push_str(
            " AND (f.name LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM food_tags ft
                    WHERE ft.food_id = f.id AND ft.tag LIKE ? ESCAPE '\\'))",
        );
        let like = format!("%{}%", escape_like(q));
        p.push(Value::Text(like.clone()));
        p.push(Value::Text(like));
    }
    if let Some(cid) = category_id {
        sql.push_str(" AND f.category_id = ?");
        p.push(Value::Integer(cid));
    }
    if let Some(t) = tag.map(str::trim).filter(|t| !t.is_empty()) {
        sql.push_str(" AND EXISTS (SELECT 1 FROM food_tags ft WHERE ft.food_id = f.id AND ft.tag = ?)");
        p.push(Value::Text(t.to_string()));
    }
    sql.push_str(" ORDER BY log_count DESC, f.name COLLATE NOCASE, f.id");

    let tags_map = load_tags_map(conn)?;
    let mut stmt = conn.prepare(&sql).map_err(err)?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(p.iter()), |r| {
            Ok(Food {
                id: r.get(0)?,
                name: r.get(1)?,
                category_id: r.get(2)?,
                category_name: r.get(3)?,
                kcal: r.get(4)?,
                protein: r.get(5)?,
                fat: r.get(6)?,
                carbs: r.get(7)?,
                note: r.get(8)?,
                builtin: r.get::<_, i64>(9)? != 0,
                tags: Vec::new(),
                log_count: r.get(10)?,
            })
        })
        .map_err(err)?;
    let mut foods = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
    for f in &mut foods {
        if let Some(tags) = tags_map.get(&f.id) {
            f.tags = tags.clone();
        }
    }
    Ok(foods)
}

struct CleanFoodInput {
    name: String,
    category_id: Option<i64>,
    kcal: f64,
    protein: Option<f64>,
    fat: Option<f64>,
    carbs: Option<f64>,
    note: Option<String>,
    tags: Vec<String>,
}

fn clean_macro(v: Option<f64>, label: &str) -> Result<Option<f64>, String> {
    match v {
        None => Ok(None),
        Some(x) if x.is_finite() && (0.0..=1000.0).contains(&x) => Ok(Some(x)),
        Some(_) => Err(format!("{label}需为 0~1000 之间的数值")),
    }
}

fn clean_food_input(input: &FoodInput) -> Result<CleanFoodInput, String> {
    let name = input.name.trim();
    if name.is_empty() || name.chars().count() > 40 {
        return Err("名称需为 1~40 个字".into());
    }
    if !input.kcal.is_finite() || !(0.0..=9000.0).contains(&input.kcal) {
        return Err("热量需为 0~9000 大卡/100克".into());
    }
    let mut tags: Vec<String> = Vec::new();
    for t in &input.tags {
        let t = t.trim();
        if t.is_empty() {
            continue;
        }
        if t.chars().count() > 16 {
            return Err("单个标签不超过 16 个字".into());
        }
        if !tags.iter().any(|x| x == t) {
            tags.push(t.to_string());
        }
    }
    if tags.len() > 16 {
        return Err("标签最多 16 个".into());
    }
    let note = input
        .note
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .map(|n| n.chars().take(200).collect::<String>());
    Ok(CleanFoodInput {
        name: name.to_string(),
        category_id: input.category_id,
        kcal: input.kcal,
        protein: clean_macro(input.protein, "蛋白质")?,
        fat: clean_macro(input.fat, "脂肪")?,
        carbs: clean_macro(input.carbs, "碳水")?,
        note,
        tags,
    })
}

fn write_tags(conn: &Connection, food_id: i64, tags: &[String]) -> Result<(), String> {
    conn.execute("DELETE FROM food_tags WHERE food_id = ?1", params![food_id])
        .map_err(err)?;
    for t in tags {
        conn.execute(
            "INSERT OR IGNORE INTO food_tags (food_id, tag) VALUES (?1, ?2)",
            params![food_id, t],
        )
        .map_err(err)?;
    }
    Ok(())
}

pub fn add_food_impl(conn: &Connection, input: &FoodInput) -> Result<Food, String> {
    let c = clean_food_input(input)?;
    let tx = conn.unchecked_transaction().map_err(err)?;
    if let Some(cid) = c.category_id {
        let exists: Option<i64> = tx
            .query_row("SELECT id FROM categories WHERE id = ?1", params![cid], |r| r.get(0))
            .optional()
            .map_err(err)?;
        if exists.is_none() {
            return Err("分类不存在".into());
        }
    }
    tx.execute(
        "INSERT INTO foods (name, category_id, kcal, protein, fat, carbs, note, builtin)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0)",
        params![c.name, c.category_id, c.kcal, c.protein, c.fat, c.carbs, c.note],
    )
    .map_err(err)?;
    let id = tx.last_insert_rowid();
    write_tags(&tx, id, &c.tags)?;
    tx.commit().map_err(err)?;
    load_food(conn, id)
}

pub fn update_food_impl(conn: &Connection, id: i64, input: &FoodInput) -> Result<Food, String> {
    let c = clean_food_input(input)?;
    let tx = conn.unchecked_transaction().map_err(err)?;
    if let Some(cid) = c.category_id {
        let exists: Option<i64> = tx
            .query_row("SELECT id FROM categories WHERE id = ?1", params![cid], |r| r.get(0))
            .optional()
            .map_err(err)?;
        if exists.is_none() {
            return Err("分类不存在".into());
        }
    }
    let changed = tx
        .execute(
            "UPDATE foods SET name = ?1, category_id = ?2, kcal = ?3, protein = ?4, fat = ?5,
                    carbs = ?6, note = ?7 WHERE id = ?8",
            params![c.name, c.category_id, c.kcal, c.protein, c.fat, c.carbs, c.note, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("食材不存在".into());
    }
    write_tags(&tx, id, &c.tags)?;
    tx.commit().map_err(err)?;
    load_food(conn, id)
}

/// Foods referenced by log entries are archived (hidden but kept so history and
/// category/tag analysis stay intact); unreferenced foods are deleted outright.
pub fn delete_food_impl(conn: &Connection, id: i64) -> Result<(), String> {
    let tx = conn.unchecked_transaction().map_err(err)?;
    let exists: Option<i64> = tx
        .query_row("SELECT id FROM foods WHERE id = ?1", params![id], |r| r.get(0))
        .optional()
        .map_err(err)?;
    if exists.is_none() {
        return Err("食材不存在".into());
    }
    let used: i64 = tx
        .query_row("SELECT COUNT(*) FROM logs WHERE food_id = ?1", params![id], |r| r.get(0))
        .map_err(err)?;
    if used > 0 {
        tx.execute("UPDATE foods SET archived = 1 WHERE id = ?1", params![id])
            .map_err(err)?;
    } else {
        tx.execute("DELETE FROM foods WHERE id = ?1", params![id])
            .map_err(err)?;
    }
    tx.commit().map_err(err)
}

pub fn list_tags_impl(conn: &Connection) -> Result<Vec<TagCount>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT t.tag, COUNT(DISTINCT t.food_id) AS cnt
             FROM food_tags t JOIN foods f ON f.id = t.food_id
             WHERE f.archived = 0
             GROUP BY t.tag ORDER BY cnt DESC, t.tag",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| Ok(TagCount { tag: r.get(0)?, count: r.get(1)? }))
        .map_err(err)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)
}

pub fn restore_builtin_foods_impl(conn: &mut Connection) -> Result<usize, String> {
    crate::db::restore_builtin_foods(conn).map_err(err)
}

// ───────────────────────────── Logs ─────────────────────────────

const LOG_SELECT: &str = "SELECT l.id, l.date, l.meal, l.food_id,
            COALESCE(f.name, l.food_name) AS food_name,
            l.grams,
            COALESCE(f.kcal, l.kcal_per_100g) AS kcal_per_100g,
            l.grams * COALESCE(f.kcal, l.kcal_per_100g) / 100.0 AS kcal,
            c.name AS category_name
     FROM logs l
     LEFT JOIN foods f ON f.id = l.food_id
     LEFT JOIN categories c ON c.id = f.category_id";

fn map_log(r: &rusqlite::Row<'_>) -> rusqlite::Result<LogEntry> {
    Ok(LogEntry {
        id: r.get(0)?,
        date: r.get(1)?,
        meal: r.get(2)?,
        food_id: r.get(3)?,
        food_name: r.get(4)?,
        grams: r.get(5)?,
        kcal_per_100g: r.get(6)?,
        kcal: r.get(7)?,
        category_name: r.get(8)?,
    })
}

fn load_log(conn: &Connection, id: i64) -> Result<LogEntry, String> {
    conn.query_row(&format!("{LOG_SELECT} WHERE l.id = ?1"), params![id], map_log)
        .optional()
        .map_err(err)?
        .ok_or_else(|| "记录不存在".to_string())
}

pub fn add_log_impl(
    conn: &Connection,
    date: &str,
    meal: &str,
    food_id: i64,
    grams: f64,
) -> Result<LogEntry, String> {
    validate_date(date)?;
    validate_meal(meal)?;
    validate_grams(grams)?;
    let food: Option<(String, f64)> = conn
        .query_row(
            "SELECT name, kcal FROM foods WHERE id = ?1 AND archived = 0",
            params![food_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    let (food_name, kcal_per_100g) = food.ok_or_else(|| "食材不存在或已删除".to_string())?;
    conn.execute(
        "INSERT INTO logs (date, meal, food_id, food_name, grams, kcal_per_100g)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![date, meal, food_id, food_name, grams, kcal_per_100g],
    )
    .map_err(err)?;
    load_log(conn, conn.last_insert_rowid())
}

pub fn update_log_impl(
    conn: &Connection,
    id: i64,
    date: &str,
    meal: &str,
    grams: f64,
) -> Result<LogEntry, String> {
    validate_date(date)?;
    validate_meal(meal)?;
    validate_grams(grams)?;
    let changed = conn
        .execute(
            "UPDATE logs SET date = ?1, meal = ?2, grams = ?3 WHERE id = ?4",
            params![date, meal, grams, id],
        )
        .map_err(err)?;
    if changed == 0 {
        return Err("记录不存在".into());
    }
    load_log(conn, id)
}

pub fn delete_log_impl(conn: &Connection, id: i64) -> Result<(), String> {
    let changed = conn
        .execute("DELETE FROM logs WHERE id = ?1", params![id])
        .map_err(err)?;
    if changed == 0 {
        return Err("记录不存在".into());
    }
    Ok(())
}

pub fn get_logs_by_date_impl(conn: &Connection, date: &str) -> Result<Vec<LogEntry>, String> {
    validate_date(date)?;
    let mut stmt = conn
        .prepare(&format!(
            "{LOG_SELECT} WHERE l.date = ?1
             ORDER BY CASE l.meal WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1
                     WHEN 'dinner' THEN 2 ELSE 3 END, l.id"
        ))
        .map_err(err)?;
    let rows = stmt.query_map(params![date], map_log).map_err(err)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)
}

// ───────────────────────────── Analysis ─────────────────────────────

fn read_goal(conn: &Connection) -> Option<f64> {
    conn.query_row("SELECT value FROM settings WHERE key = 'daily_goal'", [], |r| {
        r.get::<_, String>(0)
    })
    .optional()
    .ok()
    .flatten()
    .and_then(|v| v.parse::<f64>().ok())
    .filter(|g| g.is_finite() && *g > 0.0)
}

fn breakdown(conn: &Connection, sql: &str, from: &str, to: &str, total: f64) -> Result<Vec<BreakdownRow>, String> {
    let mut stmt = conn.prepare(sql).map_err(err)?;
    let rows = stmt
        .query_map(params![from, to], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?, r.get::<_, f64>(2)?, r.get::<_, i64>(3)?))
        })
        .map_err(err)?;
    let mut out = Vec::new();
    for row in rows {
        let (name, kcal, grams, count) = row.map_err(err)?;
        out.push(BreakdownRow {
            name,
            kcal: round2(kcal),
            grams: round2(grams),
            count,
            percent: if total > 0.0 { round2(kcal / total * 100.0) } else { 0.0 },
        });
    }
    Ok(out)
}

pub fn analyze_impl(
    conn: &Connection,
    from: &str,
    to: &str,
    granularity: &str,
) -> Result<AnalysisResult, String> {
    let from_d = validate_date(from)?;
    let to_d = validate_date(to)?;
    if from_d > to_d {
        return Err("开始日期不能晚于结束日期".into());
    }
    if (to_d - from_d).num_days() > MAX_DATE_RANGE_DAYS {
        return Err("时间范围过大".into());
    }
    if granularity != "day" && granularity != "month" {
        return Err("统计粒度无效".into());
    }

    // Daily totals (kcal, entry count) keyed by YYYY-MM-DD.
    let mut daily: BTreeMap<String, (f64, i64)> = BTreeMap::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT l.date, SUM(l.grams * COALESCE(f.kcal, l.kcal_per_100g) / 100.0), COUNT(*)
                 FROM logs l LEFT JOIN foods f ON f.id = l.food_id
                 WHERE l.date >= ?1 AND l.date <= ?2
                 GROUP BY l.date",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![from, to], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?, r.get::<_, i64>(2)?))
            })
            .map_err(err)?;
        for row in rows {
            let (date, kcal, entries) = row.map_err(err)?;
            daily.insert(date, (kcal, entries));
        }
    }

    let total_kcal: f64 = daily.values().map(|(k, _)| *k).sum();
    let entries_count: i64 = daily.values().map(|(_, e)| *e).sum();
    let days_logged = daily.len() as i64;
    let days_in_range = (to_d - from_d).num_days() + 1;

    let goal = read_goal(conn);
    let mut days_within_goal = 0i64;
    let mut days_over_goal = 0i64;
    if let Some(g) = goal {
        for (_, (kcal, _)) in &daily {
            if *kcal <= g {
                days_within_goal += 1;
            } else {
                days_over_goal += 1;
            }
        }
    }

    // Trend buckets, zero-filled across the whole range.
    let mut trend: Vec<TrendBucket> = Vec::new();
    if granularity == "day" {
        let span = (to_d - from_d).num_days();
        for i in 0..=span {
            let d = from_d + chrono::Duration::days(i);
            let key = d.format("%Y-%m-%d").to_string();
            let (kcal, entries) = daily.get(&key).copied().unwrap_or((0.0, 0));
            trend.push(TrendBucket {
                key,
                kcal: round2(kcal),
                days_logged: if entries > 0 { 1 } else { 0 },
                entries,
            });
        }
    } else {
        let mut monthly: BTreeMap<String, (f64, i64, i64)> = BTreeMap::new();
        for (date, (kcal, entries)) in &daily {
            let key = date[..7].to_string();
            let slot = monthly.entry(key).or_insert((0.0, 0, 0));
            slot.0 += kcal;
            slot.1 += 1;
            slot.2 += entries;
        }
        // Iterate months from the month of `from` to the month of `to`.
        let mut y = from_d.year();
        let mut m = from_d.month();
        loop {
            let key = format!("{y:04}-{m:02}");
            let (kcal, days, entries) = monthly.get(&key).copied().unwrap_or((0.0, 0, 0));
            trend.push(TrendBucket { key, kcal: round2(kcal), days_logged: days, entries });
            if y == to_d.year() && m == to_d.month() {
                break;
            }
            m += 1;
            if m > 12 {
                m = 1;
                y += 1;
            }
        }
    }

    let kcal_expr = "SUM(l.grams * COALESCE(f.kcal, l.kcal_per_100g) / 100.0)";

    let by_category = breakdown(
        conn,
        &format!(
            "SELECT COALESCE(c.name, '未分类'), {kcal_expr}, SUM(l.grams), COUNT(*)
             FROM logs l LEFT JOIN foods f ON f.id = l.food_id
                  LEFT JOIN categories c ON c.id = f.category_id
             WHERE l.date >= ?1 AND l.date <= ?2
             GROUP BY 1 ORDER BY 2 DESC"
        ),
        from,
        to,
        total_kcal,
    )?;

    let mut by_tag = breakdown(
        conn,
        &format!(
            "SELECT t.tag, {kcal_expr}, SUM(l.grams), COUNT(*)
             FROM logs l JOIN foods f ON f.id = l.food_id
                  JOIN food_tags t ON t.food_id = f.id
             WHERE l.date >= ?1 AND l.date <= ?2
             GROUP BY t.tag ORDER BY 2 DESC"
        ),
        from,
        to,
        total_kcal,
    )?;
    // Surface untagged intake so the user can see what the tag breakdown misses.
    let (untagged_kcal, untagged_grams, untagged_count): (f64, f64, i64) = conn
        .query_row(
            &format!(
                "SELECT COALESCE({kcal_expr}, 0), COALESCE(SUM(l.grams), 0), COUNT(*)
                 FROM logs l LEFT JOIN foods f ON f.id = l.food_id
                 WHERE l.date >= ?1 AND l.date <= ?2
                   AND NOT EXISTS (SELECT 1 FROM food_tags t WHERE t.food_id = f.id)"
            ),
            params![from, to],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(err)?;
    if untagged_count > 0 {
        by_tag.push(BreakdownRow {
            name: "未打标签".into(),
            kcal: round2(untagged_kcal),
            grams: round2(untagged_grams),
            count: untagged_count,
            percent: if total_kcal > 0.0 {
                round2(untagged_kcal / total_kcal * 100.0)
            } else {
                0.0
            },
        });
    }

    let top_foods = breakdown(
        conn,
        &format!(
            "SELECT COALESCE(f.name, l.food_name), {kcal_expr}, SUM(l.grams), COUNT(*)
             FROM logs l LEFT JOIN foods f ON f.id = l.food_id
             WHERE l.date >= ?1 AND l.date <= ?2
             GROUP BY 1 ORDER BY 2 DESC LIMIT 20"
        ),
        from,
        to,
        total_kcal,
    )?;

    Ok(AnalysisResult {
        from: from.to_string(),
        to: to.to_string(),
        granularity: granularity.to_string(),
        total_kcal: round2(total_kcal),
        days_in_range,
        days_logged,
        entries_count,
        avg_per_logged_day: if days_logged > 0 {
            round2(total_kcal / days_logged as f64)
        } else {
            0.0
        },
        avg_per_calendar_day: round2(total_kcal / days_in_range as f64),
        goal,
        days_within_goal,
        days_over_goal,
        trend,
        by_category,
        by_tag,
        top_foods,
    })
}

// ───────────────────────────── Settings ─────────────────────────────

pub fn get_setting_impl(conn: &Connection, key: &str) -> Result<Option<String>, String> {
    conn.query_row("SELECT value FROM settings WHERE key = ?1", params![key], |r| r.get(0))
        .optional()
        .map_err(err)
}

pub fn set_setting_impl(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    if key.trim().is_empty() || key.len() > 64 || value.len() > 2048 {
        return Err("设置项无效".into());
    }
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key.trim(), value],
    )
    .map_err(err)?;
    Ok(())
}

// ───────────────────────────── Photo recognition (AI) ─────────────────────────────

pub const DEFAULT_AI_BASE_URL: &str = "https://open.bigmodel.cn/api/paas/v4";
pub const DEFAULT_AI_MODEL: &str = "glm-4v-flash";
const MAX_IMAGE_BASE64_LEN: usize = 8 * 1024 * 1024; // ~6 MB of image bytes
const MAX_RECOGNIZED_ITEMS: usize = 12;

const RECOGNITION_PROMPT: &str = "请识别这张照片里的食物，按中式日常饮食的常见名称拆分（如米饭、鸡蛋、鸡胸肉、西兰花、苹果、牛奶等），估算每种食物在照片中的可食部重量（克）以及每 100 克的热量（大卡）。只输出一个 JSON 数组，不要输出任何解释文字或 Markdown 代码块。格式示例：[{\"name\":\"米饭\",\"grams\":150,\"kcal_per_100g\":116},{\"name\":\"鸡胸肉\",\"grams\":120,\"kcal_per_100g\":133}]。要求：name 用简短常见的中文食物名；grams 为数字，按照片里的份量合理估算；kcal_per_100g 为数字，用常见参考值；最多 10 项；看不清或不确定的不要编造。";

#[derive(Debug, Clone, PartialEq)]
pub struct RawRecognizedItem {
    pub name: String,
    pub grams: f64,
    pub kcal_per_100g: f64,
}

/// (base_url, model, api_key) from settings, with built-in defaults.
pub fn ai_config(conn: &Connection) -> Result<(String, String, String), String> {
    let base = get_setting_impl(conn, "ai_base_url")?
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_AI_BASE_URL.to_string());
    let model = get_setting_impl(conn, "ai_model")?
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_AI_MODEL.to_string());
    let key = get_setting_impl(conn, "ai_api_key")?.unwrap_or_default();
    Ok((base.trim().to_string(), model.trim().to_string(), key.trim().to_string()))
}

/// Accepts an OpenAI-compatible base URL (e.g. `https://.../v1`) and returns
/// the chat-completions endpoint.
pub fn chat_completions_url(base: &str) -> Result<String, String> {
    let base = base.trim().trim_end_matches('/');
    if !(base.starts_with("https://") || base.starts_with("http://")) {
        return Err("AI 接口地址需以 http:// 或 https:// 开头".into());
    }
    if base.ends_with("/chat/completions") {
        Ok(base.to_string())
    } else {
        Ok(format!("{base}/chat/completions"))
    }
}

pub fn validate_image_base64(b64: &str) -> Result<(), String> {
    let b = b64.trim();
    if b.is_empty() {
        return Err("图片数据为空".into());
    }
    if b.len() > MAX_IMAGE_BASE64_LEN {
        return Err("图片过大（超过约 6MB），请压缩后重试".into());
    }
    if !b
        .bytes()
        .all(|c| c.is_ascii_alphanumeric() || c == b'+' || c == b'/' || c == b'=')
    {
        return Err("图片数据格式无效".into());
    }
    Ok(())
}

fn loose_number(v: &serde_json::Value) -> Option<f64> {
    if let Some(n) = v.as_f64() {
        return Some(n);
    }
    let s = v.as_str()?;
    let mut num = String::new();
    for ch in s.trim().chars() {
        if ch.is_ascii_digit() || ch == '.' {
            num.push(ch);
        } else if num.is_empty()
            && (ch == '-' || ch == '约' || ch == '~' || ch == '≈' || ch.is_whitespace())
        {
            // skip decorations / whitespace before the number
        } else {
            break;
        }
    }
    num.parse::<f64>().ok()
}

/// Parse the model's text answer (a JSON array, possibly inside code fences or
/// wrapped in an object) into sanitized food items.
pub fn parse_recognition_content(content: &str) -> Result<Vec<RawRecognizedItem>, String> {
    let trimmed = content.trim();
    let mut parsed: Option<serde_json::Value> = serde_json::from_str(trimmed).ok();
    if parsed.is_none() {
        let cleaned: String = trimmed
            .lines()
            .filter(|l| !l.trim_start().starts_with("```"))
            .collect::<Vec<_>>()
            .join("\n");
        parsed = serde_json::from_str(cleaned.trim()).ok();
        if parsed.is_none() {
            if let (Some(s), Some(e)) = (cleaned.find('['), cleaned.rfind(']')) {
                if e > s {
                    parsed = serde_json::from_str(&cleaned[s..=e]).ok();
                }
            }
        }
        if parsed.is_none() {
            if let (Some(s), Some(e)) = (cleaned.find('{'), cleaned.rfind('}')) {
                if e > s {
                    parsed = serde_json::from_str(&cleaned[s..=e]).ok();
                }
            }
        }
    }
    let value = parsed.ok_or_else(|| "无法解析识别结果（模型返回的不是 JSON）".to_string())?;
    let arr: Vec<serde_json::Value> = match value {
        serde_json::Value::Array(a) => a,
        serde_json::Value::Object(o) => {
            let mut found = None;
            for k in ["items", "foods", "data", "result", "results"] {
                if let Some(serde_json::Value::Array(a)) = o.get(k) {
                    found = Some(a.clone());
                    break;
                }
            }
            match found {
                Some(a) => a,
                None => vec![serde_json::Value::Object(o)],
            }
        }
        _ => return Err("无法解析识别结果（JSON 格式不符）".into()),
    };

    let mut out = Vec::new();
    for v in arr.iter().take(MAX_RECOGNIZED_ITEMS) {
        let Some(obj) = v.as_object() else { continue };
        let name = obj
            .get("name")
            .or_else(|| obj.get("名称"))
            .or_else(|| obj.get("food"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if name.is_empty() {
            continue;
        }
        let grams = obj
            .get("grams")
            .or_else(|| obj.get("weight"))
            .or_else(|| obj.get("克数"))
            .and_then(loose_number)
            .unwrap_or(100.0);
        let grams = if grams.is_finite() { grams.clamp(1.0, 5000.0) } else { 100.0 };
        let kcal = obj
            .get("kcal_per_100g")
            .or_else(|| obj.get("kcal"))
            .or_else(|| obj.get("calories"))
            .or_else(|| obj.get("热量"))
            .and_then(loose_number)
            .unwrap_or(0.0);
        let kcal = if kcal.is_finite() && kcal > 0.0 { kcal.clamp(0.0, 9000.0) } else { 0.0 };
        out.push(RawRecognizedItem {
            name: name.chars().take(40).collect(),
            grams,
            kcal_per_100g: kcal,
        });
    }
    if out.is_empty() {
        return Err("没有识别出食物，请换一张更清晰的照片重试".into());
    }
    Ok(out)
}

/// Normalize a food name for matching: lowercase, drop whitespace and any
/// bracketed suffix such as "（蒸）" so "米饭" can match "米饭（蒸）".
pub fn normalize_food_name(s: &str) -> String {
    let mut out = String::new();
    let mut depth = 0i32;
    for ch in s.trim().chars() {
        match ch {
            '（' | '(' => depth += 1,
            '）' | ')' => depth = (depth - 1).max(0),
            _ if depth == 0 => {
                if !ch.is_whitespace() {
                    for lc in ch.to_lowercase() {
                        out.push(lc);
                    }
                }
            }
            _ => {}
        }
    }
    out
}

/// Common synonyms (already normalized) → exact name of a built-in food.
const FOOD_ALIASES: &[(&str, &str)] = &[
    ("白米饭", "米饭（蒸）"),
    ("大米饭", "米饭（蒸）"),
    ("蒸米饭", "米饭（蒸）"),
    ("白饭", "米饭（蒸）"),
    ("煎蛋", "鸡蛋"),
    ("煎鸡蛋", "鸡蛋"),
    ("荷包蛋", "鸡蛋"),
    ("水煮蛋", "鸡蛋"),
    ("煮鸡蛋", "鸡蛋"),
    ("茶叶蛋", "鸡蛋"),
    ("炒鸡蛋", "鸡蛋"),
    ("炒蛋", "鸡蛋"),
    ("西红柿", "番茄"),
    ("小番茄", "番茄"),
    ("圣女果", "番茄"),
    ("牛奶", "全脂牛奶"),
    ("纯牛奶", "全脂牛奶"),
    ("鲜牛奶", "全脂牛奶"),
    ("酸奶", "无糖酸奶"),
    ("原味酸奶", "无糖酸奶"),
    ("含糖酸奶", "风味酸奶（含糖）"),
    ("老酸奶", "风味酸奶（含糖）"),
    ("燕麦", "燕麦片（干）"),
    ("麦片", "燕麦片（干）"),
    ("马铃薯", "土豆（蒸）"),
    ("地瓜", "红薯（蒸）"),
    ("番薯", "红薯（蒸）"),
    ("白菜", "大白菜"),
    ("娃娃菜", "大白菜"),
    ("包菜", "卷心菜"),
    ("圆白菜", "卷心菜"),
    ("洋白菜", "卷心菜"),
    ("蘑菇", "香菇（鲜）"),
    ("鲜香菇", "香菇（鲜）"),
    ("鸡腿", "鸡腿肉"),
    ("琵琶腿", "鸡腿肉"),
    ("鸡大腿", "鸡腿肉"),
    ("鸡翅中", "鸡翅"),
    ("鸡中翅", "鸡翅"),
    ("鸡胸", "鸡胸肉"),
    ("鸡胸脯肉", "鸡胸肉"),
    ("五花肉", "猪五花肉"),
    ("瘦肉", "猪瘦肉"),
    ("猪肉", "猪瘦肉"),
    ("里脊肉", "猪里脊"),
    ("猪里脊肉", "猪里脊"),
    ("牛排", "牛肉（瘦）"),
    ("牛腱", "牛肉（瘦）"),
    ("牛腱子", "牛肉（瘦）"),
    ("鸡蛋清", "鸡蛋白"),
    ("蛋清", "鸡蛋白"),
    ("蛋黄", "鸡蛋黄"),
    ("大虾", "基围虾"),
    ("白灼虾", "基围虾"),
    ("虾", "基围虾"),
    ("对虾", "基围虾"),
    ("鲑鱼", "三文鱼"),
    ("拿铁", "拿铁咖啡"),
    ("美式", "美式咖啡"),
    ("黑咖啡", "美式咖啡"),
    ("咖啡", "美式咖啡"),
    ("冰美式", "美式咖啡"),
    ("可口可乐", "可乐"),
    ("百事可乐", "可乐"),
    ("食用油", "大豆油"),
    ("植物油", "大豆油"),
    ("色拉油", "大豆油"),
    ("豆油", "大豆油"),
    ("豆腐", "北豆腐"),
    ("老豆腐", "北豆腐"),
    ("卤水豆腐", "北豆腐"),
    ("内酯豆腐", "嫩豆腐"),
    ("石膏豆腐", "嫩豆腐"),
    ("奶酪", "切达奶酪"),
    ("芝士", "切达奶酪"),
    ("起司", "切达奶酪"),
    ("芝士片", "切达奶酪"),
    ("蛋糕", "奶油蛋糕"),
    ("曲奇", "曲奇饼干"),
    ("糖", "白砂糖"),
    ("白糖", "白砂糖"),
    ("砂糖", "白砂糖"),
    ("粥", "白粥"),
    ("稀饭", "白粥"),
    ("大米粥", "白粥"),
    ("米线", "米粉（煮）"),
    ("汉堡包", "汉堡（牛肉）"),
    ("泡面", "方便面（油炸）"),
    ("橙", "橙子"),
    ("桔子", "橘子"),
    ("桔", "橘子"),
    ("奇异果", "猕猴桃"),
    ("鳄梨", "牛油果"),
    ("提子", "葡萄"),
    ("车厘子", "樱桃"),
    ("全麦吐司", "全麦面包"),
];

/// Map a model-provided food name to an active food in the local library:
/// bracket/space-insensitive exact match first, then the synonym table.
pub fn match_food_impl(conn: &Connection, name: &str) -> Result<Option<Food>, String> {
    let key = normalize_food_name(name);
    if key.is_empty() {
        return Ok(None);
    }
    // Active foods, most-logged first.
    let foods = list_foods_impl(conn, None, None, None)?;
    if let Some(f) = foods.iter().find(|f| normalize_food_name(&f.name) == key) {
        return Ok(Some(f.clone()));
    }
    if let Some((_, target)) = FOOD_ALIASES.iter().find(|(k, _)| *k == key) {
        let target_norm = normalize_food_name(target);
        if let Some(f) = foods
            .iter()
            .find(|f| &f.name == target || normalize_food_name(&f.name) == target_norm)
        {
            return Ok(Some(f.clone()));
        }
    }
    Ok(None)
}

#[allow(deprecated)]
fn build_http_client() -> Result<reqwest::Client, String> {
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let provider = std::sync::Arc::new(rustls::crypto::ring::default_provider());
    let tls = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| format!("初始化 TLS 失败：{e}"))?
        .with_root_certificates(roots)
        .with_no_client_auth();
    reqwest::Client::builder()
        .use_preconfigured_tls(tls)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(75))
        .build()
        .map_err(|e| format!("初始化网络客户端失败：{e}"))
}

fn extract_error_message(text: &str) -> String {
    serde_json::from_str::<serde_json::Value>(text)
        .ok()
        .and_then(|v| {
            v.pointer("/error/message")
                .and_then(|m| m.as_str())
                .or_else(|| v.pointer("/error/code").and_then(|m| m.as_str()))
                .or_else(|| v.get("message").and_then(|m| m.as_str()))
                .map(|s| s.chars().take(200).collect::<String>())
        })
        .filter(|m| !m.trim().is_empty())
        .unwrap_or_else(|| text.trim().chars().take(200).collect())
}

/// Request body for an OpenAI-compatible chat-completions call with one image.
/// `max_tokens` is kept at 1024 because GLM-4V-Flash rejects larger values
/// (error 1210: allowed range [1, 1024]).
/// Zhipu's GLM-4.6V / GLM-4.5V models think by default; we turn thinking off
/// for them so replies stay fast, short and JSON-only. GLM-5.x rejects
/// `thinking: disabled`, and other providers may reject unknown request
/// fields, so the `thinking` field is only added for the 4.6V / 4.5V families.
pub fn build_vision_request_body(model: &str, image_base64: &str) -> serde_json::Value {
    let m = model.to_ascii_lowercase();
    let no_thinking = m.starts_with("glm-4.6v") || m.starts_with("glm-4.5v");
    let mut body = serde_json::json!({
        "model": model,
        "messages": [{
            "role": "user",
            "content": [
                {"type": "text", "text": RECOGNITION_PROMPT},
                {"type": "image_url", "image_url": {"url": format!("data:image/jpeg;base64,{image_base64}")}}
            ]
        }],
        "temperature": 0.1,
        "max_tokens": 1024,
        "stream": false
    });
    if no_thinking {
        body["thinking"] = serde_json::json!({ "type": "disabled" });
    }
    body
}

/// Parse the chat-completions response envelope and its text answer.
pub fn parse_vision_response(text: &str) -> Result<Vec<RawRecognizedItem>, String> {
    let v: serde_json::Value =
        serde_json::from_str(text).map_err(|_| "识别服务返回了无法解析的内容".to_string())?;
    let content = v
        .pointer("/choices/0/message/content")
        .ok_or_else(|| "识别服务返回内容缺少 choices[0].message.content".to_string())?;
    let content_text: String = match content {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Array(parts) => parts
            .iter()
            .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
            .collect::<Vec<_>>()
            .join(""),
        _ => String::new(),
    };
    if content_text.trim().is_empty() {
        let finish = v
            .pointer("/choices/0/finish_reason")
            .and_then(|x| x.as_str())
            .unwrap_or("");
        return Err(if finish == "length" {
            "模型输出被截断，请重试".into()
        } else {
            "模型没有返回识别内容，请重试".into()
        });
    }
    parse_recognition_content(&content_text)
}

const VISION_MAX_ATTEMPTS: u64 = 3;

/// Send the photo to an OpenAI-compatible vision endpoint and parse the reply.
/// Transient failures (HTTP 429 / 5xx, network errors) are retried up to
/// `VISION_MAX_ATTEMPTS` times with a short backoff — free models such as
/// GLM-4.6V-Flash frequently answer 429 code 1305 ("访问量过大") at peak times.
pub async fn call_vision_api(
    base: &str,
    model: &str,
    api_key: &str,
    image_base64: &str,
) -> Result<Vec<RawRecognizedItem>, String> {
    let url = chat_completions_url(base)?;
    let client = build_http_client()?;
    let body = build_vision_request_body(model, image_base64);
    let mut last_err = String::from("识别失败，请重试");
    for attempt in 1..=VISION_MAX_ATTEMPTS {
        let sent = client
            .post(&url)
            .header("Authorization", format!("Bearer {api_key}"))
            .header("Content-Type", "application/json")
            .json(&body)
            .send()
            .await;
        let resp = match sent {
            Ok(r) => r,
            Err(e) => {
                last_err = if e.is_timeout() {
                    "识别请求超时，请检查网络后重试".to_string()
                } else {
                    format!("网络请求失败：{e}。请检查网络连接，以及「设置 → 拍照识别」中的接口地址")
                };
                if attempt < VISION_MAX_ATTEMPTS {
                    tokio::time::sleep(Duration::from_millis(800 * attempt)).await;
                    continue;
                }
                return Err(last_err);
            }
        };
        let status = resp.status();
        let text = resp.text().await.map_err(|e| format!("读取识别结果失败：{e}"))?;
        if status.is_success() {
            return parse_vision_response(&text);
        }
        let msg = extract_error_message(&text);
        let hint = if text.contains("1305") || text.contains("访问量过大") {
            "（免费模型当前访问量过大；已自动重试，如仍失败请稍后再试，或在「设置 → 拍照识别」换用其它模型）"
        } else {
            match status.as_u16() {
                401 | 403 => "（请检查 API Key 是否正确、是否已开通该模型）",
                404 => "（请检查接口地址和模型名是否正确）",
                429 => "（请求太频繁或免费额度受限，请稍后再试，或在设置里换用其它模型）",
                _ => "",
            }
        };
        last_err = format!("识别服务返回错误（{}）：{}{}", status.as_u16(), msg, hint);
        if (status.as_u16() == 429 || status.is_server_error()) && attempt < VISION_MAX_ATTEMPTS {
            tokio::time::sleep(Duration::from_millis(1200 * attempt)).await;
            continue;
        }
        return Err(last_err);
    }
    Err(last_err)
}

pub async fn recognize_food_image_impl(
    conn: &std::sync::Mutex<Connection>,
    image_base64: &str,
) -> Result<Vec<RecognizedItem>, String> {
    validate_image_base64(image_base64)?;
    let (base, model, key) = {
        let guard = conn.lock().map_err(err)?;
        ai_config(&guard)?
    };
    if key.is_empty() {
        return Err("尚未配置 API Key，请到「设置 → 拍照识别」填写".into());
    }
    let raw = call_vision_api(&base, &model, &key, image_base64.trim()).await?;
    let guard = conn.lock().map_err(err)?;
    let mut items = Vec::with_capacity(raw.len());
    for r in raw {
        let matched = match_food_impl(&guard, &r.name)?;
        items.push(RecognizedItem {
            name: r.name,
            grams: r.grams,
            kcal_per_100g: r.kcal_per_100g,
            matched,
        });
    }
    Ok(items)
}

// ───────────────────────────── Tauri command wrappers ─────────────────────────────

#[tauri::command]
pub fn list_categories(state: State<'_, AppState>) -> Result<Vec<Category>, String> {
    list_categories_impl(&*(state.db.lock().map_err(err)?))
}

#[tauri::command]
pub fn add_category(state: State<'_, AppState>, name: String) -> Result<Category, String> {
    add_category_impl(&*(state.db.lock().map_err(err)?), &name)
}

#[tauri::command]
pub fn rename_category(state: State<'_, AppState>, id: i64, name: String) -> Result<(), String> {
    rename_category_impl(&*(state.db.lock().map_err(err)?), id, &name)
}

#[tauri::command]
pub fn delete_category(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    delete_category_impl(&*(state.db.lock().map_err(err)?), id)
}

#[tauri::command]
pub fn list_foods(
    state: State<'_, AppState>,
    query: Option<String>,
    category_id: Option<i64>,
    tag: Option<String>,
) -> Result<Vec<Food>, String> {
    list_foods_impl(
        &*(state.db.lock().map_err(err)?),
        query.as_deref(),
        category_id,
        tag.as_deref(),
    )
}

#[tauri::command]
pub fn add_food(state: State<'_, AppState>, input: FoodInput) -> Result<Food, String> {
    add_food_impl(&*(state.db.lock().map_err(err)?), &input)
}

#[tauri::command]
pub fn update_food(
    state: State<'_, AppState>,
    id: i64,
    input: FoodInput,
) -> Result<Food, String> {
    update_food_impl(&*(state.db.lock().map_err(err)?), id, &input)
}

#[tauri::command]
pub fn delete_food(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    delete_food_impl(&*(state.db.lock().map_err(err)?), id)
}

#[tauri::command]
pub fn list_tags(state: State<'_, AppState>) -> Result<Vec<TagCount>, String> {
    list_tags_impl(&*(state.db.lock().map_err(err)?))
}

#[tauri::command]
pub fn restore_builtin_foods(state: State<'_, AppState>) -> Result<usize, String> {
    restore_builtin_foods_impl(&mut *(state.db.lock().map_err(err)?))
}

#[tauri::command]
pub fn add_log(
    state: State<'_, AppState>,
    date: String,
    meal: String,
    food_id: i64,
    grams: f64,
) -> Result<LogEntry, String> {
    add_log_impl(&*(state.db.lock().map_err(err)?), &date, &meal, food_id, grams)
}

#[tauri::command]
pub fn update_log(
    state: State<'_, AppState>,
    id: i64,
    date: String,
    meal: String,
    grams: f64,
) -> Result<LogEntry, String> {
    update_log_impl(&*(state.db.lock().map_err(err)?), id, &date, &meal, grams)
}

#[tauri::command]
pub fn delete_log(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    delete_log_impl(&*(state.db.lock().map_err(err)?), id)
}

#[tauri::command]
pub fn get_logs_by_date(state: State<'_, AppState>, date: String) -> Result<Vec<LogEntry>, String> {
    get_logs_by_date_impl(&*(state.db.lock().map_err(err)?), &date)
}

#[tauri::command]
pub fn analyze(
    state: State<'_, AppState>,
    from: String,
    to: String,
    granularity: String,
) -> Result<AnalysisResult, String> {
    analyze_impl(&*(state.db.lock().map_err(err)?), &from, &to, &granularity)
}

#[tauri::command]
pub fn get_setting(state: State<'_, AppState>, key: String) -> Result<Option<String>, String> {
    get_setting_impl(&*(state.db.lock().map_err(err)?), &key)
}

#[tauri::command]
pub fn set_setting(state: State<'_, AppState>, key: String, value: String) -> Result<(), String> {
    set_setting_impl(&*(state.db.lock().map_err(err)?), &key, &value)
}

#[tauri::command]
pub async fn recognize_food_image(
    state: State<'_, AppState>,
    image_base64: String,
) -> Result<Vec<RecognizedItem>, String> {
    recognize_food_image_impl(&state.db, &image_base64).await
}
