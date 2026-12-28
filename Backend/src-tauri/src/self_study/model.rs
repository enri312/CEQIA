//! Stored contracts and lesson data; independent of Tauri and file I/O.
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Lesson {
    pub(super) id: String,
    pub(super) track: String,
    pub(super) domain: String,
    pub(super) title: String,
    pub(super) content: String,
    pub(super) source_url: String,
    pub(super) source_title: String,
    pub(super) question: String,
    pub(super) options: Vec<String>,
    pub(super) correct_option: usize,
    pub(super) explanation: String,
    pub(super) level: u8,
    // Generated on demand. Never persist the answer key or change curricular hashes.
    #[serde(skip)]
    pub(super) steps: Option<(&'static str, Vec<usize>)>,
    #[serde(skip)]
    pub(super) exact_text: bool,
    // Presentation only. The independent resolver parses the canonical question.
    #[serde(skip)]
    pub(super) guided_question: Option<String>,
    #[serde(skip)]
    pub(super) blind: bool,
    #[serde(skip)]
    pub(super) baseline: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Curriculum {
    pub(super) schema_version: u8,
    pub(super) biblical_tradition: String,
    pub(super) lessons: Vec<Lesson>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct StudyRecord {
    pub(super) id: String,
    pub(super) lesson_id: String,
    pub(super) track: String,
    pub(super) domain: String,
    pub(super) title: String,
    pub(super) content: String,
    pub(super) source_url: String,
    pub(super) source_title: String,
    pub(super) lesson_sha256: String,
    pub(super) studied_at: String,
    pub(super) attempts: u32,
    pub(super) passes: u32,
    pub(super) last_passed: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) practice: Vec<Practice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) repair: Option<super::repair::Repair>,
    pub(super) active: bool,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct StudySnapshot {
    pub(super) schema_version: u8,
    pub(super) enabled: bool,
    pub(super) biblical_tradition: String,
    pub(super) phase: String,
    pub(super) last_started_at: Option<String>,
    pub(super) last_completed_at: Option<String>,
    pub(super) last_error: Option<String>,
    // Live projection only. Never set on the stored snapshot.
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    pub(super) retry_lesson_id: Option<String>,
    pub(super) records: Vec<StudyRecord>,
}
impl Default for StudySnapshot {
    fn default() -> Self {
        Self {
            schema_version: 1,
            enabled: true,
            biblical_tradition: "catholic".into(),
            phase: "idle".into(),
            last_started_at: None,
            last_completed_at: None,
            last_error: None,
            retry_lesson_id: None,
            records: Vec::new(),
        }
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct SetStudyEnabled {
    pub(super) enabled: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Step { Format, Mean, Squares, Divisor, Quotient }

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) enum PracticeMode { Practice, Recall, Independent }

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Practice {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) first_mode: Option<PracticeMode>,
    pub(super) first_error: Option<Step>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) final_error: Option<Step>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) procedure: Option<VarianceProof>,
    pub(super) passed: bool,
}

/// Only typed values from a successfully checked curriculum exercise are retained.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct VarianceProof {
    pub(super) sample: [i32; 3],
    pub(super) mean: i32,
    pub(super) squares: i32,
    pub(super) divisor: i32,
    pub(super) variance: i32,
}
