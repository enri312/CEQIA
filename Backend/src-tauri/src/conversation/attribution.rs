//! Protect factual actor questions from importing the interlocutor's name from the persona.
use regex::Regex;
use std::sync::LazyLock;

const MEMORY_HEADER: &str = "RECUERDOS LOCALES RECUPERADOS Y AUTORIZADOS\n";
const COMPARISON_HEADER: &str = "COMPARACIÓN DE VIGENCIA ";
const TIMELINE_HEADER: &str = "CRONOLOGÍA DE VIGENCIA ";
const CITATION_LIMIT: usize = 4;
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
    Regex::new(r#"^- \[F([1-4])\] ("(?:[^"\\]|\\.)*") "#).expect("numbered memory entry")
});
static CITATION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r" *\[(F[0-9]+(?:, *F[0-9]+)*)\]").expect("memory citation"));

static TIMELINE_CITATION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"^- \[F([1-9][0-9]*)\] ("(?:[^"\\]|\\.)*") "#)
        .expect("numbered timeline entry")
});

fn citation_index(token: &str) -> Option<usize> {
    let index = token.trim().strip_prefix('F')?.parse::<usize>().ok()?.checked_sub(1)?;
    (index < CITATION_LIMIT).then_some(index)
}

/// Keep the original F numbers and ignore assistant summaries in episodes.
pub(crate) fn reviewed_aliases(payload:&str)->Vec<(String,Option<String>)> {
    let mut rows=Vec::new();
    for line in memory_section(payload).unwrap_or_default().lines() {
        let Some(c)=CITATION_ENTRY.captures(line) else {continue};
        if line.contains("(referencia recortada)") || c[1].parse::<usize>().ok()!=Some(rows.len()+1) {return vec![]}
        let Ok(title)=serde_json::from_str::<String>(&c[2]) else {return vec![]};
        let rest=&line[c.get(0).unwrap().end()..];
        if let Some(body)=rest.strip_prefix("[EPISODIO DE CONVERSACIÓN · NO ES UN HECHO VERIFICADO] Carlos dijo o preguntó: ") {
            if !body.starts_with(&c[2]) {return vec![]}
            rows.push((title,None));
        } else if let Some(body)=rest.strip_prefix("[HECHO ENSEÑADO Y CONFIRMADO] ").and_then(|s|s.strip_prefix(&c[2])).and_then(|s|s.strip_prefix(": ")) {
            let Some(value)=JSON_STRING.find(body).filter(|v|v.start()==0) else {return vec![]};
            let Ok(summary)=serde_json::from_str(value.as_str()) else {return vec![]};
            rows.push((title,Some(summary)));
        } else {return vec![]}
    }
    rows
}

pub(crate) fn reviewed_episode_titles(payload: &str) -> Vec<String> {
    let mut titles = Vec::new();
    for line in memory_section(payload).unwrap_or_default().lines() {
        let Some(entry) = CITATION_ENTRY.captures(line) else { continue };
        if !line[entry.get(0).unwrap().end()..].starts_with("[EPISODIO DE CONVERSACIÓN · NO ES UN HECHO VERIFICADO]")
            || line.contains("(referencia recortada)") { continue; }
        if let Ok(title) = serde_json::from_str::<String>(&entry[2]) {
            titles.push(title);
        }
    }
    titles
}

/// Keep episode input separate from an explicitly confirmed title and value.
pub(crate) fn reviewed_criteria(payload: &str) -> Vec<(String, Option<String>)> {
    let mut entries: Vec<_> = reviewed_episode_titles(payload).into_iter()
        .map(|title| (title, None)).collect();
    for line in memory_section(payload).unwrap_or_default().lines() {
        let Some(entry) = CITATION_ENTRY.captures(line) else { continue };
        if line.contains("(referencia recortada)") { continue; }
        let Some(rest) = line[entry.get(0).unwrap().end()..].strip_prefix("[PREFERENCIA CONFIRMADA] ")
            .and_then(|s| s.strip_prefix(&entry[2]))
            .and_then(|s| s.strip_prefix(": ")) else { continue };
        let Some(value) = JSON_STRING.find(rest).filter(|m| m.start() == 0) else { continue };
        if let (Ok(title), Ok(summary)) = (serde_json::from_str(&entry[2]), serde_json::from_str(value.as_str())) {
            entries.push((title, Some(summary)));
        }
    }
    entries
}

pub(crate) fn memory_section(payload: &str) -> Option<&str> {
    payload
        .split("\n\n")
        .take_while(|section| !section.starts_with("MENSAJE ACTUAL\n"))
        .find_map(|section| section.strip_prefix(MEMORY_HEADER))
}

pub(crate) fn has_historical_comparison(payload: &str) -> bool {
    memory_section(payload).is_some_and(|section| section.starts_with(COMPARISON_HEADER))
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase", tag = "state")]
enum HistoricalState {
    Confirmed { value: String },
    Conflict,
    Uncertain,
    Gap,
    Invalid,
    Future,
}

#[derive(serde::Deserialize)]
struct HistoricalPoint {
    day: String,
    refs: Vec<usize>,
    cause: Option<HistoricalCause>,
    #[serde(flatten)]
    state: HistoricalState,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase", tag = "state")]
enum CauseState {
    Documented { text: String },
    Uncertain,
    Missing,
    Reviewed,
}

#[derive(serde::Deserialize)]
struct HistoricalCause {
    refs: Vec<usize>,
    #[serde(default)]
    versions: Vec<CauseVersion>,
    #[serde(flatten)]
    state: CauseState,
}

#[derive(serde::Deserialize)]
struct CauseVersion {
    text: String,
    refs: Vec<usize>,
    status: Option<ReviewDecision>,
    #[serde(default)]
    originals: Vec<OriginalCause>,
    #[serde(default)]
    reviews: Vec<CauseReview>,
}

#[derive(serde::Deserialize)]
struct OriginalCause {
    text: String,
    refs: Vec<usize>,
}

#[derive(serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum ReviewDecision {
    Confirmed,
    Discarded,
    Uncertain,
}

#[derive(serde::Deserialize)]
struct CauseReview {
    day: String,
    decision: ReviewDecision,
    pending: bool,
    #[serde(default)]
    ambiguous: bool,
    alternatives: Option<CauseAlternatives>,
    #[serde(default, rename = "savedClarifications")]
    saved_clarifications: Vec<SavedCauseClarification>,
    text: String,
    r#ref: usize,
}

#[derive(serde::Deserialize)]
struct SavedCauseClarification {
    text: String,
    refs: Vec<usize>,
    #[serde(rename = "candidateRefs")]
    candidate_refs: Vec<usize>,
}

#[derive(serde::Deserialize)]
struct CauseAlternatives {
    missing: CauseDistinction,
    candidates: Vec<OriginalCause>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum CauseDistinction {
    Component,
    Contract,
    Evidence,
}

fn render_cause_reviews(
    cause: &HistoricalCause,
    change_confirmed: bool,
    cite: impl Fn(&[usize]) -> Vec<String>,
) -> String {
    let mut lines = Vec::new();
    let mut unresolved = false;
    for version in &cause.versions {
        let mut reviews = Vec::new();
        for review in &version.reviews {
            if !cause.refs.contains(&review.r#ref) || !valid_cause_text(&review.text) {
                continue;
            }
            if let Some(reference) = cite(&[review.r#ref]).into_iter().next() {
                reviews.push((review, reference));
            }
        }
        let effective = reviews.iter().rev().find(|(review, _)| {
            change_confirmed && !review.pending && version.status.as_ref() == Some(&review.decision)
        });
        if let Some((review, reference)) = effective {
            let label = if review.decision == ReviewDecision::Confirmed { "Causa confirmada" } else { "Causa descartada" };
            lines.push(format!("{label} «{}» {reference}.", review.text));
        } else if valid_cause_text(&version.text) {
            lines.push(format!("Causa sin confirmar «{}».", version.text));
            unresolved = true;
        }
        for original in &version.originals {
            let refs = cite(&original.refs);
            if !refs.is_empty() && valid_cause_text(&original.text) {
                lines.push(format!("Versión anterior «{}» {}.", original.text, refs.join(" ")));
            }
        }
        for (review, reference) in reviews {
            let action = match review.decision {
                ReviewDecision::Confirmed => "respalda",
                ReviewDecision::Discarded => "descarta",
                ReviewDecision::Uncertain => "pone en duda",
            };
            if review.ambiguous {
                let saved: Vec<_> = review.saved_clarifications.iter().filter_map(|choice| {
                    let refs = cite(&choice.refs);
                    let originals = cite(&choice.candidate_refs);
                    let allowed = choice.refs.iter().chain(&choice.candidate_refs)
                        .all(|rank| cause.refs.contains(rank));
                    (allowed && !refs.is_empty() && !originals.is_empty() && valid_cause_text(&choice.text))
                        .then_some((choice, refs, originals))
                }).collect();
                if let [(choice, notes, originals)] = saved.as_slice() {
                    lines.push(format!(
                        "La aclaración aprobada {} vincula la revisión del {} {reference} con «{}» {}. La revisión {action} esa versión.",
                        notes.join(" "), review.day, choice.text, originals.join(" ")
                    ));
                    continue;
                }
                if saved.len() > 1 {
                    for (choice, notes, _) in &saved {
                        lines.push(format!("Aclaración aprobada en disputa «{}» {}.", choice.text, notes.join(" ")));
                    }
                }
                let mut heading = format!("Revisión del {} «{}» {reference}.", review.day, review.text);
                let mut candidates = Vec::new();
                if let Some(alternatives) = &review.alternatives {
                    for candidate in &alternatives.candidates {
                        let ranks: Vec<_> = candidate.refs.iter().copied().filter(|rank| cause.refs.contains(rank)).collect();
                        let sources = cite(&ranks);
                        if valid_cause_text(&candidate.text) && !sources.is_empty() {
                            candidates.push(format!("Podría coincidir con «{}» {}.", candidate.text, sources.join(" ")));
                        }
                    }
                    if !candidates.is_empty() {
                        lines.push(heading);
                        lines.extend(candidates);
                        lines.push(match alternatives.missing {
                            CauseDistinction::Component => "Falta identificar qué componente falló, por ejemplo con el nombre o identificador de la pieza.",
                            CauseDistinction::Contract => "Falta identificar qué contrato o plazo venció, por ejemplo con su número o fecha de vencimiento.",
                            CauseDistinction::Evidence => "Falta una fuente que aclare qué versión respalda la revisión o si las versiones describen el mismo hecho.",
                        }.into());
                        continue;
                    }
                }
                heading.push_str(" Falta identificar a qué versión corresponde.");
                lines.push(heading);
                continue;
            }
            let label = if review.pending { "Revisión pendiente del" } else { "Revisión del" };
            lines.push(format!("{label} {} {action} «{}» {reference}.", review.day, review.text));
        }
    }
    if unresolved {
        lines.push("Falta evidencia concluyente que vincule las versiones pendientes con el cambio y su fecha de vigencia.".into());
    }
    lines.join("\n")
}

fn valid_cause_text(text: &str) -> bool {
    !text.is_empty() && text.chars().count() <= 240 && !text.chars().any(char::is_control)
}

#[derive(serde::Deserialize)]
#[serde(tag = "status", rename_all = "lowercase")]
enum CauseClarification {
    Matched {
        day: String,
        #[serde(rename = "reviewRef")]
        review_ref: usize,
        text: String,
        fact: Option<String>,
    },
    Pending,
    Stale,
}

fn cause_clarification_selection<'a>(
    changes: &'a [HistoricalPoint],
    day: &str,
    review_ref: usize,
    text: &str,
) -> Option<(&'a HistoricalPoint, &'a HistoricalCause, &'a CauseReview, &'a OriginalCause)> {
    let point = changes.iter().find(|point| point.day == day)?;
    let cause = point.cause.as_ref()?;
    let review = cause.versions.iter().flat_map(|version| &version.reviews)
        .find(|review| review.r#ref == review_ref && review.pending && review.ambiguous)?;
    let selected = review.alternatives.as_ref()?.candidates.iter()
        .find(|candidate| candidate.text == text && valid_cause_text(&candidate.text))?;
    Some((point, cause, review, selected))
}

pub(crate) fn cause_learning_summary(payload: &str) -> Option<String> {
    let mut lines = memory_section(payload)?.strip_prefix(COMPARISON_HEADER)?.lines();
    lines.next()?;
    let changes: Vec<HistoricalPoint> = serde_json::from_str(lines.next()?.strip_prefix(TIMELINE_HEADER)?).ok()?;
    let CauseClarification::Matched { day, review_ref, text, fact: Some(fact) } =
        serde_json::from_str(lines.next()?.strip_prefix("ACLARACIÓN DE CAUSA ")?).ok()? else { return None; };
    let (point, _, review, _) = cause_clarification_selection(&changes, &day, review_ref, &text)?;
    if !matches!(&point.state, HistoricalState::Confirmed { .. })
        || [&fact, &review.text, &text].iter().any(|item| {
            !valid_cause_text(item) || item.contains(['«', '»'])
        })
    {
        return None;
    }
    let anchored = lines.any(|line| {
        let Some(entry) = TIMELINE_CITATION.captures(line) else { return false; };
        entry[1].parse::<usize>().is_ok_and(|rank| point.refs.contains(&rank))
            && JSON_STRING.find_iter(&line[entry.get(0).unwrap().end()..]).any(|value|
                serde_json::from_str::<String>(value.as_str()).is_ok_and(|content| {
                    content.match_indices(&fact).any(|(start, _)| {
                        let before = &content[..start];
                        let after = &content[start + fact.len()..];
                        (before.is_empty() || before.trim_end().ends_with(['.', '!', '?', ';']))
                            && (after.is_empty() || after.starts_with(char::is_whitespace))
                    })
                }))
    });
    if !anchored {
        return None;
    }
    let summary = format!(
        "{}.\nAclaración aprobada de la revisión {} «{}» para «{text}».",
        fact.trim_end_matches('.'), review.day, review.text
    );
    (summary.chars().count() <= 420).then_some(summary)
}

fn render_cause_clarification(
    changes: &[HistoricalPoint],
    day: &str,
    review_ref: usize,
    text: &str,
    cite: impl Fn(&[usize]) -> Vec<String>,
) -> Option<String> {
    let (_, cause, review, selected) = cause_clarification_selection(changes, day, review_ref, text)?;
    let source = cite(&selected.refs);
    let reviewed_by = cite(&[review_ref]);
    if source.is_empty() || reviewed_by.is_empty() {
        return None;
    }
    let description = match review.decision {
        ReviewDecision::Confirmed => "La ficha de revisión indica que respalda esa causa",
        ReviewDecision::Discarded => "La ficha de revisión indica que descarta esa causa",
        ReviewDecision::Uncertain => "La ficha de revisión pone en duda esa causa",
    };
    let mut lines = vec![format!(
        "Según tu aclaración, la revisión del {} sobre el cambio del {day} se refiere a «{text}» {}. {description} {}.",
        review.day, source.join(" "), reviewed_by.join(" ")
    )];
    for version in cause.versions.iter().flat_map(|version| &version.originals) {
        if version.text == selected.text || !valid_cause_text(&version.text) {
            continue;
        }
        let refs = cite(&version.refs);
        if !refs.is_empty() {
            lines.push(format!("Otra versión conservada «{}» {}.", version.text, refs.join(" ")));
        }
    }
    lines.push("La aclaración se aplicó a esta conversación. Las fichas originales se conservaron.".into());
    Some(lines.join("\n\n"))
}

pub(crate) fn render_memory_timeline(payload: &str) -> Option<String> {
    let section = memory_section(payload)?.strip_prefix(COMPARISON_HEADER)?;
    let mut lines = section.lines().peekable();
    let endpoints = lines.next()?;
    let timeline = lines.next()?.strip_prefix(TIMELINE_HEADER)?;
    let unavailable = "No consta evidencia completa para reconstruir la cronología.".to_owned();
    let Ok([first, last]) = serde_json::from_str::<[HistoricalPoint; 2]>(endpoints) else {
        return Some(unavailable);
    };
    let Ok(changes) = serde_json::from_str::<Vec<HistoricalPoint>>(timeline) else {
        return Some(unavailable);
    };
    let clarification = lines.peek().and_then(|line| line.strip_prefix("ACLARACIÓN DE CAUSA "))
        .and_then(|line| serde_json::from_str::<CauseClarification>(line).ok());
    if !first.day.is_empty() && first.day == last.day {
        return Some("Las dos referencias corresponden al mismo día. Indicá dos fechas distintas.".into());
    }
    let titles: std::collections::BTreeMap<usize, String> = lines.filter_map(|line| {
        let entry = TIMELINE_CITATION.captures(line)?;
        Some((entry[1].parse().ok()?, serde_json::from_str(&entry[2]).ok()?))
    }).collect();
    let cite = |ranks: &[usize]| {
        ranks.iter().filter_map(|rank| titles.get(rank).map(|title| {
            format!("(ficha {rank} «{}»)", title.replace(['\r', '\n'], " "))
        })).collect::<Vec<_>>()
    };
    let prefix = match clarification {
        Some(CauseClarification::Matched { day, review_ref, text, .. }) => {
            return render_cause_clarification(&changes, &day, review_ref, &text, cite)
                .or_else(|| Some("Las fichas actuales no permiten aplicar esa aclaración. Volvé a consultar la cronología.".into()));
        }
        Some(CauseClarification::Stale) => {
            return Some("Las fichas cambiaron desde la última consulta. Volvé a consultar la cronología antes de aclarar la causa.".into());
        }
        Some(CauseClarification::Pending) => Some("Todavía falta un dato que identifique una sola versión de la causa.".to_owned()),
        None => None,
    };
    let render = |point: &HistoricalPoint| {
        let refs = cite(&point.refs);
        let (description, confirmed) = match &point.state {
            HistoricalState::Confirmed { value }
                if !refs.is_empty() && !value.is_empty() && value.len() <= 120
                    && !value.chars().any(char::is_control) => (format!("consta {value}"), true),
            HistoricalState::Conflict if !refs.is_empty() => {
                ("hay versiones distintas y el dato sigue sin confirmar".into(), false)
            }
            HistoricalState::Uncertain if !refs.is_empty() => {
                ("el dato sigue sin confirmar".into(), false)
            }
            HistoricalState::Invalid => ("indicá una fecha de calendario válida".into(), false),
            HistoricalState::Future => ("la fecha todavía no llegó".into(), false),
            _ => ("no consta un dato vigente con el respaldo disponible".into(), false),
        };
        let day = if point.day.is_empty() { "Fecha sin resolver" } else { &point.day };
        let suffix = if refs.is_empty() { String::new() } else { format!(" {}", refs.join(" ")) };
        let mut line = format!("{day}: {description}{suffix}.");
        if let Some(cause) = &point.cause {
            let references = cite(&cause.refs);
            let reason = match &cause.state {
                CauseState::Documented { text } if confirmed && !references.is_empty()
                    && valid_cause_text(text) => {
                    format!("Motivo documentado «{text}» {}.", references.join(" "))
                }
                CauseState::Missing => "Las fichas no documentan el motivo.".into(),
                CauseState::Reviewed => render_cause_reviews(cause, confirmed, cite),
                CauseState::Uncertain if !cause.versions.is_empty() => {
                    let versions: Vec<_> = cause.versions.iter().filter_map(|version| {
                        let ranks: Vec<_> = version.refs.iter().copied().filter(|rank| cause.refs.contains(rank)).collect();
                        let refs = cite(&ranks);
                        (valid_cause_text(&version.text) && !refs.is_empty()).then(|| {
                            format!("Versión sin confirmar «{}» {}.", version.text, refs.join(" "))
                        })
                    }).collect();
                    let needed = if !confirmed {
                        "Falta una fuente que confirme el cambio y vincule el motivo con ese cambio y su fecha de vigencia."
                    } else if versions.len() > 1 {
                        "Falta un acta o registro verificable que vincule cada motivo con este cambio y su fecha de vigencia, y aclare cuáles se sostienen."
                    } else {
                        "Falta una fuente verificable que confirme que el motivo indicado corresponde a ese cambio y su fecha de vigencia."
                    };
                    let mut lines = vec!["El motivo sigue sin confirmar.".to_owned()];
                    lines.extend(versions);
                    lines.push(needed.into());
                    lines.join("\n")
                }
                _ if references.is_empty() => "El motivo sigue sin confirmar.".into(),
                _ => format!("El motivo sigue sin confirmar {}.", references.join(" ")),
            };
            line.push('\n');
            line.push_str(&reason);
        }
        (line, confirmed)
    };
    let (first_line, first_confirmed) = render(&first);
    let closing_point = changes.iter().find(|point| point.day == last.day).unwrap_or(&last);
    let (last_line, last_confirmed) = render(closing_point);
    let mut output: Vec<_> = prefix.into_iter().chain([first_line]).collect();
    let mut unresolved = !first_confirmed || !last_confirmed;
    let mut confirmed_change = false;
    for point in changes.iter().filter(|point| first.day < point.day && point.day < last.day) {
        let (line, confirmed) = render(point);
        output.push(line);
        unresolved |= !confirmed;
        confirmed_change |= confirmed && matches!((&first.state, &point.state),
            (HistoricalState::Confirmed { value: before }, HistoricalState::Confirmed { value: during })
                if before.to_lowercase() != during.to_lowercase());
    }
    output.push(last_line);
    if first_confirmed && last_confirmed {
        let same_endpoints = matches!((&first.state, &last.state),
            (HistoricalState::Confirmed { value: before }, HistoricalState::Confirmed { value: after })
                if before.to_lowercase() == after.to_lowercase());
        if same_endpoints {
            output.push(if confirmed_change {
                "El dato coincide al inicio y al cierre. Las fichas registran cambios intermedios."
            } else {
                "El dato coincide al inicio y al cierre."
            }.into());
        } else {
            output.push("El dato vigente al cierre difiere del que regía al inicio.".into());
        }
    }
    if unresolved {
        output.push("La cronología tiene tramos sin confirmar.".into());
    }
    Some(output.join("\n\n"))
}

// The reviewed payload already resolves each day from authorized fichas.
// Render that evidence in date order without letting free text merge the days.
fn render_historical_comparison(
    evidence: &str,
    citation: impl Fn(usize) -> Option<String>,
) -> Option<String> {
    let [first, second]: [HistoricalPoint; 2] =
        serde_json::from_str(evidence.lines().next()?).ok()?;
    if !first.day.is_empty() && first.day == second.day {
        return Some("Las dos referencias corresponden al mismo día. Indicá dos fechas distintas para comparar la vigencia.".into());
    }
    let render_point = |point: &HistoricalPoint| {
        let refs: Vec<_> = point.refs.iter().take(2).filter_map(|index| {
            index.checked_sub(1).filter(|slot| *slot < CITATION_LIMIT).and_then(&citation)
        }).collect();
        let suffix = if refs.is_empty() { String::new() } else { format!(" {}", refs.join(" ")) };
        let label = if point.day.is_empty() { "Fecha sin resolver" } else { point.day.as_str() };
        let details = match &point.state {
            HistoricalState::Confirmed { value }
                if !refs.is_empty() && !value.is_empty() && value.len() <= 120
                    && !value.chars().any(char::is_control) => format!("consta {value}"),
            HistoricalState::Conflict if refs.len() >= 2 => "hay versiones distintas y el dato sigue sin confirmar".into(),
            HistoricalState::Invalid => "indicá una fecha de calendario válida".into(),
            HistoricalState::Future => "la fecha todavía no llegó".into(),
            _ => "no consta un dato vigente con el respaldo disponible".into(),
        };
        let confirmed = details.starts_with("consta ");
        (format!("{label}: {details}{suffix}."), confirmed)
    };
    let (first_line, first_confirmed) = render_point(&first);
    let (second_line, second_confirmed) = render_point(&second);
    let conclusion = match (&first.state, &second.state) {
        (HistoricalState::Confirmed { value: before }, HistoricalState::Confirmed { value: after })
            if first_confirmed && second_confirmed => {
                if before.to_lowercase() == after.to_lowercase() {
                    "El dato coincide en las dos fechas."
                } else {
                    "El dato cambió entre las dos fechas consultadas."
                }
            }
        _ => "Con este respaldo no se puede establecer qué cambió entre las dos fechas.",
    };
    Some(format!("{first_line}\n\n{second_line}\n\n{conclusion}"))
}

pub(crate) fn render_memory_citations(question: &str, payload: &str, answer: &str, full_context: bool) -> String {
    let mut titles: [Option<String>; CITATION_LIMIT] = Default::default();
    let mut provisional = [false; CITATION_LIMIT];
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
    let citation = |index: usize| titles[index].as_ref().map(|title| {
        format!("(ficha {} «{}»)", index + 1, title.replace(['\r', '\n'], " "))
    });
    if let Some(header) = memory.strip_prefix("REFERENCIA COMPARTIDA ") {
        static KEY: LazyLock<Regex> = LazyLock::new(|| {
            Regex::new(r"^(expediente|pedido|contrato|lote|caso) [A-Z]{2,12}-[0-9]{2,10}$").unwrap()
        });
        let key = header.lines().next().unwrap_or_default();
        if full_context && KEY.is_match(key) && titles.iter().flatten().count() == 2 {
            let pattern = Regex::new(&format!(r"(?i)\b{}\b", regex::escape(key))).unwrap();
            let supported = (1..=2).all(|i| memory.lines().any(|line|
                line.starts_with(&format!("- [F{i}] ")) && pattern.is_match(line)));
            if let (true, Some(a), Some(b)) = (supported, citation(0), citation(1)) {
                return format!("Las dos fichas mencionan el mismo identificador, {key} {a} {b}. Es un posible vínculo sin confirmar. Falta una referencia explícita que relacione los dos registros.");
            }
        }
        return "No tengo las dos referencias completas para comprobar el vínculo.".into();
    }
    if let Some(evidence) = memory.strip_prefix(COMPARISON_HEADER) {
        if full_context {
            if let Some(response) = render_historical_comparison(evidence, citation) {
                return response;
            }
        }
        return "No consta evidencia completa para comparar la vigencia en las dos fechas.".into();
    }
    if titles.iter().all(Option::is_none) {
        return answer.to_owned();
    }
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
    if full_context && comparable.len() >= 2 && question.trim_end().ends_with('?')
        && question.matches('?').count() == 1
    {
        let references = comparable.into_iter().filter_map(citation).collect::<Vec<_>>();
        if references.len() >= 2 {
            return format!("Hay versiones distintas y ninguna está confirmada {}.", references.join(" "));
        }
    }
    let mentions_other = CITATION.captures_iter(answer).any(|group| {
        group[1].split(',').filter_map(citation_index).any(|index| index > 1)
    });
    // El recuperador ya ordenó las fichas. Una pareja provisional en primer lugar
    // permite explicar el desacuerdo sin que el modelo elija entre sus versiones.
    if full_context && question.trim_end().ends_with('?') && question.matches('?').count() == 1
        && provisional[0] && provisional[1] && titles[0].is_some() && titles[0] == titles[1]
        && (provisional[2] || titles[2] != titles[0]) && !mentions_other
    {
        return format!("Hay versiones distintas y ninguna está confirmada {} {}.",
            citation(0).unwrap(), citation(1).unwrap());
    }
    CITATION.replace_all(answer, |matched: &regex::Captures<'_>| {
        if !full_context {
            return String::new();
        }
        let mut refs = matched[1].split(',').filter_map(citation_index).filter_map(citation).peekable();
        if refs.peek().is_none() { return String::new(); }
        format!(" {}", refs.collect::<Vec<_>>().join(" "))
    }).into_owned()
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
        ordinary = format!("- {}", content.strip_prefix("[CONFLICTO DEL DATO PEDIDO] ").unwrap_or(content));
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
    fn comparison_renders_only_the_fichas_assigned_to_each_day() {
        let reviewed = payload(concat!(
            "COMPARACIÓN DE VIGENCIA [{\"day\":\"2025-03-09\",\"state\":\"confirmed\",\"value\":\"LIMA-17\",\"refs\":[1]},",
            "{\"day\":\"2025-04-15\",\"state\":\"conflict\",\"refs\":[2,4]}]\n",
            "- [F1] \"Acta de marzo\" [HECHO] \"LIMA-17\"\n",
            "- [F2] \"Acta de abril\" [FICHA] \"A\"\n",
            "- [F3] \"Otro asunto\" [FICHA] \"C\"\n",
            "- [F4] \"Propuesta de abril\" [FICHA] \"B\""
        ));
        let composed = render_memory_citations(QUESTION, &reviewed, "Inventado [F3]", true);
        assert_eq!(
            composed,
            concat!(
                "2025-03-09: consta LIMA-17 (ficha 1 «Acta de marzo»).\n\n",
                "2025-04-15: hay versiones distintas y el dato sigue sin confirmar ",
                "(ficha 2 «Acta de abril») (ficha 4 «Propuesta de abril»).\n\n",
                "Con este respaldo no se puede establecer qué cambió entre las dos fechas."
            ),
        );
        let limited = render_memory_citations(QUESTION, &reviewed, "Inventado [F3]", false);
        assert!(!limited.contains("Inventado") && !limited.contains("LIMA-17"));
        assert!(has_historical_comparison(&reviewed));
    }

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
        format!("{MEMORY_HEADER}{note}\n\nMENSAJE ACTUAL\nCarlos Nuñez → CEQIA:\n{QUESTION}")
    }

    #[test]
    fn citations_resolve_only_against_authorized_entries() {
        let reviewed = payload(concat!(
            "- [F1] \"Acta de la reunión\" [HECHO ENSEÑADO Y CONFIRMADO] \"Acta\": \"Fue en junio.\"\n",
            "- [F2] \"Ficha de Carlos\" [RECUERDO LOCAL] \"Nota\": \"No consta quién lo hizo.\""
        ));
        assert_eq!(render_memory_citations("¿En qué mes?", &reviewed, "Junio [F1]. [F9]", true),
            "Junio (ficha 1 «Acta de la reunión»).");
        assert_eq!(render_memory_citations("¿En qué mes?", &reviewed, "Junio [F1].", false), "Junio.");
        assert!(unsupported_owner_name(QUESTION, &reviewed, "Lo hizo Carlos [F2]."));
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
    fn shared_reference_requires_two_complete_sources_and_never_confirms_a_link() {
        let reviewed = payload(concat!(
            "REFERENCIA COMPARTIDA expediente ZX-42\n",
            "- [F1] \"Proyecto Delta\" [HECHO] \"Expediente ZX-42.\"\n",
            "- [F2] \"Entrega final\" [HECHO] \"Cerró el expediente ZX-42.\""
        ));
        let render = |text: &str, full| render_memory_citations("¿Fichas relacionadas?", text, "Sí.", full);
        let answer = render(&reviewed, true);
        assert!(answer.contains("Proyecto Delta") && answer.contains("Entrega final"));
        assert!(answer.contains("sin confirmar") && answer.contains("ZX-42"));
        assert!(!render(&reviewed, false).contains("ZX-42"));
        assert!(!render(&reviewed.replace("Cerró el expediente ZX-42", "Cerró el expediente ZX-420"), true).contains("ZX-42"));
    }

    #[test]
    fn conflicting_values_can_come_from_two_different_titles() {
        let reviewed = payload(concat!(
            "- [F1] \"Acta de logística\" [CONFLICTO DEL DATO PEDIDO] [TEMA SIN CONFIRMACIÓN] \"Acta\"\n",
            "- [F2] \"Otro asunto\" [HECHO] \"No tiene relación\"\n",
            "- [F3] \"Registro de despacho\" [CONFLICTO DEL DATO PEDIDO] [TEMA SIN CONFIRMACIÓN] \"Registro\""
        ));
        let answer = render_memory_citations("¿Quién autorizó la entrega?", &reviewed, "Ana [F3].", true);
        assert!(answer.contains("versiones distintas"));
        assert!(answer.contains("Acta de logística") && answer.contains("Registro de despacho"));
        assert!(!answer.contains("Ana") && !answer.contains("Otro asunto"));
        assert_eq!(render_memory_citations("¿Quién autorizó?", &reviewed, "No consta [F1].", false), "No consta.");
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
