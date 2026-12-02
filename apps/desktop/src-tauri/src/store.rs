use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedPhotoEdit {
    pub photo_id: String,
    pub folder_path: String,
    pub recipe_json: String,
    pub flag: String,
    pub stars: i32,
    pub group_id: String,
    pub updated_at_ms: i64,
}

fn db_path() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    let dir = base.join("com.rambocao.iris");
    let _ = fs::create_dir_all(&dir);
    dir.join("iris_state.sqlite3")
}

pub fn open_db() -> Result<Connection, String> {
    let conn = Connection::open(db_path()).map_err(|e| e.to_string())?;
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS photo_edits (
            photo_id TEXT PRIMARY KEY,
            folder_path TEXT NOT NULL,
            recipe_json TEXT NOT NULL,
            flag TEXT NOT NULL DEFAULT 'none',
            stars INTEGER NOT NULL DEFAULT 0,
            group_id TEXT NOT NULL DEFAULT 'group_1',
            updated_at_ms INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_photo_edits_folder ON photo_edits(folder_path);
        ",
    )
    .map_err(|e| e.to_string())?;
    Ok(conn)
}

pub fn save_photo_edit(edit: &PersistedPhotoEdit) -> Result<(), String> {
    let conn = open_db()?;
    conn.execute(
        "
        INSERT INTO photo_edits (photo_id, folder_path, recipe_json, flag, stars, group_id, updated_at_ms)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        ON CONFLICT(photo_id) DO UPDATE SET
            recipe_json = excluded.recipe_json,
            flag = excluded.flag,
            stars = excluded.stars,
            group_id = excluded.group_id,
            updated_at_ms = excluded.updated_at_ms
        ",
        params![
            edit.photo_id,
            edit.folder_path,
            edit.recipe_json,
            edit.flag,
            edit.stars,
            edit.group_id,
            edit.updated_at_ms,
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn load_folder_edits(folder_path: &str) -> Result<Vec<PersistedPhotoEdit>, String> {
    let conn = open_db()?;
    let mut stmt = conn
        .prepare(
            "SELECT photo_id, folder_path, recipe_json, flag, stars, group_id, updated_at_ms
             FROM photo_edits WHERE folder_path = ?1",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![folder_path], |row| {
            Ok(PersistedPhotoEdit {
                photo_id: row.get(0)?,
                folder_path: row.get(1)?,
                recipe_json: row.get(2)?,
                flag: row.get(3)?,
                stars: row.get(4)?,
                group_id: row.get(5)?,
                updated_at_ms: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in rows {
        if let Ok(item) = r {
            out.push(item);
        }
    }
    Ok(out)
}
