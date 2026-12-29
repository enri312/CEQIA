//! Two explicit family facts, optionally followed by a dated event.
//! This is a read-only explanation. A deduction never becomes another source.
use super::{Answer, Card, Source, FORMS};
use regex::Regex;
use std::{collections::BTreeSet, sync::LazyLock};

static LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)^(.+?) ((?:ya )?no )?es (?:el |la )?(esposo|marido|esposa|hijo|hija) de (.+?)[.]?$",
    )
    .unwrap()
});
static INVERSE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)^(?:el |la )(esposo|marido|esposa|hijo|hija) de (.+?) (?:es|se llama) (.+?)[.]?$",
    )
    .unwrap()
});
static INDIRECT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"^(?:(?:el |la )(esposo|marido|esposa|hijo|hija) de (mi herman[oa])|mi (cuñad[oa]|sobrin[oa]))$"
).unwrap()
});
static EVENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?i)^(.+?) (se gradu[oó]|se cas[oó]|naci[oó]|cumple a[nñ]os) el ([0-9]{1,2}) de (\p{L}+)(?: de ([0-9]{4}))?[.]?$"
).unwrap()
});

fn role(word: &str) -> (&'static str, &'static str) {
    match word {
        "esposa" | "cuñada" => ("esposa", "cuñada"),
        "esposo" | "marido" | "cuñado" => ("esposo", "cuñado"),
        "hijo" | "sobrino" => ("hijo", "sobrino"),
        "hija" | "sobrina" => ("hija", "sobrina"),
        _ => unreachable!(),
    }
}

fn statement(row: &Source) -> String {
    match &row.summary {
        Some(value) => format!("{} {}", row.title, value.trim()),
        None => row.title.trim().to_owned(),
    }
}

fn link(row: &Source, anchor: &str, expected: &str) -> Option<(Card, bool)> {
    let text = statement(row);
    let (person, relation, relative, denied) = if let Some(c) = LINK.captures(&text) {
        (
            c[1].to_owned(),
            c[3].to_lowercase(),
            c[4].to_lowercase(),
            c.get(2).is_some(),
        )
    } else {
        let c = INVERSE.captures(&text)?;
        (
            c[3].to_owned(),
            c[1].to_lowercase(),
            c[2].to_lowercase(),
            false,
        )
    };
    (FORMS.name.is_match(&person)
        && person.to_lowercase() != anchor
        && relative == anchor
        && role(&relation).0 == expected)
        .then(|| (row.card(person, expected.to_owned()), denied))
}

fn event_kind(value: &str) -> Option<&'static str> {
    if value.contains("cumple") {
        Some("cumple años")
    } else if value.contains("gradu") {
        Some("se graduó")
    } else if value.contains("se cas") {
        Some("se casó")
    } else if value.contains("naci") {
        Some("nació")
    } else {
        None
    }
}
fn event(row: &Source, filter: &str) -> Option<Card> {
    let text = statement(row);
    let c = EVENT.captures(&text)?;
    let kind = event_kind(&c[2].to_lowercase())?;
    if (filter != "*" && filter != kind) || !FORMS.name.is_match(&c[1]) {
        return None;
    }
    let month = c[4].to_lowercase();
    let number = [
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
    ]
    .iter()
    .position(|m| *m == month)?
        + 1;
    let day = c[3].parse::<u8>().ok()?;
    let year = match c.get(5) {
        Some(y) => Some(y.as_str().parse::<i32>().ok().filter(|y| *y > 0)?),
        None if kind == "cumple años" => None,
        None => return None,
    };
    time::Date::from_calendar_date(
        year.unwrap_or(2000),
        time::Month::try_from(number as u8).ok()?,
        day,
    )
    .ok()?;
    let suffix = year.map(|y| format!(" de {y}")).unwrap_or_default();
    Some(row.card(
        c[1].to_string(),
        format!("{kind} el {day} de {month}{suffix}"),
    ))
}
fn query_event(message: &str) -> Option<&'static str> {
    let text = message
        .trim()
        .to_lowercase()
        .replace('á', "a")
        .replace('é', "e")
        .replace('ó', "o");
    if text.contains("cuando ") {
        event_kind(&text)
    } else if text.contains("que paso con ") || text.contains("que ocurrio con ") {
        Some("*")
    } else {
        None
    }
}

struct Trail {
    cards: Vec<Card>,
    lines: Vec<String>,
}
impl Trail {
    fn cite(&mut self, card: Card, fact: String) {
        self.cards.push(card);
        self.lines.push(format!("{fact} [F{}].", self.cards.len()));
    }
    fn finish(self, kind: &'static str, detail: &str) -> (Vec<Card>, Option<Answer>) {
        let text = format!("{} {detail}", self.lines.join(" "))
            .trim()
            .to_owned();
        (
            self.cards,
            Some(Answer {
                text,
                kind,
                used: true,
            }),
        )
    }
}

pub(super) fn select(
    rows: &[Source],
    known: &[Card],
    key: &str,
    message: &str,
) -> Option<(Vec<Card>, Option<Answer>)> {
    let indirect = INDIRECT.captures(key);
    let filter = query_event(message);
    if indirect.is_none() && filter.is_none() {
        return None;
    }
    let mut trail = Trail {
        cards: vec![],
        lines: vec![],
    };
    let mut target = key.to_owned();
    let mut conclusion = String::new();
    if let Some(c) = indirect {
        let (wanted, derived) = role(c.get(1).or_else(|| c.get(3))?.as_str());
        let mut siblings = BTreeSet::new();
        for item in known
            .iter()
            .filter(|item| match c.get(2) {
                Some(r) => r.as_str() == item.label,
                None => matches!(item.label.as_str(), "mi hermana" | "mi hermano"),
            })
            .take(5)
        {
            siblings.insert(item.person.to_lowercase());
            trail.cite(
                item.clone(),
                format!("{} figura como tu {}", item.person, &item.label[3..]),
            );
        }
        if siblings.len() != 1 {
            return Some(trail.finish("relation-choice", "¿De qué hermano o hermana se trata?"));
        }
        let anchor = trail.cards[0].person.clone();
        let mut relatives = BTreeSet::new();
        let mut disputed = false;
        for (item, denied) in rows
            .iter()
            .filter_map(|row| link(row, siblings.first().unwrap(), wanted))
            .take(5)
        {
            if denied {
                disputed = true;
                let fact = format!(
                    "Una ficha niega que {} sea {wanted} de {anchor}",
                    item.person
                );
                trail.cite(item, fact);
                continue;
            }
            relatives.insert(item.person.to_lowercase());
            let fact = format!("{} figura como {wanted} de {anchor}", item.person);
            trail.cite(item, fact);
        }
        if disputed {
            return Some(trail.finish(
                "relation-choice",
                "No puedo confirmar el vínculo. ¿Qué ficha sigue vigente?",
            ));
        }
        if relatives.is_empty() {
            return Some(trail.finish(
                "relation-choice",
                &format!("Falta una ficha que indique quién es {wanted} de {anchor}."),
            ));
        }
        if relatives.len() > 1 {
            return Some(trail.finish(
                "relation-choice",
                "Hay más de una posibilidad. ¿A quién te referís?",
            ));
        }
        target = relatives.first()?.clone();
        conclusion = format!(
            "Por ese vínculo, {} sería tu {derived}.",
            trail.cards.last()?.person
        );
    }
    let Some(filter) = filter else {
        return Some(trail.finish("relation-resolved", &conclusion));
    };
    if trail.cards.is_empty() {
        let mut people = BTreeSet::new();
        for item in known
            .iter()
            .filter(|item| item.label.to_lowercase() == key)
            .take(5)
        {
            people.insert(item.person.to_lowercase());
            let label = item
                .label
                .strip_prefix("mi ")
                .map(|r| format!("tu {r}"))
                .unwrap_or_else(|| format!("«{}»", item.label));
            trail.cite(item.clone(), format!("{} figura como {label}", item.person));
        }
        if people.len() > 1 {
            return Some(trail.finish(
                "relation-choice",
                "¿De quién querés consultar el acontecimiento?",
            ));
        }
        if let Some(person) = people.first() {
            target = person.clone();
        }
    }
    let mut facts = BTreeSet::new();
    for item in rows
        .iter()
        .filter_map(|row| event(row, filter))
        .filter(|item| item.person.to_lowercase() == target)
        .take(5)
    {
        let fact = format!("{} {}", item.person, item.label);
        facts.insert(item.label.clone());
        trail.cite(item, fact);
    }
    if facts.is_empty() {
        return Some(trail.finish(
            "event-choice",
            "Falta una ficha con la fecha de ese acontecimiento.",
        ));
    }
    let conflict = facts.iter().any(|a| {
        facts
            .iter()
            .any(|b| a != b && a.split(" el ").next() == b.split(" el ").next())
    });
    if conflict {
        return Some(trail.finish("event-choice","Hay fechas distintas para el mismo tipo de acontecimiento. ¿Son eventos diferentes o hay que corregir una fecha?"));
    }
    Some(trail.finish("event-resolved", &conclusion))
}
