//! Startup study orchestration and Tauri commands for a closed, sourced curriculum.
mod audit_trail;
mod coordinator;
mod domain;
mod idle_snn;
mod model;
mod prompts;
mod storage;
pub(crate) mod transfer;
mod variants;
mod independent;
mod retention;
mod repair;
mod resolver;

use audit_trail::CycleAudit;
use coordinator::Coordinator;
use crate::local_inference::StudyRequestFailure;
use domain::{apply_answer, curriculum, plan};
#[cfg(test)]
use domain::TRACKS;
pub(crate) use model::{SetStudyEnabled, StudySnapshot};
use prompts::checked_answer;
#[cfg(test)]
use prompts::quiz_body;
use std::path::Path;
use std::sync::{atomic::{AtomicU8, Ordering}, Arc};
use std::time::{Duration, Instant};
#[cfg(test)]
use storage::update_at;
use storage::{read_at, write_at, WRITE_LOCK};
use tauri::{AppHandle, Emitter, Manager};

#[cfg(test)]
pub(crate) fn seed_median_test(root: &Path, passed: bool) {
    let lesson = curriculum()
        .unwrap()
        .into_iter()
        .find(|l| l.id == "statistics-2")
        .unwrap();
    let mut state = StudySnapshot::default();
    apply_answer(&mut state, &lesson, passed, "2026-12-20T00:00:00Z").unwrap();
    write_at(root, &state).unwrap();
}

static COORDINATOR: Coordinator = Coordinator::new();
static STUDY_STAGE: AtomicU8 = AtomicU8::new(0);
const BACKGROUND_REVIEW_INTERVAL: Duration = Duration::from_secs(600);

type StudyEmitter = Arc<dyn Fn(&StudySnapshot) + Send + Sync>;
#[derive(Clone, Copy)]
enum StudyStage {
    Preparing = 0,
    Waiting = 1,
    Consulting = 2,
    Checking = 3,
}
fn stage_label(value: u8) -> &'static str {
    match value {
        1 => "waiting",
        2 => "consulting",
        3 => "checking",
        _ => "preparing",
    }
}
fn publish_stage(root: &Path, ticket: u64, stage: StudyStage, emit: &StudyEmitter) {
    if COORDINATOR.current(ticket)
        && STUDY_STAGE.swap(stage as u8, Ordering::AcqRel) != stage as u8
    {
        if let Ok(state) = observed_status_at(root, &COORDINATOR) {
            emit(&state);
        }
    }
}
pub(crate) const SELF_STUDY_CAPABILITY: &str = "memory.selfstudy.manage";

fn update_current_at(
    root: &Path,
    ticket: u64,
    coordinator: &Coordinator,
    update: impl FnOnce(&mut StudySnapshot),
) -> Result<StudySnapshot, String> {
    let _lock = WRITE_LOCK
        .lock()
        .map_err(|_| "El avance de estudio esta ocupado")?;
    let mut state = read_at(root)?;
    if coordinator.current(ticket) {
        update(&mut state);
        write_at(root, &state)?;
    }
    Ok(state)
}

async fn yield_turn() {
    let _ = tauri::async_runtime::spawn_blocking(|| std::thread::sleep(Duration::from_millis(500)))
        .await;
}
fn finish_at(
    root: &Path,
    phase: &str,
    error: Option<&str>,
    completed: bool,
    ticket: u64,
) -> Result<StudySnapshot, String> {
    let now = crate::capabilities::current_utc_timestamp()?;
    update_current_at(root, ticket, &COORDINATOR, |state| {
        state.phase = if state.enabled {
            phase.into()
        } else {
            "disabled".into()
        };
        state.last_error = error.map(str::to_string);
        if completed && state.enabled {
            state.last_completed_at = Some(now);
        }
    })
}

enum AttemptOutcome {
    Evaluated { state: StudySnapshot, passed: bool },
    TechnicalFailure { state: StudySnapshot },
    Cancelled,
}

/// Only a complete, validated answer can change the result of a lesson.
/// Technical failures preserve prior knowledge instead of grading it as wrong.
#[cfg(test)]
fn persist_checked_attempt_at(
    root: &Path,
    lesson: &model::Lesson,
    offset: usize,
    response: Result<serde_json::Value, StudyRequestFailure>,
    now: &str,
    may_save: impl Fn() -> bool,
) -> Result<AttemptOutcome, String> {
    save_attempt(root, lesson, offset, response, None, None, now, may_save)
}

#[cfg(test)]
fn save_attempt(root: &Path, lesson: &model::Lesson, offset: usize,
    response: Result<serde_json::Value, StudyRequestFailure>, first_error: Option<model::Step>,
    first_mode: Option<model::PracticeMode>, now: &str, may_save: impl Fn() -> bool,
) -> Result<AttemptOutcome, String> {
    save_review(lesson, root, lesson, offset, response, first_error, first_mode, now, may_save)
}

fn save_review(
    exercise: &model::Lesson,
    root: &Path,
    lesson: &model::Lesson,
    offset: usize,
    response: Result<serde_json::Value, StudyRequestFailure>,
    first_error: Option<model::Step>,
    first_mode: Option<model::PracticeMode>,
    now: &str,
    may_save: impl Fn() -> bool,
) -> Result<AttemptOutcome, String> {
    if !may_save() {
        return Ok(AttemptOutcome::Cancelled);
    }
    let final_error = response.as_ref().ok().filter(|_| lesson.id == "statistics-3")
        .map(|value| prompts::first_error(value, offset));
    let blind_answer = exercise.blind.then(|| response.as_ref().ok().and_then(independent::answer)).flatten();
    let diagnosis = response.as_ref().ok().and_then(|v| repair::diagnose(exercise, v));
    let _lock = WRITE_LOCK
        .lock()
        .map_err(|_| "El avance de estudio esta ocupado")?;
    let mut state = read_at(root)?;
    // Owner controls are checked again under the same lock used for persistence.
    if !state.enabled || !may_save() {
        return Ok(AttemptOutcome::Cancelled);
    }
    let at = retention::now();
    if exercise.baseline {
        let record = state.records.iter_mut().find(|r| r.lesson_id == lesson.id && retention::baseline(r))
            .ok_or("Falta el diagnóstico para la prueba inicial")?;
        let answer = response.as_ref().ok().and_then(independent::answer)
            .ok_or("Prueba inicial incompleta")?;
        let passed = independent::grade(exercise, answer, None).ok_or("Prueba inicial inválida")?;
        record.repair.as_mut().unwrap().series = Some(retention::Series {
            before: retention::Visit { at, attempt: record.attempts }, answer, passed,
            start: None, day: None, week: None,
        });
        // The pretest never activates the failed lesson or consumes its guided variant.
        write_at(root, &state)?;
        return Ok(AttemptOutcome::Evaluated { state, passed });
    }
    let assessment = match response {
        Ok(_) if exercise.blind => {
            let source = state.records.iter().find(|r| r.lesson_id == lesson.id && (independent::due(r) || retention::due(r, at)))
                .ok_or("Falta el ejercicio corregido")?;
            if variants::generate(lesson, source.attempts as usize - 1, true, None).question != exercise.question {
                return Ok(AttemptOutcome::Cancelled);
            }
            let method = source.repair.as_ref().and_then(|f| f.solution.as_ref()).map(|s| s.method);
            blind_answer.and_then(|a| independent::grade(exercise, a, method))
                .ok_or("No se pudo comprobar la prueba sin pistas")
        }
        Ok(value) => checked_answer(&value, exercise, offset).map_err(|_| {
            "La respuesta del ejercicio no pudo evaluarse; se conservó el resultado anterior sin calificar el ejercicio"
        }),
        Err(error) => Err(error.user_message()),
    };
    match assessment {
        Ok(passed) => {
            apply_answer(&mut state, lesson, passed, now)?;
            if !passed {
                let record = state.records.iter_mut().find(|r| r.lesson_id == lesson.id).unwrap();
                let fault = if exercise.blind { Some(repair::Fault::ResultOnly) } else { diagnosis };
                record.repair = fault.map(|step| {
                    let prior = record.repair.as_ref().and_then(|r| r.solution.as_ref());
                    let solution = resolver::solve(exercise, prior.map(|s| s.method));
                    let checks = record.repair.as_mut().map(|fix| std::mem::take(&mut fix.checks)).unwrap_or_default();
                    let series = record.repair.as_mut().and_then(|f| f.series.take());
                    repair::Repair { series, checks, attempt: record.attempts, step, solution }
                });
            }
            if let Some(answer) = blind_answer {
                let record = state.records.iter_mut().find(|r| r.lesson_id == lesson.id).unwrap();
                let fix = record.repair.as_mut().ok_or("Falta la corrección de origen")?;
                fix.checks.push(independent::Check { attempt: record.attempts, answer, passed });
                retention::register(record, at);
            }
            if lesson.id == "statistics-3" {
                let record = state.records.iter_mut().find(|r| r.lesson_id == lesson.id).unwrap();
                let final_error = final_error.flatten();
                let first_error = first_error.or(final_error);
                let procedure = passed.then(|| prompts::variance_proof(offset));
                record.practice.push(model::Practice { first_error, final_error, first_mode, passed, procedure });
                if record.practice.len() > 16 { record.practice.remove(0); }
            }
            write_at(root, &state)?;
            Ok(AttemptOutcome::Evaluated { state, passed })
        }
        Err(message) => {
            state.phase = "error".into();
            state.last_error = Some(message.into());
            write_at(root, &state)?;
            Ok(AttemptOutcome::TechnicalFailure { state })
        }
    }
}

async fn run_cycle_at(
    root: &Path,
    voice: crate::voice::session::VoiceSessionStore,
    emit: impl Fn(&StudySnapshot) + Send + Sync + 'static,
    ticket: u64,
    review: bool,
) -> Result<StudySnapshot, String> {
    let lessons = curriculum()?;
    let emit: StudyEmitter = Arc::new(emit);
    let selected = if review {
        let state = read_at(root)?;
        match next_review(&lessons, &state) {
            Some(lesson) => vec![lesson],
            None => return Ok(state),
        }
    } else {
        Vec::new()
    };
    STUDY_STAGE.store(StudyStage::Preparing as u8, Ordering::Release);
    let now = crate::capabilities::current_utc_timestamp()?;
    let state = update_current_at(root, ticket, &COORDINATOR, |state| {
        state.phase = if state.enabled {
            "studying".into()
        } else {
            "disabled".into()
        };
        if state.enabled {
            state.last_started_at = Some(now);
        }
        state.last_error = None;
    })?;
    let mut visible = state.clone();
    if visible.phase == "studying" {
        visible.phase = stage_label(StudyStage::Preparing as u8).into();
        if review && state.records.iter().any(|r| r.lesson_id == selected[0].id && !r.last_passed) {
            let mut schedule = COORDINATOR.schedule.lock().map_err(|_| "Coordinador ocupado")?;
            if schedule.active == Some(ticket) && COORDINATOR.current(ticket) {
                schedule.retry_lesson_id = Some(selected[0].id.clone());
                visible.retry_lesson_id = schedule.retry_lesson_id.clone();
            }
        }
    }
    emit(&visible);
    if !state.enabled || !COORDINATOR.current(ticket) {
        return Ok(state);
    }
    let selected = if review { selected } else {
        let at = retention::now();
        plan(&lessons, &state).into_iter().filter(|l| !state.records.iter().any(|r|
            r.lesson_id == l.id && retention::pending(r).is_some() && !retention::due(r, at))).collect()
    };
    let audit = CycleAudit::start(root);
    let result = study_selected_lessons(root, voice, emit, ticket, &selected, &state).await;
    if let Some(audit) = audit {
        audit.finish(root, &result);
    }
    result
}

async fn study_selected_lessons(
    root: &Path,
    voice: crate::voice::session::VoiceSessionStore,
    emit: StudyEmitter,
    ticket: u64,
    selected: &[model::Lesson],
    progress: &StudySnapshot,
) -> Result<StudySnapshot, String> {
    let runtime = crate::local_inference::runtime();
    let startup_generation = runtime.current_generation();
    let deadline = Instant::now() + Duration::from_secs(300);
    let generation = loop {
        if !COORDINATOR.current(ticket) || !runtime.generation_is_current(startup_generation) {
            let state = finish_at(root, "deferred", None, false, ticket)?;
            emit(&state);
            return Ok(state);
        }
        if Instant::now() >= deadline {
            let state = finish_at(
                root,
                "deferred",
                Some("No hubo un turno libre para iniciar el estudio"),
                false,
                ticket,
            )?;
            emit(&state);
            return Ok(state);
        }
        if voice.is_active() {
            publish_stage(root, ticket, StudyStage::Waiting, &emit);
            yield_turn().await;
            continue;
        }
        let caller = runtime.clone();
        let started = tauri::async_runtime::spawn_blocking(move || {
            if !COORDINATOR.current(ticket) {
                return Ok(None);
            }
            caller.start_for_study(startup_generation)
        })
        .await
        .map_err(|_| "No se pudo programar el motor de estudio")?;
        match started {
            Ok(Some(_)) => break runtime.current_generation(),
            Ok(None) => {
                publish_stage(root, ticket, StudyStage::Waiting, &emit);
                yield_turn().await;
            }
            Err(_) => {
                let state = finish_at(root, "error", Some("No se pudo iniciar Gemma local para estudiar; revisa su instalacion y el estado del motor"), false, ticket)?;
                emit(&state);
                return Ok(state);
            }
        }
    };
    let mut passed_count = 0;
    let mut attempted_count = 0;
    for lesson in selected {
        let offset = if lesson.id == "statistics-3" {
            progress.records.iter().find(|r| r.lesson_id == lesson.id)
                .map_or(0, |r| r.attempts as usize)
        } else {
            usize::from(uuid::Uuid::new_v4().as_bytes()[0]) % 3
        };
        let mut exercise = variants::next(lesson, progress);
        if let Some(r) = progress.records.iter().find(|r| r.lesson_id == lesson.id) {
            if retention::baseline(r) {
                exercise = retention::before_task(lesson);
            } else if retention::due(r, retention::now()) {
                // Even a failed day-one visit must not inject guidance into the week test.
                exercise = variants::generate(lesson, r.attempts as usize - 1, true, None);
                exercise.blind = true;
            } else if retention::pending(r).is_some() {
                continue;
            } else {
                exercise.blind = exercise.question != lesson.question && independent::due(r);
            }
        }
        let mut retries_remaining = 1;
        let mut hint = None;
        let mut first_error = None;
        let history = progress.records.iter().find(|r| r.lesson_id == lesson.id)
            .map_or(&[][..], |r| r.practice.as_slice());
        let first_mode = prompts::first_mode(lesson, offset, history);
        let response = loop {
            if Instant::now() >= deadline
                || !COORDINATOR.current(ticket)
                || !runtime.generation_is_current(generation)
            {
                let state = finish_at(root, "deferred", None, false, ticket)?;
                emit(&state);
                return Ok(state);
            }
            if voice.is_active() {
                publish_stage(root, ticket, StudyStage::Waiting, &emit);
                yield_turn().await;
                continue;
            }
            let current_voice = voice.clone();
            let emit_status = emit.clone();
            let status_root = root.to_owned();
            match crate::local_inference::gemma_background_chat(
                if exercise.blind || exercise.baseline { independent::request(&exercise) }
                else { prompts::adaptive_request(&exercise, offset, hint, history) },
                generation,
                move || !COORDINATOR.current(ticket) || current_voice.is_active(),
                move || publish_stage(&status_root, ticket, StudyStage::Consulting, &emit_status),
            )
            .await
            {
                Ok(Some(value)) => {
                    if hint.is_none() {
                        hint = prompts::variance_feedback(&value, lesson, offset);
                        if hint.is_some() {
                            first_error = prompts::first_error(&value, offset);
                            publish_stage(root, ticket, StudyStage::Checking, &emit);
                            continue;
                        }
                    }
                    break Ok(value);
                }
                Ok(None) => {
                    publish_stage(root, ticket, StudyStage::Waiting, &emit);
                    yield_turn().await;
                }
                Err(_) if !runtime.generation_is_current(generation) => {
                    let state = finish_at(root, "deferred", None, false, ticket)?;
                    emit(&state);
                    return Ok(state);
                }
                Err(error) if error.retryable() && retries_remaining > 0 => {
                    retries_remaining -= 1;
                    publish_stage(root, ticket, StudyStage::Waiting, &emit);
                    yield_turn().await;
                }
                Err(error) => break Err(error),
            }
        };
        // Recheck owner controls after I/O and again inside the persistence step.
        if !runtime.generation_is_current(generation) {
            break;
        }
        if response.is_ok() {
            publish_stage(root, ticket, StudyStage::Checking, &emit);
        }
        let now = crate::capabilities::current_utc_timestamp()?;
        let (state, passed) =
            match save_review(&exercise, root, lesson, offset, response, first_error, first_mode, &now, || {
                COORDINATOR.current(ticket) && runtime.generation_is_current(generation)
            })? {
                AttemptOutcome::Evaluated { state, passed } => (state, passed),
                AttemptOutcome::TechnicalFailure { state } => {
                    emit(&state);
                    return Ok(state);
                }
                AttemptOutcome::Cancelled => break,
            };
        attempted_count += 1;
        if passed {
            passed_count += 1;
        }
        let mut visible = state;
        visible.phase = stage_label(STUDY_STAGE.load(Ordering::Acquire)).into();
        emit(&visible);
    }
    let complete = attempted_count == selected.len()
        && COORDINATOR.current(ticket)
        && runtime.generation_is_current(generation);
    let phase = if !complete {
        "deferred"
    } else if passed_count == selected.len() {
        "completed"
    } else {
        "partial"
    };
    let state = finish_at(root, phase, None, complete, ticket)?;
    emit(&state);
    Ok(state)
}

fn observed_status_at(root: &Path, coordinator: &Coordinator) -> Result<StudySnapshot, String> {
    let schedule = coordinator
        .schedule
        .lock()
        .map_err(|_| "El coordinador de estudio esta ocupado")?;
    let _lock = WRITE_LOCK
        .lock()
        .map_err(|_| "El avance de estudio esta ocupado")?;
    let mut snapshot = read_at(root)?;
    if snapshot.phase == "studying" {
        // A saved phase can survive an interrupted shutdown; stages are live only.
        snapshot.phase = if schedule.active.is_some_and(|ticket| coordinator.current(ticket)) {
            snapshot.retry_lesson_id = schedule.retry_lesson_id.as_ref()
                .filter(|id| snapshot.records.iter().any(|r| &r.lesson_id == *id && !r.last_passed))
                .cloned();
            stage_label(STUDY_STAGE.load(Ordering::Acquire)).into()
        } else {
            "deferred".into()
        };
    }
    Ok(snapshot)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SelfStudyCapabilityProbe {
    Paused,
    Ready,
    Studying,
    Completed,
    Partial,
    Deferred,
    Failed,
    Unreadable,
}

pub(crate) fn capability_probe_at(root: &Path) -> SelfStudyCapabilityProbe {
    use SelfStudyCapabilityProbe::*;
    match observed_status_at(root, &COORDINATOR) {
        Err(_) => Unreadable,
        Ok(snapshot) if !snapshot.enabled => Paused,
        Ok(snapshot) => match snapshot.phase.as_str() {
            "studying" | "preparing" | "waiting" | "consulting" | "checking" => Studying,
            "completed" => Completed,
            "partial" => Partial,
            "deferred" => Deferred,
            "error" => Failed,
            _ => Ready,
        },
    }
}

#[tauri::command]
pub(crate) fn self_study_status(app: AppHandle) -> Result<StudySnapshot, String> {
    observed_status_at(&crate::util::ceqia_data_root_path(&app)?, &COORDINATOR)
}
#[tauri::command]
pub(crate) fn set_self_study_enabled(
    app: AppHandle,
    input: SetStudyEnabled,
) -> Result<StudySnapshot, String> {
    let root = crate::util::ceqia_data_root_path(&app)?;
    let (state, launch) = set_enabled_at(&root, input.enabled, &COORDINATOR)?;
    if !input.enabled {
        crate::local_inference::runtime().preempt_background();
    }
    let _ = app.emit("self-study-updated", &state);
    if let Some(ticket) = launch {
        launch_worker(app.clone(), ticket, false);
    }
    Ok(state)
}
fn set_enabled_at(
    root: &Path,
    enabled: bool,
    coordinator: &Coordinator,
) -> Result<(StudySnapshot, Option<u64>), String> {
    let mut schedule = coordinator
        .schedule
        .lock()
        .map_err(|_| "El coordinador de estudio esta ocupado")?;
    let _lock = WRITE_LOCK
        .lock()
        .map_err(|_| "El avance de estudio esta ocupado")?;
    let mut state = read_at(root)?;
    if state.enabled == enabled {
        return Ok((state, None));
    }
    state.enabled = enabled;
    state.phase = if enabled { "idle" } else { "disabled" }.into();
    state.last_error = None;
    write_at(root, &state)?;
    coordinator.control(enabled);
    let launch = if enabled {
        schedule.request(coordinator.ticket(), true)
    } else {
        schedule.cancel();
        None
    };
    Ok((state, launch))
}
#[cfg(all(debug_assertions, windows))]
mod desktop_probe;

fn review_signal(
    app: &AppHandle,
    window: &mut idle_snn::ReviewWindow,
    elapsed: Duration,
    epoch: u64,
    busy: bool,
    sample: impl FnOnce() -> Option<idle_snn::Signals>,
) -> bool {
    let ready = window.ready(elapsed, BACKGROUND_REVIEW_INTERVAL, epoch, busy, sample);
    if window.spikes.contains(&true) {
        let _ = app.emit("idle-snn-spikes", window.spikes);
    }
    ready
}

pub(crate) fn spawn_self_study(app: AppHandle) {
    #[cfg(all(debug_assertions, windows))]
    if desktop_probe::start(&app) {
        return;
    }
    let adaptive = cfg!(windows) && std::env::var("CEQIA_IDLE_SNN").as_deref() == Ok("1");
    let launch = crate::util::ceqia_data_root_path(&app)
        .ok()
        .and_then(|root| claim_startup_at(&root, &COORDINATOR, adaptive).ok().flatten());
    if let Some(ticket) = launch {
        launch_worker(app.clone(), ticket, false);
    }
    // The schedule belongs to the running desktop app, not the open screen.
    tauri::async_runtime::spawn(async move {
        let mut window =
            idle_snn::ReviewWindow::new(COORDINATOR.ticket(), BACKGROUND_REVIEW_INTERVAL);
        let start = Instant::now();
        let interval = if adaptive {
            idle_snn::SAMPLE_INTERVAL
        } else {
            BACKGROUND_REVIEW_INTERVAL
        };
        loop {
            tokio::time::sleep(interval).await;
            let voice = app.state::<crate::voice::session::VoiceSessionStore>();
            let runtime = crate::local_inference::runtime();
            let busy =
                voice.is_active() || !runtime.generation_is_current(runtime.current_generation());
            if adaptive {
                let epoch = COORDINATOR.ticket();
                let ready = review_signal(
                    &app,
                    &mut window,
                    start.elapsed(),
                    epoch,
                    busy || !COORDINATOR.current(epoch) || runtime.foreground_pending(),
                    idle_snn::sample,
                );
                if !ready {
                    continue;
                }
            } else if busy {
                continue;
            }
            if let Some(ticket) = crate::util::ceqia_data_root_path(&app)
                .ok()
                .and_then(|root| claim_review_at(&root, &COORDINATOR).ok().flatten())
            {
                launch_worker(app.clone(), ticket, true);
            }
        }
    });
}

fn next_review(lessons: &[model::Lesson], state: &StudySnapshot) -> Option<model::Lesson> {
    let at = retention::now();
    if let Some(r) = state.records.iter().filter(|r| retention::due(r, at)).min_by_key(|r| &r.studied_at) {
        return lessons.iter().find(|l| l.id == r.lesson_id).cloned();
    }
    // Finish the immediate post-test before unrelated failures can starve it.
    if let Some(r) = state.records.iter().filter(|r| independent::due(r)
        && r.repair.as_ref().and_then(|f| f.series.as_ref()).is_some_and(|s| s.start.is_none()))
        .min_by_key(|r| &r.studied_at) {
        return lessons.iter().find(|l| l.id == r.lesson_id).cloned();
    }
    // Look across all levels. The batch planner can hide a failed lesson
    // behind an unseen one in the same track.
    let failed = state.records.iter()
        .filter(|r| !r.last_passed && retention::pending(r).is_none())
        .min_by_key(|r| (&r.studied_at, r.repair.is_none() && r.practice.is_empty(), &r.id));
    if let Some(record) = failed {
        // After repeated failures, give another topic one turn. Never block
        // the last remaining exercise if there is nothing new to study.
        let latest = state.records.iter().max_by_key(|r| &r.studied_at);
        if latest.is_some_and(|r| !r.last_passed && r.attempts.saturating_sub(r.passes) >= 2) {
            if let Some(new) = plan(lessons, state).into_iter()
                .find(|l| !state.records.iter().any(|r| r.lesson_id == l.id))
            {
                return Some(new);
            }
        }
        return lessons.iter().find(|l| l.id == record.lesson_id).cloned();
    }
    if let Some(record) = state.records.iter().filter(|r| independent::due(r) && retention::pending(r).is_none()).min_by_key(|r| &r.studied_at) {
        return lessons.iter().find(|l| l.id == record.lesson_id).cloned();
    }
    plan(lessons, state).into_iter().find(|lesson| {
        !state.records.iter().any(|record| record.lesson_id == lesson.id && (retention::pending(record).is_some() || (record.active && record.last_passed)))
    })
}

fn claim_review_at(root: &Path, coordinator: &Coordinator) -> Result<Option<u64>, String> {
    let mut schedule = coordinator.schedule.lock().map_err(|_| "El coordinador de estudio está ocupado")?;
    if schedule.active.is_some() {
        return Ok(None);
    }
    let _lock = WRITE_LOCK.lock().map_err(|_| "El avance de estudio está ocupado")?;
    let state = read_at(root)?;
    let ticket = coordinator.ticket();
    if !state.enabled || !coordinator.current(ticket) || next_review(&curriculum()?, &state).is_none() {
        return Ok(None);
    }
    Ok(schedule.request(ticket, false))
}

fn claim_startup_at(root: &Path, coordinator: &Coordinator, adaptive: bool) -> Result<Option<u64>, String> {
    let mut schedule = coordinator
        .schedule
        .lock()
        .map_err(|_| "El coordinador de estudio esta ocupado")?;
    let _lock = WRITE_LOCK
        .lock()
        .map_err(|_| "El avance de estudio esta ocupado")?;
    if !read_at(root)?.enabled {
        coordinator.control(false);
        schedule.cancel();
        return Ok(None);
    }
    // Adaptive studies must also wait for admission on a cold start.
    if adaptive {
        return Ok(None);
    }
    Ok(schedule.request(coordinator.ticket(), false))
}
fn launch_worker(app: AppHandle, ticket: u64, review: bool) {
    struct RunningGuard {
        app: AppHandle,
        ticket: u64,
    }
    impl Drop for RunningGuard {
        fn drop(&mut self) {
            let launch = COORDINATOR.schedule.lock().ok().and_then(|mut schedule| {
                schedule.finish(self.ticket, COORDINATOR.current(COORDINATOR.ticket()))
            });
            if let Some(ticket) = launch {
                launch_worker(self.app.clone(), ticket, false);
            }
        }
    }
    tauri::async_runtime::spawn(async move {
        let _guard = RunningGuard {
            app: app.clone(),
            ticket,
        };
        let root = match crate::util::ceqia_data_root_path(&app) {
            Ok(root) => root,
            Err(_) => return,
        };
        let voice = app
            .state::<crate::voice::session::VoiceSessionStore>()
            .inner()
            .clone();
        let emitter_app = app.clone();
        if run_cycle_at(
            &root,
            voice,
            move |state| {
                let _ = emitter_app.emit("self-study-updated", state);
            },
            ticket,
            review,
        )
        .await
        .is_err()
        {
            if let Ok(state) = finish_at(&root, "error", Some("El avance o el curriculo no pudo verificarse; se conservaron los datos existentes"), false, ticket) {
                let _ = app.emit("self-study-updated", &state);
            }
        }
    });
}

#[cfg(test)]
mod tests;
