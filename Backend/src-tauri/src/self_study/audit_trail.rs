use super::{StudySnapshot, SELF_STUDY_CAPABILITY};
use crate::audit::{
    append_event_at, new_operation_id, AuditEvent, AuditOutcome, AuditSource, AuditStage,
    AUDIT_MAX_BYTES,
};
use std::{path::Path, time::Instant};

const OPERATION: &str = "memory.selfstudy.cycle";

pub(super) struct CycleAudit {
    operation_id: String,
    started: Instant,
}

impl CycleAudit {
    pub(super) fn start(root: &Path) -> Option<Self> {
        let cycle = Self {
            operation_id: new_operation_id(),
            started: Instant::now(),
        };
        if cycle
            .record(
                root,
                AuditStage::Request,
                AuditOutcome::Pending,
                "SELF_STUDY_CYCLE_STARTED",
                None,
            )
            .is_err()
        {
            eprintln!("R3 no pudo registrar el inicio del autoestudio");
            return None;
        }
        Some(cycle)
    }

    pub(super) fn finish(self, root: &Path, result: &Result<StudySnapshot, String>) {
        let (stage, outcome, reason) = match result.as_ref().map(|snapshot| snapshot.phase.as_str())
        {
            Ok("completed") => (
                AuditStage::Execution,
                AuditOutcome::Success,
                "SELF_STUDY_CYCLE_COMPLETED",
            ),
            Ok("partial") => (
                AuditStage::Execution,
                AuditOutcome::Success,
                "SELF_STUDY_CYCLE_PARTIAL",
            ),
            Ok("deferred") => (
                AuditStage::Block,
                AuditOutcome::Blocked,
                "SELF_STUDY_CYCLE_DEFERRED",
            ),
            Ok("error") | Err(_) => (
                AuditStage::Error,
                AuditOutcome::Error,
                "SELF_STUDY_CYCLE_FAILED",
            ),
            _ => (
                AuditStage::Stop,
                AuditOutcome::Success,
                "SELF_STUDY_CYCLE_STOPPED",
            ),
        };
        let elapsed = self.started.elapsed().as_millis().min(86_400_000) as u64;
        if self
            .record(root, stage, outcome, reason, Some(elapsed))
            .is_err()
        {
            eprintln!("R3 no pudo registrar el cierre del autoestudio");
        }
    }

    fn record(
        &self,
        root: &Path,
        stage: AuditStage,
        outcome: AuditOutcome,
        reason: &str,
        duration: Option<u64>,
    ) -> Result<(), String> {
        let event = AuditEvent::producer(
            self.operation_id.clone(),
            AuditSource::Memory,
            SELF_STUDY_CAPABILITY.into(),
            OPERATION.into(),
            stage,
            outcome,
            duration,
            None,
            reason,
        )?;
        append_event_at(root, &event, AUDIT_MAX_BYTES)
    }
}
