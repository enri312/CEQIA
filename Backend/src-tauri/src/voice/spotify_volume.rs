use std::{
    collections::HashMap,
    ffi::OsStr,
    sync::mpsc::{self, Sender},
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
use windows::{
    core::Interface,
    Win32::{
        Media::Audio::{
            eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
            ISimpleAudioVolume, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
        },
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
            COINIT_MULTITHREADED,
        },
    },
};

use crate::voice::session::VOICE_SESSION_LIMIT;

// Keep some playback audible, but reduce the sound that physically enters
// the mic when echo cancellation cannot use all of Windows' playback.
const LISTENING_VOLUME_RATIO: f32 = 0.035;

struct Apartment;

impl Apartment {
    fn enter() -> windows::core::Result<Self> {
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok()? };
        Ok(Self)
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

struct LoweredVolume {
    volume: ISimpleAudioVolume,
    previous: f32,
    lowered: f32,
}

fn still_lowered(current: f32, lowered: f32) -> bool {
    current > 0.0 && (current - lowered).abs() <= 0.001_f32.min(lowered * 0.01)
}

impl Drop for LoweredVolume {
    fn drop(&mut self) {
        unsafe {
            if self
                .volume
                .GetMasterVolume()
                .is_ok_and(|current| still_lowered(current, self.lowered))
            {
                let _ = self.volume.SetMasterVolume(self.previous, std::ptr::null());
            }
        }
    }
}

fn lower_new_spotify_sessions(
    devices: &IMMDeviceEnumerator,
    volumes: &mut HashMap<String, Option<LoweredVolume>>,
) -> windows::core::Result<()> {
    let mut system = System::new();
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let spotify_pids: Vec<u32> = system
        .processes()
        .values()
        .filter(|process| {
            process
                .name()
                .eq_ignore_ascii_case(OsStr::new("Spotify.exe"))
        })
        .map(|process| process.pid().as_u32())
        .collect();
    if spotify_pids.is_empty() {
        return Ok(());
    }
    unsafe {
        let outputs = devices.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        for index in 0..outputs.GetCount()? {
            let Ok(device) = outputs.Item(index) else {
                continue;
            };
            let Ok(manager) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else {
                continue;
            };
            let Ok(sessions) = manager.GetSessionEnumerator() else {
                continue;
            };
            for index in 0..sessions.GetCount().unwrap_or_default() {
                let Ok(session) = sessions.GetSession(index) else {
                    continue;
                };
                let Ok(identity) = session.cast::<IAudioSessionControl2>() else {
                    continue;
                };
                if !identity
                    .GetProcessId()
                    .is_ok_and(|pid| spotify_pids.contains(&pid))
                {
                    continue;
                }
                let Ok(id) = identity.GetSessionInstanceIdentifier() else {
                    continue;
                };
                if id.is_null() {
                    continue;
                }
                let session_id = id.to_string();
                CoTaskMemFree(Some(id.0.cast()));
                let Ok(session_id) = session_id else {
                    continue;
                };
                if volumes.contains_key(&session_id) {
                    continue;
                }
                let Ok(volume) = session.cast::<ISimpleAudioVolume>() else {
                    continue;
                };
                let Ok(previous) = volume.GetMasterVolume() else {
                    continue;
                };
                let lowered = previous * LISTENING_VOLUME_RATIO;
                if previous == 0.0 {
                    volumes.insert(session_id, None);
                } else if volume.SetMasterVolume(lowered, std::ptr::null()).is_ok() {
                    volumes.insert(
                        session_id,
                        Some(LoweredVolume {
                            volume,
                            previous,
                            lowered,
                        }),
                    );
                }
            }
        }
    }
    Ok(())
}

pub(crate) struct SpotifyVolumeGuard {
    stop: Sender<()>,
    worker: Option<JoinHandle<()>>,
}

impl SpotifyVolumeGuard {
    pub(crate) fn begin() -> Result<Self, String> {
        let (stop, stopped) = mpsc::channel();
        let (ready, started) = mpsc::sync_channel(1);
        let worker = thread::Builder::new()
            .name("alice-spotify-volume".into())
            .spawn(move || {
                let Ok(_apartment) = Apartment::enter() else {
                    let _ = ready.send(false);
                    return;
                };
                let Ok(devices) = (unsafe {
                    CoCreateInstance::<_, IMMDeviceEnumerator>(
                        &MMDeviceEnumerator,
                        None,
                        CLSCTX_ALL,
                    )
                }) else {
                    let _ = ready.send(false);
                    return;
                };
                let mut volumes = HashMap::new();
                if lower_new_spotify_sessions(&devices, &mut volumes).is_err() {
                    let _ = ready.send(false);
                    return;
                }
                if ready.send(true).is_err() {
                    return;
                }
                let expires = Instant::now() + VOICE_SESSION_LIMIT;
                while let Some(remaining) = expires.checked_duration_since(Instant::now()) {
                    if stopped.recv_timeout(remaining.min(Duration::from_secs(1)))
                        != Err(mpsc::RecvTimeoutError::Timeout)
                        || Instant::now() >= expires
                    {
                        break;
                    }
                    // A Spotify session may start or change devices after voice is armed.
                    // Each session is lowered once, leaving manual volume changes intact.
                    let _ = lower_new_spotify_sessions(&devices, &mut volumes);
                }
            })
            .map_err(|error| error.to_string())?;
        let guard = Self {
            stop,
            worker: Some(worker),
        };
        if started.recv().unwrap_or(false) {
            Ok(guard)
        } else {
            Err("Windows no pudo ajustar el volumen de Spotify.".into())
        }
    }
}

impl Drop for SpotifyVolumeGuard {
    fn drop(&mut self) {
        let _ = self.stop.send(());
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media::{actions::MediaOperation, spotify_playlists::SpotifyTarget};
    use std::sync::Arc;

    #[test]
    fn preserves_manual_volume_changes_even_at_a_low_initial_level() {
        let lowered = 0.02 * LISTENING_VOLUME_RATIO;
        assert!(still_lowered(lowered, lowered));
        assert!(!still_lowered(0.0, lowered));
        assert!(!still_lowered(0.001, lowered));
    }

    #[test]
    #[ignore = "Baja y pausa la sesión real de Spotify, y restablece el volumen"]
    fn live_spotify_can_be_lowered_and_paused() {
        let _apartment = Apartment::enter().unwrap();
        let devices: IMMDeviceEnumerator =
            unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.unwrap();
        let mut sessions = HashMap::new();
        lower_new_spotify_sessions(&devices, &mut sessions).unwrap();
        let measured: Vec<_> = sessions
            .values()
            .flatten()
            .map(|session| (session.volume.clone(), session.previous, session.lowered))
            .collect();
        assert!(
            !measured.is_empty(),
            "Spotify debe tener una sesión de audio"
        );
        for (volume, _, lowered) in &measured {
            assert!((unsafe { volume.GetMasterVolume() }.unwrap() - lowered).abs() < 0.001);
        }
        let count = sessions.len();
        lower_new_spotify_sessions(&devices, &mut sessions).unwrap();
        assert_eq!(sessions.len(), count);
        let receipt = crate::media::windows::spotify(
            MediaOperation::Pause,
            SpotifyTarget::LikedSongs,
            Arc::new(|| Ok(())),
        )
        .unwrap();
        drop(sessions);
        for (volume, previous, _) in measured {
            assert!((unsafe { volume.GetMasterVolume() }.unwrap() - previous).abs() < 0.001);
        }
        assert_eq!(receipt, "Spotify quedó en pausa.");
        println!("{receipt} Volumen restaurado.");
    }
}
