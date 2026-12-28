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
    revision: [u8; 16],
    selection: Option<[u8; 32]>,
}

fn digest(value: impl Serialize) -> [u8; 32] {
    Sha256::digest(serde_json::to_vec(&value).expect("serializable contrast tuple")).into()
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
        let scope = digest(("nod-v1", self.subject.to_lowercase(), self.key, self.path));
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
        let previous: Option<Record> = match fs::symlink_metadata(&file) {
            Ok(meta) if meta.is_file() && meta.len() < 1024 => Some(
                serde_json::from_slice(&fs::read(&file).map_err(|_| ERROR)?).map_err(|_| ERROR)?,
            ),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            _ => return Err(ERROR.into()),
        };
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
            query: "Contrastá el código de Mirlo con nota.md",
        }
        .resolve(root, cmd)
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
