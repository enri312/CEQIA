//! A bounded two-tool plan. Only the current message supplies operands.
//! No model callbacks, workspace access or inferred units.
use regex::Regex;
use std::sync::LazyLock;

const INPUT: &str = "Necesito dos medidas con unidades y una unidad de salida, sin otras instrucciones. Ejemplo: Suma 2 m y 35 cm en cm.";
const UNIT: &str = "Las unidades son incompatibles o desconocidas. Usá longitudes, masas o volúmenes de una misma familia.";
const CHECK: &str = "No pude comprobar los pasos. No doy el resultado por confirmado.";

#[derive(Clone, Copy, PartialEq, Debug)]
enum Op {
    Sum,
    Mean,
    Area,
    Perimeter,
}

#[derive(Clone, Copy, PartialEq, Debug)]
struct Unit {
    base: &'static str,
    power: u32,
}
fn unit(name: &str) -> Option<Unit> {
    let (base, power) = match name {
        "mm" | "milimetro" | "milimetros" => ("mm", 0),
        "cm" | "centimetro" | "centimetros" => ("mm", 1),
        "m" | "metro" | "metros" => ("mm", 3),
        "km" | "kilometro" | "kilometros" => ("mm", 6),
        "mg" | "miligramo" | "miligramos" => ("mg", 0),
        "g" | "gramo" | "gramos" => ("mg", 3),
        "kg" | "kilogramo" | "kilogramos" => ("mg", 6),
        "ml" | "mililitro" | "mililitros" => ("ml", 0),
        "l" | "litro" | "litros" => ("ml", 3),
        _ => return None,
    };
    Some(Unit { base, power })
}

#[derive(Clone, Copy)]
struct Reading {
    thousandths: i128,
    unit: Unit,
}

fn read(value: &str, symbol: &str) -> Result<Reading, &'static str> {
    let (whole, decimals) = value.split_once(['.', ',']).unwrap_or((value, ""));
    let thousandths = whole.parse::<i128>().map_err(|_| INPUT)? * 1000
        + format!("{decimals:0<3}")
            .parse::<i128>()
            .map_err(|_| INPUT)?;
    Ok(Reading {
        thousandths,
        unit: unit(symbol).ok_or(UNIT)?,
    })
}

#[derive(Clone, Copy)]
struct Converted {
    a: i128,
    b: i128,
    base: &'static str,
}

// Tool 1. Each integer counts thousandths of mm, mg or ml.
// Input bounds (9 whole digits, 3 decimal places, factor <= 10^6)
// keep even the largest product below 10^36, within i128.
fn convert(op: Op, inputs: [Reading; 2], target: Unit) -> Result<Converted, &'static str> {
    if inputs.iter().any(|v| v.unit.base != target.base) {
        return Err(UNIT);
    }
    if matches!(op, Op::Area | Op::Perimeter) {
        if target.base != "mm" {
            return Err(UNIT);
        }
        if inputs.iter().any(|v| v.thousandths == 0) {
            return Err("Ambos lados del rectángulo deben ser positivos.");
        }
    }
    let [a, b] = inputs.map(|v| v.thousandths * 10_i128.pow(v.unit.power));
    Ok(Converted {
        a,
        b,
        base: target.base,
    })
}

#[derive(Clone, Copy)]
struct ResultValue {
    raw: i128,
    places: u32,
    squared: bool,
}

// Tool 2. No rounding: the extra digit retains half a thousandth.
fn calculate(op: Op, converted: Converted) -> ResultValue {
    let Converted { a, b, .. } = converted;
    let (raw, places) = match op {
        Op::Sum => (a + b, 3),
        Op::Mean => ((a + b) * 5, 4),
        Op::Perimeter => ((a + b) * 2, 3),
        Op::Area => (a * b, 6),
    };
    ResultValue {
        raw,
        places,
        squared: op == Op::Area,
    }
}

fn decimal(raw: i128, places: u32) -> String {
    let scale = 10_i128.pow(places);
    let rest = raw % scale;
    if rest == 0 {
        return (raw / scale).to_string();
    }
    let fraction = format!("{rest:0width$}", width = places as usize);
    format!("{},{}", raw / scale, fraction.trim_end_matches('0'))
}

// Reconstruct the original readings and test the inverse of the operation.
fn verify(op: Op, original: [Reading; 2], c: Converted, out: ResultValue, target: Unit) -> bool {
    for (input, value) in original.into_iter().zip([c.a, c.b]) {
        let factor = 10_i128.pow(input.unit.power);
        if input.unit.base != c.base || value % factor != 0 || value / factor != input.thousandths {
            return false;
        }
    }
    if target.base != c.base || out.squared != (op == Op::Area) || out.raw < 0 {
        return false;
    }
    match op {
        Op::Sum => out.places == 3 && out.raw - c.b == c.a,
        Op::Mean => out.places == 4 && out.raw % 5 == 0 && out.raw / 5 - c.b == c.a,
        Op::Perimeter => out.places == 3 && out.raw % 2 == 0 && out.raw / 2 - c.a == c.b,
        Op::Area => out.places == 6 && c.b > 0 && out.raw % c.b == 0 && out.raw / c.b == c.a,
    }
}

// Check the decimal actually shown to the user, including the square factor.
// Avoid multiplying by the denominator of a potentially long decimal string.
fn displayed_value_matches(text: &str, unit: Unit, result: ResultValue) -> bool {
    let (whole, digits) = text.split_once(',').unwrap_or((text, ""));
    let linear_scale = 10_i128.pow(unit.power);
    let mut factor = 10_i128.pow(result.places) * linear_scale;
    if result.squared {
        factor *= linear_scale;
    }
    for _ in digits.bytes() {
        if factor % 10 != 0 {
            return false;
        }
        factor /= 10;
    }
    format!("{whole}{digits}")
        .parse::<i128>()
        .ok()
        .and_then(|n| n.checked_mul(factor))
        == Some(result.raw)
}

static PREFIX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"^(?:(?:calcula(?: por pasos)?|cual es|cuanto da) )?(?:el |la )?(suma|promedio|media|area|perimetro)\b"
).unwrap()
});
static FORM: LazyLock<Regex> = LazyLock::new(|| {
    let value = r"([0-9]{1,9}(?:[.,][0-9]{1,3})?) *([a-z]+)";
    Regex::new(&format!(
        r"^{value} (y|por|x|×) {value} en ([a-z]+)(²|\^2|2)?$"
    ))
    .unwrap()
});

pub(crate) fn plan(message: &str) -> Option<Result<String, &'static str>> {
    let q = super::normalized_question(message)?;
    let explicit = q.starts_with("calcula por pasos ");
    let Some(prefix) = PREFIX.captures(&q) else {
        return explicit.then_some(Err(INPUT));
    };
    let body = q[prefix.get(0)?.end()..].trim();
    // Keep plain arithmetic and existing unitless rectangles on their original route.
    if !explicit && !body.contains(" en ") {
        return None;
    }
    let op = match &prefix[1] {
        "suma" => Op::Sum,
        "promedio" | "media" => Op::Mean,
        "area" => Op::Area,
        _ => Op::Perimeter,
    };
    let rect = matches!(op, Op::Area | Op::Perimeter);
    let dimensions = if rect {
        body.strip_prefix("de un rectangulo de ")
            .or_else(|| body.strip_prefix("del rectangulo de "))
    } else {
        Some(body.strip_prefix("de ").unwrap_or(body))
    };
    if !explicit && !body.chars().any(|c| c.is_ascii_digit()) {
        return None;
    }
    let Some(m) = dimensions.and_then(|d| FORM.captures(d)) else {
        return Some(Err(INPUT));
    };
    if rect == (&m[3] == "y") {
        return Some(Err(INPUT));
    }
    // Preserve the distinction between SI mega and milli before lowercasing.
    static MEGA: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?:^|[^a-zA-Z])M[gGlLmM]\b").unwrap());
    if MEGA.is_match(message) {
        return Some(Err(UNIT));
    }
    Some(run(op, &m))
}

fn run(op: Op, m: &regex::Captures<'_>) -> Result<String, &'static str> {
    let inputs = [read(&m[1], &m[2])?, read(&m[4], &m[5])?];
    let target = unit(&m[6]).ok_or(UNIT)?;
    if (op == Op::Area) != m.get(7).is_some() {
        return Err("El área requiere una unidad cuadrada, por ejemplo m². Las demás operaciones usan unidades simples.");
    }
    let c = convert(op, inputs, target)?;
    let out = calculate(op, c);
    if !verify(op, inputs, c, out, target) {
        return Err(CHECK);
    }
    let (a, b) = (decimal(c.a, 3), decimal(c.b, 3));
    let total = decimal(out.raw, out.places);
    let (expression, inverse) = match op {
        Op::Sum => (format!("{a} + {b}"), format!("{total} − {b} = {a}")),
        Op::Mean => (
            format!("({a} + {b}) ÷ 2"),
            format!("{total} × 2 = {a} + {b}"),
        ),
        Op::Area => (format!("{a} × {b}"), format!("{total} ÷ {b} = {a}")),
        Op::Perimeter => (
            format!("2 × ({a} + {b})"),
            format!("{total} ÷ 2 − {a} = {b}"),
        ),
    };
    let square = if out.squared { "²" } else { "" };
    let result = decimal(
        out.raw,
        out.places + target.power * if out.squared { 2 } else { 1 },
    );
    if !displayed_value_matches(&result, target, out) {
        return Err(CHECK);
    }
    let base = c.base;
    Ok(format!(
        "1. Conversión a {base}: {} {} = {a} {base} y {} {} = {b} {base}.\n\
         2. Cálculo: {expression} = {total} {base}{square}.\n\
         3. Comprobación: {inverse}.\nResultado: {result} {}{square}.",
        &m[1], &m[2], &m[4], &m[5], &m[6]
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_inconsistent_intermediate_values() {
        let values = [read("1", "m").unwrap(), read("150", "cm").unwrap()];
        let u = unit("m").unwrap();
        for op in [Op::Sum, Op::Mean, Op::Area, Op::Perimeter] {
            let c = convert(op, values, u).unwrap();
            let v = calculate(op, c);
            assert!(verify(op, values, c, v, u));
            assert!(!verify(op, values, Converted { a: c.a + 1, ..c }, v, u));
            assert!(!verify(
                op,
                values,
                c,
                ResultValue {
                    raw: v.raw + 1,
                    ..v
                },
                u
            ));
            assert!(!verify(
                op,
                values,
                c,
                ResultValue {
                    squared: !v.squared,
                    ..v
                },
                u
            ));
        }
    }
    #[test]
    fn verifies_the_displayed_unit_and_decimal_position() {
        let area = ResultValue {
            raw: 1_800_000_000_000,
            places: 6,
            squared: true,
        };
        assert!(displayed_value_matches("1,8", unit("m").unwrap(), area));
        assert!(!displayed_value_matches("18", unit("m").unwrap(), area));
        assert!(!displayed_value_matches("1,8", unit("cm").unwrap(), area));
    }

    #[test]
    fn dimensions_precision_and_limits() {
        for q in [
            "Suma 1 Mg y 200 mg en kg",
            "Suma 9 kg y 2 kg en kg²",
            "Suma 1,1234 m y 2 cm en m",
            "Suma 1 m y 5 ft en m",
            "Área de un rectángulo de 0 cm por 4 m en m²",
            "Perímetro de un rectángulo de 3 kg por 1 kg en kg",
            "Suma 9999999999 m y 2 m en cm",
            "Calcula por pasos la media de 5 kg y texto en g",
        ] {
            assert!(plan(q).unwrap().is_err(), "{q}");
        }
        assert!(
            plan("Área de un rectángulo de 999999999,999 km por 999999999,999 km en mm²")
                .unwrap()
                .is_ok()
        );
        assert!(plan("Suma 0,001 mg y 0 mg en kg")
            .unwrap()
            .unwrap()
            .contains("0,000000001 kg"));
    }
}
