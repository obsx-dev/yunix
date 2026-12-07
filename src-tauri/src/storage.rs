use std::fs;
use std::io::{self, Write};
use std::iter::once;
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{command, State};
use uuid::Uuid;

/// Maximum number of validated backups kept.
const MAX_BACKUPS: usize = 10;
const CURRENT_SCHEMA_VERSION: i64 = 1;

#[cfg(windows)]
mod win {
    extern "system" {
        pub fn ReplaceFileW(
            lp_replaced_file_name: *const u16,
            lp_replacement_file_name: *const u16,
            lp_backup_file_name: *const u16,
            dw_replace_flags: u32,
            lp_exclude: *const u16,
            lp_reserved: *const u16,
        ) -> i32;
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "error", rename_all = "snake_case")]
pub enum RecoveryError {
    AbortedWriteDetected { temp: PathBuf },
    NoRecoverableData { preserved: Vec<PathBuf> },
    UnsupportedVersion { found: i64 },
    InvalidShape { path: PathBuf },
    ChecksumMismatch { path: PathBuf },
    SizeMismatch { path: PathBuf },
    PromotionFailed { source: PathBuf, detail: String },
    Io { detail: String, context: String },
}

impl From<io::Error> for RecoveryError {
    fn from(err: io::Error) -> Self {
        Self::Io {
            detail: err.to_string(),
            context: "generic".into(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RecoverySource {
    Primary,
    Backup { path: String },
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct RecoveryStatus {
    pub source: RecoverySource,
    pub promotion_failed: bool,
    pub promotion_error: Option<String>,
}

#[cfg(test)]
pub(crate) struct TestHooks {
    pub now_ms: Box<dyn Fn() -> u64 + Send + Sync>,
    pub next_uuid: Box<dyn Fn() -> String + Send + Sync>,
    pub replace_file_hook: Option<Box<dyn Fn(&Path, &Path) -> Result<(), io::Error> + Send + Sync>>,
    pub after_replace_hook: Option<Box<dyn Fn(&Path) + Send + Sync>>,
    pub promote_copy_hook: Option<Box<dyn Fn(&Path, &Path) -> Result<(), io::Error> + Send + Sync>>,
    pub promote_after_copy_hook: Option<Box<dyn Fn(&Path) + Send + Sync>>,
}

#[cfg(test)]
impl Default for TestHooks {
    fn default() -> Self {
        Self {
            now_ms: Box::new(system_now_ms),
            next_uuid: Box::new(|| Uuid::new_v4().to_string()),
            replace_file_hook: None,
            after_replace_hook: None,
            promote_copy_hook: None,
            promote_after_copy_hook: None,
        }
    }
}

pub struct LocalStorage {
    base: PathBuf,
    #[cfg(test)]
    hooks: std::sync::Mutex<TestHooks>,
}

fn system_now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn to_utf16(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain(once(0)).collect()
}

/// Plan §4 discovery: `backup-{unix_ms:016}-{uuid-v4}.json` (65 chars).
/// Mirrors `^backup-[0-9]{16}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$`
/// in std-only.
fn is_backup_name(name: &str) -> bool {
    const OK: usize = 65;
    if name.len() != OK || !name.starts_with("backup-") || !name.ends_with(".json") {
        return false;
    }
    let mid = &name[7..60];
    let segs: Vec<&str> = mid.split('-').collect();
    if segs.len() != 6 {
        return false;
    }
    let lens = [16usize, 8, 4, 4, 4, 12];
    for (s, l) in segs.iter().zip(lens.iter()) {
        if s.len() != *l {
            return false;
        }
    }
    segs[0].bytes().all(|c| c.is_ascii_digit())
        && segs[1..]
            .iter()
            .all(|s| s.bytes().all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f')))
}

fn is_64_hex(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn is_json_integer(v: &Value) -> bool {
    v.is_i64() || v.is_u64()
}

fn validate_payload_schema(payload: &Value, path: &Path) -> Result<(), RecoveryError> {
    let Some(obj) = payload.as_object() else {
        return Err(RecoveryError::InvalidShape {
            path: path.to_path_buf(),
        });
    };
    if obj.get("schema_version").and_then(|v| v.as_i64()) != Some(CURRENT_SCHEMA_VERSION) {
        return Err(RecoveryError::InvalidShape {
            path: path.to_path_buf(),
        });
    }
    if !obj.get("trades").is_some_and(|v| v.is_array()) {
        return Err(RecoveryError::InvalidShape {
            path: path.to_path_buf(),
        });
    }
    if !obj.get("settings").is_some_and(|v| v.is_object()) {
        return Err(RecoveryError::InvalidShape {
            path: path.to_path_buf(),
        });
    }
    let Some(metadata) = obj.get("metadata").and_then(|v| v.as_object()) else {
        return Err(RecoveryError::InvalidShape {
            path: path.to_path_buf(),
        });
    };
    let created_ok = metadata.get("created_at").is_some_and(is_json_integer);
    let updated_ok = metadata.get("updated_at").is_some_and(is_json_integer);
    if !created_ok || !updated_ok {
        return Err(RecoveryError::InvalidShape {
            path: path.to_path_buf(),
        });
    }
    Ok(())
}

impl LocalStorage {
    pub fn new(base: PathBuf) -> Self {
        Self {
            base,
            #[cfg(test)]
            hooks: std::sync::Mutex::new(TestHooks::default()),
        }
    }

    fn now_ms(&self) -> u64 {
        #[cfg(test)]
        {
            let hooks = self.hooks.lock().unwrap();
            (hooks.now_ms)()
        }
        #[cfg(not(test))]
        {
            system_now_ms()
        }
    }

    fn next_uuid(&self) -> String {
        #[cfg(test)]
        {
            let hooks = self.hooks.lock().unwrap();
            (hooks.next_uuid)()
        }
        #[cfg(not(test))]
        {
            Uuid::new_v4().to_string()
        }
    }

    fn primary_path(&self) -> PathBuf {
        self.base.join("data.json")
    }

    fn temp_path(&self) -> PathBuf {
        self.base.join("data.tmp")
    }

    fn validate_envelope(&self, path: &Path) -> Result<Value, RecoveryError> {
        let raw = fs::read(path).map_err(|e| RecoveryError::Io {
            detail: e.to_string(),
            context: format!("read {}", path.display()),
        })?;
        let envelope: Value = serde_json::from_slice(&raw).map_err(|_| RecoveryError::InvalidShape {
            path: path.to_path_buf(),
        })?;
        let Some(env_obj) = envelope.as_object() else {
            return Err(RecoveryError::InvalidShape {
                path: path.to_path_buf(),
            });
        };

        let schema_version = env_obj
            .get("schema_version")
            .and_then(|v| v.as_i64())
            .ok_or_else(|| RecoveryError::InvalidShape {
                path: path.to_path_buf(),
            })?;
        let payload_size = env_obj
            .get("payload_size")
            .and_then(|v| v.as_u64())
            .ok_or_else(|| RecoveryError::InvalidShape {
                path: path.to_path_buf(),
            })?;
        let checksum = env_obj
            .get("checksum")
            .and_then(|v| v.as_str())
            .filter(|s| is_64_hex(s))
            .ok_or_else(|| RecoveryError::InvalidShape {
                path: path.to_path_buf(),
            })?;
        let payload = env_obj.get("payload").ok_or_else(|| RecoveryError::InvalidShape {
            path: path.to_path_buf(),
        })?;

        if schema_version > CURRENT_SCHEMA_VERSION {
            return Err(RecoveryError::UnsupportedVersion {
                found: schema_version,
            });
        }
        if schema_version != CURRENT_SCHEMA_VERSION {
            return Err(RecoveryError::InvalidShape {
                path: path.to_path_buf(),
            });
        }

        let payload_bytes = serde_json::to_vec(payload).map_err(|e| RecoveryError::Io {
            detail: e.to_string(),
            context: "serialize payload".into(),
        })?;
        if payload_bytes.len() as u64 != payload_size {
            return Err(RecoveryError::SizeMismatch {
                path: path.to_path_buf(),
            });
        }

        let actual_checksum = format!("{:x}", Sha256::digest(&payload_bytes));
        if checksum != actual_checksum {
            return Err(RecoveryError::ChecksumMismatch {
                path: path.to_path_buf(),
            });
        }

        validate_payload_schema(payload, path)?;
        Ok(payload.clone())
    }

    fn list_backups(&self) -> Vec<PathBuf> {
        let mut backups = Vec::new();
        if let Ok(entries) = fs::read_dir(&self.base) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if is_backup_name(&name) {
                    backups.push(entry.path());
                }
            }
        }
        backups.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
        backups
    }

    fn inspect_candidate(&self, path: &Path) -> String {
        if !path.exists() {
            return format!("{}=missing", path.display());
        }
        match self.validate_envelope(path) {
            Ok(_) => format!("{}=valid", path.display()),
            Err(e) => format!("{}=invalid({:?})", path.display(), e),
        }
    }

    fn inspect_candidates(&self) -> String {
        let mut states = Vec::new();
        states.push(self.inspect_candidate(&self.primary_path()));
        states.push(self.inspect_candidate(&self.temp_path()));
        for backup in self.list_backups() {
            states.push(self.inspect_candidate(&backup));
        }
        format!("observed=[{}]", states.join("; "))
    }

    fn copy_backup_to_primary(&self, backup: &Path, primary: &Path) -> Result<(), io::Error> {
        #[cfg(test)]
        {
            let hooks = self.hooks.lock().unwrap();
            if let Some(ref hook) = hooks.promote_copy_hook {
                return hook(backup, primary);
            }
        }
        // §8.1 step 1: open source backup read-only so it is never modified.
        let mut src = fs::File::open(backup)?;
        let mut dst = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(primary)?;
        io::copy(&mut src, &mut dst)?;
        dst.sync_all()?;
        Ok(())
    }

    fn promote_backup(&self, backup: &Path) -> Result<(Value, RecoveryStatus), RecoveryError> {
        let payload = self.validate_envelope(backup)?;
        let primary = self.primary_path();
        let backup_str = backup.to_string_lossy().into_owned();

        if let Err(e) = self.copy_backup_to_primary(backup, &primary) {
            return Ok((
                payload,
                RecoveryStatus {
                    source: RecoverySource::Backup { path: backup_str },
                    promotion_failed: true,
                    promotion_error: Some(e.to_string()),
                },
            ));
        }

        #[cfg(test)]
        {
            let hooks = self.hooks.lock().unwrap();
            if let Some(ref hook) = hooks.promote_after_copy_hook {
                hook(&primary);
            }
        }

        match self.validate_envelope(&primary) {
            Ok(_) => Ok((
                payload,
                RecoveryStatus {
                    source: RecoverySource::Backup { path: backup_str },
                    promotion_failed: false,
                    promotion_error: None,
                },
            )),
            Err(e) => Ok((
                payload,
                RecoveryStatus {
                    source: RecoverySource::Backup { path: backup_str },
                    promotion_failed: true,
                    promotion_error: Some(format!("validation failed: {:?}", e)),
                },
            )),
        }
    }

    fn write_temp_and_verify(&self, payload: &Value) -> Result<(), RecoveryError> {
        let payload_bytes = serde_json::to_vec(payload).map_err(|e| RecoveryError::Io {
            detail: e.to_string(),
            context: "serialize payload".into(),
        })?;
        let envelope = json!({
            "schema_version": CURRENT_SCHEMA_VERSION,
            "payload_size": payload_bytes.len(),
            "checksum": format!("{:x}", Sha256::digest(&payload_bytes)),
            "payload": payload
        });
        let envelope_bytes = serde_json::to_vec(&envelope).map_err(|e| RecoveryError::Io {
            detail: e.to_string(),
            context: "serialize envelope".into(),
        })?;

        let temp = self.temp_path();
        {
            let mut f = fs::File::create(&temp).map_err(|e| RecoveryError::Io {
                detail: e.to_string(),
                context: "create temp".into(),
            })?;
            f.write_all(&envelope_bytes).map_err(|e| RecoveryError::Io {
                detail: e.to_string(),
                context: "write temp".into(),
            })?;
            f.sync_all().map_err(|e| RecoveryError::Io {
                detail: e.to_string(),
                context: "sync temp".into(),
            })?;
        }
        self.validate_envelope(&temp)?;
        Ok(())
    }

    fn replace_primary_with_temp(&self, primary: &Path, temp: &Path) -> Result<(), io::Error> {
        #[cfg(test)]
        {
            let hooks = self.hooks.lock().unwrap();
            if let Some(ref hook) = hooks.replace_file_hook {
                return hook(primary, temp);
            }
        }
        #[cfg(windows)]
        unsafe {
            let res = win::ReplaceFileW(
                to_utf16(primary).as_ptr(),
                to_utf16(temp).as_ptr(),
                std::ptr::null(),
                0,
                std::ptr::null(),
                std::ptr::null(),
            );
            if res == 0 {
                return Err(io::Error::last_os_error());
            }
        }
        #[cfg(not(windows))]
        {
            fs::rename(temp, primary)?;
        }
        Ok(())
    }

    fn write_first_primary(&self, payload: &Value) -> Result<(), RecoveryError> {
        let primary = self.primary_path();
        let temp = self.temp_path();
        self.write_temp_and_verify(payload)?;
        if let Err(e) = fs::rename(&temp, &primary) {
            let inspection = self.inspect_candidates();
            return Err(RecoveryError::Io {
                detail: e.to_string(),
                context: format!("first-write rename failed; {}", inspection),
            });
        }
        self.validate_envelope(&primary)?;
        Ok(())
    }

    pub fn load_data(&self) -> Result<(Value, RecoveryStatus), RecoveryError> {
        let primary = self.primary_path();
        let temp = self.temp_path();
        let backups = self.list_backups();

        // 1. Nothing exists -> first-write empty envelope document
        if !primary.exists() && backups.is_empty() && !temp.exists() {
            let ts = self.now_ms();
            let empty = json!({
                "schema_version": CURRENT_SCHEMA_VERSION,
                "trades": [],
                "settings": {},
                "metadata": { "created_at": ts, "updated_at": ts }
            });
            self.write_first_primary(&empty)?;
            return Ok((
                empty,
                RecoveryStatus {
                    source: RecoverySource::Primary,
                    promotion_failed: false,
                    promotion_error: None,
                },
            ));
        }

        // 2. Primary exists and passes
        if primary.exists() {
            match self.validate_envelope(&primary) {
                Ok(payload) => {
                    return Ok((
                        payload,
                        RecoveryStatus {
                            source: RecoverySource::Primary,
                            promotion_failed: false,
                            promotion_error: None,
                        },
                    ))
                }
                Err(RecoveryError::UnsupportedVersion { found }) => {
                    return Err(RecoveryError::UnsupportedVersion { found })
                }
                Err(_) => {}
            }
        }

        // 3. Try backups newest-first
        for backup in &backups {
            match self.promote_backup(backup) {
                Ok(res) => return Ok(res),
                Err(RecoveryError::UnsupportedVersion { found }) => {
                    return Err(RecoveryError::UnsupportedVersion { found })
                }
                Err(_) => {}
            }
        }

        // 5. Temp exists and passes -> AbortedWriteDetected (never auto-promoted)
        if temp.exists() {
            match self.validate_envelope(&temp) {
                Ok(_) => return Err(RecoveryError::AbortedWriteDetected { temp }),
                Err(RecoveryError::UnsupportedVersion { found }) => {
                    return Err(RecoveryError::UnsupportedVersion { found })
                }
                Err(_) => {}
            }
        }

        // 6. No recoverable data -> list and preserve all candidates
        let mut preserved = Vec::new();
        if primary.exists() {
            preserved.push(primary);
        }
        if temp.exists() {
            preserved.push(temp);
        }
        preserved.extend(backups);
        Err(RecoveryError::NoRecoverableData { preserved })
    }

    pub fn save_data(&self, mut payload: Value) -> Result<(), RecoveryError> {
        let primary = self.primary_path();
        validate_payload_schema(&payload, &primary)?;

        // Check existing primary / recover from valid backup before writing
        if primary.exists() {
            match self.validate_envelope(&primary) {
                Ok(_) => {}
                Err(RecoveryError::UnsupportedVersion { found }) => {
                    return Err(RecoveryError::UnsupportedVersion { found });
                }
                Err(primary_err) => {
                    let backups = self.list_backups();
                    let mut promoted = false;
                    for b in &backups {
                        match self.validate_envelope(b) {
                            Ok(_) => {
                                let (_, status) = self.promote_backup(b)?;
                                if status.promotion_failed {
                                    return Err(RecoveryError::PromotionFailed {
                                        source: b.to_path_buf(),
                                        detail: status.promotion_error.unwrap_or_default(),
                                    });
                                }
                                promoted = true;
                                break;
                            }
                            Err(RecoveryError::UnsupportedVersion { found }) => {
                                return Err(RecoveryError::UnsupportedVersion { found });
                            }
                            Err(_) => {}
                        }
                    }
                    if !promoted {
                        return Err(primary_err);
                    }
                }
            }
        } else {
            let backups = self.list_backups();
            if !backups.is_empty() {
                for b in &backups {
                    match self.validate_envelope(b) {
                        Ok(_) => {
                            let (_, status) = self.promote_backup(b)?;
                            if status.promotion_failed {
                                return Err(RecoveryError::PromotionFailed {
                                    source: b.to_path_buf(),
                                    detail: status.promotion_error.unwrap_or_default(),
                                });
                            }
                            break;
                        }
                        Err(RecoveryError::UnsupportedVersion { found }) => {
                            return Err(RecoveryError::UnsupportedVersion { found });
                        }
                        Err(_) => {}
                    }
                }
            }
        }

        payload["metadata"]["updated_at"] = json!(self.now_ms());
        self.write_temp_and_verify(&payload)?;
        let temp = self.temp_path();

        if primary.exists() {
            let ts = self.now_ms();
            let backup_path = loop {
                let candidate = self
                    .base
                    .join(format!("backup-{:016}-{}.json", ts, self.next_uuid()));
                if !candidate.exists() {
                    break candidate;
                }
            };
            fs::copy(&primary, &backup_path).map_err(|e| RecoveryError::Io {
                detail: e.to_string(),
                context: "copy primary -> backup".into(),
            })?;
            // Windows: FlushFileBuffers (sync_all) is denied on a read-only handle,
            // so open the freshly-created backup for writing to flush it.
            let f = fs::OpenOptions::new()
                .write(true)
                .open(&backup_path)
                .map_err(|e| RecoveryError::Io {
                    detail: e.to_string(),
                    context: "open backup for sync".into(),
                })?;
            f.sync_all().map_err(|e| RecoveryError::Io {
                detail: e.to_string(),
                context: "sync backup".into(),
            })?;
            self.validate_envelope(&backup_path)?;

            if let Err(os_err) = self.replace_primary_with_temp(&primary, &temp) {
                let inspection = self.inspect_candidates();
                return Err(RecoveryError::Io {
                    detail: os_err.to_string(),
                    context: format!("ReplaceFileW failed; {}", inspection),
                });
            }
        } else if let Err(e) = fs::rename(&temp, &primary) {
            let inspection = self.inspect_candidates();
            return Err(RecoveryError::Io {
                detail: e.to_string(),
                context: format!("rename temp -> primary failed; {}", inspection),
            });
        }

        #[cfg(test)]
        {
            let hooks = self.hooks.lock().unwrap();
            if let Some(ref hook) = hooks.after_replace_hook {
                hook(&primary);
            }
        }

        // Step 5: Verify resulting primary BEFORE any pruning
        self.validate_envelope(&primary)?;

        // Step 6: Prune (only validated backups beyond MAX_BACKUPS)
        let backups = self.list_backups();
        let mut validated_count = 0;
        let mut to_remove = Vec::new();
        for b in backups {
            if self.validate_envelope(&b).is_ok() {
                validated_count += 1;
                if validated_count > MAX_BACKUPS {
                    to_remove.push(b);
                }
            }
        }
        for b in to_remove {
            let _ = fs::remove_file(b);
        }

        Ok(())
    }
}

#[command]
pub async fn load_data(state: State<'_, LocalStorage>) -> Result<(Value, RecoveryStatus), RecoveryError> {
    state.load_data()
}

#[command]
pub async fn save_data(state: State<'_, LocalStorage>, data: Value) -> Result<(), RecoveryError> {
    state.save_data(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Arc;

    struct ScratchDir(PathBuf);

    impl ScratchDir {
        fn new() -> Self {
            static COUNTER: AtomicU64 = AtomicU64::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let d = env::temp_dir().join(format!("yunix-storage-test-{}-{}", std::process::id(), n));
            let _ = fs::remove_dir_all(&d);
            fs::create_dir_all(&d).unwrap();
            Self(d)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for ScratchDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn make_doc(trades: Value, created_at: u64, updated_at: u64) -> Value {
        json!({
            "schema_version": 1,
            "trades": trades,
            "settings": { "theme": "dark" },
            "metadata": { "created_at": created_at, "updated_at": updated_at }
        })
    }

    fn write_valid_envelope_to(path: &Path, payload: &Value) {
        let payload_bytes = serde_json::to_vec(payload).unwrap();
        let envelope = json!({
            "schema_version": 1,
            "payload_size": payload_bytes.len(),
            "checksum": format!("{:x}", Sha256::digest(&payload_bytes)),
            "payload": payload
        });
        fs::write(path, serde_json::to_vec(&envelope).unwrap()).unwrap();
    }

    #[test]
    fn test_backup_name_format_validation() {
        let name = format!(
            "backup-{:016}-{}.json",
            1_795_899_972_512u64,
            Uuid::new_v4()
        );
        assert!(is_backup_name(&name), "valid name must match: {}", name);
        assert!(!is_backup_name("backup-123.json"));
        assert!(!is_backup_name(&format!(
            "backup-{:016}-{}.json",
            1u64,
            "3f2a9e1c-3f2a-4f2a-8f2a-c1".replace('-', "X")
        )));
        assert!(!is_backup_name(
            "backup-179589997251234567-3f2a9e1c-3f2a-4f2a-8f2a-c1abc1.json"
        ));
    }

    #[test]
    fn test_01_empty_dir_creates_primary_and_subsequent_save_works() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());

        let (doc, status) = ls.load_data().unwrap();
        assert_eq!(doc["schema_version"], json!(1));
        assert_eq!(doc["trades"], json!([]));
        assert_eq!(doc["settings"], json!({}));
        assert!(is_json_integer(&doc["metadata"]["created_at"]));
        assert!(is_json_integer(&doc["metadata"]["updated_at"]));
        assert_eq!(status.source, RecoverySource::Primary);
        assert!(!status.promotion_failed);
        assert_eq!(status.promotion_error, None);

        // First-write must actually create data.json on disk and validate cleanly
        assert!(ls.primary_path().exists());
        assert!(!ls.temp_path().exists());
        assert!(ls.validate_envelope(&ls.primary_path()).is_ok());

        // Subsequent save_data works and backs up the initialized primary
        let updated = make_doc(json!([{ "id": "t1" }]), 100, 100);
        ls.save_data(updated).unwrap();
        let (reloaded, status2) = ls.load_data().unwrap();
        assert_eq!(reloaded["trades"], json!([{ "id": "t1" }]));
        assert_eq!(status2.source, RecoverySource::Primary);
        assert_eq!(ls.list_backups().len(), 1);
    }

    #[test]
    fn test_02_fresh_doc_roundtrip_and_envelope_consistency() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.now_ms = Box::new(|| 1_795_900_000_123);
        }

        let input = json!({
            "schema_version": 1,
            "trades": [{ "symbol": "EURUSD", "pnl": 42 }],
            "settings": { "risk": 1, "alerts": true },
            "metadata": { "created_at": 1_795_000_000_000u64, "updated_at": 1_795_000_000_000u64 }
        });
        ls.save_data(input.clone()).unwrap();

        let (loaded, status) = ls.load_data().unwrap();
        assert_eq!(status.source, RecoverySource::Primary);
        assert_eq!(loaded["schema_version"], input["schema_version"]);
        assert_eq!(loaded["trades"], input["trades"]);
        assert_eq!(loaded["settings"], input["settings"]);
        assert_eq!(loaded["metadata"]["created_at"], input["metadata"]["created_at"]);
        assert_eq!(loaded["metadata"]["updated_at"], json!(1_795_900_000_123u64));

        let env_raw: Value =
            serde_json::from_slice(&fs::read(ls.primary_path()).unwrap()).unwrap();
        let payload_bytes = serde_json::to_vec(&env_raw["payload"]).unwrap();
        assert_eq!(env_raw["schema_version"], json!(1));
        assert_eq!(env_raw["payload_size"], json!(payload_bytes.len()));
        assert_eq!(
            env_raw["checksum"],
            json!(format!("{:x}", Sha256::digest(&payload_bytes)))
        );
    }

    #[test]
    fn test_03_overwrite_creates_single_byte_identical_backup() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());

        let doc1 = make_doc(json!([1]), 10, 10);
        ls.save_data(doc1).unwrap();
        let old_primary_bytes = fs::read(ls.primary_path()).unwrap();

        let doc2 = make_doc(json!([2]), 10, 20);
        ls.save_data(doc2.clone()).unwrap();

        assert!(ls.validate_envelope(&ls.primary_path()).is_ok());
        let (loaded, _) = ls.load_data().unwrap();
        assert_eq!(loaded["trades"], doc2["trades"]);

        let backups = ls.list_backups();
        assert_eq!(backups.len(), 1);
        let backup_name = backups[0].file_name().unwrap().to_string_lossy();
        assert!(is_backup_name(&backup_name));
        assert!(ls.validate_envelope(&backups[0]).is_ok());
        assert_eq!(fs::read(&backups[0]).unwrap(), old_primary_bytes);
    }

    #[test]
    fn test_04_twelve_saves_prune_to_ten_newest() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let tick = Arc::new(AtomicU64::new(1_795_900_000_000));
        {
            let tick_c = Arc::clone(&tick);
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.now_ms = Box::new(move || tick_c.fetch_add(10, Ordering::SeqCst));
        }

        for i in 0..13 {
            ls.save_data(make_doc(json!([i]), 1, 1)).unwrap();
        }

        let backups = ls.list_backups();
        assert_eq!(backups.len(), 10);
        let mut trades_seen = Vec::new();
        for b in &backups {
            let p = ls.validate_envelope(b).unwrap();
            trades_seen.push(p["trades"][0].as_i64().unwrap());
        }
        // Save 12 produced backup of save 11 down to save 2 (saves 0 and 1 pruned).
        assert_eq!(trades_seen, vec![11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    }

    #[test]
    fn test_05_truncated_primary_promotes_newest_valid_backup() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let tick = Arc::new(AtomicU64::new(1_795_900_000_000));
        {
            let tick_c = Arc::clone(&tick);
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.now_ms = Box::new(move || tick_c.fetch_add(10, Ordering::SeqCst));
        }

        ls.save_data(make_doc(json!(["oldest"]), 1, 1)).unwrap();
        ls.save_data(make_doc(json!(["newest_backup"]), 1, 2)).unwrap();
        ls.save_data(make_doc(json!(["live_before_truncation"]), 1, 3)).unwrap();

        let newest_backup = ls.list_backups()[0].clone();
        let newest_backup_bytes = fs::read(&newest_backup).unwrap();

        // Truncate primary mid-file
        let primary = ls.primary_path();
        let mut bytes = fs::read(&primary).unwrap();
        bytes.truncate(bytes.len() / 2);
        fs::write(&primary, &bytes).unwrap();

        assert!(matches!(
            ls.validate_envelope(&primary),
            Err(RecoveryError::InvalidShape { .. })
        ));

        let (loaded, status) = ls.load_data().unwrap();
        assert_eq!(loaded["trades"], json!(["newest_backup"]));
        assert!(!status.promotion_failed);
        assert_eq!(
            status.source,
            RecoverySource::Backup {
                path: newest_backup.to_string_lossy().into_owned()
            }
        );
        assert!(ls.validate_envelope(&primary).is_ok());
        assert_eq!(fs::read(&newest_backup).unwrap(), newest_backup_bytes);
    }

    #[test]
    fn test_06_tampered_payload_checksum_mismatch_promotes_backup() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());

        let doc1 = make_doc(json!(["backup_v1"]), 10, 10);
        ls.save_data(doc1.clone()).unwrap();
        let doc2 = make_doc(json!(["1111"]), 10, 20);
        ls.save_data(doc2).unwrap();

        let backup = ls.list_backups()[0].clone();
        let backup_bytes = fs::read(&backup).unwrap();

        // Tamper a payload byte without changing UTF-8 byte length or breaking JSON
        let primary = ls.primary_path();
        let mut env: Value = serde_json::from_slice(&fs::read(&primary).unwrap()).unwrap();
        env["payload"]["trades"] = json!(["9999"]);
        fs::write(&primary, serde_json::to_vec(&env).unwrap()).unwrap();

        assert!(matches!(
            ls.validate_envelope(&primary),
            Err(RecoveryError::ChecksumMismatch { .. })
        ));

        let (loaded, status) = ls.load_data().unwrap();
        assert_eq!(loaded["trades"], doc1["trades"]);
        assert!(!status.promotion_failed);
        assert_eq!(
            status.source,
            RecoverySource::Backup {
                path: backup.to_string_lossy().into_owned()
            }
        );
        assert_eq!(fs::read(&backup).unwrap(), backup_bytes);
    }

    #[test]
    fn test_07_wrong_payload_size_rejected_with_size_mismatch() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        ls.save_data(make_doc(json!([1]), 1, 1)).unwrap();

        let primary = ls.primary_path();
        let mut env: Value = serde_json::from_slice(&fs::read(&primary).unwrap()).unwrap();
        let orig_size = env["payload_size"].as_u64().unwrap();
        env["payload_size"] = json!(orig_size + 5);
        let tampered_bytes = serde_json::to_vec(&env).unwrap();
        fs::write(&primary, &tampered_bytes).unwrap();

        assert!(matches!(
            ls.validate_envelope(&primary),
            Err(RecoveryError::SizeMismatch { .. })
        ));

        // No backup -> NoRecoverableData and file preserved byte-identical
        let res = ls.load_data();
        assert!(matches!(res, Err(RecoveryError::NoRecoverableData { .. })));
        assert_eq!(fs::read(&primary).unwrap(), tampered_bytes);

        // With valid backup -> cascade promotes backup
        let backup = ls.base.join(format!("backup-{:016}-{}.json", 1_795_900_000_000u64, Uuid::new_v4()));
        write_valid_envelope_to(&backup, &make_doc(json!(["recovered"]), 1, 1));
        let (loaded, status) = ls.load_data().unwrap();
        assert_eq!(loaded["trades"], json!(["recovered"]));
        assert!(matches!(status.source, RecoverySource::Backup { .. }));
    }

    #[test]
    fn test_08_corrupt_primary_only_returns_no_recoverable_data_and_preserves() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let corrupt = b"{not valid json!!!";
        fs::write(ls.primary_path(), corrupt).unwrap();

        let res = ls.load_data();
        match res {
            Err(RecoveryError::NoRecoverableData { preserved }) => {
                assert_eq!(preserved, vec![ls.primary_path()]);
            }
            other => panic!("expected NoRecoverableData, got {:?}", other),
        }
        assert_eq!(fs::read(ls.primary_path()).unwrap(), corrupt);
    }

    #[test]
    fn test_09_corrupt_primary_and_valid_temp_returns_aborted_write_detected() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let corrupt_primary = b"corrupt-primary";
        fs::write(ls.primary_path(), corrupt_primary).unwrap();

        let temp_doc = make_doc(json!(["uncommitted"]), 5, 5);
        write_valid_envelope_to(&ls.temp_path(), &temp_doc);
        let temp_bytes = fs::read(ls.temp_path()).unwrap();

        let res = ls.load_data();
        match res {
            Err(RecoveryError::AbortedWriteDetected { temp }) => {
                assert_eq!(temp, ls.temp_path());
            }
            other => panic!("expected AbortedWriteDetected, got {:?}", other),
        }
        assert_eq!(fs::read(ls.temp_path()).unwrap(), temp_bytes);
        assert_eq!(fs::read(ls.primary_path()).unwrap(), corrupt_primary);
    }

    #[test]
    fn test_10_corrupt_primary_corrupt_backups_valid_temp_returns_aborted_write() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let corrupt_primary = b"bad-primary";
        fs::write(ls.primary_path(), corrupt_primary).unwrap();

        let b1 = ls.base.join(format!("backup-{:016}-{}.json", 100u64, Uuid::new_v4()));
        let b2 = ls.base.join(format!("backup-{:016}-{}.json", 200u64, Uuid::new_v4()));
        fs::write(&b1, b"bad-b1").unwrap();
        fs::write(&b2, b"bad-b2").unwrap();

        write_valid_envelope_to(&ls.temp_path(), &make_doc(json!(["temp"]), 1, 1));
        let temp_bytes = fs::read(ls.temp_path()).unwrap();

        let res = ls.load_data();
        assert!(matches!(res, Err(RecoveryError::AbortedWriteDetected { .. })));
        assert_eq!(fs::read(ls.primary_path()).unwrap(), corrupt_primary);
        assert_eq!(fs::read(&b1).unwrap(), b"bad-b1");
        assert_eq!(fs::read(&b2).unwrap(), b"bad-b2");
        assert_eq!(fs::read(ls.temp_path()).unwrap(), temp_bytes);
    }

    #[test]
    fn test_11_corrupt_primary_corrupt_temp_valid_backup_promotes_backup() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        fs::write(ls.primary_path(), b"corrupt-primary").unwrap();
        let corrupt_temp = b"corrupt-temp";
        fs::write(ls.temp_path(), corrupt_temp).unwrap();

        let backup = ls.base.join(format!("backup-{:016}-{}.json", 500u64, Uuid::new_v4()));
        let doc = make_doc(json!(["good_backup"]), 1, 1);
        write_valid_envelope_to(&backup, &doc);
        let backup_bytes = fs::read(&backup).unwrap();

        let (loaded, status) = ls.load_data().unwrap();
        assert_eq!(loaded["trades"], doc["trades"]);
        assert!(!status.promotion_failed);
        assert_eq!(
            status.source,
            RecoverySource::Backup {
                path: backup.to_string_lossy().into_owned()
            }
        );
        assert!(ls.validate_envelope(&ls.primary_path()).is_ok());
        assert_eq!(fs::read(&backup).unwrap(), backup_bytes);
        assert_eq!(fs::read(ls.temp_path()).unwrap(), corrupt_temp);
    }

    #[test]
    fn test_12_all_corrupt_returns_no_recoverable_data_listing_all() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        fs::write(ls.primary_path(), b"p-bad").unwrap();
        fs::write(ls.temp_path(), b"t-bad").unwrap();
        let b1 = ls.base.join(format!("backup-{:016}-{}.json", 100u64, Uuid::new_v4()));
        let b2 = ls.base.join(format!("backup-{:016}-{}.json", 200u64, Uuid::new_v4()));
        fs::write(&b1, b"b1-bad").unwrap();
        fs::write(&b2, b"b2-bad").unwrap();

        match ls.load_data() {
            Err(RecoveryError::NoRecoverableData { preserved }) => {
                assert_eq!(preserved.len(), 4);
                assert!(preserved.contains(&ls.primary_path()));
                assert!(preserved.contains(&ls.temp_path()));
                assert!(preserved.contains(&b1));
                assert!(preserved.contains(&b2));
            }
            other => panic!("expected NoRecoverableData, got {:?}", other),
        }
        assert_eq!(fs::read(ls.primary_path()).unwrap(), b"p-bad");
        assert_eq!(fs::read(ls.temp_path()).unwrap(), b"t-bad");
        assert_eq!(fs::read(&b1).unwrap(), b"b1-bad");
        assert_eq!(fs::read(&b2).unwrap(), b"b2-bad");
    }

    #[test]
    fn test_13_v2_primary_with_v1_backups_short_circuits_unsupported_version() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());

        let backup = ls.base.join(format!("backup-{:016}-{}.json", 500u64, Uuid::new_v4()));
        write_valid_envelope_to(&backup, &make_doc(json!(["v1"]), 1, 1));
        let backup_bytes = fs::read(&backup).unwrap();

        let v2_primary_bytes = serde_json::to_vec(&json!({
            "schema_version": 2,
            "payload_size": 2,
            "checksum": "0000000000000000000000000000000000000000000000000000000000000000",
            "payload": {}
        }))
        .unwrap();
        fs::write(ls.primary_path(), &v2_primary_bytes).unwrap();

        let res = ls.load_data();
        assert!(matches!(res, Err(RecoveryError::UnsupportedVersion { found: 2 })));
        assert_eq!(fs::read(ls.primary_path()).unwrap(), v2_primary_bytes);
        assert_eq!(fs::read(&backup).unwrap(), backup_bytes);

        // save_data must also never overwrite v2 primary with a v1 backup or save
        let save_res = ls.save_data(make_doc(json!(["overwrite_attempt"]), 1, 2));
        assert!(matches!(
            save_res,
            Err(RecoveryError::UnsupportedVersion { found: 2 })
        ));
        assert_eq!(fs::read(ls.primary_path()).unwrap(), v2_primary_bytes);
        assert_eq!(fs::read(&backup).unwrap(), backup_bytes);
    }

    #[test]
    fn test_14_replace_file_failure_primary_intact_temp_present() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let doc1 = make_doc(json!(["v1"]), 1, 1);
        ls.save_data(doc1.clone()).unwrap();
        let old_primary_bytes = fs::read(ls.primary_path()).unwrap();

        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.replace_file_hook = Some(Box::new(|_primary, _temp| {
                Err(io::Error::new(
                    io::ErrorKind::PermissionDenied,
                    "injected sharing violation",
                ))
            }));
        }

        let doc2 = make_doc(json!(["v2"]), 1, 2);
        let err = ls.save_data(doc2.clone()).unwrap_err();
        match err {
            RecoveryError::Io { detail, context } => {
                assert!(detail.contains("injected sharing violation"));
                assert!(context.contains("data.json=valid"));
                assert!(context.contains("data.tmp=valid"));
                assert!(context.contains("backup-"));
            }
            other => panic!("expected Io error, got {:?}", other),
        }

        // Old primary, temp, and newly created backup all preserved
        assert_eq!(fs::read(ls.primary_path()).unwrap(), old_primary_bytes);
        assert!(ls.temp_path().exists());
        assert_eq!(ls.validate_envelope(&ls.temp_path()).unwrap()["trades"], doc2["trades"]);
        let backups = ls.list_backups();
        assert_eq!(backups.len(), 1);
        assert_eq!(fs::read(&backups[0]).unwrap(), old_primary_bytes);

        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.replace_file_hook = None;
        }
        let (loaded, status) = ls.load_data().unwrap();
        assert_eq!(loaded["trades"], doc1["trades"]);
        assert_eq!(status.source, RecoverySource::Primary);
    }

    #[test]
    fn test_15_replace_file_failure_uncertain_temp_gone() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let doc1 = make_doc(json!(["v1"]), 1, 1);
        ls.save_data(doc1.clone()).unwrap();
        let old_primary_bytes = fs::read(ls.primary_path()).unwrap();

        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.replace_file_hook = Some(Box::new(|_primary, temp| {
                // Simulate MS-documented uncertain failure where temp disappeared
                let _ = fs::remove_file(temp);
                Err(io::Error::new(
                    io::ErrorKind::Other,
                    "injected uncertain ReplaceFileW failure",
                ))
            }));
        }

        let err = ls.save_data(make_doc(json!(["v2"]), 1, 2)).unwrap_err();
        match err {
            RecoveryError::Io { detail, context } => {
                assert!(detail.contains("injected uncertain ReplaceFileW failure"));
                assert!(context.contains("data.json=valid"));
                assert!(context.contains("data.tmp=missing"));
            }
            other => panic!("expected Io error, got {:?}", other),
        }

        assert!(!ls.temp_path().exists());
        assert_eq!(fs::read(ls.primary_path()).unwrap(), old_primary_bytes);
        assert_eq!(ls.list_backups().len(), 1);

        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.replace_file_hook = None;
        }
        let (loaded, status) = ls.load_data().unwrap();
        assert_eq!(loaded["trades"], doc1["trades"]);
        assert_eq!(status.source, RecoverySource::Primary);
    }

    #[test]
    fn test_16_replace_succeeds_but_step5_verify_fails_skips_pruning() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let tick = Arc::new(AtomicU64::new(1_795_900_000_000));
        {
            let tick_c = Arc::clone(&tick);
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.now_ms = Box::new(move || tick_c.fetch_add(10, Ordering::SeqCst));
        }

        // 11 saves -> 10 backups exist; save #10 is the latest primary ("v10")
        for i in 0..=10 {
            ls.save_data(make_doc(json!([i]), 1, 1)).unwrap();
        }
        assert_eq!(ls.list_backups().len(), 10);
        let prev_primary_bytes = fs::read(ls.primary_path()).unwrap();

        // Corrupt primary right after ReplaceFileW succeeds, before step-5 validation
        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.after_replace_hook = Some(Box::new(|primary| {
                fs::write(primary, b"corrupt-in-place-after-replace").unwrap();
            }));
        }

        let err = ls.save_data(make_doc(json!([999]), 1, 2)).unwrap_err();
        assert!(matches!(err, RecoveryError::InvalidShape { .. }));

        // Step 6 pruning MUST NOT run when step 5 fails -> 11 backups exist!
        let backups = ls.list_backups();
        assert_eq!(backups.len(), 11);
        assert_eq!(fs::read(&backups[0]).unwrap(), prev_primary_bytes);

        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.after_replace_hook = None;
        }

        // Next load_data promotes the intact backup containing [10]
        let (loaded, status) = ls.load_data().unwrap();
        assert_eq!(loaded["trades"], json!([10]));
        assert!(!status.promotion_failed);
        assert!(matches!(status.source, RecoverySource::Backup { .. }));
    }

    #[test]
    fn test_17_backup_collision_redraws_uuid_on_same_ms() {
        let dir = ScratchDir::new();
        let fixed_ts = 1_795_900_000_000u64;
        let uuid_1 = "11111111-1111-4111-8111-111111111111".to_string();
        let uuid_2 = "22222222-2222-4222-8222-222222222222".to_string();

        // Instance 1 creates initial primary and saves once with uuid_1
        let ls1 = LocalStorage::new(dir.path().to_path_buf());
        {
            let u1 = uuid_1.clone();
            let mut hooks = ls1.hooks.lock().unwrap();
            hooks.now_ms = Box::new(move || fixed_ts);
            hooks.next_uuid = Box::new(move || u1.clone());
        }
        ls1.save_data(make_doc(json!(["initial"]), 1, 1)).unwrap();
        ls1.save_data(make_doc(json!(["second"]), 1, 2)).unwrap();

        let pre_existing_backup = dir
            .path()
            .join(format!("backup-{:016}-{}.json", fixed_ts, uuid_1));
        assert!(pre_existing_backup.exists());
        let pre_existing_bytes = fs::read(&pre_existing_backup).unwrap();

        // Fresh instance 2 with identical clock tries uuid_1 first (collision!) then redraws uuid_2
        let ls2 = LocalStorage::new(dir.path().to_path_buf());
        let calls = Arc::new(AtomicU64::new(0));
        {
            let calls_c = Arc::clone(&calls);
            let u1 = uuid_1.clone();
            let u2 = uuid_2.clone();
            let mut hooks = ls2.hooks.lock().unwrap();
            hooks.now_ms = Box::new(move || fixed_ts);
            hooks.next_uuid = Box::new(move || {
                if calls_c.fetch_add(1, Ordering::SeqCst) == 0 {
                    u1.clone()
                } else {
                    u2.clone()
                }
            });
        }
        ls2.save_data(make_doc(json!(["third"]), 1, 3)).unwrap();

        let redrawn_backup = dir
            .path()
            .join(format!("backup-{:016}-{}.json", fixed_ts, uuid_2));
        assert!(redrawn_backup.exists());
        assert_eq!(fs::read(&pre_existing_backup).unwrap(), pre_existing_bytes);
        assert_eq!(ls2.list_backups().len(), 2);
    }

    #[test]
    fn test_18_backup_ordering_and_deterministic_tie_break_pruning() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        ls.save_data(make_doc(json!(["live"]), 1, 1)).unwrap();

        // Crafted timestamps: m1=100, m2=200 (uuid 0000...), m2b=200 (uuid ffff...), m3=300,
        // plus 8 newer backups m4..m11 -> 12 backups total before next save.
        let m1 = ls
            .base
            .join("backup-0000000000000100-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.json");
        let m2 = ls
            .base
            .join("backup-0000000000000200-00000000-0000-4000-8000-000000000000.json");
        let m2b = ls
            .base
            .join("backup-0000000000000200-ffffffff-ffff-4fff-8fff-ffffffffffff.json");
        let m3 = ls
            .base
            .join("backup-0000000000000300-11111111-1111-4111-8111-111111111111.json");

        write_valid_envelope_to(&m1, &make_doc(json!(["m1"]), 1, 1));
        write_valid_envelope_to(&m2, &make_doc(json!(["m2"]), 1, 1));
        write_valid_envelope_to(&m2b, &make_doc(json!(["m2b"]), 1, 1));
        write_valid_envelope_to(&m3, &make_doc(json!(["m3"]), 1, 1));

        for i in 4..11 {
            let p = ls.base.join(format!(
                "backup-{:016}-33333333-3333-4333-8333-{:012}.json",
                i as u64 * 100,
                i
            ));
            write_valid_envelope_to(&p, &make_doc(json!([i]), 1, 1));
        }

        let discovered = ls.list_backups();
        assert_eq!(discovered.len(), 11);
        // Oldest 4 at tail in newest-first order: m3, m2b, m2, m1
        assert_eq!(&discovered[7..], &[m3.clone(), m2b.clone(), m2.clone(), m1.clone()]);

        // Trigger one more save with ts=9999 -> 12 total, oldest 2 (m1, m2) pruned -> 10 kept
        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.now_ms = Box::new(|| 9999);
        }
        ls.save_data(make_doc(json!(["next"]), 1, 2)).unwrap();

        let after_prune = ls.list_backups();
        assert_eq!(after_prune.len(), 10);
        assert!(!m1.exists());
        assert!(!m2.exists());
        assert!(m2b.exists());
        assert!(m3.exists());
    }

    #[test]
    fn test_19_single_file_corrupt_or_v2_never_overwritten_by_empty_init() {
        let dir1 = ScratchDir::new();
        let ls1 = LocalStorage::new(dir1.path().to_path_buf());
        let corrupt = b"corrupt-sole-file";
        fs::write(ls1.primary_path(), corrupt).unwrap();
        assert!(matches!(
            ls1.load_data(),
            Err(RecoveryError::NoRecoverableData { .. })
        ));
        assert_eq!(fs::read(ls1.primary_path()).unwrap(), corrupt);

        let dir2 = ScratchDir::new();
        let ls2 = LocalStorage::new(dir2.path().to_path_buf());
        let v2_bytes = serde_json::to_vec(&json!({
            "schema_version": 2,
            "payload_size": 2,
            "checksum": "0000000000000000000000000000000000000000000000000000000000000000",
            "payload": {}
        }))
        .unwrap();
        fs::write(ls2.primary_path(), &v2_bytes).unwrap();
        assert!(matches!(
            ls2.load_data(),
            Err(RecoveryError::UnsupportedVersion { found: 2 })
        ));
        assert_eq!(fs::read(ls2.primary_path()).unwrap(), v2_bytes);
    }

    #[test]
    fn test_20_promotion_fault_recovery_status_and_retry() {
        // Subcase A: step-2 copy I/O error on first load, removed before second load
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let doc1 = make_doc(json!(["backup_payload"]), 10, 10);
        ls.save_data(doc1.clone()).unwrap();
        ls.save_data(make_doc(json!(["latest"]), 10, 20)).unwrap();

        let backup = ls.list_backups()[0].clone();
        let backup_bytes = fs::read(&backup).unwrap();
        fs::remove_file(ls.primary_path()).unwrap();

        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.promote_copy_hook = Some(Box::new(|_b, _p| {
                Err(io::Error::new(
                    io::ErrorKind::PermissionDenied,
                    "injected promotion copy fault",
                ))
            }));
        }

        let (loaded1, status1) = ls.load_data().unwrap();
        assert_eq!(loaded1["trades"], doc1["trades"]);
        assert_eq!(
            status1.source,
            RecoverySource::Backup {
                path: backup.to_string_lossy().into_owned()
            }
        );
        assert!(status1.promotion_failed);
        assert_eq!(
            status1.promotion_error.as_deref(),
            Some("injected promotion copy fault")
        );
        assert_eq!(fs::read(&backup).unwrap(), backup_bytes);
        assert!(!ls.primary_path().exists());

        // Remove fault -> second load retries and succeeds cleanly
        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.promote_copy_hook = None;
        }
        let (loaded2, status2) = ls.load_data().unwrap();
        assert_eq!(loaded2["trades"], doc1["trades"]);
        assert!(!status2.promotion_failed);
        assert_eq!(status2.promotion_error, None);
        assert!(ls.validate_envelope(&ls.primary_path()).is_ok());
        assert_eq!(fs::read(&backup).unwrap(), backup_bytes);

        // Subsequent save_data runs normal overwrite path
        ls.save_data(make_doc(json!(["after_recovery"]), 10, 30)).unwrap();
        assert_eq!(ls.list_backups().len(), 2);

        // Subcase B: step-3 torn primary after copy
        let dir_b = ScratchDir::new();
        let ls_b = LocalStorage::new(dir_b.path().to_path_buf());
        ls_b.save_data(doc1.clone()).unwrap();
        ls_b.save_data(make_doc(json!(["latest"]), 10, 20)).unwrap();
        let backup_b = ls_b.list_backups()[0].clone();
        fs::remove_file(ls_b.primary_path()).unwrap();
        {
            let mut hooks = ls_b.hooks.lock().unwrap();
            hooks.promote_after_copy_hook = Some(Box::new(|primary| {
                fs::write(primary, b"{\"truncated\":").unwrap();
            }));
        }
        let (loaded_b, status_b) = ls_b.load_data().unwrap();
        assert_eq!(loaded_b["trades"], doc1["trades"]);
        assert!(status_b.promotion_failed);
        assert!(status_b.promotion_error.is_some());
        assert_eq!(
            status_b.source,
            RecoverySource::Backup {
                path: backup_b.to_string_lossy().into_owned()
            }
        );
    }

    #[test]
    fn test_21_utf8_multibyte_payload_size_and_tamper_variants() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let text = "こんにちは 🚀 café — naïve";
        let utf8_doc = json!({
            "schema_version": 1,
            "trades": [{ "notes": text }],
            "settings": { "label": "αβγ" },
            "metadata": { "created_at": 1, "updated_at": 1 }
        });
        ls.save_data(utf8_doc.clone()).unwrap();

        let original_bytes = fs::read(ls.primary_path()).unwrap();
        let env: Value = serde_json::from_slice(&original_bytes).unwrap();
        let canonical_payload = serde_json::to_vec(&env["payload"]).unwrap();
        let char_count = std::str::from_utf8(&canonical_payload).unwrap().chars().count();
        assert!(canonical_payload.len() > char_count);
        assert_eq!(env["payload_size"].as_u64(), Some(canonical_payload.len() as u64));

        // Original roundtrips cleanly
        let (loaded, _) = ls.load_data().unwrap();
        assert_eq!(loaded["trades"], utf8_doc["trades"]);
        assert_eq!(loaded["settings"], utf8_doc["settings"]);

        // Variant (a): alter checksum field -> ChecksumMismatch
        let mut bad_checksum = env.clone();
        let orig_cs = bad_checksum["checksum"].as_str().unwrap().to_string();
        let flipped = if orig_cs.starts_with('a') {
            format!("b{}", &orig_cs[1..])
        } else {
            format!("a{}", &orig_cs[1..])
        };
        bad_checksum["checksum"] = json!(flipped);
        fs::write(ls.primary_path(), serde_json::to_vec(&bad_checksum).unwrap()).unwrap();
        assert!(matches!(
            ls.validate_envelope(&ls.primary_path()),
            Err(RecoveryError::ChecksumMismatch { .. })
        ));

        // Variant (b): alter payload_size to char count instead of UTF-8 byte count -> SizeMismatch
        let mut bad_size = env;
        bad_size["payload_size"] = json!(char_count);
        fs::write(ls.primary_path(), serde_json::to_vec(&bad_size).unwrap()).unwrap();
        assert!(matches!(
            ls.validate_envelope(&ls.primary_path()),
            Err(RecoveryError::SizeMismatch { .. })
        ));
    }

    #[test]
    fn test_22_save_data_retries_promotion_and_fails_with_promotion_failed() {
        let dir = ScratchDir::new();
        let ls = LocalStorage::new(dir.path().to_path_buf());
        let doc1 = make_doc(json!(["backup_doc"]), 10, 10);
        ls.save_data(doc1).unwrap();
        ls.save_data(make_doc(json!(["v2"]), 10, 20)).unwrap();

        let backup = ls.list_backups()[0].clone();
        let backup_bytes = fs::read(&backup).unwrap();

        // Remove primary and place an existing data.tmp to verify it is preserved untouched
        fs::remove_file(ls.primary_path()).unwrap();
        write_valid_envelope_to(&ls.temp_path(), &make_doc(json!(["old_temp"]), 1, 1));
        let old_temp_bytes = fs::read(ls.temp_path()).unwrap();

        {
            let mut hooks = ls.hooks.lock().unwrap();
            hooks.promote_copy_hook = Some(Box::new(|_b, _p| {
                Err(io::Error::new(
                    io::ErrorKind::PermissionDenied,
                    "injected save retry promotion failure",
                ))
            }));
        }

        let res = ls.save_data(make_doc(json!(["new_write"]), 10, 30));
        match res {
            Err(RecoveryError::PromotionFailed { source, detail }) => {
                assert_eq!(source, backup);
                assert!(detail.contains("injected save retry promotion failure"));
            }
            other => panic!("expected PromotionFailed, got {:?}", other),
        }

        // No write, no new backup, no pruning, all candidates preserved byte-identical
        assert!(!ls.primary_path().exists());
        assert_eq!(ls.list_backups(), vec![backup.clone()]);
        assert_eq!(fs::read(&backup).unwrap(), backup_bytes);
        assert_eq!(fs::read(ls.temp_path()).unwrap(), old_temp_bytes);
    }
}
