//! Optional admission filter. A spike can request the existing review check only.
use std::time::Duration;

pub const SAMPLE_INTERVAL: Duration = Duration::from_secs(30);

pub struct ReviewWindow {
    gate: Gate,
    pub spikes: [bool; 3],
    epoch: u64,
    next: Duration,
    last_sample: Option<Duration>,
}

impl ReviewWindow {
    pub fn new(epoch: u64, interval: Duration) -> Self {
        Self {
            gate: Gate::default(),
            spikes: [false; 3],
            epoch,
            next: interval,
            last_sample: None,
        }
    }

    pub fn ready(
        &mut self,
        now: Duration,
        interval: Duration,
        epoch: u64,
        busy: bool,
        sample: impl FnOnce() -> Option<Signals>,
    ) -> bool {
        self.spikes = [false; 3];
        if busy
            || self.epoch != epoch
            || self
                .last_sample
                .is_some_and(|t| now.saturating_sub(t) > SAMPLE_INTERVAL * 2)
        {
            self.gate = Gate::default();
            self.epoch = epoch;
            self.last_sample = None;
        }
        if busy
            || now + SAMPLE_INTERVAL * 2 < self.next
            || self
                .last_sample
                .is_some_and(|t| now.saturating_sub(t) < SAMPLE_INTERVAL)
        {
            return false;
        }
        self.last_sample = Some(now);
        let fired = self.gate.tick(sample(), false);
        let spikes = self.gate.spikes;
        let ready = fired && now >= self.next;
        if ready {
            *self = Self::new(epoch, now + interval);
        }
        self.spikes = spikes;
        ready
    }
}

#[derive(Default)]
struct Lif(f32);

impl Lif {
    fn tick(&mut self, current: f32) -> bool {
        self.0 = self.0 * 0.8 + current;
        if self.0 >= 1.7 {
            self.0 = 0.0;
            true
        } else {
            false
        }
    }
}

#[derive(Default)]
pub struct Gate {
    spikes: [bool; 3],
    quiet: Lif,
    capacity: Lif,
    review: Lif,
}

#[derive(Clone, Copy, Debug)]
pub struct Signals {
    pub idle_seconds: u32,
    pub available_mib: u64,
    pub plugged_in: bool,
}

impl Gate {
    pub fn tick(&mut self, sample: Option<Signals>, busy: bool) -> bool {
        let Some(s) = sample
            .filter(|s| !busy && s.idle_seconds >= 300 && s.available_mib >= 6144 && s.plugged_in)
        else {
            *self = Self::default();
            return false;
        };
        let quiet = self
            .quiet
            .tick(if s.idle_seconds >= 600 { 1.0 } else { 0.8 });
        let capacity = self
            .capacity
            .tick(if s.available_mib >= 8192 { 0.8 } else { 0.6 });
        let review = self
            .review
            .tick(u8::from(quiet) as f32 + u8::from(capacity) as f32);
        self.spikes = [quiet, capacity, review];
        review
    }
}

#[cfg(windows)]
pub fn sample() -> Option<Signals> {
    #[repr(C)]
    struct LastInput {
        size: u32,
        time: u32,
    }
    #[repr(C)]
    #[derive(Default)]
    struct Memory {
        size: u32,
        load: u32,
        total: u64,
        available: u64,
        rest: [u64; 5],
    }
    #[repr(C)]
    #[derive(Default)]
    struct Power {
        ac: u8,
        flags: [u8; 3],
        life: [u32; 2],
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetLastInputInfo(input: *mut LastInput) -> i32;
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetTickCount() -> u32;
        fn GlobalMemoryStatusEx(status: *mut Memory) -> i32;
        fn GetSystemPowerStatus(status: *mut Power) -> i32;
    }
    let mut input = LastInput {
        size: std::mem::size_of::<LastInput>() as u32,
        time: 0,
    };
    let mut memory = Memory {
        size: std::mem::size_of::<Memory>() as u32,
        ..Default::default()
    };
    let mut power = Power::default();
    // SAFETY: stack-owned Win32 C layouts with sizes initialized before each synchronous call.
    let elapsed = unsafe {
        if GetLastInputInfo(&mut input) == 0
            || GlobalMemoryStatusEx(&mut memory) == 0
            || GetSystemPowerStatus(&mut power) == 0
        {
            return None;
        }
        GetTickCount().wrapping_sub(input.time)
    };
    if elapsed > i32::MAX as u32 {
        return None;
    }
    Some(Signals {
        idle_seconds: elapsed / 1000,
        available_mib: memory.available >> 20,
        plugged_in: power.ac == 1 && power.flags[2] == 0,
    })
}

#[cfg(not(windows))]
pub fn sample() -> Option<Signals> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    const GOOD: Signals = Signals {
        idle_seconds: 300,
        available_mib: 8192,
        plugged_in: true,
    };

    #[cfg(windows)]
    #[test]
    #[ignore = "manual local session telemetry"]
    fn live_session() {
        let mut gate = Gate::default();
        for _ in 0..3 {
            let input = sample().expect("Windows telemetry");
            let fire = gate.tick(Some(input), false);
            println!("{input:?} review={fire}");
            if input.idle_seconds < 300 || input.available_mib < 6144 || !input.plugged_in {
                assert!(!fire);
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    }

    #[test]
    fn volume_reports_only_current_spikes_even_after_reset() {
        let period = Duration::from_secs(600);
        let mut window = ReviewWindow::new(1, period);
        for t in [540, 570, 600] {
            window.ready(Duration::from_secs(t), period, 1, false, || Some(GOOD));
            assert_eq!(window.spikes, [t == 600; 3]);
        }
        window.ready(Duration::from_secs(630), period, 1, true, || panic!());
        assert_eq!(window.spikes, [false; 3]);
    }

    #[test]
    fn cadence_and_pause() {
        let period = Duration::from_secs(600);
        let mut w = ReviewWindow::new(1, period);
        assert!(!w.ready(Duration::ZERO, period, 1, false, || panic!("too early")));
        assert!(!w.ready(period, period, 1, true, || panic!("paused")));
        let mut check =
            |t, epoch| w.ready(Duration::from_secs(t), period, epoch, false, || Some(GOOD));
        assert!(!check(630, 1));
        assert!(!check(660, 1));
        assert!(!check(690, 2));
        assert!(!check(720, 2));
        assert!(!check(850, 2));
        assert!(!check(880, 2));
        assert!(check(910, 2));
        assert!(!check(940, 2));
        assert!(!check(1450, 2));
        assert!(!check(1480, 2));
        assert!(check(1510, 2));
    }

    #[test]
    fn two_hours_no_extra_reviews_and_no_start_during_a_brief_gap() {
        let interval = Duration::from_secs(600);
        let mut window = ReviewWindow::new(0, interval);
        let mut starts = Vec::new();
        for seconds in (30..=7200).step_by(30) {
            // In the first hour only the timer boundaries look safe.
            let sample = Signals {
                plugged_in: seconds > 3600 || seconds % 600 == 0,
                idle_seconds: 900,
                ..GOOD
            };
            if window.ready(Duration::from_secs(seconds), interval, 0, false, || {
                Some(sample)
            }) {
                starts.push(seconds);
            }
        }
        assert_eq!(starts.len(), 6);
        assert_eq!(starts[0], 3660);
        assert!(starts.windows(2).all(|pair| pair[1] - pair[0] >= 600));
    }

    #[test]
    fn sustained_idle_can_request_review() {
        let mut gate = Gate::default();
        assert!(!gate.tick(Some(GOOD), false));
        assert!(!gate.tick(Some(GOOD), false));
        assert!(gate.tick(Some(GOOD), false));
    }

    #[test]
    fn narrower_memory_margin_requires_longer_quiet() {
        let mut gate = Gate::default();
        let sample = Some(Signals {
            available_mib: 6144,
            ..GOOD
        });
        for _ in 0..3 {
            assert!(!gate.tick(sample, false));
        }
        assert!(gate.tick(sample, false));
    }

    #[test]
    fn interruptions_clear_all_spikes() {
        for (sample, busy) in [
            (None, false),
            (Some(GOOD), true),
            (
                Some(Signals {
                    idle_seconds: 299,
                    ..GOOD
                }),
                false,
            ),
            (
                Some(Signals {
                    available_mib: 6143,
                    ..GOOD
                }),
                false,
            ),
            (
                Some(Signals {
                    plugged_in: false,
                    ..GOOD
                }),
                false,
            ),
        ] {
            let mut gate = Gate::default();
            for _ in 0..2 {
                assert!(!gate.tick(Some(GOOD), false));
            }
            for _ in 0..100 {
                assert!(!gate.tick(sample, busy));
            }
            assert!(!gate.tick(Some(GOOD), false));
        }
    }
}
