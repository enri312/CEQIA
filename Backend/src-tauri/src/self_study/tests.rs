use super::domain::{lesson_digest, validate_state};
use super::model::Lesson;
use super::storage::FILE;
use super::*;
use crate::audit::{validated_visible_events_at, AuditOutcome, AuditSource, AuditStage};
use std::sync::atomic::Ordering;
use std::{collections::HashSet, fs, path::PathBuf};

struct Store(PathBuf);
impl Store {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!("alice-self-study-test-{}", uuid::Uuid::new_v4())))
    }
}
impl Drop for Store {
    fn drop(&mut self) {
        if self.0.parent() == Some(std::env::temp_dir().as_path())
            && self
                .0
                .file_name()
                .is_some_and(|name| name.to_string_lossy().starts_with("alice-self-study-test-"))
        {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}
fn reply(lesson: &Lesson, choice: usize) -> serde_json::Value {
    serde_json::json!({"choices":[{"message":{"content":serde_json::json!({"basis":"Se aplica la regla de la lección.","lessonId":lesson.id,"choice":choice}).to_string()}}]})
}

fn approved_study_store() -> (Store, Lesson, StudySnapshot) {
    let store = Store::new();
    let lesson = curriculum().unwrap().remove(0);
    let mut state = StudySnapshot {
        phase: "studying".into(),
        last_completed_at: Some("2026-11-10T11:00:00Z".into()),
        ..StudySnapshot::default()
    };
    apply_answer(&mut state, &lesson, true, "2026-11-10T12:00:00Z").unwrap();
    write_at(&store.0, &state).unwrap();
    (store, lesson, state)
}

#[test]
fn journal_correlates_auto_study_outcomes_without_recording_course_contents() {
    for (phase, stage, outcome, reason) in [
        (
            "completed",
            AuditStage::Execution,
            AuditOutcome::Success,
            "SELF_STUDY_CYCLE_COMPLETED",
        ),
        (
            "partial",
            AuditStage::Execution,
            AuditOutcome::Success,
            "SELF_STUDY_CYCLE_PARTIAL",
        ),
        (
            "deferred",
            AuditStage::Block,
            AuditOutcome::Blocked,
            "SELF_STUDY_CYCLE_DEFERRED",
        ),
        (
            "disabled",
            AuditStage::Stop,
            AuditOutcome::Success,
            "SELF_STUDY_CYCLE_STOPPED",
        ),
        (
            "error",
            AuditStage::Error,
            AuditOutcome::Error,
            "SELF_STUDY_CYCLE_FAILED",
        ),
    ] {
        let (store, _lesson, mut state) = approved_study_store();
        state.phase = phase.into();
        CycleAudit::start(&store.0)
            .unwrap()
            .finish(&store.0, &Ok(state));
        let (healthy, events) = validated_visible_events_at(&store.0).unwrap();
        assert!(healthy);
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].stage, AuditStage::Request);
        assert_eq!(events[0].outcome, AuditOutcome::Pending);
        assert_eq!(events[0].operation_id, events[1].operation_id);
        assert_eq!(
            (
                events[1].stage,
                events[1].outcome,
                events[1].reason_code.as_str()
            ),
            (stage, outcome, reason)
        );
        assert!(events[1].duration_ms.is_some());
        assert!(events
            .iter()
            .all(|event| event.source == AuditSource::Memory
                && event.capability_id.as_deref() == Some(SELF_STUDY_CAPABILITY)
                && event.operation == "memory.selfstudy.cycle"
                && event.subject_digest.is_none()
                && event.decision.is_none()));
    }
}

#[test]
fn observed_phase_requires_a_current_worker_and_preserves_the_saved_progress() {
    let (store, _, saved) = approved_study_store();
    let coordinator = Coordinator::new();
    let file = store.0.join("memory").join(FILE);
    let before = fs::read(&file).unwrap();
    let interrupted = observed_status_at(&store.0, &coordinator).unwrap();
    assert_eq!(interrupted.phase, "deferred");
    assert_eq!(interrupted.records.len(), saved.records.len());
    assert!(interrupted.records[0].last_passed);

    let ticket = coordinator.ticket();
    coordinator.schedule.lock().unwrap().request(ticket, false);
    assert!(["preparing", "waiting", "consulting", "checking"].contains(
        &observed_status_at(&store.0, &coordinator).unwrap().phase.as_str()
    ));
    coordinator.control(false);
    assert_eq!(
        observed_status_at(&store.0, &coordinator).unwrap().phase,
        "deferred"
    );
    assert_eq!(fs::read(file).unwrap(), before);
}

#[test]
fn variance_review_keeps_failures_and_persists_only_a_verified_pass() {
    let store = Store::new();
    let lesson = curriculum().unwrap().into_iter().find(|l| l.id == "statistics-3").unwrap();
    let mut state = StudySnapshot::default();
    let now = "2026-11-11T12:00:00Z";
    apply_answer(&mut state, &lesson, false, now).unwrap();
    state.records[0].attempts = 111;
    write_at(&store.0, &state).unwrap();
    let answer = serde_json::json!({"lessonId":lesson.id, "media":4, "sumaCuadrados":8, "divisor":2, "varianza":4});
    let response = serde_json::json!({"choices":[{"message":{"content":answer.to_string()}}]});
    for offset in [111, 112] {
        persist_checked_attempt_at(&store.0, &lesson, offset, Ok(response.clone()), now, || true).unwrap();
        let saved = read_at(&store.0).unwrap();
        let record = &saved.records[0];
        assert_eq!(record.attempts, offset as u32 + 1);
        assert_eq!(record.passes, u32::from(offset == 112));
        assert_eq!(record.active, offset == 112);
        assert_eq!(record.lesson_sha256, lesson_digest(&lesson).unwrap());
    }
}

#[test]
fn a_technical_failure_preserves_previously_approved_knowledge() {
    let (store, lesson, before) = approved_study_store();
    let records_before = serde_json::to_vec(&before.records).unwrap();
    let outcome = persist_checked_attempt_at(
        &store.0,
        &lesson,
        0,
        Err(StudyRequestFailure::Other),
        "2026-11-11T12:00:00Z",
        || true,
    )
    .unwrap();
    let AttemptOutcome::TechnicalFailure { state } = outcome else {
        panic!("A transport failure must not be graded as an answer");
    };
    assert_eq!(state.phase, "error");
    assert!(state.last_error.as_deref().unwrap().contains("motor local"));
    assert_eq!(state.last_completed_at, before.last_completed_at);
    let saved = read_at(&store.0).unwrap();
    assert_eq!(serde_json::to_vec(&saved.records).unwrap(), records_before);
    assert!(saved.records[0].active && saved.records[0].last_passed);
    assert_eq!(saved.records[0].passes, 1);
    assert_eq!(saved.records[0].attempts, 1);
}

#[test]
fn unevaluable_responses_preserve_results_and_do_not_copy_model_output_into_errors() {
    let responses = [
        serde_json::json!({"choices":[{"message":{"content":"raw-output-that-must-not-enter-error"}}]}),
        serde_json::json!({"choices":[{"message":{"content":"{\"basis\":\"Se aplica la regla.\",\"lessonId\":\"other\",\"choice\":0}"}}]}),
        serde_json::json!({"choices":[]}),
    ];
    for response in responses {
        let (store, lesson, before) = approved_study_store();
        let records_before = serde_json::to_vec(&before.records).unwrap();
        let outcome = persist_checked_attempt_at(
            &store.0,
            &lesson,
            0,
            Ok(response),
            "2026-11-11T12:00:00Z",
            || true,
        )
        .unwrap();
        let AttemptOutcome::TechnicalFailure { state } = outcome else {
            panic!("An invalid response is not a failed exercise");
        };
        assert_eq!(state.phase, "error");
        let error = state.last_error.as_deref().unwrap();
        assert!(error.contains("no pudo evaluarse"));
        assert!(!error.contains("raw-output") && !error.contains("lessonId"));
        assert_eq!(state.last_completed_at, before.last_completed_at);
        assert_eq!(
            serde_json::to_vec(&read_at(&store.0).unwrap().records).unwrap(),
            records_before
        );
    }
}

#[test]
fn a_new_lesson_is_not_recorded_without_an_evaluable_answer() {
    for response in [Err(StudyRequestFailure::Other), Ok(serde_json::json!({"choices": []}))] {
        let store = Store::new();
        let lesson = curriculum().unwrap().remove(0);
        let outcome = persist_checked_attempt_at(
            &store.0,
            &lesson,
            0,
            response,
            "2026-11-11T12:00:00Z",
            || true,
        )
        .unwrap();
        assert!(matches!(outcome, AttemptOutcome::TechnicalFailure { .. }));
        let state = read_at(&store.0).unwrap();
        assert_eq!(state.phase, "error");
        assert!(state.records.is_empty());
        assert!(state.last_completed_at.is_none());
    }
}

#[test]
fn a_valid_wrong_answer_still_records_a_failed_exercise() {
    let (store, lesson, before) = approved_study_store();
    let outcome = persist_checked_attempt_at(
        &store.0,
        &lesson,
        0,
        Ok(reply(&lesson, (lesson.correct_option + 1) % 3)),
        "2026-11-11T12:00:00Z",
        || true,
    )
    .unwrap();
    assert!(matches!(
        outcome,
        AttemptOutcome::Evaluated { passed: false, .. }
    ));
    let saved = read_at(&store.0).unwrap();
    assert_eq!(saved.records[0].attempts, 2);
    assert_eq!(saved.records[0].passes, 1);
    assert!(!saved.records[0].last_passed && !saved.records[0].active);
    assert_eq!(saved.records[0].studied_at, "2026-11-11T12:00:00Z");
    assert_eq!(saved.last_completed_at, before.last_completed_at);
}

#[test]
fn a_valid_correct_answer_still_records_an_approved_exercise() {
    let (store, lesson, before) = approved_study_store();
    let outcome = persist_checked_attempt_at(
        &store.0,
        &lesson,
        0,
        Ok(reply(&lesson, lesson.correct_option)),
        "2026-11-11T12:00:00Z",
        || true,
    )
    .unwrap();
    assert!(matches!(
        outcome,
        AttemptOutcome::Evaluated { passed: true, .. }
    ));
    let saved = read_at(&store.0).unwrap();
    assert_eq!(saved.records[0].attempts, 2);
    assert_eq!(saved.records[0].passes, 2);
    assert!(saved.records[0].last_passed && saved.records[0].active);
    assert_eq!(saved.phase, "studying");
    assert_eq!(saved.last_completed_at, before.last_completed_at);
}

#[test]
fn pause_and_cancel_guards_prevent_answer_or_error_publication() {
    let (store, lesson, _) = approved_study_store();
    let file = store.0.join("memory").join(FILE);
    let before = fs::read(&file).unwrap();
    let calls = std::sync::atomic::AtomicUsize::new(0);
    let outcome = persist_checked_attempt_at(
        &store.0,
        &lesson,
        0,
        Err(StudyRequestFailure::Other),
        "2026-11-11T12:00:00Z",
        || calls.fetch_add(1, Ordering::AcqRel) == 0,
    )
    .unwrap();
    assert!(matches!(outcome, AttemptOutcome::Cancelled));
    assert_eq!(calls.load(Ordering::Acquire), 2);
    assert_eq!(fs::read(&file).unwrap(), before);

    update_at(&store.0, |state| {
        state.enabled = false;
        state.phase = "disabled".into();
    })
    .unwrap();
    let paused = fs::read(&file).unwrap();
    let outcome = persist_checked_attempt_at(
        &store.0,
        &lesson,
        0,
        Ok(reply(&lesson, lesson.correct_option)),
        "2026-11-11T12:00:00Z",
        || true,
    )
    .unwrap();
    assert!(matches!(outcome, AttemptOutcome::Cancelled));
    assert_eq!(fs::read(&file).unwrap(), paused);
}

#[test]
fn curriculum_covers_only_authorized_tracks_and_all_three_levels() {
    let lessons = curriculum().unwrap();
    assert_eq!(lessons.len(), TRACKS.len() * 3);
    for track in TRACKS {
        assert_eq!(
            lessons
                .iter()
                .filter(|lesson| lesson.track == track)
                .count(),
            3
        );
        for level in 1..=3 {
            assert!(lessons
                .iter()
                .any(|lesson| lesson.track == track && lesson.level == level));
        }
    }
    assert!(lessons
        .iter()
        .filter(|lesson| lesson.track == "biblical-history")
        .all(|lesson| lesson.source_url.contains("vatican.va")));
}

#[test]
fn each_cycle_visits_every_track_then_advances_and_reviews_without_duplicates() {
    let lessons = curriculum().unwrap();
    let mut state = StudySnapshot::default();
    for level in 1..=3 {
        let selected = plan(&lessons, &state);
        assert_eq!(selected.len(), TRACKS.len());
        assert_eq!(
            selected
                .iter()
                .map(|lesson| lesson.track.clone())
                .collect::<HashSet<_>>()
                .len(),
            TRACKS.len()
        );
        assert!(selected.iter().all(|lesson| lesson.level == level));
        for lesson in selected {
            apply_answer(
                &mut state,
                &lesson,
                true,
                &format!("2026-11-10T12:0{level}:00Z"),
            )
            .unwrap();
        }
    }
    assert_eq!(state.records.len(), TRACKS.len() * 3);
    let review = plan(&lessons, &state);
    assert!(review.iter().all(|lesson| lesson.level == 1));
    let lesson = &review[0];
    apply_answer(&mut state, lesson, false, "2026-11-10T13:00:00Z").unwrap();
    let record = state
        .records
        .iter()
        .find(|record| record.lesson_id == lesson.id)
        .unwrap();
    assert!(!record.active && !record.last_passed);
    assert_eq!(record.passes, 1);
    assert_eq!(record.attempts, 2);
    assert_eq!(plan(&lessons, &state)[0].id, lesson.id);
    validate_state(&state, &lessons).unwrap();
}

#[test]
fn new_subjects_are_prioritized_when_existing_curriculum_is_already_studied() {
    let lessons = curriculum().unwrap();
    let mut state = StudySnapshot::default();
    for lesson in lessons
        .iter()
        .filter(|lesson| !matches!(lesson.track.as_str(), "critical-thinking" | "ethics" | "ethics-specializations"))
    {
        apply_answer(&mut state, lesson, true, "2026-11-14T12:00:00Z").unwrap();
    }
    assert_eq!(state.records.len(), 42);
    validate_state(&state, &lessons).unwrap();
    let selected = plan(&lessons, &state);
    assert_eq!(selected[0].track, "critical-thinking");
    assert_eq!(selected[1].track, "ethics");
    assert_eq!(selected[2].track, "ethics-specializations");
    assert_eq!(selected.len(), TRACKS.len());
}

#[test]
fn repeated_failures_do_not_block_unseen_lessons_or_older_retries() {
    let lessons = curriculum().unwrap();
    let first = lessons
        .iter()
        .find(|lesson| lesson.id == "calculus-1")
        .unwrap();
    let second = lessons
        .iter()
        .find(|lesson| lesson.id == "calculus-2")
        .unwrap();
    let third = lessons
        .iter()
        .find(|lesson| lesson.id == "calculus-3")
        .unwrap();
    let mut state = StudySnapshot::default();
    for (lesson, passed, minute) in [
        (first, true, "00"),
        (second, false, "01"),
        (second, false, "02"),
    ] {
        apply_answer(
            &mut state,
            lesson,
            passed,
            &format!("2026-11-10T12:{minute}:00Z"),
        )
        .unwrap();
    }
    let next_calculus = |state: &StudySnapshot| {
        plan(&lessons, state)
            .into_iter()
            .find(|lesson| lesson.track == "calculus")
            .unwrap()
            .id
    };
    assert_eq!(next_calculus(&state), third.id);
    apply_answer(&mut state, third, false, "2026-11-10T12:03:00Z").unwrap();
    assert_eq!(next_calculus(&state), second.id);
    apply_answer(&mut state, second, false, "2026-11-10T12:04:00Z").unwrap();
    assert_eq!(next_calculus(&state), third.id);
    assert!(state
        .records
        .iter()
        .filter(|record| !record.last_passed)
        .all(|record| !record.active));
}

#[test]
#[ignore = "Lee el registro real de autoestudio y muestra sólo el plan, sin iniciar Gemma ni escribir"]
fn live_canonical_study_plan_is_read_only() {
    let root =
        PathBuf::from(std::env::var_os("CEQIA_LIVE_DATA_DIR").expect("authorized data root"));
    assert!(root.is_absolute());
    let file = root.join("memory").join(FILE);
    let before = fs::read(&file).unwrap();
    let state = read_at(&root).unwrap();
    let selected = plan(&curriculum().unwrap(), &state);
    assert_eq!(selected.len(), TRACKS.len());
    assert_eq!(before, fs::read(&file).unwrap());
    println!(
        "PRIORITY: {}",
        selected
            .iter()
            .map(|lesson| lesson.id.as_str())
            .collect::<Vec<_>>()
            .join(", ")
    );
}

#[test]
fn shuffled_quiz_uses_a_hidden_key_and_rejects_fabricated_answers() {
    for lesson in curriculum().unwrap() {
        for offset in 0..3 {
            let body = quiz_body(&lesson, offset).to_string();
            assert!(!body.contains("correctOption"));
            assert!(!body.contains("explanation"));
            if lesson.id == "statistics-3" {
                assert!(checked_answer(&reply(&lesson, 2), &lesson, offset).is_err());
                continue;
            }
            for choice in 0..3 {
                assert_eq!(
                    checked_answer(&reply(&lesson, choice), &lesson, offset).unwrap(),
                    (choice + offset) % 3 == lesson.correct_option
                );
            }
            assert!(checked_answer(&reply(&lesson, 3), &lesson, offset).is_err());
        }
    }
    let lesson = &curriculum().unwrap()[0];
    for basis in [" \t".to_owned(), "a".repeat(161)] {
        let content = serde_json::json!({"basis":basis, "lessonId":lesson.id, "choice":lesson.correct_option});
        let result = serde_json::json!({"choices":[{"message":{"content":content.to_string()}}]});
        assert!(checked_answer(&result, lesson, 0).is_err());
    }
    assert!(checked_answer(
        &serde_json::json!({"choices":[{"message":{"content":"respuesta sin JSON"}}]}),
        lesson,
        0
    )
    .is_err());
}

#[test]
fn study_store_preserves_other_memories_and_rejects_tampered_or_off_topic_content() {
    let store = Store::new();
    assert!(read_at(&store.0).unwrap().records.is_empty());
    assert!(!store.0.exists());
    let folder = store.0.join("memory");
    fs::create_dir_all(folder.join("notes")).unwrap();
    let sources = [
        folder.join("records.json"),
        folder.join("automatic-v1.json"),
        folder.join("notes/personal.md"),
    ];
    for source in &sources {
        fs::write(source, "private-source-unchanged").unwrap();
    }
    let mut state = StudySnapshot::default();
    let lessons = curriculum().unwrap();
    apply_answer(&mut state, &lessons[0], true, "2026-11-10T12:00:00Z").unwrap();
    write_at(&store.0, &state).unwrap();
    let loaded = read_at(&store.0).unwrap();
    assert_eq!(
        loaded.records[0].lesson_sha256,
        lesson_digest(&lessons[0]).unwrap()
    );
    for source in &sources {
        assert_eq!(
            fs::read_to_string(source).unwrap(),
            "private-source-unchanged"
        );
    }
    let original = fs::read(folder.join(FILE)).unwrap();
    for change in ["content", "track", "sourceUrl", "lessonSha256"] {
        let mut value = serde_json::to_value(&state).unwrap();
        value["records"][0][change] = serde_json::json!("unapproved-data");
        fs::write(folder.join(FILE), serde_json::to_vec(&value).unwrap()).unwrap();
        let before = fs::read(folder.join(FILE)).unwrap();
        assert!(update_at(&store.0, |state| state.enabled = false).is_err());
        assert_eq!(fs::read(folder.join(FILE)).unwrap(), before);
    }
    fs::write(folder.join(FILE), original).unwrap();
    assert!(read_at(&store.0).is_ok());
}

#[test]
fn paused_study_cannot_activate_new_knowledge() {
    let mut state = StudySnapshot {
        enabled: false,
        ..StudySnapshot::default()
    };
    apply_answer(
        &mut state,
        &curriculum().unwrap()[0],
        true,
        "2026-11-10T12:00:00Z",
    )
    .unwrap();
    assert!(state.records.is_empty());
}

#[test]
fn a_disabled_startup_does_not_start_the_model_or_advance_any_lesson() {
    let store = Store::new();
    write_at(
        &store.0,
        &StudySnapshot {
            enabled: false,
            ..StudySnapshot::default()
        },
    )
    .unwrap();
    let before = crate::local_inference::runtime().current_generation();
    let result = tauri::async_runtime::block_on(run_cycle_at(
        &store.0,
        crate::voice::session::VoiceSessionStore::default(),
        |_| {},
        COORDINATOR.ticket(),
        false,
    ))
    .unwrap();
    assert!(!result.enabled);
    assert_eq!(result.phase, "disabled");
    assert!(result.records.is_empty());
    assert!(!store.0.join("audit").exists());
    assert_eq!(
        crate::local_inference::runtime().current_generation(),
        before
    );
}

#[test]
fn redundant_enable_keeps_the_active_phase_and_does_not_queue_another_cycle() {
    let store = Store::new();
    let coordinator = Coordinator::new();
    write_at(
        &store.0,
        &StudySnapshot {
            phase: "studying".into(),
            ..StudySnapshot::default()
        },
    )
    .unwrap();
    coordinator
        .schedule
        .lock()
        .unwrap()
        .request(coordinator.ticket(), false);
    let before = fs::read(store.0.join("memory").join(FILE)).unwrap();
    let (state, launch) = set_enabled_at(&store.0, true, &coordinator).unwrap();
    assert_eq!(state.phase, "studying");
    assert_eq!(launch, None);
    assert_eq!(fs::read(store.0.join("memory").join(FILE)).unwrap(), before);
    assert_eq!(
        coordinator
            .schedule
            .lock()
            .unwrap()
            .finish(coordinator.ticket(), true),
        None
    );
}

#[test]
fn adaptive_startup_waits_for_admission_and_preserves_owner_pause() {
    let store = Store::new();
    write_at(&store.0, &StudySnapshot::default()).unwrap();
    let coordinator = Coordinator::new();
    assert_eq!(claim_startup_at(&store.0, &coordinator, true).unwrap(), None);
    assert!(coordinator.schedule.lock().unwrap().active.is_none());
    assert_eq!(claim_review_at(&store.0, &coordinator).unwrap(), Some(coordinator.ticket()));
    assert_eq!(claim_review_at(&store.0, &coordinator).unwrap(), None);
    let normal = Coordinator::new();
    assert_eq!(claim_startup_at(&store.0, &normal, false).unwrap(), Some(normal.ticket()));
    let paused = Coordinator::new();
    set_enabled_at(&store.0, false, &paused).unwrap();
    assert_eq!(claim_startup_at(&store.0, &paused, true).unwrap(), None);
    assert_eq!(claim_review_at(&store.0, &paused).unwrap(), None);
    assert!(!paused.current(paused.ticket()));
}

#[test]
fn disabled_startup_has_no_worker_and_enabling_claims_exactly_one() {
    let store = Store::new();
    let coordinator = Coordinator::new();
    write_at(
        &store.0,
        &StudySnapshot {
            enabled: false,
            phase: "disabled".into(),
            ..StudySnapshot::default()
        },
    )
    .unwrap();
    let before = fs::read(store.0.join("memory").join(FILE)).unwrap();
    assert_eq!(claim_startup_at(&store.0, &coordinator, false).unwrap(), None);
    assert_eq!(fs::read(store.0.join("memory").join(FILE)).unwrap(), before);
    let (_, launch) = set_enabled_at(&store.0, true, &coordinator).unwrap();
    assert_eq!(launch, Some(coordinator.ticket()));
    assert_eq!(claim_startup_at(&store.0, &coordinator, false).unwrap(), None);
}

#[test]
fn paused_then_resumed_cycle_cannot_commit_an_old_answer_or_phase() {
    let store = Store::new();
    let coordinator = Coordinator::new();
    let old = coordinator.ticket();
    coordinator.schedule.lock().unwrap().request(old, false);
    set_enabled_at(&store.0, false, &coordinator).unwrap();
    let (_, launch) = set_enabled_at(&store.0, true, &coordinator).unwrap();
    assert_eq!(launch, None);
    let before = fs::read(store.0.join("memory").join(FILE)).unwrap();
    let lesson = &curriculum().unwrap()[0];
    let outcome =
        persist_checked_attempt_at(&store.0, lesson, 0, Err(StudyRequestFailure::Other), "2026-11-11T12:00:00Z", || {
            coordinator.current(old)
        })
        .unwrap();
    assert!(matches!(outcome, AttemptOutcome::Cancelled));
    update_current_at(&store.0, old, &coordinator, |state| {
        state.phase = "error".into()
    })
    .unwrap();
    assert_eq!(fs::read(store.0.join("memory").join(FILE)).unwrap(), before);
    assert_eq!(
        coordinator.schedule.lock().unwrap().finish(old, true),
        Some(coordinator.ticket())
    );
}

#[test]
#[ignore = "one isolated scheduled review with installed Gemma and synthetic idle signals"]
fn live_single_review_after_simulated_idle() {
    assert_eq!(std::env::var("CEQIA_SELF_STUDY_LIVE").as_deref(), Ok("1"));
    let runtime = crate::local_inference::runtime();
    assert!(!runtime.snapshot().unwrap().running);
    let store = Store::new();
    write_at(&store.0, &StudySnapshot::default()).unwrap();
    let epoch = COORDINATOR.ticket();
    let mut window = idle_snn::ReviewWindow::new(epoch, BACKGROUND_REVIEW_INTERVAL);
    for seconds in [540, 570, 600] {
        let ready = window.ready(
            Duration::from_secs(seconds), BACKGROUND_REVIEW_INTERVAL, epoch, false,
            || Some(idle_snn::Signals {
                idle_seconds: seconds as u32, available_mib: 8192, plugged_in: true,
            }),
        );
        assert_eq!(ready, seconds == 600);
    }
    let ticket = claim_review_at(&store.0, &COORDINATOR).unwrap().unwrap();
    let result = tauri::async_runtime::block_on(run_cycle_at(
        &store.0,
        crate::voice::session::VoiceSessionStore::default(),
        |state| println!("stage={}", state.phase),
        ticket,
        true,
    ));
    runtime.stop().unwrap();
    COORDINATOR.schedule.lock().unwrap().finish(ticket, true);
    let state = result.unwrap();
    assert!(matches!(state.phase.as_str(), "completed" | "partial"), "{:?}", state.last_error);
    let saved = read_at(&store.0).unwrap();
    assert_eq!(saved.records.len(), 1);
    assert_eq!(saved.records[0].attempts, 1);
    assert!(saved.last_completed_at.is_some());
    let record = &saved.records[0];
    assert_eq!(record.last_passed, saved.phase == "completed");
    println!("lesson={} attempts={} passed={}", record.lesson_id, record.attempts, record.last_passed);
}

#[test]
#[ignore = "starts installed Gemma; optionally resumes a read-only copy of a real study store"]
fn live_self_study_checks_all_tracks_with_real_gemma() {
    assert_eq!(std::env::var("CEQIA_SELF_STUDY_LIVE").as_deref(), Ok("1"));
    let runtime = crate::local_inference::runtime();
    assert!(
        !runtime.snapshot().unwrap().running,
        "The real probe must not take over an existing Gemma session"
    );
    let store = Store::new();
    let source = std::env::var_os("CEQIA_LIVE_DATA_DIR").map(|value| {
        let root = PathBuf::from(value);
        assert!(root.is_absolute());
        let file = root.join("memory").join(FILE);
        let original = fs::read(&file).unwrap();
        let snapshot = read_at(&root).unwrap();
        assert!(snapshot.enabled, "The source has auto-study paused");
        write_at(&store.0, &snapshot).unwrap();
        (file, original)
    });
    let before = read_at(&store.0).unwrap();
    let selected = plan(&curriculum().unwrap(), &before);
    let result = tauri::async_runtime::block_on(run_cycle_at(
        &store.0,
        crate::voice::session::VoiceSessionStore::default(),
        |_| {},
        COORDINATOR.ticket(),
        false,
    ));
    let stopped = runtime.stop();
    let state = result.unwrap();
    stopped.unwrap();
    if let Some((file, original)) = source {
        assert_eq!(fs::read(file).unwrap(), original);
    }
    assert!(
        matches!(state.phase.as_str(), "completed" | "partial"),
        "{:?}",
        state.last_error
    );
    assert_eq!(selected.len(), TRACKS.len());
    let mut passed = 0;
    let mut newly_approved = Vec::new();
    for lesson in &selected {
        let prior = before
            .records
            .iter()
            .find(|record| record.lesson_id == lesson.id);
        let evaluated = state
            .records
            .iter()
            .find(|record| record.lesson_id == lesson.id)
            .unwrap();
        assert_eq!(
            evaluated.attempts,
            prior.map_or(1, |record| record.attempts + 1)
        );
        if evaluated.last_passed && evaluated.active {
            passed += 1;
            if prior.is_none_or(|record| !record.last_passed) {
                newly_approved.push(lesson.id.as_str());
            }
        }
    }
    assert!(
        passed > 0,
        "A source projection alone must not count as real model learning"
    );
    assert_eq!(
        read_at(&store.0).unwrap().records.len(),
        state.records.len()
    );
    assert!(!store.0.join("memory/records.json").exists());
    let (audit_healthy, events) = validated_visible_events_at(&store.0).unwrap();
    assert!(audit_healthy);
    assert_eq!(events.len(), 2);
    assert_eq!(events[0].reason_code, "SELF_STUDY_CYCLE_STARTED");
    assert_eq!(events[0].operation_id, events[1].operation_id);
    assert_eq!(events[1].stage, AuditStage::Execution);
    assert_eq!(
        events[1].reason_code,
        if state.phase == "completed" {
            "SELF_STUDY_CYCLE_COMPLETED"
        } else {
            "SELF_STUDY_CYCLE_PARTIAL"
        }
    );
    println!(
        "SELF_STUDY_LIVE attempted={} passed={passed} newlyApproved={} canonicalWrites=false",
        selected.len(),
        newly_approved.join(",")
    );
}

#[test]
fn review_claims_only_a_pending_lesson_and_respects_owner_pause_and_overlap() {
    let store = Store::new();
    let coordinator = Coordinator::new();
    let lessons = curriculum().unwrap();
    let mut state = StudySnapshot::default();
    for lesson in &lessons {
        apply_answer(&mut state, lesson, lesson.id != lessons[0].id, "2026-11-10T12:00:00Z").unwrap();
    }
    assert_eq!(next_review(&lessons, &state).unwrap().id, lessons[0].id);
    write_at(&store.0, &state).unwrap();
    let ticket = claim_review_at(&store.0, &coordinator).unwrap().unwrap();
    assert_eq!(claim_review_at(&store.0, &coordinator).unwrap(), None);
    coordinator.schedule.lock().unwrap().finish(ticket, true);
    let file = store.0.join("memory").join(FILE);
    let before = fs::read(&file).unwrap();
    set_enabled_at(&store.0, false, &coordinator).unwrap();
    assert_eq!(claim_review_at(&store.0, &coordinator).unwrap(), None);
    assert!(read_at(&store.0).unwrap().records.iter().filter(|record| record.last_passed).count() == lessons.len() - 1);
    assert!(!before.is_empty());

    state.enabled = true;
    apply_answer(&mut state, &lessons[0], true, "2026-11-10T12:01:00Z").unwrap();
    assert!(next_review(&lessons, &state).is_none());
    write_at(&store.0, &state).unwrap();
    let before = fs::read(&file).unwrap();
    assert_eq!(claim_review_at(&store.0, &Coordinator::new()).unwrap(), None);
    assert_eq!(fs::read(file).unwrap(), before);
}

#[test]
fn repeated_errors_persist_and_guide_review_without_leaking_into_transfer() {
    let store = Store::new();
    let lesson = curriculum().unwrap().into_iter().find(|l| l.id == "statistics-3").unwrap();
    let now = "2026-12-20T00:00:00Z";
    for (offset, (media, squares, variance)) in [(4,8,4), (6,18,9)].into_iter().enumerate() {
        let answer = serde_json::json!({"lessonId":lesson.id, "media":media, "sumaCuadrados":squares, "divisor":2, "varianza":variance});
        let first = serde_json::json!({"choices":[{"message":{"content":answer.to_string().replace("\"divisor\":2", "\"divisor\":3")}}]});
        let fault = prompts::first_error(&first, offset);
        assert_eq!(fault, Some(model::Step::Divisor));
        assert_eq!(checked_answer(&first,&lesson,offset), Ok(false));
        let corrected = serde_json::json!({"choices":[{"message":{"content":answer.to_string()}}]});
        save_attempt(&store.0,&lesson,offset,Ok(corrected),fault,None,now,||true).unwrap();
    }
    let reloaded = read_at(&store.0).unwrap();
    let applied = transfer::compare(&store.0, &[("A","[0,7,10,12]"),("B","[8,8,8,8,8]")],false).unwrap();
    assert!(applied.starts_with("Menor dispersión: B."));
    assert!(applied.contains("Por errores previos en divisor"));
    let history = &reloaded.records[0].practice;
    assert_eq!(history.len(),2);
    assert!(history.iter().all(|p| p.passed && p.first_error == Some(model::Step::Divisor)));
    assert!(prompts::adaptive_request(&lesson,2,None,history).to_string().contains("Revisá el divisor"));
    let replay = prompts::adaptive_request(&lesson,2,None,history).to_string();
    assert!(replay.contains("Corrección anterior verificada con [3, 6, 9]"));
    let mut failures=history.clone();
    for trial in &mut failures {trial.passed=false;trial.procedure=None;}
    let fallback = prompts::adaptive_request(&lesson,2,None,&failures).to_string();
    assert!(!fallback.contains("Corrección anterior") && !fallback.contains("Repaso anterior"));
    assert_eq!(prompts::first_mode(&lesson,2,history), Some(model::PracticeMode::Recall));
    assert_eq!(prompts::first_mode(&lesson,8,history), Some(model::PracticeMode::Independent));
    assert_eq!(prompts::adaptive_request(&lesson,8,None,history),prompts::study_request(&lesson,8,None));
    assert!(prompts::procedure_request(prompts::independent_request(&lesson,[6,4,2]),[6,4,2],&history[..1]).is_none());
    let retry = prompts::adaptive_request(&lesson,8,Some("Revisá"),history).to_string();
    assert!(retry.contains("Corrección anterior verificada") && !retry.contains("Sus cuadrados son"));
    let answer = serde_json::json!({"lessonId":"statistics-3","media":7,"sumaCuadrados":2,"divisor":3,"varianza":1});
    let final_reply = serde_json::json!({"choices":[{"message":{"content":answer.to_string()}}]});
    save_attempt(&store.0,&lesson,2,Ok(final_reply),Some(model::Step::Squares),Some(model::PracticeMode::Recall),now,||true).unwrap();
    let state = read_at(&store.0).unwrap();
    let latest = state.records[0].practice.last().unwrap();
    assert_eq!(latest.first_error, Some(model::Step::Squares));
    assert_eq!(latest.final_error, Some(model::Step::Divisor));
    assert!(!latest.passed && latest.procedure.is_none());
    assert!(transfer::compare(&store.0, &[("A","[0,7,10,12]"),("B","[8,8,8,8,8]")],false).is_err());
    let mut persisted = state.records[0].practice.clone();
    let next = |history: &[model::Practice]| prompts::adaptive_request(&lesson,3,None,history).to_string();
    assert!(next(&persisted).contains("Revisá el divisor"));
    let mut success = persisted[0].clone();
    success.first_mode = Some(model::PracticeMode::Independent);
    success.first_error = None;
    success.procedure = Some(prompts::variance_proof(8));
    persisted.push(success.clone());
    assert!(next(&persisted).contains("Revisá el divisor"));
    success.procedure = Some(prompts::variance_proof(9));
    persisted.push(success);
    assert!(!next(&persisted).contains("Revisá el divisor"));
    let before = fs::read(store.0.join("memory").join(FILE)).unwrap();
    save_attempt(&store.0,&lesson,3,Err(StudyRequestFailure::Other),None,None,now,||false).unwrap();
    assert_eq!(before,fs::read(store.0.join("memory").join(FILE)).unwrap());
}

#[test]
#[ignore = "requiere Gemma local en CEQIA_QUIZ_PORT"]
fn live_adaptive_practice() {
    let port: u16 = std::env::var("CEQIA_QUIZ_PORT").unwrap().parse().unwrap();
    let store = Store::new();
    let lesson = curriculum().unwrap().into_iter().find(|l| l.id == "statistics-3").unwrap();
    tauri::async_runtime::block_on(async {
        let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(90)).build().unwrap();
        let ask = |body: serde_json::Value| {
            let req = client.post(format!("http://127.0.0.1:{port}/v1/chat/completions")).json(&body);
            async move {
                let response = req.send().await.unwrap().error_for_status().unwrap().json::<serde_json::Value>().await.unwrap();
                response
            }
        };
        let mut direct = 0;
        let mut corrected = 0;
        for offset in 0..6 {
            let state = read_at(&store.0).unwrap();
            let history = state.records.first().map_or(&[][..], |r| r.practice.as_slice());
            let body = prompts::adaptive_request(&lesson,offset,None,history);
            let focused = body.to_string().contains("Revisá la");
            let replayed = body.to_string().contains("Corrección anterior verificada");
            let first = ask(body).await;
            let fault = prompts::first_error(&first, offset);
            let final_reply = match prompts::variance_feedback(&first,&lesson,offset) {
                Some(hint) => ask(prompts::adaptive_request(&lesson,offset,Some(hint),history)).await,
                None => first,
            };
            let result = save_attempt(&store.0,&lesson,offset,Ok(final_reply),fault,prompts::first_mode(&lesson, offset, history),
                "2026-12-20T00:00:00Z",||true).unwrap();
            let AttemptOutcome::Evaluated { passed, .. } = result else { panic!("intento no evaluable") };
            let saved = read_at(&store.0).unwrap();
            let trial = saved.records[0].practice.last().unwrap();
            assert_eq!((trial.first_error,trial.passed),(fault,passed));
            assert_eq!(trial.procedure.is_some(), passed);
            let replay = transfer::compare(&store.0, &[("A","[1,3]"),("B","[4,4,4,4]")],false);
            if passed {
                assert!(replay.unwrap().starts_with("Menor dispersión: B."));
            } else {
                assert!(replay.is_err());
            }
            direct += usize::from(passed && fault.is_none());
            corrected += usize::from(passed && fault.is_some());
            println!("ejercicio={offset} refuerzo={focused} ejemplo={replayed} error={fault:?} aprobado={passed}");
        }
        println!("primer intento={direct}/6 corregidos={corrected} aprobados={}/6",direct+corrected);
        if let Ok(report) = std::env::var("CEQIA_P12_TRANSFER_REPORT") {
            let loaded = read_at(&store.0).unwrap();
            let history = &loaded.records[0].practice;
            let before = fs::read(store.0.join("memory").join(FILE)).unwrap();
            let sets: [[[i32; 3]; 10]; 2] = serde_json::from_str(include_str!(
                "../../../../evals/fixtures/p12-memory-transfer.json"
            )).unwrap();
            let mut rows = Vec::new();
            for (group, set) in sets.iter().enumerate() {
                for (index, &target) in set.iter().enumerate() {
                    let control = prompts::independent_request(&lesson, target);
                    let recalled = prompts::procedure_request(control.clone(), target, history)
                        .expect("ningún procedimiento aprobado en la práctica");
                    let requests = if index % 2 == 0 {
                        [(false, control), (true, recalled)]
                    } else {
                        [(true, recalled), (false, control)]
                    };
                    for (memory, body) in requests {
                        let started = std::time::Instant::now();
                        let answer = ask(body).await;
                        let error = prompts::first_error_for_sample(&answer, target);
                        println!("serie={} caso={} memoria={} error={error:?}", group+1, index+1, memory);
                        rows.push(serde_json::json!({
                            "group":group+1, "sample":target, "memory":memory, "firstError":error,
                            "seconds":started.elapsed().as_secs_f64(),
                            "finishReason":answer["choices"][0]["finish_reason"],
                            "answer":answer["choices"][0]["message"]["content"]
                        }));
                        fs::write(&report, serde_json::to_vec_pretty(&serde_json::json!({
                            "training":history, "rows":rows
                        })).unwrap()).unwrap();
                    }
                }
            }
            assert_eq!(fs::read(store.0.join("memory").join(FILE)).unwrap(),before);
        }
    });
}

#[test]
fn verified_procedure_survives_reload_and_rejects_tampering_or_withdrawal() {
    let store = Store::new();
    let lesson = curriculum().unwrap().into_iter().find(|l| l.id == "statistics-3").unwrap();
    let now = "2026-12-20T00:00:00Z";
    let answer = serde_json::json!({"lessonId":lesson.id, "media":4, "sumaCuadrados":8, "divisor":2, "varianza":4});
    let response = serde_json::json!({"choices":[{"message":{"content":answer.to_string()}}]});
    let inputs = [("A","[1,2]"),("B","[7,7,7,7]"),("C","[-1,0]")];
    assert!(transfer::compare(&store.0,&inputs,true).is_err());
    save_attempt(&store.0,&lesson,0,Ok(response.clone()),Some(model::Step::Mean),None,now,||true).unwrap();
    let file = store.0.join("memory").join(FILE);
    let before = fs::read(&file).unwrap();
    let winner = transfer::compare(&store.0,&inputs,true).unwrap();
    assert!(winner.starts_with("Mayor dispersión (empate): A, C."));
    assert!(winner.contains("varianza 1/2.") && winner.contains("aprobado con ayuda"));
    assert!(transfer::compare(&store.0,&inputs,false).unwrap().starts_with("Menor dispersión: B."));
    assert!(transfer::compare(&store.0,&[("A","[1]"),("B","[1,2]")],false).is_err());
    assert_eq!(before,fs::read(&file).unwrap());
    for field in ["mean","divisor","squares","variance"] {
        let mut changed: serde_json::Value=serde_json::from_slice(&before).unwrap();
        changed["records"][0]["practice"][0]["procedure"][field]=serde_json::json!(123);
        fs::write(&file,serde_json::to_vec(&changed).unwrap()).unwrap();
        assert!(transfer::compare(&store.0,&inputs,false).is_err());
    }
    fs::write(&file,before).unwrap();
    save_attempt(&store.0,&lesson,1,Ok(response),None,None,now,||true).unwrap();
    assert!(transfer::compare(&store.0,&inputs,true).is_err());
}

#[test]
#[ignore = "requiere Gemma local y un archivo de informe"]
fn live_independent_work() {
    let port: u16 = std::env::var("CEQIA_QUIZ_PORT").unwrap().parse().unwrap();
    let report = std::env::var("CEQIA_P12_WORK_REPORT").unwrap();
    let lesson = curriculum().unwrap().into_iter().find(|l| l.id == "statistics-3").unwrap();
    let bank = if std::env::var("CEQIA_P12_CHECK").as_deref() == Ok("1") {
        include_str!("../../../../evals/fixtures/p12-independent-check.json")
    } else if std::env::var("CEQIA_P12_EXPANDED").as_deref() == Ok("1") {
        include_str!("../../../../evals/fixtures/p12-independent-expanded.json")
    } else {
        include_str!("../../../../evals/fixtures/p12-independent-work.json")
    };
    let sets: [[[i32; 3]; 10]; 2] = serde_json::from_str(bank).unwrap();
    tauri::async_runtime::block_on(async {
        let client = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(90)).build().unwrap();
        let mut rows = Vec::new();
        for (group, set) in sets.iter().enumerate() {
            for &sample in set {
                let body = prompts::independent_request(&lesson, sample);
                let started = std::time::Instant::now();
                let reply = client.post(format!("http://127.0.0.1:{port}/v1/chat/completions"))
                    .json(&body).send().await.unwrap().error_for_status().unwrap()
                    .json::<serde_json::Value>().await.unwrap();
                let error = prompts::first_error_for_sample(&reply, sample);
                println!("serie={} muestra={sample:?} error={error:?}",group+1);
                rows.push(serde_json::json!({"group":group+1,"sample":sample,
                    "error":error,"content":reply["choices"][0]["message"]["content"],
                    "finishReason":reply["choices"][0]["finish_reason"],
                    "seconds":started.elapsed().as_secs_f64()}));
                fs::write(&report,serde_json::to_vec_pretty(&rows).unwrap()).unwrap();
            }
        }
    });
}

#[test]
#[ignore = "requiere un informe de transferencia local"]
fn recheck_independent_work() {
    let path = std::env::var("CEQIA_P12_WORK_REPORT").unwrap();
    let rows: Vec<serde_json::Value> = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    let bank = if std::env::var("CEQIA_P12_CHECK").as_deref() == Ok("1") {
        include_str!("../../../../evals/fixtures/p12-independent-check.json")
    } else if std::env::var("CEQIA_P12_EXPANDED").as_deref() == Ok("1") {
        include_str!("../../../../evals/fixtures/p12-independent-expanded.json")
    } else {
        include_str!("../../../../evals/fixtures/p12-independent-work.json")
    };
    let sets: [[[i32;3];10];2] = serde_json::from_str(bank).unwrap();
    assert_eq!(rows.len(),20);
    let mut checked = Vec::new();
    let mut hits = [0usize;2];
    for (i, mut row) in rows.into_iter().enumerate() {
        let sample: [i32;3] = serde_json::from_value(row["sample"].clone()).unwrap();
        assert_eq!(sample, sets[i/10][i%10]);
        let reply = serde_json::json!({"choices":[{"finish_reason":row["finishReason"],"message":{"content":row["content"]}}]});
        let result = prompts::first_error_for_sample(&reply,sample);
        hits[i/10] += usize::from(result.is_none());
        row["verifiedError"] = serde_json::json!(result);
        checked.push(row);
    }
    println!("Sin pistas: {hits:?}.");
    fs::write(format!("{path}.verified.json"),serde_json::to_vec_pretty(&checked).unwrap()).unwrap();
}

#[test]
#[ignore = "requiere Gemma local"]
fn live_procedure_revision() {
    let port: u16 = std::env::var("CEQIA_QUIZ_PORT").unwrap().parse().unwrap();
    let store = Store::new();
    let lesson = curriculum().unwrap().into_iter().find(|l| l.id == "statistics-3").unwrap();
    tauri::async_runtime::block_on(async {
        let client = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(90)).build().unwrap();
        let ask = |body: serde_json::Value| {
            let req = client.post(format!("http://127.0.0.1:{port}/v1/chat/completions")).json(&body);
            async move { req.send().await.unwrap().error_for_status().unwrap().json::<serde_json::Value>().await.unwrap() }
        };
        for cycle in 0..6 {
            let state = read_at(&store.0).unwrap();
            let record = state.records.iter().find(|r| r.lesson_id == lesson.id);
            let offset = record.map_or(0, |r| r.attempts as usize);
            let history = record.map_or(&[][..], |r| r.practice.as_slice());
            let mode = prompts::first_mode(&lesson, offset, history);
            let first = ask(prompts::adaptive_request(&lesson,offset,None,history)).await;
            let fault = prompts::first_error(&first,offset);
            let final_reply = match prompts::variance_feedback(&first,&lesson,offset) {
                Some(hint) => ask(prompts::adaptive_request(&lesson,offset,Some(hint),history)).await,
                None => first,
            };
            let final_fault = prompts::first_error(&final_reply,offset);
            let result = save_attempt(&store.0,&lesson,offset,Ok(final_reply),fault,mode,
                "2026-12-20T00:00:00Z",||true).unwrap();
            match result {
                AttemptOutcome::Evaluated { passed, .. } => {
                    let state = read_at(&store.0).unwrap();
                    let saved = state.records[0].practice.last().unwrap();
                    assert_eq!(saved.final_error, final_fault);
                    assert_eq!(saved.procedure.is_some(), passed);
                    println!("ciclo={cycle} intento={offset} modo={mode:?} inicial={fault:?} final={final_fault:?} aprobado={passed}");
                }
                AttemptOutcome::TechnicalFailure { .. } => {
                    let state = read_at(&store.0).unwrap();
                    assert_eq!(state.records.first().map_or(0, |r| r.attempts as usize), offset);
                    println!("ciclo={cycle} intento={offset} sin calificación por respuesta incompleta");
                }
                AttemptOutcome::Cancelled => panic!("práctica cancelada"),
            }
        }
    });
}

mod generalized;

#[test]
fn autonomous_retry_rotates_after_repeated_errors_then_returns() {
    let lessons = curriculum().unwrap();
    let mut state = StudySnapshot::default();
    let target = lessons.iter().find(|l| l.id == "statistics-2").unwrap();
    apply_answer(&mut state, target, false, "2026-01-01T00:00:00Z").unwrap();
    assert_eq!(next_review(&lessons, &state).unwrap().id, target.id);
    apply_answer(&mut state, target, false, "2026-01-02T00:00:00Z").unwrap();
    let other = next_review(&lessons, &state).unwrap();
    assert_ne!(other.id, target.id);
    apply_answer(&mut state, &other, true, "2026-01-03T00:00:00Z").unwrap();
    assert_eq!(next_review(&lessons, &state).unwrap().id, target.id);
    apply_answer(&mut state, target, true, "2026-01-04T00:00:00Z").unwrap();
    assert_ne!(next_review(&lessons, &state).unwrap().id, target.id);
}

#[test]
fn retry_focus_only_survives_its_live_ticket() {
    let store = Store::new();
    let coordinator = Coordinator::new();
    let mut state = StudySnapshot::default();
    let lessons = curriculum().unwrap();
    for (i, date) in [(0,"2026-01-02T00:00:00Z"),(1,"2026-01-01T00:00:00Z")] {
        apply_answer(&mut state, &lessons[i], false, date).unwrap();
    }
    let id = next_review(&lessons, &state).unwrap().id;
    assert_eq!(id, lessons[1].id);
    state.phase = "studying".into();
    write_at(&store.0, &state).unwrap();
    let ticket = claim_review_at(&store.0, &coordinator).unwrap().unwrap();
    coordinator.schedule.lock().unwrap().retry_lesson_id = Some(id.clone());
    assert_eq!(observed_status_at(&store.0, &coordinator).unwrap().retry_lesson_id, Some(id));
    coordinator.schedule.lock().unwrap().finish(ticket, true);
    assert!(observed_status_at(&store.0, &coordinator).unwrap().retry_lesson_id.is_none());
    assert!(!serde_json::to_string(&read_at(&store.0).unwrap()).unwrap().contains("retryLessonId"));
}

#[test]
fn product_retry_binds_operands_without_supplying_either_answer() {
    let lesson = curriculum().unwrap().into_iter().find(|l| l.id == "arithmetic-1").unwrap();
    let repair = repair::Repair { series: None, checks: Vec::new(), attempt: 2, step: repair::Fault::Product, solution: None };
    for i in [1, 2, 5, 10] {
        let exercise = variants::generate(&lesson, i, false, Some(&repair));
        let (x,y,z) = (3+i%47, 2+i/3%7, 3+i%5);
        let guided = exercise.guided_question.as_ref().unwrap();
        assert!(guided.contains(&format!("{y} × {z}")));
        assert!(guided.contains(&format!("sumar {x}")));
        assert!(quiz_body(&exercise, 0)["messages"][1]["content"].as_str().unwrap().contains(guided));
        assert!(resolver::solve(&exercise, None).is_some());
        assert_eq!(exercise.steps.unwrap().1, vec![y*z, x+y*z]);
        let numbers: Vec<_> = guided.split(|c: char| !c.is_ascii_digit())
            .filter_map(|s| s.parse::<usize>().ok()).collect();
        assert_eq!(numbers, [y,z,x]);
    }
}

fn guided_record(lesson: &Lesson, fault: repair::Fault) -> StudySnapshot {
    let mut state = StudySnapshot::default();
    apply_answer(&mut state, lesson, true, "2026-01-01T00:00:00Z").unwrap();
    apply_answer(&mut state, lesson, false, "2026-01-02T00:00:00Z").unwrap();
    state.records[0].repair = Some(repair::Repair { series: None,
        checks: vec![], attempt: 2, step: fault, solution: None,
    });
    apply_answer(&mut state, lesson, true, "2026-01-03T00:00:00Z").unwrap();
    state
}

#[test]
fn cold_checks_are_new_unprompted_and_regraded_from_disk() {
    use repair::Fault::*;
    let lessons = curriculum().unwrap();
    for (id, fault) in [("arithmetic-1",Product),("statistics-1",Total),("statistics-2",Order)] {
        let lesson = lessons.iter().find(|l| l.id == id).unwrap();
        let store = Store::new();
        let mut state = guided_record(lesson, fault);
        let mut seen = HashSet::new();
        for passed in [true, false] {
            assert_eq!(next_review(&lessons, &state).unwrap().id, id);
            let mut task = variants::next(lesson, &state);
            task.blind = true;
            assert!(seen.insert(task.question.clone()));
            let request = independent::request(&task);
            assert_eq!(request["messages"][1]["content"], task.question);
            for hidden in [&task.title, &task.content, &task.id, &task.explanation] {
                assert!(!request.to_string().contains(hidden));
            }
            let expected = *task.steps.as_ref().unwrap().1.last().unwrap();
            let number = if passed { expected } else { expected + 1 };
            let response = serde_json::json!({"choices":[{"message":{"content":
                serde_json::json!({"calculo":"operación","resultado":number}).to_string()}}]});
            write_at(&store.0, &state).unwrap();
            save_review(&task, &store.0, lesson, 0, Ok(response), None, None,
                "2026-01-04T00:00:00Z", || true).unwrap();
            state = read_at(&store.0).unwrap();
            assert_eq!(state.records[0].active, passed);
            let mut forged = state.clone();
            let fix = forged.records[0].repair.as_mut().unwrap();
            assert_eq!(fix.checks.len(), seen.len());
            fix.checks[0].passed = false;
            assert!(!fix.valid(&state.records[0], lesson));
        }
    }
    assert!(independent::answer(&serde_json::json!({"choices":[]})).is_none());
}

#[test]
#[ignore = "six isolated cold numeric problems with installed Gemma"]
fn live_cold_numeric() {
    use repair::Fault::*;
    assert_eq!(std::env::var("CEQIA_SELF_STUDY_LIVE").as_deref(), Ok("1"));
    let runtime = crate::local_inference::runtime();
    assert!(!runtime.snapshot().unwrap().running);
    let lessons = curriculum().unwrap();
    let mut graded = 0;
    for (id, fault) in [("arithmetic-1",Product),("statistics-1",Total),("statistics-2",Order)] {
        for prior in [3,4] {
            let lesson = lessons.iter().find(|l| l.id == id).unwrap();
            let store = Store::new();
            let mut state = guided_record(lesson, fault);
            if prior == 4 { apply_answer(&mut state,lesson,true,"2026-01-04T00:00:00Z").unwrap(); }
            write_at(&store.0, &state).unwrap();
            let task = variants::next(lesson, &state);
            let ticket = claim_review_at(&store.0, &COORDINATOR).unwrap().unwrap();
            let result = tauri::async_runtime::block_on(run_cycle_at(
                &store.0, crate::voice::session::VoiceSessionStore::default(), |_| {}, ticket, true,
            ));
            COORDINATOR.schedule.lock().unwrap().finish(ticket, true);
            let saved = read_at(&store.0).unwrap();
            let check = saved.records[0].repair.as_ref().unwrap().checks.last();
            if result.is_ok() && check.is_some_and(|c| c.attempt == prior+1) { graded += 1; }
            println!("cold {id} {} expected={:?} result={check:?} phase={:?}",task.question,
                task.steps.unwrap().1.last(),result.map(|s| s.phase));
        }
    }
    runtime.stop().unwrap();
    assert_eq!(graded, 6, "Faltan comprobaciones independientes");
}

#[test]
fn retention_boundaries_and_missed_day_survive_restart() {
    use retention::{DAY, WEEK};
    let lessons = curriculum().unwrap();
    let lesson = lessons.iter().find(|l| l.id == "arithmetic-1").unwrap();
    let origin = 1_700_000_000;
    let mut state = guided_record(lesson, repair::Fault::Product);
    let store = Store::new();
    let pre = retention::before_task(lesson);
    let answer = *pre.steps.as_ref().unwrap().1.last().unwrap() as i32;
    state.records[0].repair.as_mut().unwrap().series = Some(retention::Series {
        before: retention::Visit { at:origin-60, attempt:2 }, answer, passed:true,
        start:None,day:None,week:None,
    });
    let mut competing = state.clone();
    let other = lessons.iter().find(|l| l.id == "probability-1").unwrap();
    apply_answer(&mut competing,other,false,"2026-01-04T00:00:00Z").unwrap();
    assert_eq!(next_review(&lessons,&competing).unwrap().id, lesson.id);
    let add = |state:&mut StudySnapshot, at:i64| {
        let task = variants::next(lesson,state);
        assert_ne!(task.question, pre.question);
        let answer = *task.steps.as_ref().unwrap().1.last().unwrap() as i32;
        apply_answer(state, lesson, true, "2026-12-01T00:00:00Z").unwrap();
        let r = &mut state.records[0];
        r.repair.as_mut().unwrap().checks.push(independent::Check {attempt:r.attempts,answer,passed:true});
        retention::register(r,at);
        write_at(&store.0,state).unwrap();
        *state = read_at(&store.0).unwrap();
    };
    add(&mut state,origin-5);
    add(&mut state,origin);
    assert!(!retention::due(&state.records[0],origin-1));
    assert!(!retention::due(&state.records[0],origin+DAY-1));
    assert!(retention::due(&state.records[0],origin+DAY));
    let mut late = state.clone();
    add(&mut late,origin+WEEK+300);
    let series = late.records[0].repair.as_ref().unwrap().series.as_ref().unwrap();
    assert!(series.day.is_none() && series.week.is_some());
    add(&mut state,origin+DAY);
    assert!(!retention::due(&state.records[0],origin+WEEK-1));
    assert!(retention::due(&state.records[0],origin+WEEK));
    add(&mut state,origin+WEEK);
    assert!(!retention::due(&state.records[0],origin+WEEK*2));
    let series = state.records[0].repair.as_mut().unwrap().series.as_mut().unwrap();
    series.week.as_mut().unwrap().at -= 1;
    assert!(write_at(&store.0,&state).is_err());
}

#[cfg(windows)]
#[test]
#[ignore = "local persistent lab only, no simulated retention time"]
fn live_retention_visit() {
    assert_eq!(std::env::var("CEQIA_SELF_STUDY_LIVE").as_deref(), Ok("1"));
    let root = PathBuf::from(std::env::var_os("CEQIA_RETENTION_LAB").unwrap()).canonicalize().unwrap();
    assert_eq!(root.file_name().unwrap(), "retention-lab");
    assert_eq!(fs::read_to_string(root.join("lab.marker")).unwrap().trim(), "CEQIA isolated numeric study");
    let runtime = crate::local_inference::runtime();
    assert!(!runtime.snapshot().unwrap().running);
    let lessons = curriculum().unwrap();
    let mut graded = 0;
    for (id,fault) in [("arithmetic-1",repair::Fault::Product),("statistics-1",repair::Fault::Total),("statistics-2",repair::Fault::Order)] {
        let path = root.join(id);
        let lesson = lessons.iter().find(|l| l.id == id).unwrap();
        if !path.exists() {
            assert_eq!(std::env::var("CEQIA_LAB_INIT").as_deref(), Ok("1"));
            let mut state = StudySnapshot::default();
            apply_answer(&mut state,lesson,true,"2026-01-01T00:00:00Z").unwrap();
            apply_answer(&mut state,lesson,false,"2026-01-02T00:00:00Z").unwrap();
            state.records[0].repair = Some(repair::Repair {
                series:None,checks:vec![],attempt:2,step:fault,
                solution:resolver::solve(&variants::generate(lesson,0,true,None),None),
            });
            write_at(&path,&state).unwrap();
        }
        for _ in 0..7 {
            let state = read_at(&path).unwrap();
            let r = state.records.iter().find(|r| r.lesson_id == id).unwrap();
            if r.repair.as_ref().and_then(|f| f.series.as_ref()).is_some_and(|s| s.start.is_some()) {
                if !retention::due(r,retention::now()) { break; }
            } else if std::env::var("CEQIA_LAB_INIT").as_deref() != Ok("1") { break; }
            if !idle_snn::sample().is_some_and(|s| s.plugged_in && s.available_mib >= 6144) {
                println!("Aplazado por recursos"); break;
            }
            let Some(next) = next_review(&lessons,&state) else { break };
            if next.id != id && std::env::var("CEQIA_LAB_INIT").as_deref() != Ok("1") { break; }
            let ticket = claim_review_at(&path,&COORDINATOR).unwrap().unwrap();
            let result = tauri::async_runtime::block_on(run_cycle_at(
                &path,crate::voice::session::VoiceSessionStore::default(), |_| {},ticket,true,
            ));
            COORDINATOR.schedule.lock().unwrap().finish(ticket,true);
            let saved = result.unwrap();
            let current = saved.records.iter().find(|r| r.lesson_id == next.id).unwrap();
            println!("{id} {} {} attempts={} active={}",next.id,saved.phase,current.attempts,current.active);
            if !matches!(saved.phase.as_str(),"completed"|"partial") { break; }
            graded += 1;
        }
        let state = read_at(&path).unwrap();
        println!("{id} {}",serde_json::to_string(&state.records.iter().find(|r| r.lesson_id == id).unwrap().repair).unwrap());
    }
    runtime.stop().unwrap();
    println!("Evaluaciones realizadas {graded}");
}

#[test]
fn guided_mean_rejects_correct_result_with_wrong_work() {
    let lesson = curriculum().unwrap().into_iter().find(|l| l.id == "statistics-1").unwrap();
    let fix = repair::Repair {series:None,attempt:2,step:repair::Fault::Total,checks:vec![],solution:None};
    let task = variants::generate(&lesson,1,false,Some(&fix));
    let answer = |sum| serde_json::json!({"choices":[{"message":{"content":serde_json::json!({
        "lessonId":lesson.id,"calculo":"32 / 4 = 8","pasos":{"suma":sum,"cantidad":4,"media":8}
    }).to_string()}}]});
    assert_eq!(checked_answer(&answer(32),&task,0),Ok(true));
    assert_eq!(checked_answer(&answer(31),&task,0),Ok(false));
    assert_eq!(repair::diagnose(&task,&answer(31)),Some(repair::Fault::Total));
}
