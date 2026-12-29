//! Local alias and relationship resolution for text, avatar and voice. Never treats the model's words as evidence.
use super::model::{
    MemoryAccessibilityState, MemoryGraphEvidenceUse, MemoryRetentionState, MemorySession,
};
use regex::Regex;
use std::{
    collections::{BTreeSet, HashMap},
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::LazyLock,
};
static QUERY: LazyLock<Regex> = LazyLock::new(|| {
    let source: String = serde_json::from_str(include_str!(
        "../../../../Frontend/src/core/conversation/alias-query.json"
    ))
    .unwrap();
    Regex::new(&format!("(?i){}", source.replace("@role@", &FORMS.role))).unwrap()
});
struct Forms {
    name: Regex,
    label: Regex,
    explicit: Regex,
    role: String,
    relation: Regex,
    relative: Regex,
    taught_relation: Regex,
}
static FORMS: LazyLock<Forms> = LazyLock::new(|| {
    let forms: HashMap<String, String> = serde_json::from_str(include_str!(
        "../../../../Frontend/src/core/memory/alias-forms.json"
    ))
    .unwrap();
    let pattern = |key: &str| {
        Regex::new(&format!(
            "(?i){}",
            forms[key].replace("@role@", &forms["role"])
        ))
        .unwrap()
    };
    Forms {
        name: Regex::new(&forms["name"]).unwrap(),
        label: pattern("label"),
        explicit: pattern("explicit"),
        role: forms["role"].clone(),
        relation: pattern("relation"),
        relative: pattern("relative"),
        taught_relation: Regex::new(&format!(r"(?i)^relaci[oó]n: ({})[.!]?$", forms["role"]))
            .unwrap(),
    }
});
static RECENT: LazyLock<Regex> = LazyLock::new(|| {
    let prefix = format!(
        r"^(?i:(?:ayer |hoy )?(?:habl[eé] con|vi a|llam[eé] a|estuve con|me reun[ií] con)) ((?i:{})|",
        FORMS.role
    );
    Regex::new(
        &(prefix
            + r"\p{Lu}[\p{L}'-]{1,39}(?: (?:de |del |de la )?\p{Lu}[\p{L}'-]{1,39}){0,3})[.!]?$"),
    )
    .unwrap()
});
static TAUGHT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)^(?:apodo|alias)(?:: | es )[«"“]?([\p{L}][\p{L}'-]{1,39})[»"”]?[.!]?$"#)
        .unwrap()
});
pub(crate) fn is_question(text: &str) -> bool {
    QUERY.is_match(text.trim()) || autobiography::matches(text)
}
static TOPIC_BREAK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^(?:otro tema|cambiando de tema)[,:]? ").unwrap());
fn subject(message: &str, history: &[String]) -> Option<String> {
    for text in std::iter::once(message).chain(history.iter().rev().map(String::as_str)) {
        let Some(query) = QUERY.captures(text.trim()) else {
            return RECENT.captures(text.trim()).map(|c| c[1].to_lowercase());
        };
        if let Some(name) = query.iter().skip(1).flatten().next() {
            let name = name.as_str().to_lowercase();
            if !matches!(name.as_str(), "él" | "el" | "ella" | "esa persona") {
                return Some(name);
            }
        }
        if TOPIC_BREAK.is_match(text.trim()) {
            return None;
        }
    }
    None
}
#[derive(Debug, Clone)]
struct Card {
    id: String,
    title: String,
    summary: Option<String>,
    person: String,
    label: String,
}
fn declaration(title: &str, value: Option<&str>) -> Option<(String, String)> {
    let (person, alias) = if let Some(value) = value {
        (
            title.to_string(),
            FORMS
                .taught_relation
                .captures(value.trim())
                .or_else(|| TAUGHT.captures(value.trim()))?[1]
                .to_string(),
        )
    } else if let Some(c) = FORMS.relative.captures(title.trim()) {
        (c[2].to_string(), c[1].to_lowercase())
    } else {
        let c = FORMS
            .relation
            .captures(title.trim())
            .or_else(|| FORMS.label.captures(title.trim()))
            .or_else(|| FORMS.explicit.captures(title.trim()))?;
        (c[1].to_string(), c[2].to_string())
    };
    let alias = if alias.contains(' ') {
        alias.to_lowercase()
    } else {
        alias
    };
    FORMS.name.is_match(&person).then_some((person, alias))
}
mod autobiography;
mod personal;
struct Source {
    id: String,
    title: String,
    summary: Option<String>,
}
impl Source {
    fn card(&self, person: String, label: String) -> Card {
        Card {
            id: self.id.clone(),
            title: self.title.clone(),
            summary: self.summary.clone(),
            person,
            label,
        }
    }
}
fn sources(root: &Path) -> Result<Vec<Source>, ()> {
    let path = root.join("memory/records.json");
    if !fs::symlink_metadata(&path).map_err(|_| ())?.is_file() {
        return Err(());
    }
    let mut raw = String::new();
    fs::File::open(path)
        .map_err(|_| ())?
        .take(8 * 1024 * 1024 + 1)
        .read_to_string(&mut raw)
        .map_err(|_| ())?;
    if raw.len() > 8 * 1024 * 1024 {
        return Err(());
    }
    let records: Vec<MemorySession> = serde_json::from_str(&raw).map_err(|_| ())?;
    let refs = super::graph_references_from_source(&raw).map_err(|_| ())?;
    let index: HashMap<_, _> = refs
        .iter()
        .map(|r| (r.lifecycle.record_id.as_str(), r))
        .collect();
    let mut sources = Vec::new();
    for row in records {
        if row.memory_status.as_deref() != Some("confirmed") {
            continue;
        }
        let node = index.get(row.id.as_str()).ok_or(())?;
        let life = &node.lifecycle;
        if life.suppressed
            || life.archived
            || life.accessibility == MemoryAccessibilityState::Dormant
            || life.retention == MemoryRetentionState::DeletionScheduled
        {
            continue;
        }
        let summary = match row.kind.as_str() {
            "Conversación" if node.evidence_use == MemoryGraphEvidenceUse::EpisodeOnly => None,
            "Enseñanza"
                if row.memory_type.as_deref() == Some("semantic")
                    && node.evidence_use == MemoryGraphEvidenceUse::OwnerConfirmedContent =>
            {
                Some(row.summary.ok_or(())?)
            }
            _ => continue,
        };
        sources.push(Source {
            id: row.id,
            title: row.intention,
            summary,
        });
    }
    Ok(sources)
}
fn selection(root: &Path, key: &str, message: &str) -> Result<(Vec<Card>, Option<Answer>), ()> {
    let sources = sources(root)?;
    let mut known = vec![];
    let mut people = BTreeSet::new();
    for row in &sources {
        let Some((person, alias)) = declaration(&row.title, row.summary.as_deref()) else {
            continue;
        };
        let full = person.to_lowercase();
        if full == key || alias.to_lowercase() == key || full.split_whitespace().next() == Some(key)
        {
            people.insert(full);
        }
        known.push(row.card(person, alias));
    }
    if let Some(result) = personal::select(&sources, &known, key, message) {
        return Ok(result);
    }
    // Expand only an unambiguous person by exact full name, never by first name.
    Ok((
        known
            .into_iter()
            .filter(|c| {
                let full = c.person.to_lowercase();
                people.contains(&full)
                    && (people.len() == 1
                        || c.label.to_lowercase() == key
                        || full == key
                        || full.split_whitespace().next() == Some(key))
            })
            .take(5)
            .collect(),
        None,
    ))
}
#[tauri::command]
pub(crate) fn alias_preview(
    app: tauri::AppHandle,
    message: String,
    history: Vec<String>,
) -> Result<Vec<String>, String> {
    if history.len() > 10 || !is_question(&message) {
        return Ok(vec![]);
    }
    let root = crate::util::ceqia_data_root_path(&app)?;
    let (cards, _) = if autobiography::matches(&message) {
        autobiography::select(&root, &message, &history)
    } else if let Some(key) = subject(&message, &history) {
        selection(&root, &key, &message)
    } else {
        return Ok(vec![]);
    }
    .unwrap_or_default();
    if cards.len() > 4 {
        return Ok(vec![]);
    }
    Ok(cards.into_iter().map(|c| c.id).collect())
}
pub(crate) struct Answer {
    pub text: String,
    pub kind: &'static str,
    pub used: bool,
}
fn ask(text: &str) -> Answer {
    Answer {
        text: text.into(),
        kind: "alias-uncertain",
        used: false,
    }
}
pub(crate) fn answer(
    message: &str,
    payload: &str,
    history_count: usize,
    memory_count: usize,
    reviewed: Vec<(String, Option<String>)>,
    root: impl FnOnce() -> Result<PathBuf, String>,
) -> Answer {
    let history: Vec<String> = payload
        .split("\n\n")
        .next()
        .and_then(|s| {
            s.strip_prefix("HISTORIAL LOCAL AUTORIZADO · SOLO MENSAJES DEL PROPIETARIO\n")
        })
        .and_then(|s| {
            s.lines()
                .map(|line| {
                    serde_json::from_str::<String>(line.strip_prefix("Carlos Nuñez: ")?).ok()
                })
                .collect::<Option<Vec<_>>>()
        })
        .filter(|h| h.len() == history_count)
        .unwrap_or_default();
    let temporal = autobiography::matches(message);
    let key = if temporal {
        None
    } else {
        subject(message, &history)
    };
    if !temporal && key.is_none() {
        return ask("¿A quién te referís? Decime su nombre completo o apodo. No tengo un referente claro en el historial autorizado.");
    };
    if reviewed.is_empty() || reviewed.len() != memory_count {
        if temporal {
            return ask("No encuentro un episodio autorizado para ese período. Indicá la fecha completa y revisá los recuerdos y el historial incluidos.");
        }
        return ask("No tengo una coincidencia suficientemente precisa en las fichas autorizadas. ¿Podés indicar el nombre completo y revisar los recuerdos incluidos?");
    }
    let Some((cards, derived)) = root().ok().and_then(|p| match key {
        Some(key) => selection(&p, &key, message).ok(),
        None => autobiography::select(&p, message, &history).ok(),
    }) else {
        return ask("No pude verificar las fichas actuales. ¿Podés revisar los recuerdos?");
    };
    if cards.len() > 4
        || cards.len() != reviewed.len()
        || !cards
            .iter()
            .zip(&reviewed)
            .all(|(c, (t, s))| c.title == *t && c.summary == *s)
    {
        return ask("Las fichas disponibles no coinciden con la revisión. Volvé a revisar el mensaje antes de identificar a la persona.");
    }
    if let Some(answer) = derived {
        return answer;
    }
    let people: BTreeSet<_> = cards.iter().map(|c| c.person.as_str()).collect();
    let relations: BTreeSet<_> = cards
        .iter()
        .filter(|c| c.label.starts_with("mi "))
        .map(|c| c.label.as_str())
        .collect();
    let aliases: BTreeSet<_> = cards
        .iter()
        .filter(|c| !c.label.starts_with("mi "))
        .map(|c| c.label.to_lowercase())
        .collect();
    let lines = cards
        .iter()
        .enumerate()
        .map(|(i, c)| {
            if let Some(role) = c.label.strip_prefix("mi ") {
                format!("{} figura como tu {} [F{}].", c.person, role, i + 1)
            } else {
                format!("{} figura como «{}» [F{}].", c.person, c.label, i + 1)
            }
        })
        .collect::<Vec<_>>()
        .join(" ");
    let (text, kind) = if people.len() > 1 {
        (format!("Hay varias coincidencias. {lines} ¿A quién te referís? Respondé «Me refiero a» y su nombre completo."),"alias-choice")
    } else if relations.len() > 1 {
        (
            format!("{lines} Hay varios vínculos registrados. ¿Cuál corresponde acá?"),
            "alias-choice",
        )
    } else if aliases.len() > 1 {
        (
            format!("{lines} No sé qué apodo preferís usar. ¿Cuál corresponde acá?"),
            "alias-choice",
        )
    } else {
        (
            format!("Según las fichas que revisaste, {lines}"),
            "alias-resolved",
        )
    };
    Answer {
        text,
        kind: match (relations.is_empty(), kind) {
            (false, "alias-choice") => "relation-choice",
            (false, _) => "relation-resolved",
            _ => kind,
        },
        used: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn family_denial_blocks_the_deduction_and_event_lookup() {
        let rows = [
            "Ana López es mi hermana",
            "Pablo Ruiz es el esposo de Ana López",
            "Pablo Ruiz ya no es el esposo de Ana López",
            "Pablo Ruiz nació el 2 de mayo de 2001",
        ]
        .map(|title| Source {
            id: title.to_string(),
            title: title.to_string(),
            summary: None,
        });
        let known = [rows[0].card("Ana López".into(), "mi hermana".into())];
        let (cards, reply) =
            personal::select(&rows, &known, "mi cuñado", "¿Cuándo nació mi cuñado?").unwrap();
        assert_eq!(cards.len(), 3);
        let reply = reply.unwrap();
        assert_eq!(reply.kind, "relation-choice");
        assert!(reply.text.contains("niega") && !reply.text.contains("2001"));
    }

    #[test]
    fn family_events_require_authorized_path_and_real_calendar_dates() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(root.join("memory")).unwrap();
        let titles = [
            "Mi hermana es Ana López",
            "El esposo de Ana López es Pablo Ruiz",
            "Pablo Ruiz se graduó el 8 de mayo de 2023",
            "Pablo Ruiz se graduó el 29 de febrero de 2023",
            "Pablo Ruiz se graduó el 9 de mayo de 2023",
            "Raúl Vega es el esposo de Ana López",
            "Mi hermana es Elisa Díaz",
        ];
        let save = |n: usize| {
            let records:Vec<_>=titles.iter().take(n).enumerate().map(|(i,title)|serde_json::json!({
                "id":format!("id{i}"),"kind":"Conversación","memoryType":"episodic",
                "memoryStatus":"confirmed","intention":title,"startedAt":"2026-11-01T00:00:00Z","source":"owner"
            })).collect();
            fs::write(
                root.join("memory/records.json"),
                serde_json::to_vec(&records).unwrap(),
            )
            .unwrap();
        };
        let ask = |message: &str, ids: &[usize]| {
            assert!(is_question(message));
            answer(
                message,
                "",
                0,
                ids.len(),
                ids.iter().map(|&i| (titles[i].into(), None)).collect(),
                || Ok(root.clone()),
            )
        };
        let question = "¿Cómo se llama el esposo de mi hermana?";
        save(1);
        assert!(ask(question, &[0]).text.contains("Falta una ficha"));
        save(4);
        assert!(!ask(question, &[1]).used);
        let answer = ask(question, &[0, 1]);
        assert!(answer.text.contains("tu cuñado") && answer.text.contains("[F2]"));
        let event = "¿Cuándo se graduó mi cuñado?";
        let reply = ask(event, &[0, 1, 2]);
        assert_eq!(reply.kind, "event-resolved");
        assert!(reply.text.contains("8 de mayo de 2023 [F3]"));
        assert_eq!(
            subject("¿Cuándo se graduó él?", &[question.into()]).as_deref(),
            Some("el esposo de mi hermana")
        );
        save(5);
        assert!(!ask(event, &[0, 1, 2]).used);
        assert_eq!(ask(event, &[0, 1, 2, 4]).kind, "event-choice");
        save(6);
        assert_eq!(ask(question, &[0, 1, 5]).kind, "relation-choice");
        save(7);
        assert_eq!(ask(question, &[0, 6]).kind, "relation-choice");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn role_queries_and_topic_boundaries() {
        for question in [
            "¿Quién es mi hermana?",
            "como se llama mi hermana",
            "¿Y mi hermana?",
            "Hablame de mi hermana",
            "Cambiando de tema, ¿quién es mi hermana?",
        ] {
            assert_eq!(subject(question, &[]).as_deref(), Some("mi hermana"));
        }
        assert_eq!(
            subject("¿Y ella?", &["Hablé con mi hermana".into()]).as_deref(),
            Some("mi hermana")
        );
        let h = ["¿Quién es mi amigo?".into()];
        assert_eq!(subject("Otro tema, ¿y ella?", &h), None);
        assert_eq!(
            subject("¿Y ella?", &[h[0].clone(), "¿Cuánto es 7 + 5?".into()]),
            None
        );
        assert_eq!(
            subject("¿Qué relación tengo con Luz Díaz?", &h).as_deref(),
            Some("luz díaz")
        );
        assert!(!is_question("¿Quién es mi amigo imaginario?"));
        for title in [
            "Mi hermana es Luz Díaz",
            "Luz Díaz es mi hermana.",
            "Mi hermana se llama Luz Díaz",
        ] {
            assert_eq!(
                declaration(title, None),
                Some(("Luz Díaz".into(), "mi hermana".into()))
            );
        }
        assert_eq!(
            declaration("Luz Díaz", Some("Relación: mi hermana")),
            declaration("Luz Díaz es mi hermana", None)
        );
        for title in [
            "Luz Díaz no es mi hermana",
            "Mi hermana es Luz",
            "¿Luz Díaz es mi hermana?",
            "Mi hermana es Luz Díaz o Ana",
        ] {
            assert_eq!(declaration(title, None), None);
        }
    }

    #[test]
    fn history_is_scoped_to_the_current_person() {
        assert_eq!(
            subject("¿Y ella?", &["Ayer hablé con Majo".into()]).as_deref(),
            Some("majo")
        );
        assert_eq!(
            declaration("El apodo de María López es Majo.", None)
                .unwrap()
                .1,
            "Majo"
        );
        assert!(declaration("¿A Luis Campos le dicen Lucho?", None).is_none());
        assert!(declaration("Luis Campos no se llama Lucho", None).is_none());
        let previous = vec![
            "¿Quién es Lucho?".to_string(),
            "Me refiero a Luis Campos".into(),
        ];
        assert_eq!(subject("¿Y él?", &previous).as_deref(), Some("luis campos"));
        assert_eq!(subject("¿De quién hablábamos?", &[]), None);
        assert_eq!(
            subject(
                "¿Y ella?",
                &["¿Quién es Majo?".into(), "Cambiemos de tema".into()]
            ),
            None
        );
        assert_eq!(
            subject("¿Qué recuerdas de Majo?", &previous).as_deref(),
            Some("majo")
        );
        assert!(!is_question("¿Quién es el responsable del pedido?"));
    }

    #[test]
    fn role_joins_only_exact_names_and_requires_every_reviewed_source() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(root.join("memory")).unwrap();
        let labels = [
            "Mi hermana es Ana López",
            "Ana López, alias Anita",
            "Ana Díaz, alias Anita",
        ];
        let records:Vec<_>=labels.iter().enumerate().map(|(i,title)|serde_json::json!({
            "id":format!("id{i}"),"kind":"Conversación","memoryType":"episodic",
            "memoryStatus":"confirmed","intention":title,"startedAt":"2026-11-01T00:00:00Z","source":"owner"
        })).collect();
        fs::write(
            root.join("memory/records.json"),
            serde_json::to_vec(&records).unwrap(),
        )
        .unwrap();
        let ask = |question: &str, labels: &[&str]| {
            answer(
                question,
                "",
                0,
                labels.len(),
                labels.iter().map(|t| (t.to_string(), None)).collect(),
                || Ok(root.clone()),
            )
        };
        let related = ask("Mi hermana", &labels[..2]);
        assert_eq!(related.kind, "relation-resolved");
        assert!(related.text.contains("tu hermana [F1]") && related.text.contains("Anita» [F2]"));
        assert!(!related.text.contains("Díaz"));
        assert!(!ask("¿Quién es mi hermana?", &labels[..1]).used);
        assert_eq!(ask("¿Quién es Anita?", &labels[1..]).kind, "alias-choice");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reviewed_aliases_only_and_conflicts_are_not_resolved_by_order() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir_all(root.join("memory")).unwrap();
        let labels = [
            "A Luis Fernández le dicen Lucho",
            "Luis Campos, alias Lucho",
        ];
        let records=labels.map(|title|serde_json::json!({"id":title.split_whitespace().next().unwrap(),"kind":"Conversación","memoryType":"episodic","memoryStatus":"confirmed","intention":title,"summary":"alias inventado","startedAt":"2026-11-01T00:00:00Z","source":"owner"}));
        let path = root.join("memory/records.json");
        std::fs::write(&path, serde_json::to_vec(&records).unwrap()).unwrap();
        let cards = labels.map(|t| (t.to_string(), None)).to_vec();
        let ask = |cards: Vec<(String, Option<String>)>| {
            answer("¿Quién es Lucho?", "", 0, cards.len(), cards, || {
                Ok(root.clone())
            })
        };
        assert_eq!(ask(cards.clone()).kind, "alias-choice");
        assert_eq!(ask(cards[..1].to_vec()).kind, "alias-uncertain");
        assert!(selection(&root, "inventado", "").unwrap().0.is_empty());
        let mut changed = records;
        changed[0]["memoryStatus"] = serde_json::json!("archived");
        std::fs::write(&path, serde_json::to_vec(&changed).unwrap()).unwrap();
        assert!(!ask(cards.clone()).used);
        assert_eq!(ask(cards[1..].to_vec()).kind, "alias-resolved");
        assert!(
            !answer("¿Quién es Lucho?", "", 0, 0, vec![], || panic!(
                "no access"
            ))
            .used
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}
