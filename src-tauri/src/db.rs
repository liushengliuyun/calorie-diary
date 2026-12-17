use std::collections::HashMap;
use std::path::Path;

use rusqlite::{params, Connection, Transaction};

use crate::seed::{SEED_CATEGORIES, SEED_FOODS};

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let mut conn = Connection::open(path)?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;",
    )?;
    init_schema(&conn)?;
    seed_if_needed(&mut conn)?;
    Ok(conn)
}

pub fn init_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS categories (
            id      INTEGER PRIMARY KEY AUTOINCREMENT,
            name    TEXT NOT NULL UNIQUE,
            sort    INTEGER NOT NULL DEFAULT 1000,
            builtin INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS foods (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            name        TEXT NOT NULL,
            category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
            kcal        REAL NOT NULL,
            protein     REAL,
            fat         REAL,
            carbs       REAL,
            note        TEXT,
            builtin     INTEGER NOT NULL DEFAULT 0,
            archived    INTEGER NOT NULL DEFAULT 0,
            created_at  TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS food_tags (
            food_id INTEGER NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
            tag     TEXT NOT NULL,
            PRIMARY KEY (food_id, tag)
        );
        CREATE INDEX IF NOT EXISTS idx_food_tags_tag ON food_tags(tag);
        CREATE TABLE IF NOT EXISTS logs (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            date         TEXT NOT NULL,
            meal         TEXT NOT NULL,
            food_id      INTEGER REFERENCES foods(id) ON DELETE SET NULL,
            food_name    TEXT NOT NULL,
            grams        REAL NOT NULL,
            kcal_per_100g REAL NOT NULL,
            created_at   TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_logs_date ON logs(date);
        CREATE INDEX IF NOT EXISTS idx_logs_food ON logs(food_id);
        CREATE TABLE IF NOT EXISTS settings (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );",
    )
}

fn seed_if_needed(conn: &mut Connection) -> rusqlite::Result<()> {
    let seeded: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'seeded'",
            [],
            |r| r.get(0),
        )
        .ok();
    if seeded.as_deref() == Some("1") {
        return Ok(());
    }
    let tx = conn.transaction()?;
    for (name, sort) in SEED_CATEGORIES {
        tx.execute(
            "INSERT OR IGNORE INTO categories (name, sort, builtin) VALUES (?1, ?2, 1)",
            params![name, sort],
        )?;
    }
    insert_seed_foods(&tx)?;
    tx.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('seeded', '1')",
        [],
    )?;
    tx.execute(
        "INSERT OR IGNORE INTO settings (key, value) VALUES ('daily_goal', '1800')",
        [],
    )?;
    tx.commit()
}

/// Re-add built-in categories/foods that are missing (or un-archive them if
/// they still exist but were archived). Returns the number of foods restored.
pub fn restore_builtin_foods(conn: &mut Connection) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    for (name, sort) in SEED_CATEGORIES {
        tx.execute(
            "INSERT OR IGNORE INTO categories (name, sort, builtin) VALUES (?1, ?2, 1)",
            params![name, sort],
        )?;
    }
    let restored = insert_seed_foods(&tx)?;
    tx.commit()?;
    Ok(restored)
}

fn insert_seed_foods(tx: &Transaction) -> rusqlite::Result<usize> {
    let mut cat_ids: HashMap<String, i64> = HashMap::new();
    {
        let mut stmt = tx.prepare("SELECT id, name FROM categories")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (id, name) = row?;
            cat_ids.insert(name, id);
        }
    }

    let mut restored = 0usize;
    for food in SEED_FOODS {
        let existing: Option<(i64, bool)> = tx
            .query_row(
                "SELECT id, archived FROM foods WHERE name = ?1 AND builtin = 1 ORDER BY id LIMIT 1",
                params![food.name],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)? != 0)),
            )
            .ok();
        match existing {
            Some((id, true)) => {
                tx.execute("UPDATE foods SET archived = 0 WHERE id = ?1", params![id])?;
                for tag in food.tags {
                    tx.execute(
                        "INSERT OR IGNORE INTO food_tags (food_id, tag) VALUES (?1, ?2)",
                        params![id, tag],
                    )?;
                }
                restored += 1;
            }
            Some((_, false)) => {}
            None => {
                let cat_id = cat_ids.get(food.category).copied();
                tx.execute(
                    "INSERT INTO foods (name, category_id, kcal, protein, fat, carbs, builtin)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
                    params![food.name, cat_id, food.kcal, food.protein, food.fat, food.carbs],
                )?;
                let id = tx.last_insert_rowid();
                for tag in food.tags {
                    tx.execute(
                        "INSERT OR IGNORE INTO food_tags (food_id, tag) VALUES (?1, ?2)",
                        params![id, tag],
                    )?;
                }
                restored += 1;
            }
        }
    }
    Ok(restored)
}
