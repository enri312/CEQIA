//! Calculate the mean from a complete, unambiguous question in the current turn.
use regex::Regex;
use std::sync::LazyLock;

// A comma needs a space to separate entries. A decimal comma is ambiguous here.
const VALUES: &str = r"(?P<values>[+-]?[0-9]{1,12}(?:, +[+-]?[0-9]{1,12})* +y +[+-]?[0-9]{1,12})";
const GROUPS: &str = r"(?P<groups>[0-9]{1,2}|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)";
const ITEMS: &str = r"(?:canicas|fichas|naranjas|manzanas|monedas|piezas|pelotas)";

static DIRECT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
    r"\A(?:(?:como se calcula|cual es|cuanto da|calcula|dime|dame) )?(?:la |el )?(?:media aritmetica|promedio|media) (?:de|entre) (?:los valores )?{VALUES}\z"
)).expect("mean request pattern")
});

static SHARE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
    r"\A(?:si )?(?:reparto|distribuyo) (?:por igual|a partes iguales) {VALUES} {ITEMS} entre {GROUPS} personas,? cuant[ao]s (?:tocan|corresponden) a cada (?:un[ao]|persona)\z"
)).expect("equal share request pattern")
});

static BATCHES: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
    r"\A(?:recogi|conte|registre) {VALUES} {ITEMS} en {GROUPS} tandas\. (?:si )?(?:las|los) (?:reparto|distribuyo) por igual,? cuant[ao]s tendra cada tanda\z"
)).expect("batch balancing request pattern")
});

fn group_count(word: &str) -> Option<usize> {
    [
        "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez",
    ]
    .iter()
    .position(|candidate| *candidate == word)
    .map(|index| index + 2)
    .or_else(|| word.parse().ok())
}

fn gcd(mut numerator: i64, mut denominator: i64) -> i64 {
    while denominator != 0 {
        (numerator, denominator) = (denominator, numerator % denominator);
    }
    numerator
}

pub(crate) fn mean_reply(message: &str) -> Option<String> {
    if message.len() > 400 || message.contains(['\n', '\r']) {
        return None;
    }
    let question = message
        .trim()
        .trim_start_matches('¿')
        .trim_end_matches(['?', '.']);
    let normalized = question
        .to_lowercase()
        .replace('á', "a")
        .replace('é', "e")
        .replace('í', "i")
        .replace('ó', "o")
        .replace(['ú', 'ü'], "u")
        .replace('¿', "");
    let normalized = normalized.split_whitespace().collect::<Vec<_>>().join(" ");
    let captures = DIRECT
        .captures(&normalized)
        .or_else(|| SHARE.captures(&normalized))
        .or_else(|| BATCHES.captures(&normalized))?;
    let values = captures
        .name("values")?
        .as_str()
        .split([' ', ','])
        .filter(|part| !matches!(*part, "" | "y"))
        .map(str::parse::<i64>)
        .collect::<Result<Vec<_>, _>>()
        .ok()?;
    let count = i64::try_from(values.len()).ok()?;
    if !(2..=32).contains(&count) {
        return None;
    }
    let sum: i64 = values.iter().sum();
    if let Some(groups) = captures.name("groups") {
        // A mean is applicable only when redistributing across as many groups as there were inputs.
        if group_count(groups.as_str())? != values.len()
            || values.iter().any(|&value| value < 0)
            || sum % count != 0
        {
            return None;
        }
    }
    let divisor = gcd(sum.abs(), count);
    let result = if count == divisor {
        (sum / count).to_string()
    } else {
        format!("{}/{}", sum / divisor, count / divisor)
    };
    let addition = values
        .iter()
        .map(|value| {
            if *value < 0 {
                format!("({value})")
            } else {
                value.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(" + ");
    let introduction = if captures.name("groups").is_some() {
        "A cada grupo le corresponden"
    } else {
        "La media aritmética es"
    };
    Some(format!("{introduction} **{result}**. Sumé los {count} valores ({addition} = {sum}) y dividí el total entre {count}."))
}
