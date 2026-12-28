//! Owner exclusions apply only to suggestions, never to the evidence graph.
use super::*;
use std::sync::Mutex;
const FILE: &str = "memory/association-preferences-v1.json";
const LIMIT: usize = 1000;
static WRITE: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Reason {
    People,
    Places,
    Objects,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Rule {
    pair: [String; 2],
    reason: Reason,
    quotes: [String; 2],
}

#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Preferences {
    revision: u64,
    rejected: Vec<[String; 2]>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    reasons: Vec<Rule>,
}

fn read(root: &Path) -> Result<Preferences, String> {
    let file = match File::open(root.join(FILE)) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Preferences::default()),
        Err(_) => return Err("No se pudieron consultar los rechazos".into()),
    };
    let state: Preferences =
        serde_json::from_reader(file.take(2 * 1024 * 1024)).map_err(|_| "Rechazos ilegibles")?;
    let mut seen = std::collections::HashSet::new();
    if state.rejected.len() > LIMIT
        || state.reasons.len() > state.rejected.len()
        || state.reasons.iter().any(|r| {
            !seen.insert(&r.pair)
                || !state.rejected.contains(&r.pair)
                || r.quotes.iter().any(|q| {
                    q.len() != 71
                        || !q.starts_with("sha256:")
                        || !q[7..].bytes().all(|b| b.is_ascii_hexdigit())
                })
        })
        || state
            .rejected
            .iter()
            .any(|[a, b]| a >= b || a.is_empty() || a.len() > 256 || b.len() > 256)
    {
        return Err("Lista de rechazos inválida".into());
    }
    Ok(state)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Decision {
    pair: [String; 2],
    expected_revision: u64,
    confirmed: bool,
    reject: bool,
    reason: Option<Reason>,
    evidence: Vec<EpisodeEvidence>,
}

fn save(root: &Path, mut decision: Decision) -> Result<Preferences, String> {
    if !decision.confirmed {
        return Err("Se requiere confirmar la decisión".into());
    }
    let _guard = WRITE.lock().map_err(|_| "Preferencias ocupadas")?;
    let mut state = read(root)?;
    if state.revision != decision.expected_revision {
        return Err("Actualizá las relaciones antes de repetir".into());
    }
    decision.pair.sort();
    let pair = decision.pair;
    if pair[0] == pair[1] || pair.iter().any(|id| id.is_empty() || id.len() > 256) {
        return Err("Par inválido".into());
    }
    let present = state.rejected.contains(&pair);
    if decision.reject == present {
        return Err("La decisión ya está registrada".into());
    }
    if decision.reject {
        if state.rejected.len() >= LIMIT {
            return Err("Se alcanzó el límite de rechazos".into());
        }
        let mut content = String::new();
        File::open(root.join(SOURCE_FILE))
            .and_then(|f| f.take(MAX_SOURCE_BYTES + 1).read_to_string(&mut content))
            .map_err(|_| "Memoria no disponible")?;
        if content.len() as u64 > MAX_SOURCE_BYTES {
            return Err("Fuente demasiado grande".into());
        }
        let review = validate_association(&content, decision.evidence)?;
        if !review.evidence.iter().all(|e| pair.contains(&e.record_id)) {
            return Err("Las fichas no coinciden".into());
        }
        // validate_association returns the evidence in canonical ID order.
        if let Some(reason) = decision.reason {
            state.reasons.push(Rule {
                pair: pair.clone(),
                reason,
                quotes: std::array::from_fn(|i| review.evidence[i].quote_sha256.clone()),
            });
        }
        state.rejected.push(pair);
    } else {
        state.reasons.retain(|r| r.pair != pair);
        state.rejected.retain(|p| p != &pair);
    }
    state.revision = state.revision.checked_add(1).ok_or("Revisión inválida")?;
    let bytes = serde_json::to_string(&state).map_err(|_| "No se pudo preparar la decisión")?;
    if bytes.len() >= 2 * 1024 * 1024 {
        return Err("Lista demasiado grande".into());
    }
    crate::memory::atomic_replace_text_file(
        &root.join(FILE),
        &bytes,
        &format!("{}.tmp", uuid::Uuid::new_v4()),
        "preferencias de asociaciones",
    )?;
    Ok(state)
}

#[tauri::command]
pub(crate) fn association_preferences(app: AppHandle) -> Result<Preferences, String> {
    read(&ceqia_data_root_path(&app)?)
}
#[tauri::command]
pub(crate) fn set_association_preference(
    app: AppHandle,
    decision: Decision,
) -> Result<Preferences, String> {
    save(&ceqia_data_root_path(&app)?, decision)
}

#[test]
fn rejection_roundtrip() {
    let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir_all(root.join("memory")).unwrap();
    let source=serde_json::json!(["a","b"].map(|id|serde_json::json!({"id":id,"kind":"Conversación","intention":"Prueba local","startedAt":"2026-09-05T12:00:00Z","memoryType":"episodic","memoryStatus":"confirmed","source":"owner"}))).to_string();
    std::fs::write(root.join(SOURCE_FILE), &source).unwrap();
    let nodes = serde_json::to_value(graph_references_from_source(&source).unwrap()).unwrap();
    let decision = |confirmed, reject, expected_revision| Decision {
        confirmed,
        reject,
        reason: reject.then_some(Reason::People),
        expected_revision,
        pair: ["b".into(), "a".into()],
        evidence: nodes
            .as_array()
            .unwrap()
            .iter()
            .map(|n| EpisodeEvidence {
                record_id: n["lifecycle"]["recordId"].as_str().unwrap().into(),
                record_version: 1,
                record_sha256: n["lifecycle"]["recordSha256"].as_str().unwrap().into(),
                quote: "Prueba".into(),
            })
            .collect(),
    };
    std::fs::write(root.join(FILE), r#"{"revision":0,"rejected":[]}"#).unwrap();
    assert!(read(&root).unwrap().reasons.is_empty());
    assert!(save(&root, decision(false, true, 0)).is_err());
    let mut stale = decision(true, true, 0);
    stale.evidence[0].quote = "otro".into();
    assert!(save(&root, stale).is_err());
    assert!(save(&root, decision(true, true, 0)).is_ok());
    assert_eq!(read(&root).unwrap().reasons.len(), 1);
    assert_eq!(read(&root).unwrap().rejected[0], ["a", "b"]);
    assert!(save(&root, decision(true, false, 0)).is_err());
    assert!(save(&root, decision(true, false, 1))
        .unwrap()
        .rejected
        .is_empty());
    assert!(read(&root).unwrap().reasons.is_empty());
    assert_eq!(
        std::fs::read_to_string(root.join(SOURCE_FILE)).unwrap(),
        source
    );
    std::fs::remove_dir_all(root).unwrap();
}
