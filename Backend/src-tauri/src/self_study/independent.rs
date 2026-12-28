//! Cold numeric checks after a guided repair. No lesson text or example reaches Gemma.
use super::{model::{Lesson, StudyRecord}, resolver, variants};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Check {
    pub attempt: u32,
    pub answer: i32,
    pub passed: bool,
}

pub(super) fn numeric(id: &str) -> bool {
    matches!(id, "arithmetic-1" | "statistics-1" | "statistics-2")
}

pub(super) fn due(r: &StudyRecord) -> bool {
    // Within these first 47 generated variants x is unique. Stop before wraparound.
    numeric(&r.lesson_id) && r.active && r.last_passed && r.attempts <= 47
        && r.repair.as_ref().is_some_and(|fix| matches!(r.attempts.checked_sub(fix.attempt), Some(1 | 2)))
}

pub(super) fn request(task: &Lesson) -> Value {
    json!({
        "model":crate::local_inference::GEMMA_MODEL,"temperature":0,"max_tokens":192,
        "messages":[
            {"role":"system","content":"Resolvé el problema. En calculo escribí tu cálculo breve y en resultado el número final. Respondé en JSON."},
            {"role":"user","content":task.question}
        ],
        "response_format":{"type":"json_schema","json_schema":{"name":"respuesta","strict":true,"schema":{
            "type":"object","properties":{"calculo":{"type":"string","minLength":1,"maxLength":240},"resultado":{"type":"integer"}},
            "required":["calculo","resultado"],"additionalProperties":false
        }}}
    })
}

pub(super) fn answer(value: &Value) -> Option<i32> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Response { calculo: String, resultado: i32 }
    if value.pointer("/choices/0/finish_reason").is_some_and(|v| v != "stop") { return None; }
    let text = value.pointer("/choices/0/message/content")?.as_str()?;
    if text.len() > 2048 { return None; }
    let result: Response = serde_json::from_str(text).ok()?;
    (!result.calculo.trim().is_empty() && result.calculo.chars().count() <= 240)
        .then_some(result.resultado)
}

pub(super) fn grade(task: &Lesson, answer: i32, method: Option<resolver::Method>) -> Option<bool> {
    // Recompute from the statement and require agreement with the generated key.
    resolver::solve(task, method)?;
    let expected = i32::try_from(*task.steps.as_ref()?.1.last()?).ok()?;
    Some(answer == expected)
}

pub(super) fn valid(checks: &[Check], lesson: &Lesson, r: &StudyRecord) -> bool {
    if checks.is_empty() { return true; }
    if !numeric(&lesson.id) || checks.len() > 45 { return false; }
    let mut previous = 0;
    let mut passes = 0;
    for c in checks {
        if !(4..=48).contains(&c.attempt) || c.attempt <= previous || c.attempt > r.attempts
            || (c.attempt == r.attempts && c.passed != r.last_passed) { return false; }
        let task = variants::generate(lesson, (c.attempt - 2) as usize, true, None);
        if task.question == lesson.question || grade(&task, c.answer, None) != Some(c.passed) { return false; }
        passes += u32::from(c.passed);
        previous = c.attempt;
    }
    passes <= r.passes && checks.len() as u32 - passes < r.attempts.saturating_sub(r.passes)
}
