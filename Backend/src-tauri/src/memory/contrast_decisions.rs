//! A local owner decision applies only to the reviewed snapshots, never to an
//! unverified document or a recalled value without its current sources.
use super::storage::atomic_replace_text_file;
use crate::util::encode_hex_lower as hex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs, path::Path, sync::Mutex};
use uuid::Uuid;

static LOCK: Mutex<()> = Mutex::new(());
const ERROR: &str =
    "No pude verificar el registro local de correcciones. Revisalo antes de decidir.";
const RETRY: &str = "La orden no coincide con las fuentes y la decisión actuales. Repetí el contraste y revisá las opciones.";
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Record {
    #[serde(default)]
    topic: Option<[u8; 32]>,
    #[serde(default)]
    approved_day: Option<i32>,
    revision: [u8; 16],
    selection: Option<[u8; 32]>,
}

fn digest(value: impl Serialize) -> [u8; 32] {
    Sha256::digest(serde_json::to_vec(&value).expect("serializable contrast tuple")).into()
}

fn topic(subject: &str, key: &str) -> [u8; 32] {
    digest(("nod-topic-v1", subject.to_lowercase(), key))
}
fn scope(subject: &str, key: &str, path: &str) -> [u8; 32] {
    digest(("nod-v1", subject.to_lowercase(), key, path))
}

pub(crate) fn local_day() -> Option<i32> {
    time::OffsetDateTime::now_local()
        .ok()
        .map(|now| now.date().to_julian_day())
}

#[derive(PartialEq)]
pub(crate) struct Candidates {
    active: Option<([u8; 16], Option<i32>)>,
    files: Vec<(String, bool)>,
}
impl Candidates {
    pub fn approved(&self, day: Option<i32>) -> bool {
        self.active
            .is_some_and(|(_, saved)| day.is_none() || saved == day)
    }
    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }
    pub fn matches(&self, subject: &str, key: &str, path: &str) -> Option<bool> {
        let filename = format!("nod-decision-{}.json", hex(scope(subject, key, path)));
        self.files
            .iter()
            .find(|(name, _)| name == &filename)
            .map(|(_, active)| *active)
    }
}

// Old records have only a path-bound digest. Resolve those against metadata
// from NOD, never by opening every document or storing a plaintext path.
pub(crate) fn candidates(root: &Path, subject: &str, key: &str) -> Result<Candidates, String> {
    let dir = root.join("memory");
    let mut found = Candidates {
        active: None,
        files: Vec::new(),
    };
    match fs::symlink_metadata(&dir) {
        Ok(meta) if meta.is_dir() => (),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(found),
        _ => return Err(ERROR.into()),
    }
    let wanted = topic(subject, key);
    let mut count = 0;
    let mut active_topics = 0;
    for entry in fs::read_dir(dir).map_err(|_| ERROR)? {
        let entry = entry.map_err(|_| ERROR)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with("nod-decision-") || !name.ends_with(".json") {
            continue;
        }
        count += 1;
        if count > 10000 {
            return Err("Hay demasiadas decisiones para resolver automáticamente. Indicá el documento en un contraste.".into());
        }
        let record = read_record(&entry.path())?.ok_or(ERROR)?;
        if record.topic.is_none() || record.topic == Some(wanted) {
            if record.selection.is_some() && record.topic.is_some() {
                found.active = Some((record.revision, record.approved_day));
                active_topics += 1;
                if active_topics > 1 {
                    return Err("Hay varias correcciones para este campo. Indicá el documento en un contraste.".into());
                }
            }
            found.files.push((name, record.selection.is_some()))
        }
    }
    found.files.sort();
    Ok(found)
}

/// Review shortlist only. The actual response still rechecks owner records,
/// active revisions and both document reads. No summaries leave the UI here.
#[tauri::command]
pub(crate) async fn correction_indexes(
    app: tauri::AppHandle,
    topics: Vec<(String, String)>,
    when: String,
) -> Result<Vec<usize>, String> {
    let root = crate::util::ceqia_data_root_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || shortlist(&root, &topics, &when))
        .await
        .map_err(|_| ERROR.to_string())?
}

fn shortlist(root: &Path, topics: &[(String, String)], when: &str) -> Result<Vec<usize>, String> {
    if topics.len() > 10000 || topics.iter().any(|(t, k)| t.len() > 1024 || k.len() > 48) {
        return Err(ERROR.into());
    }
    let day = match when {
        "" => None,
        "hoy" | "ayer" => Some(local_day().ok_or(ERROR)? - i32::from(when == "ayer")),
        _ => return Err(ERROR.into()),
    };
    let dir = root.join("memory");
    if !fs::symlink_metadata(&dir).map_err(|_| ERROR)?.is_dir() {
        return Err(ERROR.into());
    }
    let mut active = std::collections::HashSet::new();
    for entry in fs::read_dir(dir).map_err(|_| ERROR)? {
        let entry = entry.map_err(|_| ERROR)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with("nod-decision-") || !name.ends_with(".json") {
            continue;
        }
        let r = read_record(&entry.path())?.ok_or(ERROR)?;
        if r.selection.is_some() && (day.is_none() || day == r.approved_day) {
            if let Some(t) = r.topic {
                active.insert(t);
            }
        }
    }
    let indices: Vec<_> = topics
        .iter()
        .enumerate()
        .filter_map(|(i, (title, key))| active.contains(&topic(title, key)).then_some(i))
        .collect();
    if indices.len() > 4 {
        return Err("Hay varias correcciones. Indicá el proyecto y el campo.".into());
    }
    Ok(indices)
}

fn read_record(file: &Path) -> Result<Option<Record>, String> {
    match fs::symlink_metadata(file) {
        Ok(meta) if meta.is_file() && meta.len() < 1024 => {
            let r: Record =
                serde_json::from_slice(&fs::read(file).map_err(|_| ERROR)?).map_err(|_| ERROR)?;
            Ok(Some(r))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        _ => Err(ERROR.into()),
    }
}

#[derive(Debug, PartialEq)]
pub(crate) enum Verdict {
    Agreement,
    Conflict,
    Saved,
    Applied,
    Withdrawn,
}

pub(crate) struct Review<'a> {
    pub subject: &'a str,
    pub key: &'a str,
    pub path: &'a str,
    pub hash: &'a str,
    pub sources: &'a [(usize, String, String, String)],
    pub values: Vec<&'a str>,
    pub automatic: bool,
    pub query: &'a str,
}

impl Review<'_> {
    pub fn resolve(
        &mut self,
        root: &Path,
        command: Option<&str>,
    ) -> Result<(String, Verdict), String> {
        self.values.sort_unstable();
        self.values.dedup();
        if self.values.len() < 2 {
            return if command.is_some() {
                Err(RETRY.into())
            } else {
                Ok(("Coincidencia entre fuentes. El campo tiene el mismo valor en las fichas consultadas y el documento. La vigencia sigue sin verificar.".into(),Verdict::Agreement))
            };
        }
        let _guard = LOCK.lock().map_err(|_| ERROR)?;
        let scope = scope(self.subject, self.key, self.path);
        let mut cards = self
            .sources
            .iter()
            .map(|(_, id, title, text)| (id, title, text))
            .collect::<Vec<_>>();
        cards.sort_unstable();
        let basis = digest((scope, self.hash, cards));
        let dir = root.join("memory");
        if !fs::symlink_metadata(&dir).map_err(|_| ERROR)?.is_dir() {
            return Err(ERROR.into());
        }
        let file = dir.join(format!("nod-decision-{}.json", hex(&scope)));
        let previous = read_record(&file)?;
        let revision = previous.as_ref().map(|r| r.revision);
        let current = previous.and_then(|r| r.selection);
        let choice = |v: &str| digest((basis, v));
        let mut selected = self
            .values
            .iter()
            .copied()
            .find(|v| Some(choice(v)) == current);
        let mut verdict = if selected.is_some() {
            Verdict::Applied
        } else {
            Verdict::Conflict
        };
        if self.automatic {
            if command.is_some() {
                return Err(RETRY.into());
            }
            let text = match selected {
                Some(value) => format!("Para {} uso «{value}» como {} según tu corrección aprobada. Volví a verificar las fichas y el documento con NOD. Las fuentes siguen discrepando.",self.subject,self.key),
                None => "La contradicción sigue abierta. La corrección ya no coincide con las fuentes actuales. Revisá las citas y repetí el contraste antes de elegir.".into()
            };
            return Ok((text, verdict));
        }
        let options = |rev: Option<[u8; 16]>, active: Option<&str>| {
            let mut out = Vec::new();
            let token = |v: Option<&str>| hex(&digest((basis, rev, v))[..8]);
            for &v in &self.values {
                if active != Some(v) {
                    out.push((Some(v), format!("Apruebo guardar {v} [{}]", token(Some(v)))));
                }
            }
            if active.is_some() {
                out.push((None, format!("Retiro mi corrección [{}]", token(None))));
            }
            out
        };
        let mut next = revision;
        if let Some(cmd) = command {
            let (value, _) = options(revision, selected)
                .into_iter()
                .find(|(_, text)| text == cmd)
                .ok_or(RETRY)?;
            let record = Record {
                topic: Some(topic(self.subject, self.key)),
                approved_day: value.and_then(|_| local_day()),
                revision: *Uuid::new_v4().as_bytes(),
                selection: value.map(choice),
            };
            atomic_replace_text_file(
                &file,
                &serde_json::to_string(&record).map_err(|_| ERROR)?,
                &format!("{}.tmp", hex(&record.revision)),
                "corrección NOD",
            )
            .map_err(|_| ERROR)?;
            next = Some(record.revision);
            selected = value;
            verdict = if selected.is_some() {
                Verdict::Saved
            } else {
                Verdict::Withdrawn
            };
        }
        let mut text = match selected {
            Some(value) => {
                let receipt = if verdict == Verdict::Saved {
                    "Corrección guardada."
                } else {
                    "Corrección recordada."
                };
                format!("{receipt} Para este contraste uso «{value}» por tu aprobación. Las fuentes aún discrepan.")
            }
            None if verdict == Verdict::Withdrawn => "Corrección retirada. La contradicción queda sin resolver.".into(),
            None if current.is_some() => "Contradicción entre fuentes. La evidencia cambió. La corrección anterior no se aplica.".into(),
            None => "Contradicción entre fuentes. Los valores difieren. No puedo confirmar cuál está vigente.".into(),
        };
        text.push_str("\nPara cambiar la decisión, enviá una sola línea completa en Conversación local con las fichas habilitadas.");
        for (_, cmd) in options(next, selected) {
            text.push_str(&format!("\n{cmd} | {}", self.query));
        }
        Ok((text, verdict))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> std::path::PathBuf {
        let root = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir_all(root.join("memory")).unwrap();
        root
    }
    fn compare(
        root: &Path,
        id: &str,
        index: usize,
        path: &str,
        cmd: Option<&str>,
    ) -> Result<(String, Verdict), String> {
        Review {
            key: "código",
            subject: "Mirlo",
            path,
            hash: "hash",
            sources: &[(index, id.into(), "Mirlo".into(), "Código: AA-11".into())],
            values: vec!["AA-11", "BB-22"],
            automatic: false,
            query: "Contrastá el código de Mirlo con nota.md",
        }
        .resolve(root, cmd)
    }
    #[test]
    fn contextual_date_requires_a_known_local_day() {
        let mut c = Candidates {
            files: vec![],
            active: Some(([0; 16], Some(42))),
        };
        assert!(c.approved(Some(42)));
        assert!(!c.approved(Some(41)));
        c.active = Some(([0; 16], None));
        assert!(c.approved(None));
        assert!(!c.approved(Some(42)));
        c.active = None;
        assert!(!c.approved(None));
    }
    #[test]
    fn contrast_discovery_checks_topic_path_and_legacy_records() {
        let root = fixture();
        let save = |path: &str| {
            let options = compare(&root, "id", 1, path, None).unwrap().0;
            let cmd = options.lines().find_map(|l| l.split_once(" | ")).unwrap().0;
            assert_eq!(
                compare(&root, "id", 1, path, Some(cmd)).unwrap().1,
                Verdict::Saved
            );
        };
        save("nota.md");
        let mut topics: Vec<_> = (0..500)
            .map(|i| (format!("Otro {i}"), "código".to_string()))
            .collect();
        topics.insert(367, ("Mirlo".into(), "código".into()));
        assert_eq!(shortlist(&root, &topics, "").unwrap(), vec![367]);
        assert!(shortlist(&root, &topics, "ayer").unwrap().is_empty());
        assert!(candidates(&root, "Lirio", "código").unwrap().is_empty());
        assert!(candidates(&root, "Mirlo", "estado").unwrap().is_empty());
        let first = fs::read_dir(root.join("memory"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let mut record = read_record(&first).unwrap().unwrap();
        save("otra.md");
        assert!(candidates(&root, "Mirlo", "código").is_err());
        let legacy = serde_json::json!({"revision":record.revision,"selection":record.selection});
        fs::write(&first, legacy.to_string()).unwrap();
        let files = candidates(&root, "Mirlo", "código").unwrap();
        assert_eq!(files.matches("Mirlo", "código", "nota.md"), Some(true));
        assert_eq!(files.matches("Mirlo", "código", "otra.md"), Some(true));
        assert_eq!(files.matches("Lirio", "código", "nota.md"), None);
        assert_eq!(files.matches("Mirlo", "código", "copia/nota.md"), None);
        record.selection = None;
        fs::write(&first, serde_json::to_string(&record).unwrap()).unwrap();
        assert_eq!(
            candidates(&root, "Mirlo", "código")
                .unwrap()
                .matches("Mirlo", "código", "nota.md"),
            Some(false)
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn contrast_binds_value_and_sources_but_not_display_position() {
        let root = fixture();
        let run = |cmd: Option<&str>| compare(&root, "id", 1, "nota.md", cmd);
        let (options, status) = run(None).unwrap();
        assert_eq!(status, Verdict::Conflict);
        let order = options
            .lines()
            .find(|s| s.starts_with("Apruebo guardar BB-22"))
            .unwrap()
            .split_once(" | ")
            .unwrap()
            .0;
        assert!(run(Some("sí")).is_err());
        assert!(run(Some(&order.replace("BB-22", "AA-11"))).is_err());
        assert!(compare(&root, "other", 1, "nota.md", Some(order)).is_err());
        assert!(compare(&root, "id", 1, "otro.md", Some(order)).is_err());
        assert_eq!(fs::read_dir(root.join("memory")).unwrap().count(), 0);
        assert_eq!(run(Some(order)).unwrap().1, Verdict::Saved);
        assert_eq!(
            compare(&root, "id", 3, "nota.md", None).unwrap().1,
            Verdict::Applied
        );
        assert_eq!(
            compare(&root, "other", 1, "nota.md", None).unwrap().1,
            Verdict::Conflict
        );
        assert_eq!(
            compare(&root, "id", 1, "otro.md", None).unwrap().1,
            Verdict::Conflict
        );
        assert!(run(Some(order)).is_err());
        let path = fs::read_dir(root.join("memory"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let data = fs::read_to_string(&path).unwrap();
        for value in ["AA-11", "BB-22", "Mirlo", "nota.md"] {
            assert!(!data.contains(value));
        }
        fs::write(&path, "{bad").unwrap();
        assert!(run(None).is_err());
        assert!(run(Some(order)).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "{bad");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn contrast_concurrent_approvals_allow_one_revision() {
        let root = fixture();
        let (options, _) = compare(&root, "id", 1, "nota.md", None).unwrap();
        let results = std::thread::scope(|s| {
            let threads = options
                .lines()
                .filter_map(|l| l.split_once(" | "))
                .map(|(cmd, _)| {
                    let r = &root;
                    s.spawn(move || compare(r, "id", 1, "nota.md", Some(cmd)))
                })
                .collect::<Vec<_>>();
            assert_eq!(threads.len(), 2);
            threads
                .into_iter()
                .map(|t| t.join().unwrap())
                .filter(Result::is_ok)
                .count()
        });
        assert_eq!(results, 1);
        fs::remove_dir_all(root).unwrap();
    }
}
