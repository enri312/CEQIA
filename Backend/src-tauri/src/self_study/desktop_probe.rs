//! Isolated WebView2 acceptance only. Only an explicit sandbox rehearsal can start one worker.
use super::{idle_snn, AppHandle, Duration, Emitter, BACKGROUND_REVIEW_INTERVAL};

pub(super) fn start(app: &AppHandle) -> bool {
    let rehearsal = std::env::var("CEQIA_SNN_PROBE").as_deref() == Ok("rehearsal");
    let sensor_run = std::env::var("CEQIA_SNN_PROBE").as_deref() == Ok("sensors");
    if (!rehearsal && !sensor_run && std::env::var("CEQIA_SNN_PROBE").as_deref() != Ok("isolated"))
        || std::env::var_os("CEQIA_DATA_DIR").is_none()
        || !std::env::current_exe().is_ok_and(|exe| {
            Some(exe.into_os_string()) == std::env::var_os("CEQIA_NATIVE_TEST_EXE")
        })
    {
        return false;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if rehearsal {
            // This fixture must have an empty, enabled profile inside its own temporary WebView directory.
            let Ok(root) = crate::util::ceqia_data_root_path(&app) else {
                return;
            };
            let Some(profile) = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER") else {
                return;
            };
            let Some(parent) = root.parent() else {
                return;
            };
            if root != parent.join("data")
                || std::path::PathBuf::from(profile) != parent.join("webview")
                || !parent.join("study-rehearsal.marker").is_file()
                || !super::read_at(&root).is_ok_and(|s| s.enabled && s.records.is_empty())
            {
                return;
            }
            let blind = std::env::var("CEQIA_RETRY_FIXTURE").as_deref() == Ok("blind");
            if blind || std::env::var("CEQIA_RETRY_FIXTURE").as_deref() == Ok("product") {
                // One prior pass and one diagnosed error, only in this isolated profile.
                let mut state = super::StudySnapshot::default();
                let lesson = super::curriculum().unwrap().into_iter().find(|l| l.id == "arithmetic-1").unwrap();
                super::apply_answer(&mut state, &lesson, true, "2026-01-01T00:00:00Z").unwrap();
                super::apply_answer(&mut state, &lesson, false, "2026-01-02T00:00:00Z").unwrap();
                state.records[0].repair = Some(super::repair::Repair { series: None,
                    checks: Vec::new(), attempt: 2, step: super::repair::Fault::Product,
                    solution: super::resolver::solve(&super::variants::generate(&lesson, 0, true, None), None),
                });
                super::write_at(&root, &state).unwrap();
            }
            let mut window = idle_snn::ReviewWindow::new(0, BACKGROUND_REVIEW_INTERVAL);
            let mut launches = 0;
            let guided = blind || std::env::var("CEQIA_RETRY_FIXTURE").as_deref() == Ok("product");
            for index in 1..=if guided { 90 } else { 30 } {
                let delay = if launches > 0 { 650 } else { 2000 };
                tokio::time::sleep(Duration::from_millis(delay)).await;
                let runtime = crate::local_inference::runtime();
                let busy = !super::COORDINATOR.current(0)
                    || runtime.foreground_pending()
                    || tauri::Manager::state::<crate::voice::session::VoiceSessionStore>(&app)
                        .is_active();
                let ready = super::review_signal(
                    &app,
                    &mut window,
                    Duration::from_secs(index * 30),
                    0,
                    busy,
                    || {
                        idle_snn::sample().map(|mut s| {
                            s.idle_seconds = 480;
                            s
                        })
                    },
                );
                if ready {
                    if let Ok(Some(ticket)) = super::claim_review_at(&root, &super::COORDINATOR) {
                        super::launch_worker(app.clone(), ticket, true);
                        launches += 1;
                    }
                    if launches >= (if blind { 4 } else if guided { 2 } else { 1 }) { break; }
                }
                if guided && launches > 1 && super::read_at(&root).is_ok_and(|s|
                    matches!(s.phase.as_str(), "partial" | "error" | "deferred")) {
                    break;
                }
            }
            return;
        }
        if sensor_run {
            // Skip only the time before sampling starts. Never inject inputs or start a lesson.
            let start = std::time::Instant::now();
            let mut window = idle_snn::ReviewWindow::new(0, BACKGROUND_REVIEW_INTERVAL);
            for _ in 0..12 {
                tokio::time::sleep(idle_snn::SAMPLE_INTERVAL).await;
                let sample = idle_snn::sample();
                let ready = super::review_signal(
                    &app,
                    &mut window,
                    Duration::from_secs(510) + start.elapsed(),
                    0,
                    false,
                    || sample,
                );
                let _ = app.emit("snn-probe-status", [sample.is_some(), ready]);
                if ready {
                    break;
                }
            }
            return;
        }
        // Check Windows telemetry without publishing raw measurements. Replay
        // a separate, deterministic ten-minute window at an accelerated rate.
        let mut live = idle_snn::Gate::default();
        let mut window = idle_snn::ReviewWindow::new(0, BACKGROUND_REVIEW_INTERVAL);
        for index in 0..30 {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let sample = idle_snn::sample();
            let active = live.tick(sample, false);
            let _ = app.emit("snn-probe-status", [sample.is_some(), active]);
            super::review_signal(
                &app,
                &mut window,
                Duration::from_secs(30 * (index + 1)),
                0,
                false,
                || {
                    Some(idle_snn::Signals {
                        idle_seconds: 340 + index as u32 * 10,
                        available_mib: 8192,
                        plugged_in: true,
                    })
                },
            );
        }
    });
    true
}
