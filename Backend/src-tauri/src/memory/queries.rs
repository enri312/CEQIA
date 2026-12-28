//! Read-only inspection and projections of memory sources.
use super::layers::classify_layered_memory;
use super::lifecycle::lifecycle_reference;
use super::model::{
    MarkdownNoteCatalogEntry, MemoryCapabilityProbe, MemoryGraphEvidenceUse, MemoryGraphLayer,
    MemoryGraphReference, MemoryResourceState, MemoryRetrievalPolicy, MemorySession,
    MemoryValidityState,
};
use super::storage::memory_subject_digest;
use super::validation::validate_memory_sessions;
use sha2::Digest;
use sha2::Sha256;
use std::collections::HashSet;
use std::fs;
use std::path::Path;

// R8 consumes the existing R6 validation and classification rather than inferring
// facts from model responses or maintaining a second lifecycle policy.
pub(crate) fn graph_references_from_source(
    content: &str,
) -> Result<Vec<MemoryGraphReference>, String> {
    let sessions: Vec<MemorySession> = serde_json::from_str(content)
        .map_err(|_| "La fuente del grafo no contiene registros de memoria válidos".to_string())?;
    if sessions.len() > 10_000 {
        return Err("La fuente del grafo supera el límite de 10.000 registros".into());
    }
    validate_memory_sessions(&sessions)?;
    let classified = classify_layered_memory(content, &sessions, String::new());
    let episodic: HashSet<_> = classified
        .layers
        .episodic
        .iter()
        .map(|r| r.record_id.as_str())
        .collect();
    let taught: HashSet<_> = classified
        .layers
        .taught_facts
        .iter()
        .map(|r| r.record_id.as_str())
        .collect();
    let procedural: HashSet<_> = classified
        .layers
        .procedural
        .iter()
        .map(|r| r.record_id.as_str())
        .collect();
    let mut references = Vec::with_capacity(sessions.len());
    for session in &sessions {
        let lifecycle = lifecycle_reference(session)?;
        let layer = if episodic.contains(session.id.as_str()) {
            MemoryGraphLayer::Episodic
        } else if taught.contains(session.id.as_str()) {
            MemoryGraphLayer::TaughtFact
        } else if procedural.contains(session.id.as_str()) {
            MemoryGraphLayer::Procedural
        } else {
            MemoryGraphLayer::Unclassified
        };
        let has_declared_source = session
            .source
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty());
        let evidence_use = if !matches!(
            lifecycle.retrieval_policy,
            MemoryRetrievalPolicy::Eligible | MemoryRetrievalPolicy::LegacyEligible
        ) {
            MemoryGraphEvidenceUse::Blocked
        } else {
            match layer {
                MemoryGraphLayer::Episodic => MemoryGraphEvidenceUse::EpisodeOnly,
                MemoryGraphLayer::TaughtFact
                    if has_declared_source
                        && lifecycle.validity == MemoryValidityState::Current =>
                {
                    MemoryGraphEvidenceUse::OwnerConfirmedContent
                }
                MemoryGraphLayer::Procedural => MemoryGraphEvidenceUse::ProcedureReferenceOnly,
                _ => MemoryGraphEvidenceUse::ReviewRequired,
            }
        };
        references.push(MemoryGraphReference {
            node_id: format!("record:{}", session.id),
            record_version: session.memory_version.unwrap_or(1),
            lifecycle,
            layer,
            has_declared_source,
            evidence_use,
        });
    }
    references.sort_by(|left, right| left.node_id.cmp(&right.node_id));
    Ok(references)
}

pub(super) fn inspect_memory_records(path: &Path) -> MemoryResourceState {
    match fs::read_to_string(path) {
        Ok(content) => match serde_json::from_str::<Vec<MemorySession>>(&content) {
            Ok(sessions) if validate_memory_sessions(&sessions).is_ok() => {
                MemoryResourceState::Valid
            }
            Ok(_) | Err(_) => MemoryResourceState::Invalid,
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => MemoryResourceState::Missing,
        Err(_) => MemoryResourceState::Error,
    }
}

pub(super) fn inspect_memory_manifest(path: &Path) -> MemoryResourceState {
    match fs::read_to_string(path) {
        Ok(content) => match serde_json::from_str::<serde_json::Value>(&content) {
            Ok(value)
                if value.get("format").and_then(|item| item.as_str()) == Some("alice-memory")
                    && value.get("version").and_then(|item| item.as_u64()) == Some(1)
                    && value.get("recordsFile").and_then(|item| item.as_str())
                        == Some("records.json") =>
            {
                MemoryResourceState::Valid
            }
            Ok(_) | Err(_) => MemoryResourceState::Invalid,
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => MemoryResourceState::Missing,
        Err(_) => MemoryResourceState::Error,
    }
}

pub(crate) fn memory_capability_probe(data_root: &Path) -> MemoryCapabilityProbe {
    let directory = data_root.join("memory");
    MemoryCapabilityProbe {
        directory_exists: directory.is_dir(),
        manifest: inspect_memory_manifest(&directory.join("manifest.json")),
        records: inspect_memory_records(&directory.join("records.json")),
        backup: inspect_memory_records(&directory.join("backups").join("records.backup.json")),
    }
}

pub(super) fn collect_markdown_notes(
    directory: &Path,
    root: &Path,
    notes: &mut Vec<MarkdownNoteCatalogEntry>,
) -> Result<(), String> {
    if notes.len() >= 500 {
        return Err("La bóveda supera el límite de 500 notas para este catálogo inicial".into());
    }
    for entry in fs::read_dir(directory)
        .map_err(|error| format!("No se pudo enumerar la bóveda: {error}"))?
    {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        let file_type = entry.file_type().map_err(|error| error.to_string())?;
        if file_type.is_dir() {
            if entry.file_name() != ".obsidian" {
                collect_markdown_notes(&path, root, notes)?;
            }
            continue;
        }
        if !file_type.is_file()
            || path.extension().and_then(|extension| extension.to_str()) != Some("md")
        {
            continue;
        }
        let bytes = fs::read(&path)
            .map_err(|error| format!("No se pudo leer la nota para calcular su huella: {error}"))?;
        let relative_path = path
            .strip_prefix(root)
            .map_err(|error| error.to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        notes.push(MarkdownNoteCatalogEntry {
            relative_path,
            byte_length: bytes.len() as u64,
            sha256: format!(
                "sha256:{}",
                crate::util::encode_hex_lower(Sha256::digest(bytes))
            ),
        });
    }
    Ok(())
}

pub(super) fn load_memory_at(path: &Path) -> Result<super::model::MemorySnapshot, String> {
    let (sessions, source_sha256, existed) = match fs::read_to_string(path) {
        Ok(content) => {
            let sessions: Vec<MemorySession> = serde_json::from_str(&content)
                .map_err(|error| format!("La memoria local no es válida: {error}"))?;
            validate_memory_sessions(&sessions)?;
            (sessions, memory_subject_digest(&content), true)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            (Vec::new(), memory_subject_digest(""), false)
        }
        Err(error) => return Err(error.to_string()),
    };
    Ok(super::model::MemorySnapshot {
        sessions,
        storage_path: path.display().to_string(),
        existed,
        source_sha256,
    })
}

pub(super) fn markdown_note_catalog_at(
    directory: &Path,
) -> Result<super::model::MarkdownNoteCatalogSnapshot, String> {
    // Prefer the project's Obsidian projection without discarding legacy notes.
    let obsidian = directory.parent().map(|root| root.join("obsidian"));
    let vault = obsidian
        .filter(|path| path.is_dir())
        .unwrap_or_else(|| directory.join("notes"));
    if !vault.is_dir() {
        return Ok(super::model::MarkdownNoteCatalogSnapshot {
            vault_path: vault.display().to_string(),
            vault_exists: false,
            note_count: 0,
            notes: Vec::new(),
        });
    }
    let mut notes = Vec::new();
    collect_markdown_notes(&vault, &vault, &mut notes)?;
    notes.sort_by(|left, right| left.relative_path.cmp(&right.relative_path));
    Ok(super::model::MarkdownNoteCatalogSnapshot {
        vault_path: vault.display().to_string(),
        vault_exists: true,
        note_count: notes.len(),
        notes,
    })
}

/// A narrow projection for the optional local bridge: present, owner-confirmed facts only.
pub(crate) fn bridge_relevant_facts(
    canonical_path: &Path, question: &str,
) -> Result<Vec<String>, String> {
    use std::io::Read;
    const MAX_RECORD_BYTES: u64 = 8 * 1024 * 1024;
    let mut content = String::new();
    match fs::File::open(canonical_path) {
        Ok(file) => {
            file.take(MAX_RECORD_BYTES + 1).read_to_string(&mut content)
                .map_err(|_| "No pude consultar el archivo de memoria actual.")?;
            if content.len() as u64 > MAX_RECORD_BYTES { return Err("La memoria supera el límite de consulta del puente.".into()); }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(_) => return Err("No pude abrir la memoria actual.".into()),
    }
    let refs = graph_references_from_source(&content)?;
    let eligible: HashSet<&str> = refs.iter().filter(|entry| {
        entry.evidence_use == MemoryGraphEvidenceUse::OwnerConfirmedContent
            && entry.lifecycle.accessibility != super::model::MemoryAccessibilityState::Dormant
            && entry.lifecycle.retention != super::model::MemoryRetentionState::DeletionScheduled
            && !entry.lifecycle.suppressed && !entry.lifecycle.archived
    }).map(|entry| entry.lifecycle.record_id.as_str()).collect();
    let records: Vec<MemorySession> = serde_json::from_str(&content).map_err(|_| "La memoria no es válida.")?;
    let tokens = bridge_terms(question);
    if tokens.is_empty() { return Ok(vec![]); }
    let mut ranked = Vec::new();
    for row in records {
        if !eligible.contains(row.id.as_str()) { continue; }
        let Some(body) = row.summary.as_deref().filter(|value| !value.trim().is_empty()) else { continue; };
        let text: String = format!("{}: {}", row.intention, body).chars().take(520).collect();
        let subject = bridge_terms(&row.intention);
        let terms = bridge_terms(&text);
        let matches = tokens.intersection(&terms).count();
        let title_matches = tokens.intersection(&subject).count();
        if matches >= 2 || (matches == 1 && title_matches == 1 && tokens.len() <= 2) {
            ranked.push((title_matches * 2 + matches, text));
        }
    }
    ranked.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    ranked.dedup_by(|a,b| a.1 == b.1);
    Ok(ranked.into_iter().take(4).map(|(_, text)| text).collect())
}

fn bridge_terms(input: &str) -> HashSet<String> {
    const COMMON: &[&str] = &["cual","cuales","como","donde","puedes","podes","tienes","tenes","sobre","cuanto","dime","contame","dice","para","porque","esto","esta","dijo","segun","tiene","cuenta","memoria","recuerdo","recuerdos","sabes","sabe","usar","usaba","para","quien"];
    let normalized: String = input.to_lowercase().chars().map(|c| match c {
        'á'=>'a','é'=>'e','í'=>'i','ó'=>'o','ú'|'ü'=>'u', _=>c,
    }).collect();
    normalized.split(|c: char| !c.is_alphanumeric()).filter(|word| word.len() >= 4 && !COMMON.contains(word))
        .take(64).map(str::to_owned).collect()
}

#[cfg(test)]
#[test]
fn bridge_reads_only_relevant_confirmed_current_facts_without_writing() {
    let file = std::env::temp_dir().join(format!("ceqia-bridge-test-{}.json", uuid::Uuid::new_v4()));
    let record = |id: &str, kind: &str, state: &str, access: &str, title: &str, summary: &str| {
        serde_json::json!({
            "id":id,"kind":kind,"intention":title,"summary":summary,
            "startedAt":"2026-08-06T00:00:00Z","memoryType":"semantic","source":"Ficha ficticia",
            "memoryStatus":state,"accessibilityStatus":access,"accessibilityUpdatedAt":"2026-08-06T00:00:00Z"
        })
    };
    let bytes = serde_json::to_vec(&vec![
        record("uno","Enseñanza","confirmed","accessible","Faro Mirlo","El color es nácar."),
        record("dos","Enseñanza","conflict","accessible","Faro Mirlo","NO DEBE LEER CONFLICTO"),
        record("tres","Enseñanza","confirmed","dormant","Faro Mirlo","NO DEBE LEER DORMIDO"),
        record("cuatro","Conversación","confirmed","accessible","Faro Mirlo","NO DEBE LEER CONVERSACIÓN"),
        record("cinco","Enseñanza","confirmed","accessible","Plaza Tetira","Cerrada por reformas.")
    ]).unwrap();
    fs::write(&file, &bytes).unwrap();
    let facts = bridge_relevant_facts(&file, "¿De qué color es el faro Mirlo?").unwrap();
    assert_eq!(facts, vec!["Faro Mirlo: El color es nácar."]);
    assert!(bridge_relevant_facts(&file, "¿Qué sabes de robótica?").unwrap().is_empty());
    assert_eq!(fs::read(&file).unwrap(), bytes);
    fs::remove_file(&file).unwrap();
}

/// The reviewed prompt is an upper bound. Do not expose additional matching records.
pub(crate) fn contrast_sources(
    root: &Path, subject: &str, cards: &[(String, String)],
) -> Result<Vec<(usize, String, String, String)>, String> {
    use std::io::Read;
    const WAIT: &str = "Necesito fichas actuales, confirmadas y autorizadas en este turno para ese asunto.";
    if cards.is_empty() || cards.len() > 4 { return Err(WAIT.into()); }
    let path = root.join("memory/records.json");
    let meta = fs::symlink_metadata(&path).map_err(|_| WAIT)?;
    if !meta.is_file() || meta.file_type().is_symlink() { return Err(WAIT.into()); }
    let mut text = String::new();
    fs::File::open(path).map_err(|_| WAIT)?.take(8*1024*1024+1)
        .read_to_string(&mut text).map_err(|_| WAIT)?;
    if text.len() > 8*1024*1024 { return Err(WAIT.into()); }
    let refs = graph_references_from_source(&text).map_err(|_| WAIT)?;
    let records: Vec<MemorySession> = serde_json::from_str(&text).map_err(|_| WAIT)?;
    let mut result = Vec::new();
    for row in records {
        if row.intention.to_lowercase() != subject.to_lowercase() || row.kind != "Enseñanza"
            || row.memory_type.as_deref() != Some("semantic")
            || row.memory_status.as_deref() != Some("confirmed") { continue; }
        let reference = refs.iter().find(|e| e.lifecycle.record_id == row.id).ok_or(WAIT)?;
        let life = &reference.lifecycle;
        if reference.evidence_use != MemoryGraphEvidenceUse::OwnerConfirmedContent
            || life.accessibility == super::model::MemoryAccessibilityState::Dormant
            || life.retention == super::model::MemoryRetentionState::DeletionScheduled
            || life.suppressed || life.archived { continue; }
        let fact = row.summary.ok_or(WAIT)?;
        let index = cards.iter().position(|(t,v)| t == &row.intention && v == &fact).ok_or(WAIT)?;
        result.push((index+1,row.id,row.intention,fact));
    }
    result.sort();
    let expected = cards.iter().filter(|(t,_)| t.to_lowercase() == subject.to_lowercase()).count();
    if result.is_empty() || result.len() != expected || result.windows(2).any(|p| p[0].0 == p[1].0) {
        return Err(WAIT.into());
    }
    Ok(result)
}

/// A rule may be used only when its exact eligible source was reviewed this turn.
/// Other eligible matches can veto a decision but are never quoted.
pub(crate) fn reviewed_criterion(root: &Path, titles: &[(String, Option<String>)], topic: &str) -> Result<String, String> {
    use std::io::Read;
    const MISSING: &str = "Necesito una ficha confirmada y autorizada en este turno con tu criterio para ese tema.";
    let prefix = format!("criterio para {}: ", topic.to_lowercase());
    let label = prefix.trim_end_matches(": ");
    if topic.is_empty() || !titles.iter().any(|(t, summary)| match summary {
        Some(_) => t.to_lowercase() == label,
        None => t.to_lowercase().starts_with(&prefix),
    }) {
        return Err(MISSING.into());
    }
    let path = root.join("memory/records.json");
    let meta = fs::symlink_metadata(&path).map_err(|_| MISSING)?;
    if !meta.is_file() || meta.file_type().is_symlink() { return Err(MISSING.into()); }
    let mut content = String::new();
    fs::File::open(path).map_err(|_| MISSING)?.take(8*1024*1024+1)
        .read_to_string(&mut content).map_err(|_| MISSING)?;
    if content.len() > 8*1024*1024 { return Err(MISSING.into()); }
    let references = graph_references_from_source(&content).map_err(|_| MISSING)?;
    let records: Vec<MemorySession> = serde_json::from_str(&content).map_err(|_| MISSING)?;
    let mut eligible = Vec::new();
    // Graph nodes are sorted by ID, while records retain insertion order.
    let by_id: std::collections::HashMap<_, _> = references.iter()
        .map(|r| (r.lifecycle.record_id.as_str(), r)).collect();
    for record in &records {
        let reference = by_id.get(record.id.as_str()).ok_or(MISSING)?;
        if reference.lifecycle.retention == super::model::MemoryRetentionState::DeletionScheduled {
            continue;
        }
        if record.memory_status.as_deref() != Some("confirmed") { continue; }
        let title = record.intention.to_lowercase();
        if record.kind == "Conversación" && title.starts_with(&prefix)
            && reference.evidence_use == MemoryGraphEvidenceUse::EpisodeOnly {
            eligible.push((record.intention.clone(), None));
        } else if record.kind == "Enseñanza" && title == label
            && record.memory_type.as_deref() == Some("preference")
            && reference.has_declared_source
            && reference.lifecycle.retrieval_policy == MemoryRetrievalPolicy::Eligible {
            let value = record.summary.clone().ok_or(MISSING)?;
            eligible.push((record.intention.clone(), Some(value)));
        }
    }
    let (title, value) = eligible.iter().find(|item| titles.contains(item)).ok_or(MISSING)?;
    if eligible.len() > 1 {
        return Err("Hay varias fichas vigentes para el mismo criterio. Indicá la medida que querés comparar.".into());
    }
    Ok(match value {
        Some(value) => format!("{title}: {value}"),
        None => title.clone(),
    })
}
