//! A timeline of explicitly dated owner statements, never the model's summaries.
use super::{sources, Answer, Card, Source};
use regex::Regex;
use std::{path::Path, sync::LazyLock};
use time::{Date, Month, OffsetDateTime};

pub(super) const MONTHS: [&str; 12] = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
];
static QUERY: LazyLock<Regex> = LazyLock::new(|| {
    let pattern: String = serde_json::from_str(include_str!(
        "../../../../../Frontend/src/core/conversation/autobiography-query.json"
    ))
    .unwrap();
    Regex::new(&format!("(?i){pattern}")).unwrap()
});
static ENTRY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?i)^el ([0-9]{1,2} de \p{L}+ de [0-9]{4}),? ((?:(hicimos|empezamos|visitamos|terminamos|creamos|probamos|fuimos|viajamos|celebramos|estudiamos|aprendimos|hablamos|trabajamos)|(?:hice|empecé|visité|terminé|creé|probé|fui|viajé|celebré|estudié|aprendí|me mudé|me gradué|me casé|cumplí))(?: [\p{L}\p{N} ,'-]{1,160})?)[.]?$"
).unwrap()
});
pub(super) fn matches(text: &str) -> bool {
    QUERY.is_match(text.trim())
}
fn month(text: &str) -> Option<Month> {
    Month::try_from((MONTHS.iter().position(|m| *m == text)? + 1) as u8).ok()
}
fn date(text: &str) -> Option<Date> {
    let mut parts = text.split(" de ");
    let day = parts.next()?.parse().ok()?;
    let month = month(parts.next()?)?;
    let year = parts.next()?.parse().ok()?;
    if year < 1 || parts.next().is_some() {
        return None;
    }
    Date::from_calendar_date(year, month, day).ok()
}
fn period(text: &str, today: Date) -> Option<(Date, Date)> {
    if let Some(scope) = text.strip_prefix("en ") {
        let (first, last, year) = if let Some((m, y)) = scope.split_once(" de ") {
            let m = month(m)?;
            (m, m, y)
        } else {
            (Month::January, Month::December, scope)
        };
        let y = year.parse::<i32>().ok().filter(|y| *y > 0)?;
        return Some((
            Date::from_calendar_date(y, first, 1).ok()?,
            Date::from_calendar_date(y, last, last.length(y)).ok()?,
        ));
    }
    let d = match text {
        "hoy" => today,
        "ayer" => today.previous_day()?,
        _ => date(text.strip_prefix("el ")?)?,
    };
    Some((d, d))
}
struct Episode<'a> {
    at: Date,
    shared: bool,
    statement: String,
    source: &'a Source,
}
fn episode(source: &Source) -> Option<Episode<'_>> {
    let text = match &source.summary {
        None => source.title.trim(),
        Some(s) if source.title == "Recuerdo personal" || source.title == "Recuerdo compartido" => {
            s.trim()
        }
        _ => return None,
    };
    let c = ENTRY.captures(text)?;
    let shared = c.get(3).is_some();
    if source.summary.is_some() && shared != (source.title == "Recuerdo compartido") {
        return None;
    }
    Some(Episode {
        at: date(&c[1].to_lowercase())?,
        shared,
        statement: c[2].to_owned(),
        source,
    })
}
fn timeline(
    rows: &[Source],
    message: &str,
    history: &[String],
    today: Date,
) -> Option<(Vec<Card>, Option<Answer>)> {
    let mut directions = vec![];
    let mut context = std::iter::once(message).chain(history.iter().rev().map(String::as_str));
    let (mut shared, (mut from, mut until)) = loop {
        let parts = QUERY.captures(context.next()?.trim())?;
        if let Some(direction) = parts.get(3) {
            let question = parts[0].to_lowercase();
            let perspective = if question.contains(" hice ") {
                Some(false)
            } else if question.contains(" hicimos ") {
                Some(true)
            } else {
                None
            };
            directions.push((
                direction.as_str().eq_ignore_ascii_case("antes"),
                perspective,
            ));
        } else {
            // Relative expressions from another turn have no trusted calendar anchor.
            let scope = parts[2].to_lowercase();
            if !directions.is_empty() && matches!(scope.as_str(), "ayer" | "hoy") {
                return None;
            }
            break (
                parts[1].to_lowercase().starts_with("hicimos"),
                period(&scope, today)?,
            );
        }
    };
    let mut episodes: Vec<_> = rows
        .iter()
        .filter_map(episode)
        .filter(|e| e.at <= today)
        .collect();
    episodes.sort_by_key(|e| e.at);
    for (before, perspective) in directions.into_iter().rev() {
        shared = perspective.unwrap_or(shared);
        let at = if before {
            episodes
                .iter()
                .rev()
                .find(|e| e.shared == shared && e.at < from)?
        } else {
            episodes
                .iter()
                .find(|e| e.shared == shared && e.at > until)?
        }
        .at;
        from = at;
        until = at;
    }
    let mut cards = vec![];
    let mut lines = vec![];
    for e in episodes
        .iter()
        .filter(|e| e.shared == shared && (from..=until).contains(&e.at))
        .take(5)
    {
        cards.push(e.source.card(String::new(), String::new()));
        lines.push(format!(
            "El {} de {} de {}, «{}» [F{}].",
            e.at.day(),
            MONTHS[e.at.month() as usize - 1],
            e.at.year(),
            e.statement,
            cards.len()
        ));
    }
    let intro = if shared {
        "Esto registraste como experiencia compartida."
    } else {
        "Esto contaste sobre vos."
    };
    Some((
        cards,
        Some(Answer {
            text: format!("{intro} {}", lines.join(" ")),
            kind: "event-resolved",
            used: true,
        }),
    ))
}
pub(super) fn select(
    root: &Path,
    message: &str,
    history: &[String],
) -> Result<(Vec<Card>, Option<Answer>), ()> {
    let today = OffsetDateTime::now_local().map_err(|_| ())?.date();
    timeline(&sources(root)?, message, history, today).ok_or(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn row(text: &str) -> Source {
        Source {
            id: text.into(),
            title: text.into(),
            summary: None,
        }
    }
    #[test]
    fn explicit_teaching_requires_consistent_perspective() {
        let teach = |title: &str, s: &str| Source {
            summary: Some(s.to_owned()),
            ..row(title)
        };
        let personal = teach("Recuerdo personal", "El 1 de mayo de 2025 hice una prueba");
        let shared = teach(
            "Recuerdo compartido",
            "El 1 de mayo de 2025 hicimos una prueba",
        );
        assert!(!episode(&personal).unwrap().shared);
        assert!(episode(&shared).unwrap().shared);
        assert!(episode(&teach(
            "Recuerdo compartido",
            personal.summary.as_ref().unwrap()
        ))
        .is_none());
        assert!(episode(&row("El 1 de mayo de 2025 no hicimos una prueba")).is_none());
        assert!(episode(&row("¿El 1 de mayo de 2025 hicimos una prueba?")).is_none());
    }

    #[test]
    fn chronology_uses_dates_not_insertion_order_and_only_owner_text() {
        let today = date("3 de junio de 2026").unwrap();
        let rows = [
            row("El 4 de mayo de 2025 visitamos el museo"),
            row("El 2 de mayo de 2025 me mudé a Córdoba"),
            row("El 1 de mayo de 2025 terminamos el boceto"),
            row("El 5 de junio de 2026 visitamos un lugar futuro"),
            row("El 31 de abril de 2025 visitamos un lugar imposible"),
            Source {
                summary: Some("El 2 de mayo de 2025 visitamos otra ciudad".into()),
                ..row("Respuesta del modelo")
            },
        ];
        let first = "¿Qué hicimos el 1 de mayo de 2025?";
        let (cards, reply) =
            timeline(&rows, "¿Qué hicimos juntos en mayo de 2025?", &[], today).unwrap();
        assert_eq!(cards.len(), 2);
        assert_eq!(cards[0].title, rows[2].title);
        assert!(reply.unwrap().text.contains("museo» [F2]"));
        let read = |q: &str, h: &[String]| timeline(&rows, q, h, today).unwrap().0;
        assert_eq!(read("¿Y después?", &[first.into()])[0].title, rows[0].title);
        assert_eq!(
            read("¿Y antes?", &[first.into(), "¿Y después?".into()])[0].title,
            rows[2].title
        );
        assert_eq!(read("¿Qué hice en 2025?", &[])[0].title, rows[1].title);
        assert!(read("¿Qué hicimos en 2026?", &[]).is_empty());
        assert!(timeline(
            &rows,
            "¿Y después?",
            &[first.into(), "Otro tema".into()],
            today
        )
        .is_none());
        assert!(timeline(&rows, "¿Y después?", &[], today).is_none());
        assert_eq!(
            read("¿Qué hice después?", &[first.into()])[0].title,
            rows[1].title
        );
        assert_eq!(
            read(
                "¿Qué hicimos después?",
                &[first.into(), "¿Qué hice después?".into()]
            )[0]
            .title,
            rows[0].title
        );
        assert_eq!(period("ayer", today).unwrap().0.day(), 2);
        assert!(period("el 29 de febrero de 2025", today).is_none());
    }
}
