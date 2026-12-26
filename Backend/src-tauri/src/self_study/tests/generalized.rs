use super::*;

const IDS: [&str; 6] = [
    "arithmetic-1",
    "statistics-1",
    "statistics-2",
    "logic-2",
    "logic-3",
    "critical-thinking-2",
];
const NOW: &str = "2026-12-25T12:00:00Z";

fn worked(task: &Lesson, choice: usize) -> serde_json::Value {
    let basis = if let Some((_, steps)) = &task.steps {
        {
            let mut values = steps.clone();
            if choice != task.correct_option {
                values[0] += 1;
            }
            serde_json::json!(values)
        }
    } else {
        serde_json::json!(task.options[choice])
    };
    serde_json::json!({"choices":[{"message":{"content":serde_json::json!({
        "calculo":"Operación de prueba","pasos":basis,"lessonId":task.id
    }).to_string()}}]})
}

#[test]
fn error_changes_the_next_task_and_success_removes_guidance() {
    let store = Store::new();
    for lesson in curriculum()
        .unwrap()
        .into_iter()
        .filter(|l| IDS.contains(&l.id.as_str()))
    {
        let original = variants::next(&lesson, &read_at(&store.0).unwrap());
        assert_eq!(original.question, lesson.question);
        let wrong = reply(&lesson, (lesson.correct_option + 1) % 3);
        save_review(
            &original,
            &store.0,
            &lesson,
            0,
            Ok(wrong),
            None,
            None,
            NOW,
            || true,
        )
        .unwrap();
        let state = read_at(&store.0).unwrap();
        let task = variants::next(&lesson, &state);
        assert_ne!(task.question, original.question);
        assert!(task.content.contains("Repaso tras un error"));
        if task.exact_text {
            for (i, option) in task.options.iter().enumerate() {
                let copied = serde_json::json!({
                    "lessonId": task.id, "calculo": "Explicación", "pasos": format!("- {option}")
                });
                assert_eq!(
                    checked_answer(
                        &serde_json::json!({"choices":[{"message":{"content":copied.to_string()}}]}),
                        &task,
                        0
                    ),
                    Ok(i == task.correct_option)
                );
            }
            assert!(checked_answer(&reply(&task, 0), &task, 0).is_err());
        }
        if task.steps.is_some() {
            let mut forged = task.clone();
            forged.steps.as_mut().unwrap().1[0] += 1;
            assert_eq!(checked_answer(&worked(&forged, 0), &task, 0), Ok(false));
            assert!(checked_answer(&reply(&task, 0), &task, 0).is_err());
        }
        for shift in 0..3 {
            let body = quiz_body(&task, shift).to_string();
            assert!(!body.contains("correctOption"));
            for choice in 0..3 {
                assert_eq!(
                    checked_answer(&worked(&task, (choice + shift) % 3), &task, shift),
                    Ok((choice + shift) % 3 == task.correct_option)
                );
            }
        }
        save_review(
            &task,
            &store.0,
            &lesson,
            1,
            Ok(worked(&task, 0)),
            None,
            None,
            NOW,
            || true,
        )
        .unwrap();
        let state = read_at(&store.0).unwrap();
        let saved = state
            .records
            .iter()
            .find(|r| r.lesson_id == lesson.id)
            .unwrap();
        assert_eq!((saved.attempts, saved.passes, saved.active), (2, 1, true));
        assert_eq!(saved.content, lesson.content);
        let next = variants::next(&lesson, &state);
        assert_ne!(next.question, task.question);
        assert!(!next.content.contains("Repaso"));
        let mut state = state;
        for n in 1..=64 {
            state
                .records
                .iter_mut()
                .find(|r| r.lesson_id == lesson.id)
                .unwrap()
                .attempts = n;
            let q = variants::next(&lesson, &state);
            assert_eq!(q.options.iter().collect::<HashSet<_>>().len(), 3);
            if let Some(s) = q
                .question
                .split_once('[')
                .and_then(|(_, s)| s.split_once(']'))
            {
                let mut values =
                    s.0.split(", ")
                        .map(|v| v.parse::<i32>().unwrap())
                        .collect::<Vec<_>>();
                values.sort();
                let expected = if lesson.id == "statistics-1" {
                    values.iter().sum::<i32>() / 4
                } else {
                    (values[1] + values[2]) / 2
                };
                assert_eq!(q.options[q.correct_option], expected.to_string());
            }
        }
    }
    assert_eq!(read_at(&store.0).unwrap().records.len(), IDS.len());
}

#[test]
#[ignore = "requires an isolated local Gemma server on CEQIA_QUIZ_PORT"]
fn live_generalized() {
    let port: u16 = std::env::var("CEQIA_QUIZ_PORT").unwrap().parse().unwrap();
    let store = Store::new();
    tauri::async_runtime::block_on(async {
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(120))
            .build()
            .unwrap();
        for (i, id) in IDS.iter().enumerate() {
            if std::env::var_os("CEQIA_QUIZ_MEDIAN_ONLY").is_some() && *id != "statistics-2" {
                continue;
            }
            let lesson = curriculum()
                .unwrap()
                .into_iter()
                .find(|l| l.id == *id)
                .unwrap();
            // Start with a controlled failure, then use only the model's actual grades.
            let wrong = reply(&lesson, (lesson.correct_option + 1) % 3);
            save_attempt(&store.0, &lesson, 0, Ok(wrong), None, None, NOW, || true).unwrap();
            for turn in 0..5 {
                let state = read_at(&store.0).unwrap();
                let task = variants::next(&lesson, &state);
                let shift = (i + turn) % 3;
                let guided = task.content.contains("Repaso");
                let body = prompts::adaptive_request(&task, shift, None, &[]);
                let out = client
                    .post(format!("http://127.0.0.1:{port}/v1/chat/completions"))
                    .json(&body)
                    .send()
                    .await
                    .unwrap()
                    .error_for_status()
                    .unwrap()
                    .json::<serde_json::Value>()
                    .await
                    .unwrap();
                let grade = checked_answer(&out, &task, shift);
                println!(
                    "LIVE {id} turn={turn} guided={guided} grade={grade:?} question={} output={}",
                    task.question,
                    out.pointer("/choices/0/message/content").unwrap()
                );
                let saved = save_review(
                    &task,
                    &store.0,
                    &lesson,
                    shift,
                    Ok(out),
                    None,
                    None,
                    NOW,
                    || true,
                )
                .unwrap();
                let state = read_at(&store.0).unwrap();
                let record = state.records.iter().find(|r| r.lesson_id == *id).unwrap();
                println!("REPAIR {id} turn={turn} {:?}", record.repair);
                if grade == Ok(false) {
                    let proof = record
                        .repair
                        .as_ref()
                        .and_then(|r| r.solution.as_ref())
                        .expect("failed variant missing verified solution");
                    assert!(!record.active && !record.last_passed);
                    println!("RUST {id} turn={turn} {:?} {}", proof.method, proof.work);
                }
                match saved {
                    AttemptOutcome::Evaluated { passed, .. } => assert_eq!(grade, Ok(passed)),
                    AttemptOutcome::TechnicalFailure { .. } => assert!(grade.is_err()),
                    _ => panic!("cancelled"),
                }
            }
        }
    });
}

#[test]
fn repair_survives_reload_then_fades_after_verified_transfer() {
    let store = Store::new();
    for lesson in curriculum()
        .unwrap()
        .into_iter()
        .filter(|l| IDS.contains(&l.id.as_str()))
    {
        save_attempt(
            &store.0,
            &lesson,
            0,
            Ok(reply(&lesson, lesson.correct_option)),
            None,
            None,
            NOW,
            || true,
        )
        .unwrap();
        let mut previous = String::new();
        for (turn, choice) in [1, 0, 0, 1].into_iter().enumerate() {
            let state = read_at(&store.0).unwrap();
            let task = variants::next(&lesson, &state);
            assert_ne!(task.question, previous);
            previous = task.question.clone();
            let record = state
                .records
                .iter()
                .find(|r| r.lesson_id == lesson.id)
                .unwrap();
            if turn == 1 {
                let focus = if lesson.id == "statistics-2" {
                    assert_eq!(task.steps.as_ref().unwrap().1, vec![12]);
                    let wrong = worked(&task, 1);
                    assert_eq!(checked_answer(&wrong, &task, 0), Ok(false));
                    assert_eq!(
                        super::super::repair::diagnose(&task, &wrong),
                        Some(super::super::repair::Fault::Center)
                    );
                    "Rust ordenó la nueva lista: [4, 8, 16, 28]"
                } else {
                    record.repair.as_ref().unwrap().hint()
                };
                assert!(task.content.contains(focus));
                assert!(prompts::adaptive_request(&task, 0, None, &[])
                    .to_string()
                    .contains(focus));
                save_review(
                    &task,
                    &store.0,
                    &lesson,
                    0,
                    Ok(serde_json::json!({})),
                    None,
                    None,
                    NOW,
                    || true,
                )
                .unwrap();
                assert_eq!(
                    read_at(&store.0)
                        .unwrap()
                        .records
                        .iter()
                        .find(|r| r.lesson_id == lesson.id)
                        .unwrap()
                        .attempts,
                    2
                );
            } else {
                assert!(!task.content.contains("Repaso"));
            }
            save_review(
                &task,
                &store.0,
                &lesson,
                0,
                Ok(worked(&task, choice)),
                None,
                None,
                NOW,
                || true,
            )
            .unwrap();
            let state = read_at(&store.0).unwrap();
            let r = state
                .records
                .iter()
                .find(|r| r.lesson_id == lesson.id)
                .unwrap();
            assert_eq!(
                r.repair.as_ref().unwrap().attempt,
                if turn == 3 { 5 } else { 2 }
            );
            assert_eq!(r.last_passed, choice == 0);
            let saved = r.repair.as_ref().unwrap().solution.as_ref().unwrap();
            if choice != 0 {
                assert!(!r.active);
                assert_eq!(
                    super::super::resolver::solve(&task, Some(saved.method)).as_ref(),
                    Some(saved)
                );
            }
            if turn == 0 && lesson.id == "arithmetic-1" {
                assert_eq!(saved.work, "2 × 3 = 6, 3 + 6 = 9");
                let mut altered = state.clone();
                altered.records[0]
                    .repair
                    .as_mut()
                    .unwrap()
                    .solution
                    .as_mut()
                    .unwrap()
                    .work
                    .push('0');
                assert!(
                    super::super::domain::validate_state(&altered, &curriculum().unwrap()).is_err()
                );
                if let Ok(path) = std::env::var("CEQIA_TEST_REPAIR_SNAPSHOT") {
                    let mut sample = state.clone();
                    sample.enabled = false;
                    sample.last_completed_at = Some(NOW.into());
                    std::fs::write(path, serde_json::to_vec(&sample).unwrap()).unwrap();
                }
            }
        }
    }
}

#[test]
fn distinguish_first_mismatch_in_each_checked_field() {
    use super::super::repair::{diagnose, Fault::*};
    let store = Store::new();
    for (id, expected) in [
        ("arithmetic-1", vec![Product, Addition]),
        ("statistics-1", vec![Total, Count, Average]),
        ("statistics-2", vec![Order, Order, Order, Order, Center]),
        ("logic-2", vec![Inputs, Inputs, And, Or]),
        ("logic-3", vec![Contra]),
        ("critical-thinking-2", vec![Argument]),
    ] {
        let lesson = curriculum()
            .unwrap()
            .into_iter()
            .find(|l| l.id == id)
            .unwrap();
        save_attempt(
            &store.0,
            &lesson,
            0,
            Ok(reply(&lesson, lesson.correct_option)),
            None,
            None,
            NOW,
            || true,
        )
        .unwrap();
        let task = variants::next(&lesson, &read_at(&store.0).unwrap());
        for (index, step) in expected.into_iter().enumerate() {
            let mut altered = task.clone();
            if let Some((_, numbers)) = &mut altered.steps {
                for value in &mut numbers[index..] {
                    *value += 1;
                }
            }
            let response = worked(&altered, usize::from(task.exact_text));
            assert_eq!(checked_answer(&response, &task, 0), Ok(false));
            assert_eq!(diagnose(&task, &response), Some(step));
        }
    }
}

#[test]
fn procedures_recompute_new_inputs_and_reject_wrong_keys_or_history() {
    use super::super::resolver::{solve, Method};
    let mut checked = 0;
    for lesson in curriculum()
        .unwrap()
        .into_iter()
        .filter(|l| IDS.contains(&l.id.as_str()))
    {
        let mut previous = None;
        for i in 0..64 {
            let mut task = variants::generate(&lesson, i, true, None);
            let result = solve(&task, previous).unwrap();
            previous = Some(result.method);
            let incompatible = if result.method == Method::Mean {
                Method::Median
            } else {
                Method::Mean
            };
            assert!(solve(&task, Some(incompatible)).is_none());
            if let Some((_, key)) = &mut task.steps {
                key[0] += 1;
            } else {
                task.correct_option = 1;
            }
            assert!(solve(&task, previous).is_none());
            checked += 1;
        }
    }
    assert_eq!(checked, 384);
}

#[test]
fn transfer_only_approved_corrections_into_new_document_values() {
    use super::super::transfer::application;
    let store = Store::new();
    for (id, method, expected) in [
        ("statistics-1", "media", "Media: 4."),
        ("statistics-2", "mediana", "Mediana: 3."),
    ] {
        let lesson = curriculum()
            .unwrap()
            .into_iter()
            .find(|l| l.id == id)
            .unwrap();
        save_attempt(
            &store.0,
            &lesson,
            0,
            Ok(reply(&lesson, lesson.correct_option)),
            None,
            None,
            NOW,
            || true,
        )
        .unwrap();
        let data = "[-1.5, 2, 4, 11.5]";
        assert!(!application(&store.0, method, data).unwrap().1);
        for choice in [1, 0] {
            let task = variants::next(&lesson, &read_at(&store.0).unwrap());
            save_review(
                &task,
                &store.0,
                &lesson,
                0,
                Ok(worked(&task, choice)),
                None,
                None,
                NOW,
                || true,
            )
            .unwrap();
            if choice == 1 {
                assert!(application(&store.0, method, data).is_err());
            }
        }
        let (answer, used) = application(&store.0, method, data).unwrap();
        assert!(used && answer.contains(expected), "{answer}");
        assert!(application(&store.0, method, "[1,2.0001]").is_err());
    }
    if let Ok(path) = std::env::var("CEQIA_TEST_TRANSFER_SNAPSHOT") {
        let mut sample = read_at(&store.0).unwrap();
        sample.enabled = false;
        sample.last_completed_at = Some(NOW.into());
        std::fs::write(path, serde_json::to_vec(&sample).unwrap()).unwrap();
    }
}
