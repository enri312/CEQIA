//! Exact calculations from bounded question formats in the current turn.
pub(crate) mod measures;
use regex::Regex;
use std::sync::LazyLock;

// A comma needs a space to separate entries. A decimal comma is ambiguous here.
const VALUES: &str = r"(?P<values>[+-]?[0-9]{1,12}(?:, +[+-]?[0-9]{1,12})* +y +[+-]?[0-9]{1,12})";
const VARIANCE_VALUES: &str =
    r"(?P<values>[+-]?[0-9]{1,12}(?:, +[+-]?[0-9]{1,12})*(?:(?:, +| +y +)[+-]?[0-9]{1,12}))";
const VARIANCE_REQUEST: &str =
    r"(?:(?:como se calcula|cual es|cuanto da|calcula|dime|dame) )?(?:la )?";
const VARIANCE_SEPARATOR: &str =
    r"(?: de (?:los valores )?| con estos datos: *| de estos datos: *|: *)";
const GROUPS: &str = r"(?P<groups>[0-9]{1,2}|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)";
const ITEMS: &str = r"(?:canicas|fichas|naranjas|manzanas|monedas|piezas|pelotas)";
const QUANTITY: &str = r"(?:[0-9]{1,12}|[a-z]+(?: y [a-z]+)?)";
const LENGTH_UNIT: &str = r"(?:metros?|centimetros?|m|cm)";

static DIRECT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
    r"\A(?:(?:como se calcula|cual es|cuanto da|calcula|dime|dame) )?(?:la |el )?(?:media aritmetica|promedio|media) (?:de|entre) (?:los valores )?{VALUES}\z"
)).expect("mean request pattern")
});

static VARIANCE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r"\A{VARIANCE_REQUEST}varianza (?P<kind>muestral|de la muestra|poblacional|de la poblacion){VARIANCE_SEPARATOR}{VARIANCE_VALUES}\z"
    ))
    .expect("typed variance request pattern")
});

static UNSPECIFIED_VARIANCE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r"\A{VARIANCE_REQUEST}varianza{VARIANCE_SEPARATOR}{VARIANCE_VALUES}\z"
    ))
    .expect("unspecified variance request pattern")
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

static RECTANGLE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r"\A(?:(?:cual es|cuanto da|calcula|dime) )?(?:el )?perimetro de (?:un |el )?rectangulo de largo (?P<a>{QUANTITY})(?: (?P<unit_a>{LENGTH_UNIT}))? y ancho (?P<b>{QUANTITY})(?: (?P<unit_b>{LENGTH_UNIT}))?\z"))
        .expect("rectangle request pattern")
});

static FENCE: LazyLock<Regex> = LazyLock::new(|| {
    let dimensions = format!(
        r"(?P<a>{QUANTITY})(?: (?P<unit_a>{LENGTH_UNIT}))? por (?P<b>{QUANTITY})(?: (?P<unit_b>{LENGTH_UNIT}))?"
    );
    Regex::new(&format!(r"\A(?:un (?:terreno|patio|jardin|parcela) de {dimensions} necesita una cerca[. ]+cuanto(?:s metros de alambre| alambre) (?:compro|necesito)|quiero (?:vallar|cercar) un (?:terreno|patio|jardin) que mide (?P<c>{QUANTITY})(?: (?P<unit_c>{LENGTH_UNIT}))? por (?P<d>{QUANTITY})(?: (?P<unit_d>{LENGTH_UNIT}))?[. ]+cuanto (?:material|alambre) (?:compro|necesito) para cerrarlo)\z"))
        .expect("fence request pattern")
});

static EQUATION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\A(?:(?:como despejo (?:una|la) incognita en|resuelve(?: la ecuacion)?|despeja x en|cuanto vale x en) )?(?P<factor>[+-]? *[0-9]{0,12}) *x(?: *(?P<offset>[+-] *[0-9]{1,12}))? *= *(?P<total>[+-]?[0-9]{1,12})\z")
        .expect("linear equation request pattern")
});

static EQUAL_CONTAINERS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r"\A(?:tengo|entre) (?P<groups>{QUANTITY}) (?P<containers>cajas|bolsas|sobres|paquetes) (?:iguales|identic[ao]s) y (?P<extra>{QUANTITY}) (?P<items>{ITEMS}) (?:suelt[ao]s|aparte)\.? (?:entre todo hay|en total hay|cuento) (?P<total>{QUANTITY})(?: (?P<counted>{ITEMS}))?[. ]+cuant[ao]s(?: (?P<asked>{ITEMS}))? (?:contiene|puse dentro de|hay en) cada (?P<container>caja|bolsa|sobre|paquete)\z"))
        .expect("equal containers request pattern")
});

fn natural_number(text: &str) -> Option<i64> {
    const SMALL: [&str; 30] = [
        "cero",
        "uno",
        "dos",
        "tres",
        "cuatro",
        "cinco",
        "seis",
        "siete",
        "ocho",
        "nueve",
        "diez",
        "once",
        "doce",
        "trece",
        "catorce",
        "quince",
        "dieciseis",
        "diecisiete",
        "dieciocho",
        "diecinueve",
        "veinte",
        "veintiuno",
        "veintidos",
        "veintitres",
        "veinticuatro",
        "veinticinco",
        "veintiseis",
        "veintisiete",
        "veintiocho",
        "veintinueve",
    ];
    const TENS: [&str; 7] = [
        "treinta",
        "cuarenta",
        "cincuenta",
        "sesenta",
        "setenta",
        "ochenta",
        "noventa",
    ];
    if let Ok(value) = text.parse::<i64>() {
        return Some(value);
    }
    let text = match text {
        "un" | "una" => "uno",
        "veintiun" | "veintiuna" => "veintiuno",
        _ => text,
    };
    if let Some(index) = SMALL.iter().position(|word| *word == text) {
        return Some(index as i64);
    }
    let (tens, ones) = match text.split_once(" y ") {
        Some((tens, ones)) => {
            let digit = SMALL[..10].iter().position(|word| {
                *word == ones || (*word == "uno" && matches!(ones, "un" | "una"))
            })?;
            if digit == 0 {
                return None;
            }
            (tens, digit)
        }
        None => (text, 0),
    };
    Some((TENS.iter().position(|word| *word == tens)? as i64 + 3) * 10 + ones as i64)
}

fn group_count(word: &str) -> Option<usize> {
    [
        "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez",
    ]
    .iter()
    .position(|candidate| *candidate == word)
    .map(|index| index + 2)
    .or_else(|| word.parse().ok())
}

fn gcd(mut numerator: i128, mut denominator: i128) -> i128 {
    while denominator != 0 {
        (numerator, denominator) = (denominator, numerator % denominator);
    }
    numerator
}

fn normalized_question(message: &str) -> Option<String> {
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
    Some(normalized.split_whitespace().collect::<Vec<_>>().join(" "))
}

pub(crate) fn fraction(numerator: i128, denominator: i128) -> String {
    let divisor = gcd(numerator.abs(), denominator.abs());
    let numerator = numerator / divisor * denominator.signum();
    let denominator = denominator.abs() / divisor;
    if denominator == 1 {
        numerator.to_string()
    } else {
        format!("{numerator}/{denominator}")
    }
}

pub(crate) fn calculation_reply(message: &str) -> Option<(&'static str, String)> {
    let question = normalized_question(message)?;
    mean_reply(&question)
        .map(|reply| ("Media aritmética exacta", reply))
        .or_else(|| variance_reply(&question))
        .or_else(|| rectangle_reply(&question).map(|reply| ("Perímetro rectangular", reply)))
        .or_else(|| linear_reply(&question).map(|reply| ("Ecuación lineal exacta", reply)))
}

pub(crate) fn needs_variance_kind(message: &str) -> bool {
    normalized_question(message)
        .and_then(|question| {
            let captures = UNSPECIFIED_VARIANCE.captures(&question)?;
            parse_integer_values(captures.name("values")?.as_str())
        })
        .is_some()
}

fn mean_reply(question: &str) -> Option<String> {
    let captures = DIRECT
        .captures(question)
        .or_else(|| SHARE.captures(question))
        .or_else(|| BATCHES.captures(question))?;
    let values = parse_integer_values(captures.name("values")?.as_str())?;
    let count = values.len() as i64;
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
    let result = fraction(sum.into(), count.into());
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

fn parse_integer_values(text: &str) -> Option<Vec<i64>> {
    let values = text
        .split([' ', ','])
        .filter(|part| !matches!(*part, "" | "y"))
        .map(str::parse::<i64>)
        .collect::<Result<Vec<_>, _>>()
        .ok()?;
    (2..=32).contains(&values.len()).then_some(values)
}

fn variance_reply(question: &str) -> Option<(&'static str, String)> {
    let captures = VARIANCE.captures(question)?;
    let sample = matches!(
        captures.name("kind")?.as_str(),
        "muestral" | "de la muestra"
    );
    let values = parse_integer_values(captures.name("values")?.as_str())?;
    let count = values.len() as i128;
    let sum: i128 = values.iter().copied().map(i128::from).sum();
    // Scale each deviation by n to keep the mean and the squared sum exact.
    let scaled_sum: i128 = values
        .iter()
        .map(|&value| (count * i128::from(value) - sum).pow(2))
        .sum();
    let mean = fraction(sum, count);
    let deviations = fraction(scaled_sum, count * count);
    let (label, kind, rule, divisor) = if sample {
        ("Varianza muestral exacta", "muestral", "n − 1", count - 1)
    } else {
        ("Varianza poblacional exacta", "poblacional", "n", count)
    };
    let variance = fraction(scaled_sum, count * count * divisor);
    Some((label, format!("La varianza {kind} es {variance}. La media de los {count} datos es {mean}. La suma de los cuadrados de sus desviaciones respecto de la media es {deviations}. Dividí esa suma entre {rule} = {divisor}.")))
}

fn rectangle_reply(question: &str) -> Option<String> {
    let direct = RECTANGLE.captures(question);
    let conditional = direct.is_none();
    let values = direct.or_else(|| FENCE.captures(question))?;
    let (length, width, unit_a, unit_b) = if values.name("a").is_some() {
        ("a", "b", "unit_a", "unit_b")
    } else {
        ("c", "d", "unit_c", "unit_d")
    };
    let length = natural_number(values.name(length)?.as_str())?;
    let width = natural_number(values.name(width)?.as_str())?;
    if length <= 0 || width <= 0 {
        return None;
    }
    let unit = |name| {
        values.name(name).map(|value| match value.as_str() {
            "cm" | "centimetro" | "centimetros" => " cm",
            _ => " m",
        })
    };
    let (first, second) = (unit(unit_a), unit(unit_b));
    if first.is_some() && second.is_some() && first != second {
        return None;
    }
    let unit = first.or(second).unwrap_or("");
    if conditional && (unit.is_empty() || (question.contains("metros de alambre") && unit != " m"))
    {
        return None;
    }
    let perimeter = 2 * (length + width);
    let intro = if conditional {
        "Si el terreno es rectangular y se cerca todo el contorno, hacen falta"
    } else {
        "El perímetro del rectángulo es"
    };
    Some(format!("{intro} **{perimeter}{unit}**. Sumé el largo y el ancho y multipliqué por 2: 2 × ({length} + {width}) = {perimeter}{unit}."))
}

fn linear_reply(question: &str) -> Option<String> {
    if let Some(values) = EQUATION.captures(question) {
        let coefficient = values.name("factor")?.as_str().replace(' ', "");
        let factor: i64 = match coefficient.as_str() {
            "" | "+" => 1,
            "-" => -1,
            value => value.parse().ok()?,
        };
        if factor == 0 {
            return None;
        }
        let offset = match values.name("offset") {
            Some(value) => value.as_str().replace(' ', "").parse::<i64>().ok()?,
            None => 0,
        };
        let total = values.name("total")?.as_str().parse::<i64>().ok()?;
        let remaining = total - offset;
        let solution = fraction(remaining.into(), factor.into());
        return Some(format!("**x = {solution}**. Al pasar el término independiente queda {factor}x = {remaining}. Dividí {remaining} entre {factor}."));
    }
    let values = EQUAL_CONTAINERS.captures(question)?;
    let term = |name| values.name(name).map(|value| value.as_str());
    let containers = term("containers")?;
    let container = containers.strip_suffix('s')?;
    let items = term("items")?;
    if term("container")? != container
        || ["counted", "asked"]
            .into_iter()
            .any(|name| term(name).is_some_and(|word| word != items))
    {
        return None;
    }
    let groups = natural_number(term("groups")?)?;
    let extra = natural_number(term("extra")?)?;
    let total = natural_number(term("total")?)?;
    let remaining = total - extra;
    if groups == 0 || remaining < 0 || remaining % groups != 0 {
        return None;
    }
    let result = remaining / groups;
    Some(format!("Cada {container} contiene **{result} {items}**. Resté las unidades sueltas ({total} − {extra} = {remaining}) y dividí {remaining} entre {groups}."))
}
