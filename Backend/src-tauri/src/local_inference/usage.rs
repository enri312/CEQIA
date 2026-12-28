//! Per-profile aggregate generation attempts. No prompts, dates or identities.
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        OnceLock,
    },
};
static PROFILE: OnceLock<PathBuf> = OnceLock::new();
static FAILED: AtomicBool = AtomicBool::new(false);
const NAME: &str = "model-requests-v1.json";
pub(crate) fn initialize(root: PathBuf) {
    let _ = PROFILE.set(root);
}
fn load(root: &Path) -> Result<[u64; 3], ()> {
    let path = root.join(NAME);
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok([0; 3]),
        Ok(m) if m.is_file() && m.len() <= 128 => {
            let counts: [u64; 3] =
                serde_json::from_slice(&fs::read(path).map_err(|_| ())?).map_err(|_| ())?;
            if counts.iter().any(|&n| n > 9_007_199_254_740_991) {
                return Err(());
            }
            Ok(counts)
        }
        _ => Err(()),
    }
}
fn increment(root: &Path, i: usize) -> Result<(), ()> {
    fs::create_dir_all(root).map_err(|_| ())?;
    let lock = fs::OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .truncate(false)
        .open(root.join("model-requests-v1.lock"))
        .map_err(|_| ())?;
    lock.lock().map_err(|_| ())?;
    let mut counts = load(root)?;
    counts[i] += 1;
    crate::memory::atomic_replace_text_file(
        &root.join(NAME),
        &serde_json::to_string(&counts).map_err(|_| ())?,
        &format!("{}.tmp", uuid::Uuid::new_v4()),
        "uso de modelos",
    )
    .map_err(|_| ())
}
pub(super) fn record(i: usize) {
    if let Some(root) = PROFILE.get() {
        if increment(root, i).is_err() {
            FAILED.store(true, Ordering::Relaxed)
        }
    }
}
pub(crate) fn totals() -> Option<[u64; 3]> {
    if FAILED.load(Ordering::Relaxed) {
        return None;
    }
    load(PROFILE.get()?).ok()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn counters_are_atomic_isolated_and_preserve_corruption() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        assert_eq!(load(&root), Ok([0; 3]));
        fs::create_dir_all(&root).unwrap();
        std::thread::scope(|s| {
            for i in 0..9 {
                let path = &root;
                s.spawn(move || increment(path, i % 3).unwrap());
            }
        });
        assert_eq!(load(&root), Ok([3; 3]));
        fs::write(root.join(NAME), "bad").unwrap();
        assert!(increment(&root, 0).is_err());
        assert_eq!(fs::read(root.join(NAME)).unwrap(), b"bad");
        fs::remove_dir_all(root).unwrap();
    }
}
