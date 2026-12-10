//! Protect factual actor questions from importing the interlocutor's name from the persona.
use regex::Regex;
use std::sync::LazyLock;

const MEMORY_HEADER: &str = "RECUERDOS LOCALES RECUPERADOS Y AUTORIZADOS\n";
pub(crate) const NO_SUPPORTED_ACTOR: &str =
    "No consta una fuente que respalde esa atribución en los recuerdos disponibles.";

static ACTOR_QUESTION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:^|¿|[,;:]\s*)qui[eé]n\s+(?:hizo|dijo|pidió|solicitó|ordenó|autorizó|encargó|corrigió|revisó|entregó|realizó|(?:tiene|tenía|debe|debía)\s+que|(?:es|era)\s+(?:el|la)\s+responsable)\b")
        .expect("direct actor question")
});
static OWNER_NAME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\bcarlos\b").expect("interlocutor name"));
static JSON_STRING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#""(?:[^"\\]|\\.)*""#).expect("serialized reference string"));

static CITATION_ENTRY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"^- \[F([1-3])\] ("(?:[^"\\]|\\.)*") "#).expect("numbered memory entry")
});
static CITATION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r" *\[(F[0-9]+(?:, *F[0-9]+)*)\]").expect("memory citation"));

fn citation_index(token: &str) -> Option<usize> {
    let index = token
        .trim()
        .strip_prefix('F')?
        .parse::<usize>()
        .ok()?
        .checked_sub(1)?;
    (index < 3).then_some(index)
}

fn memory_section(payload: &str) -> Option<&str> {
    payload
        .split("\n\n")
        .take_while(|section| !section.starts_with("MENSAJE ACTUAL\n"))
        .find_map(|section| section.strip_prefix(MEMORY_HEADER))
}

pub(crate) fn render_memory_citations(
    question: &str,
    payload: &str,
    answer: &str,
    full_context: bool,
) -> String {
    let mut titles = [None, None, None];
    let mut provisional = [false; 3];
    let mut comparable = Vec::new();
    let mut historical_gaps = Vec::new();
    let memory = memory_section(payload).unwrap_or_default();
    for line in memory.lines() {
        if let Some(entry) = CITATION_ENTRY.captures(line) {
            let slot = usize::from(entry[1].as_bytes()[0] - b'1');
            titles[slot] = serde_json::from_str::<String>(&entry[2]).ok();
            let status = &line[entry.get(0).unwrap().end()..];
            provisional[slot] = status.starts_with("[TEMA SIN CONFIRMACIÓN");
            if status.starts_with("[VIGENCIA HISTÓRICA SIN RESPALDO] ") {
                historical_gaps.push(slot);
            }
            if status.starts_with("[CONFLICTO DEL DATO PEDIDO] ") && !comparable.contains(&slot) {
                comparable.push(slot);
            }
        }
    }
    if titles.iter().all(Option::is_none) {
        return answer.to_owned();
    }
    let citation = |index: usize| {
        titles[index].as_ref().map(|title| {
            format!(
                "(ficha {} «{}»)",
                index + 1,
                title.replace(['\r', '\n'], " ")
            )
        })
    };
    if full_context && question.trim_end().ends_with('?') && question.matches('?').count() == 1 {
        if memory.starts_with("FECHA HISTÓRICA INDETERMINADA\n") {
            return "¿Para qué día exacto querés comprobar la vigencia? Indicá una fecha de calendario válida.".into();
        }
        if memory.starts_with("VIGENCIA HISTÓRICA SIN RESPALDO\n") {
            let references = historical_gaps.into_iter().filter_map(citation).collect::<Vec<_>>();
            let suffix = if references.is_empty() { String::new() } else { format!(" {}", references.join(" ")) };
            return format!("No consta qué dato estaba vigente en la fecha consultada{suffix}.");
        }
    }
    if full_context
        && comparable.len() >= 2
        && question.trim_end().ends_with('?')
        && question.matches('?').count() == 1
    {
        let references = comparable
            .into_iter()
            .filter_map(citation)
            .collect::<Vec<_>>();
        if references.len() >= 2 {
            return format!(
                "Hay versiones distintas y ninguna está confirmada {}.",
                references.join(" ")
            );
        }
    }
    let mentions_other = CITATION.captures_iter(answer).any(|group| {
        group[1]
            .split(',')
            .filter_map(citation_index)
            .any(|index| index > 1)
    });
    // El recuperador ya ordenó las fichas. Una pareja provisional en primer lugar
    // permite explicar el desacuerdo sin que el modelo elija entre sus versiones.
    if full_context
        && question.trim_end().ends_with('?')
        && question.matches('?').count() == 1
        && provisional[0]
        && provisional[1]
        && titles[0].is_some()
        && titles[0] == titles[1]
        && (provisional[2] || titles[2] != titles[0])
        && !mentions_other
    {
        return format!(
            "Hay versiones distintas y ninguna está confirmada {} {}.",
            citation(0).unwrap(),
            citation(1).unwrap()
        );
    }
    CITATION
        .replace_all(answer, |matched: &regex::Captures<'_>| {
            if !full_context {
                return String::new();
            }
            let mut refs = matched[1]
                .split(',')
                .filter_map(citation_index)
                .filter_map(citation)
                .peekable();
            if refs.peek().is_none() {
                return String::new();
            }
            format!(" {}", refs.collect::<Vec<_>>().join(" "))
        })
        .into_owned()
}

pub(crate) fn unsupported_owner_name(question: &str, payload: &str, answer: &str) -> bool {
    if !ACTOR_QUESTION.is_match(question.trim()) || !OWNER_NAME.is_match(answer) {
        return false;
    }
    memory_section(payload).is_some_and(|memory| !memory.lines().any(memory_text_mentions_owner))
}

fn memory_text_mentions_owner(line: &str) -> bool {
    let ordinary;
    let line = if let Some(prefix) = CITATION_ENTRY.find(line) {
        let content = &line[prefix.end()..];
        ordinary = format!(
            "- {}",
            content
                .strip_prefix("[CONFLICTO DEL DATO PEDIDO] ")
                .unwrap_or(content)
        );
        &ordinary
    } else {
        line
    };
    let Some((_, body)) = line
        .strip_prefix("- [")
        .and_then(|line| line.split_once("] "))
    else {
        return false;
    };
    // A generic memory starts with a quoted title and then the quoted evidence.
    // Reported conversation starts with an unquoted speaker label and then its evidence.
    let evidence_index = usize::from(body.starts_with('"'));
    JSON_STRING
        .find_iter(body)
        .nth(evidence_index)
        .and_then(|value| serde_json::from_str::<String>(value.as_str()).ok())
        .is_some_and(|text| OWNER_NAME.is_match(&text))
}

#[cfg(test)]
mod tests {
    use super::*;

    const QUESTION: &str = "En el proyecto Fósforo, ¿quién pidió la revisión del acta?";

    #[test]
    fn historical_gap_cites_only_the_authorized_related_records() {
        let reviewed = payload(concat!(
            "VIGENCIA HISTÓRICA SIN RESPALDO\n",
            "- [F1] \"Acta posterior\" [VIGENCIA HISTÓRICA SIN RESPALDO] \"Sin fecha aplicable\"\n",
            "- [F2] \"Otro asunto\" [HECHO] \"Sin relación\""
        ));
        let question = "¿Cuál era la sala de la reunión Sol el 9 de marzo de 2025?";
        assert_eq!(
            render_memory_citations(question, &reviewed, "LIMA-34 [F2].", true),
            "No consta qué dato estaba vigente en la fecha consultada (ficha 1 «Acta posterior»)."
        );
        assert_eq!(render_memory_citations(question, &reviewed, "No consta [F1].", false), "No consta.");
        let invalid = reviewed.replace("VIGENCIA HISTÓRICA SIN RESPALDO\n", "FECHA HISTÓRICA INDETERMINADA\n");
        assert!(render_memory_citations(question, &invalid, "LIMA-34.", true).contains("día exacto"));
    }

    fn payload(note: &str) -> String {
        format!("{MEMORY_HEADER}{note}\n\nMENSAJE ACTUAL\nCarlos Nuñez → Nyxia:\n{QUESTION}")
    }

    #[test]
    fn citations_resolve_only_against_authorized_entries() {
        let reviewed = payload(concat!(
            "- [F1] \"Acta de la reunión\" [HECHO ENSEÑADO Y CONFIRMADO] \"Acta\": \"Fue en junio.\"\n",
            "- [F2] \"Ficha de Carlos\" [RECUERDO LOCAL] \"Nota\": \"No consta quién lo hizo.\""
        ));
        assert_eq!(
            render_memory_citations("¿En qué mes?", &reviewed, "Junio [F1]. [F9]", true),
            "Junio (ficha 1 «Acta de la reunión»)."
        );
        assert_eq!(
            render_memory_citations("¿En qué mes?", &reviewed, "Junio [F1].", false),
            "Junio."
        );
        assert!(unsupported_owner_name(
            QUESTION,
            &reviewed,
            "Lo hizo Carlos [F2]."
        ));
    }

    #[test]
    fn provisional_pair_explains_conflict_and_links_both_entries() {
        let reviewed = payload(concat!(
            "- [F1] \"Acta\" [TEMA SIN CONFIRMACIÓN] \"Versión A\"\n",
            "- [F2] \"Acta\" [TEMA SIN CONFIRMACIÓN] \"Versión B\"\n",
            "- [F3] \"Entrega confirmada\" [HECHO] \"Acta\""
        ));
        let explanation = render_memory_citations("¿En qué mes?", &reviewed, "No consta.", true);
        assert!(explanation.contains("versiones distintas"));
        assert!(explanation.contains("ficha 1") && explanation.contains("ficha 2"));
        let direct = render_memory_citations("¿En qué mes?", &reviewed, "Junio [F3].", true);
        assert_eq!(direct, "Junio (ficha 3 «Entrega confirmada»).");
        let multiple = render_memory_citations("Dos consultas", &reviewed, "Ver [F1, F2].", true);
        assert_eq!(multiple, "Ver (ficha 1 «Acta») (ficha 2 «Acta»).");
    }

    #[test]
    fn conflicting_values_can_come_from_two_different_titles() {
        let reviewed = payload(concat!(
            "- [F1] \"Acta de logística\" [CONFLICTO DEL DATO PEDIDO] [TEMA SIN CONFIRMACIÓN] \"Acta\"\n",
            "- [F2] \"Otro asunto\" [HECHO] \"No tiene relación\"\n",
            "- [F3] \"Registro de despacho\" [CONFLICTO DEL DATO PEDIDO] [TEMA SIN CONFIRMACIÓN] \"Registro\""
        ));
        let answer =
            render_memory_citations("¿Quién autorizó la entrega?", &reviewed, "Ana [F3].", true);
        assert!(answer.contains("versiones distintas"));
        assert!(answer.contains("Acta de logística") && answer.contains("Registro de despacho"));
        assert!(!answer.contains("Ana") && !answer.contains("Otro asunto"));
        assert_eq!(
            render_memory_citations("¿Quién autorizó?", &reviewed, "No consta [F1].", false),
            "No consta."
        );
    }

    #[test]
    fn attribution_blocks_the_captured_responses_without_using_the_message_speaker_label() {
        let payload = payload(
            r#"- [RECUERDO LOCAL] "Solicitud de Fósforo": "Todavía no consta quién la pidió"."#,
        );
        for response in [
            "Carlos pidió la revisión del acta del proyecto Fósforo.",
            "Carlos Nuñez pidió la revisión del acta del proyecto Fósforo.",
            "Carlos pidió saber quién solicitó la revisión. Según el recuerdo, Nicolás la pidió.",
        ] {
            assert!(
                unsupported_owner_name(QUESTION, &payload, response),
                "{response}"
            );
        }
        assert!(!unsupported_owner_name(QUESTION, &payload, "No consta."));
        assert!(!unsupported_owner_name(
            QUESTION,
            &payload,
            "Raquel pidió la revisión."
        ));
    }

    #[test]
    fn names_in_titles_source_labels_and_window_text_do_not_count_as_evidence() {
        let mut text = payload(
            r#"- [RECUERDO LOCAL] "Carpeta de Carlos": "Todavía no consta" · Fuente: "Notas de Carlos""#,
        );
        text.insert_str(
            text.find("\n\nMENSAJE ACTUAL").unwrap(),
            "\n\nVENTANA AUTORIZADA\nTítulo: \"Carlos pidió revisarla\"",
        );
        assert!(unsupported_owner_name(
            QUESTION,
            &text,
            "Carlos la solicitó."
        ));
    }

    #[test]
    fn an_explicit_name_in_the_reference_is_preserved() {
        for note in [
            r#"- [RECUERDO LOCAL] "Acta": "Carlos solicitó la revisión del acta"."#,
            r#"- [DECLARACIÓN DE CARLOS] Carlos declaró: "Carlos pidió la revisión"."#,
            r#"- [RECUERDO LOCAL] "Acta": "El autor escribió: \"Carlos pidió la revisión\".""#,
        ] {
            assert!(
                !unsupported_owner_name(QUESTION, &payload(note), "Carlos la pidió."),
                "{note}"
            );
        }
    }

    #[test]
    fn ordinary_conversation_and_questions_without_a_memory_section_keep_their_path() {
        assert!(!unsupported_owner_name(
            "¿Quién fue Carlos III?",
            "MENSAJE ACTUAL\nPregunta",
            "Carlos III fue rey."
        ));
        assert!(!unsupported_owner_name(
            "¿Quién fue Carlos III?",
            &payload("Sin evidencia"),
            "Carlos III fue rey."
        ));
        assert!(!unsupported_owner_name(
            QUESTION,
            "MENSAJE ACTUAL\nPregunta",
            "Carlos pidió la revisión."
        ));
    }
}
