//! Only verified field mismatches are persisted. A rule is keyed by lesson and step.
use super::model::{Lesson, StudyRecord};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Repair {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) series: Option<super::retention::Series>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) checks: Vec<super::independent::Check>,
    pub(super) attempt: u32,
    pub(super) step: Fault,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) solution: Option<super::resolver::Solution>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Fault {
    ResultOnly,
    Product,
    Addition,
    Total,
    Count,
    Average,
    Order,
    Center,
    Inputs,
    And,
    Or,
    Contra,
    Argument,
}

use Fault::*;

fn fields(id: &str) -> &'static [Fault] {
    match id {
        "arithmetic-1" => &[Product, Addition],
        "statistics-1" => &[Total, Count, Average],
        "statistics-2" => &[Order, Order, Order, Order, Center],
        "logic-2" => &[Inputs, Inputs, And, Or],
        "logic-3" => &[Contra],
        "critical-thinking-2" => &[Argument],
        _ => &[],
    }
}

impl Repair {
    pub(super) fn valid(&self, r: &StudyRecord, lesson: &Lesson) -> bool {
        (fields(&r.lesson_id).contains(&self.step) || (self.step == ResultOnly
            && self.checks.iter().any(|c| c.attempt == self.attempt && !c.passed)))
            && self.series.as_ref().is_none_or(|s| s.valid(lesson, r, &self.checks))
            && super::independent::valid(&self.checks, lesson, r)
            && self.attempt >= 2
            && self.attempt <= r.attempts
            && r.last_passed == (self.attempt < r.attempts)
            && r.passes >= r.attempts - self.attempt
            && r.passes < r.attempts
            && self.solution.as_ref().is_none_or(|saved| {
                let original =
                    super::variants::generate(lesson, (self.attempt - 2) as usize, true, None);
                super::resolver::solve(&original, None).as_ref() == Some(saved)
            })
    }

    pub(super) fn hint(&self) -> &'static str {
        match self.step {
            ResultOnly=>"El resultado final no coincidió. Verificá cada operación.",
            Product=>"Falló el producto. Escribí primero el resultado de multiplicar, no uno de los factores.",
            Addition=>"El producto estaba bien. Sumale el primer término una sola vez.",
            Total=>"Falló el total. Agrupá los datos de dos en dos y sumá ambos subtotales.",
            Count=>"El total era correcto. Contá cada dato, incluso si se repite.",
            Average=>"Total y cantidad correctos. Dividí el primero por la segunda.",
            Order=>"Falló la lista ordenada. Extraé el menor restante cuatro veces. Conservá todos los valores originales.",
            Center=>"El orden era correcto. Usá solo las posiciones dos y tres para el promedio.",
            Inputs=>"Revisá la copia de P y Q. Mantené el orden y traducí verdadera a 1 y falsa a 0.",
            And=>"Revisá la conjunción. Solo vale 1 cuando las dos entradas son 1.",
            Or=>"Revisá la disyunción. Solo vale 0 cuando ambas entradas son 0.",
            Contra=>"La opción no coincidió. Escribí si no B entonces no A para una regla de A a B.",
            Argument=>"La opción no coincidió. Después de porque va la premisa y después de por eso va la conclusión. Copiá solo la frase pedida.",
        }
    }
}

// Called only after the normal evaluator accepts the response format and rejects the answer.
pub(super) fn diagnose(task: &Lesson, value: &serde_json::Value) -> Option<Fault> {
    let steps = fields(&task.id);
    if task.exact_text {
        return steps.first().copied();
    }
    let (_, expected) = task.steps.as_ref()?;
    let answer: serde_json::Value =
        serde_json::from_str(value.pointer("/choices/0/message/content")?.as_str()?).ok()?;
    let actual = super::prompts::numeric_steps(task, answer.get("pasos")?.clone())?;
    if task.id == "statistics-2" && expected.len() == 1 {
        return (actual != *expected).then_some(Center);
    }
    let index = expected.iter().zip(&actual).position(|(a, b)| a != b)?;
    steps.get(index).copied()
}
