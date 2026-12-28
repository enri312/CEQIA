//! One prospective, non-repeating series per numeric lesson. UTC seconds on disk.
use super::{independent, model::{Lesson, StudyRecord}, variants};
use serde::{Deserialize, Serialize};

pub(super) const DAY: i64 = 86400;
pub(super) const WEEK: i64 = 7 * DAY;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Visit {
    pub at: i64,
    pub attempt: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Series {
    pub before: Visit,
    pub answer: i32,
    pub passed: bool,
    pub start: Option<Visit>,
    pub day: Option<Visit>,
    pub week: Option<Visit>,
}

pub(super) fn now() -> i64 {
    crate::capabilities::current_unix_seconds().unwrap_or(0)
}

pub(super) fn baseline(r: &StudyRecord) -> bool {
    independent::numeric(&r.lesson_id) && !r.last_passed && r.attempts <= 42
        && r.repair.as_ref().is_some_and(|f| f.series.is_none() && f.checks.is_empty())
}

pub(super) fn before_task(lesson: &Lesson) -> Lesson {
    // Reserve the 47th variant for the pretest. It never appears in a timed series.
    let mut task = variants::generate(lesson, 46, true, None);
    task.baseline = true;
    task
}

pub(super) fn pending(r: &StudyRecord) -> Option<&Series> {
    r.repair.as_ref()?.series.as_ref().filter(|s| s.start.is_some() && s.week.is_none())
}

pub(super) fn due(r: &StudyRecord, at: i64) -> bool {
    pending(r).is_some_and(|s| {
        let elapsed = at.saturating_sub(s.start.as_ref().unwrap().at);
        elapsed >= WEEK || (elapsed >= DAY && s.day.is_none())
    })
}

pub(super) fn register(r: &mut StudyRecord, at: i64) {
    let Some(fix) = r.repair.as_mut() else { return };
    let Some(series) = fix.series.as_mut() else { return };
    let visit = Visit { at, attempt: r.attempts };
    if let Some(start) = &series.start {
        if series.week.is_none() {
            if at >= start.at + WEEK { series.week = Some(visit); }
            else if at >= start.at + DAY && series.day.is_none() { series.day = Some(visit); }
        }
    } else if r.attempts <= 45 && (fix.checks.len() == 2 || !r.last_passed) {
        series.start = Some(visit);
    }
}

impl Series {
    pub(super) fn valid(&self, lesson: &Lesson, r: &StudyRecord, checks: &[independent::Check]) -> bool {
        let first = self.before.attempt;
        let time_ok = |t| (1..=253402300799i64).contains(&t);
        if !independent::numeric(&lesson.id) || !(2..=42).contains(&first) || first > r.attempts
            || !time_ok(self.before.at)
            || independent::grade(&before_task(lesson), self.answer, None) != Some(self.passed) {
            return false;
        }
        let Some(start) = &self.start else { return self.day.is_none() && self.week.is_none() };
        let Some(initial) = checks.first() else { return false };
        if !time_ok(start.at) || start.at < self.before.at || initial.attempt < first+2
            || start.attempt > 45 || start.attempt != initial.attempt + u32::from(initial.passed)
            || !checks.iter().any(|c| c.attempt == start.attempt) {
            return false;
        }
        let mut next = start.attempt + 1;
        for (visit, delay) in [(&self.day, DAY), (&self.week, WEEK)] {
            if let Some(v) = visit {
                if !time_ok(v.at) || v.at < start.at + delay || (delay == DAY && v.at >= start.at + WEEK)
                    || v.attempt != next || !checks.iter().any(|c| c.attempt == next) { return false; }
                next += 1;
            }
        }
        self.week.is_some() || r.attempts == next - 1
    }
}
