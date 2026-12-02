//! Local-first SQLite persistence layer for StepD Box (`refactor/stepd-clean`).
//!
//! Stores patient profiles, MG24 sensor bindings & calibrations, Free Walk + Muscle Game
//! (`stepd.exercise.v1`) sessions, per-cycle gait_metrics, and per-game star/level/point progression.

use chrono::{Duration, FixedOffset, NaiveDate, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};
use stepd_core::{
    AppSettings, BodyPosition, CalibrationProfile, DailyScorePoint, DailyScoreboard,
    GaitCycleMetric, Language, MuscleGameId, MuscleGameProgress, PatientProfile, SessionRecord,
    SessionSummary, SessionType, StepdError, StepdResult,
};

const DAILY_GAMES_GOAL: usize = 3;

const SCHEMA_SQL: &str = r#"
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    height_cm REAL NOT NULL DEFAULT 165.0,
    shank_length_cm REAL,
    daily_step_goal INTEGER NOT NULL DEFAULT 500,
    language TEXT NOT NULL DEFAULT 'th',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    settings_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sensor_bindings (
    device_id TEXT PRIMARY KEY,
    position TEXT NOT NULL,
    device_name TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS calibration_profiles (
    position TEXT NOT NULL,
    device_id TEXT NOT NULL,
    profile_json TEXT NOT NULL,
    calibrated_at TEXT NOT NULL,
    PRIMARY KEY (position, device_id)
);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    session_type TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT NOT NULL,
    duration_seconds REAL NOT NULL,
    total_steps INTEGER NOT NULL DEFAULT 0,
    summary_json TEXT NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_profile_started
    ON sessions (profile_id, started_at DESC);

CREATE TABLE IF NOT EXISTS gait_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    cycle_index INTEGER NOT NULL,
    metric_json TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_gait_metrics_session
    ON gait_metrics (session_id, cycle_index ASC);

CREATE TABLE IF NOT EXISTS muscle_game_progress (
    profile_id TEXT NOT NULL,
    game_id TEXT NOT NULL,
    best_stars INTEGER NOT NULL DEFAULT 0,
    level0_stars INTEGER NOT NULL DEFAULT 0,
    level1_stars INTEGER NOT NULL DEFAULT 0,
    level2_stars INTEGER NOT NULL DEFAULT 0,
    suggested_level INTEGER NOT NULL DEFAULT 0,
    plays INTEGER NOT NULL DEFAULT 0,
    last_played_date TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (profile_id, game_id),
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS daily_activity (
    profile_id TEXT NOT NULL,
    play_date TEXT NOT NULL,
    points INTEGER NOT NULL DEFAULT 0,
    games_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (profile_id, play_date),
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);
"#;

#[derive(Clone)]
pub struct Storage {
    conn: Arc<Mutex<Connection>>,
}

impl Storage {
    pub fn open(db_path: &Path) -> StepdResult<Self> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| StepdError::Storage(format!("create_dir_all failed: {e}")))?;
        }
        let conn = Connection::open(db_path)
            .map_err(|e| StepdError::Storage(format!("sqlite open failed: {e}")))?;
        Self::init_conn(conn)
    }

    pub fn open_in_memory() -> StepdResult<Self> {
        let conn = Connection::open_in_memory()
            .map_err(|e| StepdError::Storage(format!("sqlite memory open failed: {e}")))?;
        Self::init_conn(conn)
    }

    fn init_conn(conn: Connection) -> StepdResult<Self> {
        conn.execute_batch(SCHEMA_SQL)
            .map_err(|e| StepdError::Storage(format!("schema migration failed: {e}")))?;
        let store = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        store.ensure_default_profile()?;
        Ok(store)
    }

    fn ensure_default_profile(&self) -> StepdResult<()> {
        let conn = self.lock()?;
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM profiles", [], |r| r.get(0))
            .map_err(map_sql)?;
        if count == 0 {
            let now = Utc::now().to_rfc3339();
            conn.execute(
                "INSERT INTO profiles (id, full_name, height_cm, shank_length_cm, daily_step_goal, language, created_at, updated_at)
                 VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6, ?7)",
                params!["default-senior", "คุณสมชาย ใจดี", 165.0, 500, "th", now, now],
            )
            .map_err(map_sql)?;
        }
        Ok(())
    }

    fn lock(&self) -> StepdResult<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| StepdError::Storage("sqlite mutex poisoned".to_string()))
    }

    // ---- Profiles ----

    pub fn list_profiles(&self) -> StepdResult<Vec<PatientProfile>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, full_name, height_cm, shank_length_cm, daily_step_goal, language, created_at, updated_at
                 FROM profiles ORDER BY created_at ASC",
            )
            .map_err(map_sql)?;
        let rows = stmt
            .query_map([], |r| {
                let lang_str: String = r.get(5)?;
                Ok(PatientProfile {
                    id: r.get(0)?,
                    full_name: r.get(1)?,
                    height_cm: r.get(2)?,
                    shank_length_cm: r.get(3)?,
                    daily_step_goal: r.get::<_, u32>(4)?,
                    language: if lang_str == "en" {
                        Language::En
                    } else {
                        Language::Th
                    },
                    created_at: r.get(6)?,
                    updated_at: r.get(7)?,
                })
            })
            .map_err(map_sql)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(map_sql)?);
        }
        Ok(out)
    }

    pub fn get_profile(&self, id: &str) -> StepdResult<Option<PatientProfile>> {
        Ok(self.list_profiles()?.into_iter().find(|p| p.id == id))
    }

    pub fn upsert_profile(&self, profile: &PatientProfile) -> StepdResult<()> {
        let conn = self.lock()?;
        let lang = match profile.language {
            Language::Th => "th",
            Language::En => "en",
        };
        conn.execute(
            "INSERT INTO profiles (id, full_name, height_cm, shank_length_cm, daily_step_goal, language, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
               full_name = excluded.full_name,
               height_cm = excluded.height_cm,
               shank_length_cm = excluded.shank_length_cm,
               daily_step_goal = excluded.daily_step_goal,
               language = excluded.language,
               updated_at = excluded.updated_at",
            params![
                profile.id,
                profile.full_name,
                profile.height_cm,
                profile.shank_length_cm,
                profile.daily_step_goal,
                lang,
                profile.created_at,
                Utc::now().to_rfc3339(),
            ],
        )
        .map_err(map_sql)?;
        Ok(())
    }

    // ---- Settings ----

    pub fn get_settings(&self) -> StepdResult<AppSettings> {
        let conn = self.lock()?;
        let json_opt: Option<String> = conn
            .query_row(
                "SELECT settings_json FROM app_settings WHERE id = 1",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(map_sql)?;
        match json_opt {
            Some(s) => Ok(serde_json::from_str(&s).unwrap_or_default()),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> StepdResult<()> {
        let conn = self.lock()?;
        let json = serde_json::to_string(settings)
            .map_err(|e| StepdError::Storage(format!("settings encode failed: {e}")))?;
        conn.execute(
            "INSERT INTO app_settings (id, settings_json, updated_at) VALUES (1, ?1, ?2)
             ON CONFLICT(id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at",
            params![json, Utc::now().to_rfc3339()],
        )
        .map_err(map_sql)?;
        Ok(())
    }

    // ---- Sensor Bindings & Calibrations ----

    pub fn save_sensor_binding(
        &self,
        device_id: &str,
        position: BodyPosition,
        device_name: &str,
    ) -> StepdResult<()> {
        let conn = self.lock()?;
        let pos_json =
            serde_json::to_string(&position).map_err(|e| StepdError::Storage(e.to_string()))?;
        conn.execute(
            "INSERT INTO sensor_bindings (device_id, position, device_name, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(device_id) DO UPDATE SET
               position = excluded.position,
               device_name = excluded.device_name,
               updated_at = excluded.updated_at",
            params![device_id, pos_json, device_name, Utc::now().to_rfc3339()],
        )
        .map_err(map_sql)?;
        Ok(())
    }

    pub fn load_sensor_bindings(&self) -> StepdResult<HashMap<String, BodyPosition>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare("SELECT device_id, position FROM sensor_bindings")
            .map_err(map_sql)?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(map_sql)?;
        let mut map = HashMap::new();
        for row in rows {
            let (id, pos_str) = row.map_err(map_sql)?;
            if let Ok(pos) = serde_json::from_str::<BodyPosition>(&pos_str) {
                map.insert(id, pos);
            }
        }
        Ok(map)
    }

    pub fn save_calibration(&self, profile: &CalibrationProfile) -> StepdResult<()> {
        let conn = self.lock()?;
        let pos_str = serde_json::to_string(&profile.position)
            .map_err(|e| StepdError::Storage(e.to_string()))?;
        let json =
            serde_json::to_string(profile).map_err(|e| StepdError::Storage(e.to_string()))?;
        conn.execute(
            "INSERT INTO calibration_profiles (position, device_id, profile_json, calibrated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(position, device_id) DO UPDATE SET
               profile_json = excluded.profile_json,
               calibrated_at = excluded.calibrated_at",
            params![
                pos_str,
                profile.device_id,
                json,
                profile.calibrated_at_rfc3339
            ],
        )
        .map_err(map_sql)?;
        Ok(())
    }

    pub fn load_calibrations(&self) -> StepdResult<Vec<CalibrationProfile>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare("SELECT profile_json FROM calibration_profiles ORDER BY calibrated_at DESC")
            .map_err(map_sql)?;
        let rows = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(map_sql)?;
        let mut out = Vec::new();
        for row in rows {
            let s = row.map_err(map_sql)?;
            if let Ok(p) = serde_json::from_str::<CalibrationProfile>(&s) {
                out.push(p);
            }
        }
        Ok(out)
    }

    // ---- Sessions & Gait Metrics ----

    pub fn save_session(
        &self,
        record: &SessionRecord,
        cycles: &[GaitCycleMetric],
    ) -> StepdResult<()> {
        let mut conn = self.lock()?;
        let tx = conn.transaction().map_err(map_sql)?;
        let summary_json = serde_json::to_string(&record.summary)
            .map_err(|e| StepdError::Storage(e.to_string()))?;

        tx.execute(
            "INSERT INTO sessions (id, profile_id, session_type, started_at, ended_at, duration_seconds, total_steps, summary_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                record.id,
                record.profile_id,
                record.session_type.as_str(),
                record.started_at,
                record.ended_at,
                record.summary.duration_seconds,
                record.summary.total_steps,
                summary_json,
            ],
        )
        .map_err(map_sql)?;

        if record.session_type == SessionType::FreeWalk {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO gait_metrics (session_id, cycle_index, metric_json) VALUES (?1, ?2, ?3)",
                )
                .map_err(map_sql)?;
            for c in cycles {
                let m_json =
                    serde_json::to_string(c).map_err(|e| StepdError::Storage(e.to_string()))?;
                stmt.execute(params![record.id, c.cycle_index, m_json])
                    .map_err(map_sql)?;
            }
        }

        tx.commit().map_err(map_sql)?;
        Ok(())
    }

    pub fn list_sessions(&self, profile_id: &str, limit: usize) -> StepdResult<Vec<SessionRecord>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, profile_id, session_type, started_at, ended_at, summary_json
                 FROM sessions WHERE profile_id = ?1 ORDER BY started_at DESC LIMIT ?2",
            )
            .map_err(map_sql)?;
        let rows = stmt
            .query_map(params![profile_id, limit as i64], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                ))
            })
            .map_err(map_sql)?;

        let mut out = Vec::new();
        for row in rows {
            let (id, pid, st_str, started_at, ended_at, s_json) = row.map_err(map_sql)?;
            let Some(session_type) = SessionType::from_str_id(&st_str) else {
                continue;
            };
            if let Ok(summary) = serde_json::from_str::<SessionSummary>(&s_json) {
                out.push(SessionRecord {
                    id,
                    profile_id: pid,
                    session_type,
                    started_at,
                    ended_at,
                    summary,
                });
            }
        }
        Ok(out)
    }

    pub fn get_session(
        &self,
        session_id: &str,
    ) -> StepdResult<Option<(SessionRecord, Vec<GaitCycleMetric>)>> {
        let conn = self.lock()?;
        let row_opt = conn
            .query_row(
                "SELECT id, profile_id, session_type, started_at, ended_at, summary_json
                 FROM sessions WHERE id = ?1",
                params![session_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                    ))
                },
            )
            .optional()
            .map_err(map_sql)?;

        let Some((id, pid, st_str, started_at, ended_at, s_json)) = row_opt else {
            return Ok(None);
        };
        let session_type = SessionType::from_str_id(&st_str).unwrap_or(SessionType::FreeWalk);
        let summary: SessionSummary =
            serde_json::from_str(&s_json).map_err(|e| StepdError::Storage(e.to_string()))?;

        let mut stmt = conn
            .prepare(
                "SELECT metric_json FROM gait_metrics WHERE session_id = ?1 ORDER BY cycle_index ASC",
            )
            .map_err(map_sql)?;
        let mut cycles = Vec::new();
        let m_rows = stmt
            .query_map(params![session_id], |r| r.get::<_, String>(0))
            .map_err(map_sql)?;
        for m in m_rows {
            let s = m.map_err(map_sql)?;
            if let Ok(c) = serde_json::from_str::<GaitCycleMetric>(&s) {
                cycles.push(c);
            }
        }

        Ok(Some((
            SessionRecord {
                id,
                profile_id: pid,
                session_type,
                started_at,
                ended_at,
                summary,
            },
            cycles,
        )))
    }

    pub fn export_session_csv(&self, session_id: &str) -> StepdResult<String> {
        let Some((rec, cycles)) = self.get_session(session_id)? else {
            return Err(StepdError::NotFound(format!("session {session_id}")));
        };
        if rec.session_type == SessionType::MuscleGame {
            let mut csv = String::from(
                "session_id,game_id,level,rep,success,peak,hold_s,rise_s,lower_s,eased,side,timing_ms\n",
            );
            let game_id = rec
                .summary
                .details
                .get("game_id")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let level = rec
                .summary
                .details
                .get("level")
                .and_then(|v| v.as_u64())
                .unwrap_or(1);
            if let Some(arr) = rec.summary.details.get("per_rep").and_then(|v| v.as_array()) {
                for r in arr {
                    csv.push_str(&format!(
                        "{},{},{},{},{},{},{},{},{},{},{},{}\n",
                        rec.id,
                        game_id,
                        level,
                        r.get("rep").and_then(|v| v.as_u64()).unwrap_or(0),
                        r.get("success").and_then(|v| v.as_bool()).unwrap_or(false),
                        r.get("peak").and_then(|v| v.as_f64()).unwrap_or(0.0),
                        r.get("hold").and_then(|v| v.as_f64()).unwrap_or(0.0),
                        r.get("rise").and_then(|v| v.as_f64()).unwrap_or(0.0),
                        r.get("lower").and_then(|v| v.as_f64()).unwrap_or(0.0),
                        r.get("eased").and_then(|v| v.as_bool()).unwrap_or(false),
                        r.get("side").and_then(|v| v.as_str()).unwrap_or(""),
                        r.get("timing_ms")
                            .and_then(|v| v.as_i64())
                            .map(|v| v.to_string())
                            .unwrap_or_default(),
                    ));
                }
            }
            return Ok(csv);
        }

        let mut csv = String::from(
            "session_id,session_type,cycle_index,recorded_at_ms,side,step_length_m,stride_length_m,step_time_s,stride_time_s,max_clearance_m,speed_mps,cadence_spm,symmetry_percent\n",
        );
        for c in cycles {
            let side = c.side.map(|s| s.short_code()).unwrap_or("");
            let sym = c
                .symmetry_percent
                .map(|v| format!("{v:.2}"))
                .unwrap_or_default();
            csv.push_str(&format!(
                "{},{},{},{:.1},{},{:.4},{:.4},{:.4},{:.4},{:.4},{:.4},{:.2},{}\n",
                rec.id,
                rec.session_type.as_str(),
                c.cycle_index,
                c.recorded_at_ms,
                side,
                c.step_length_m,
                c.stride_length_m,
                c.step_time_s,
                c.stride_time_s,
                c.max_clearance_m,
                c.speed_mps,
                c.cadence_spm,
                sym
            ));
        }
        Ok(csv)
    }

    // ---- Muscle Game Progression & Daily Scoreboard ----

    pub fn record_muscle_game_progress(
        &self,
        profile_id: &str,
        game_id: MuscleGameId,
        level: u8,
        stars: u8,
        points: u32,
    ) -> StepdResult<()> {
        let today = bangkok_today_str();
        let now = Utc::now().to_rfc3339();
        let gid = game_id.id();
        let conn = self.lock()?;

        let existing: Option<(u8, u8, u8, u8, u8, u32)> = conn
            .query_row(
                "SELECT best_stars, level0_stars, level1_stars, level2_stars, suggested_level, plays
                 FROM muscle_game_progress WHERE profile_id = ?1 AND game_id = ?2",
                params![profile_id, gid],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                    ))
                },
            )
            .optional()
            .map_err(map_sql)?;

        let (mut best, mut l0, mut l1, mut l2, mut suggested, mut plays) =
            existing.unwrap_or((0, 0, 0, 0, 0, 0));
        best = best.max(stars);
        match level {
            0 => l0 = l0.max(stars),
            1 => l1 = l1.max(stars),
            _ => l2 = l2.max(stars),
        }
        plays += 1;
        // Auto-suggest next level when >= 2 stars achieved on current level
        if stars >= 2 && level < 2 && suggested == level {
            suggested = level + 1;
        }

        conn.execute(
            "INSERT INTO muscle_game_progress (profile_id, game_id, best_stars, level0_stars, level1_stars, level2_stars, suggested_level, plays, last_played_date, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(profile_id, game_id) DO UPDATE SET
               best_stars = excluded.best_stars,
               level0_stars = excluded.level0_stars,
               level1_stars = excluded.level1_stars,
               level2_stars = excluded.level2_stars,
               suggested_level = excluded.suggested_level,
               plays = excluded.plays,
               last_played_date = excluded.last_played_date,
               updated_at = excluded.updated_at",
            params![profile_id, gid, best, l0, l1, l2, suggested, plays, today, now],
        )
        .map_err(map_sql)?;

        let day_row: Option<(u32, String)> = conn
            .query_row(
                "SELECT points, games_json FROM daily_activity WHERE profile_id = ?1 AND play_date = ?2",
                params![profile_id, today],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(map_sql)?;

        let (prev_pts, mut games_done) = match day_row {
            Some((p, gj)) => (p, serde_json::from_str::<Vec<String>>(&gj).unwrap_or_default()),
            None => (0, Vec::new()),
        };
        if !games_done.iter().any(|x| x == gid) {
            games_done.push(gid.to_string());
        }
        let gj = serde_json::to_string(&games_done).map_err(|e| StepdError::Storage(e.to_string()))?;

        conn.execute(
            "INSERT INTO daily_activity (profile_id, play_date, points, games_json, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(profile_id, play_date) DO UPDATE SET
               points = excluded.points,
               games_json = excluded.games_json,
               updated_at = excluded.updated_at",
            params![profile_id, today, prev_pts + points, gj, now],
        )
        .map_err(map_sql)?;

        Ok(())
    }

    pub fn get_daily_scoreboard(&self, profile_id: &str) -> StepdResult<DailyScoreboard> {
        let today = bangkok_today();
        let today_str = today.format("%Y-%m-%d").to_string();

        let profile = self
            .get_profile(profile_id)?
            .unwrap_or_else(|| PatientProfile {
                id: profile_id.to_string(),
                full_name: "Senior".to_string(),
                height_cm: 165.0,
                shank_length_cm: None,
                daily_step_goal: 500,
                language: Language::Th,
                created_at: Utc::now().to_rfc3339(),
                updated_at: Utc::now().to_rfc3339(),
            });

        let conn = self.lock()?;

        // Load daily activity history
        let mut stmt = conn
            .prepare(
                "SELECT play_date, points, games_json FROM daily_activity
                 WHERE profile_id = ?1 ORDER BY play_date DESC LIMIT 90",
            )
            .map_err(map_sql)?;
        let rows = stmt
            .query_map(params![profile_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, u32>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(map_sql)?;

        let mut by_date: HashMap<String, (u32, Vec<String>)> = HashMap::new();
        let mut total_points = 0u32;
        for r in rows {
            let (d, pts, gj) = r.map_err(map_sql)?;
            let games = serde_json::from_str::<Vec<String>>(&gj).unwrap_or_default();
            total_points += pts;
            by_date.insert(d, (pts, games));
        }

        let today_entry = by_date.get(&today_str);
        let today_points = today_entry.map(|x| x.0).unwrap_or(0);
        let today_games_set: HashSet<String> = today_entry
            .map(|x| x.1.iter().cloned().collect())
            .unwrap_or_default();

        // Consecutive streak
        let mut streak = 0u32;
        let mut cursor = if by_date.contains_key(&today_str) {
            today
        } else {
            today - Duration::days(1)
        };
        for _ in 0..365 {
            let key = cursor.format("%Y-%m-%d").to_string();
            if by_date.contains_key(&key) {
                streak += 1;
                cursor -= Duration::days(1);
            } else {
                break;
            }
        }

        let mut week = Vec::with_capacity(7);
        for offset in (0..7).rev() {
            let d = (today - Duration::days(offset)).format("%Y-%m-%d").to_string();
            let (points, games_completed) = by_date
                .get(&d)
                .map(|(p, g)| (*p, g.len()))
                .unwrap_or((0, 0));
            week.push(DailyScorePoint {
                date: d,
                points,
                games_completed,
            });
        }

        // Load per-game progress
        let mut gstmt = conn
            .prepare(
                "SELECT game_id, best_stars, level0_stars, level1_stars, level2_stars, suggested_level, plays
                 FROM muscle_game_progress WHERE profile_id = ?1",
            )
            .map_err(map_sql)?;
        let grows = gstmt
            .query_map(params![profile_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, u8>(1)?,
                    r.get::<_, u8>(2)?,
                    r.get::<_, u8>(3)?,
                    r.get::<_, u8>(4)?,
                    r.get::<_, u8>(5)?,
                    r.get::<_, u32>(6)?,
                ))
            })
            .map_err(map_sql)?;
        let mut gmap = HashMap::new();
        for gr in grows {
            let (gid, best, l0, l1, l2, sug, plays) = gr.map_err(map_sql)?;
            gmap.insert(gid, (best, [l0, l1, l2], sug, plays));
        }

        let mut total_stars = 0u32;
        let mut games = Vec::with_capacity(9);
        for id in MuscleGameId::ALL {
            let gid = id.id();
            let (best_stars, level_stars, suggested_level, plays) = gmap
                .get(gid)
                .copied()
                .unwrap_or((0, [0, 0, 0], 0, 0));
            total_stars += u32::from(best_stars);
            games.push(MuscleGameProgress {
                game_id: gid.to_string(),
                best_stars,
                level_stars,
                suggested_level,
                plays,
                done_today: today_games_set.contains(gid),
            });
        }

        let today_steps: u32 = conn
            .query_row(
                "SELECT COALESCE(SUM(total_steps), 0) FROM sessions
                 WHERE profile_id = ?1 AND session_type = 'free_walk' AND substr(started_at, 1, 10) = ?2",
                params![profile_id, today_str],
                |r| r.get::<_, u32>(0),
            )
            .unwrap_or(0);

        Ok(DailyScoreboard {
            today_date: today_str,
            today_points,
            total_points,
            today_games_done: today_games_set.len(),
            daily_games_goal: DAILY_GAMES_GOAL,
            total_stars,
            streak_days: streak,
            today_steps,
            daily_step_goal: profile.daily_step_goal,
            week,
            games,
        })
    }
}

pub fn bangkok_today() -> NaiveDate {
    let bkk = FixedOffset::east_opt(7 * 3600).expect("UTC+7 valid");
    Utc::now().with_timezone(&bkk).date_naive()
}

pub fn bangkok_today_str() -> String {
    bangkok_today().format("%Y-%m-%d").to_string()
}

fn map_sql(e: rusqlite::Error) -> StepdError {
    StepdError::Storage(e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn persists_free_walk_and_muscle_game_progress() {
        let store = Storage::open_in_memory().expect("in-memory db");
        let pid = store.list_profiles().unwrap()[0].id.clone();

        let rec = SessionRecord {
            id: "sess-fw".to_string(),
            profile_id: pid.clone(),
            session_type: SessionType::FreeWalk,
            started_at: format!("{}T08:00:00+07:00", bangkok_today_str()),
            ended_at: format!("{}T08:05:00+07:00", bangkok_today_str()),
            summary: SessionSummary {
                duration_seconds: 300.0,
                total_steps: 240,
                cadence_spm: Some(96.0),
                avg_speed_mps: Some(0.92),
                avg_step_length_m: Some(0.55),
                avg_stride_length_m: Some(1.10),
                avg_clearance_m: Some(0.05),
                symmetry_percent: Some(94.0),
                stride_time_cv_pct: Some(3.2),
                goal_progress_percent: 100.0,
                score: None,
                stars: None,
                game_id: None,
                input_source: "device".into(),
                is_clinical: true,
                ai_risk: None,
                coach_recap_th: Some("ดีมาก".to_string()),
                coach_recap_en: Some("Great".to_string()),
                details: json!({}),
            },
        };
        store.save_session(&rec, &[]).unwrap();

        store
            .record_muscle_game_progress(&pid, MuscleGameId::Watering, 0, 3, 960)
            .unwrap();
        let board = store.get_daily_scoreboard(&pid).unwrap();
        assert_eq!(board.today_points, 960);
        assert_eq!(board.today_games_done, 1);
        assert_eq!(board.total_stars, 3);
        assert_eq!(board.today_steps, 240);
        assert_eq!(board.streak_days, 1);
        let w = board.games.iter().find(|g| g.game_id == "watering").unwrap();
        assert_eq!(w.suggested_level, 1); // auto-advanced from 0 -> 1 on 3 stars!
    }
}
