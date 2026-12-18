import { describe, expect, it } from "vitest";
import type { CapabilityRegistrySnapshot } from "./capabilities";
import { parseNewSkillDraft, parseSkillDraftRecord, parseSkillDraftStoreSnapshot, parseSkillLifecycleRecord, parseSkillLifecycleSnapshot, parseSkillLifecycleTransitionResult, parseSkillManifest, parseSkillSimulationResult } from "./skills";
import type { SkillManifest } from "./skills";

const registry: CapabilityRegistrySnapshot = {
  schemaVersion: 1,
  generatedAt: "2026-08-09T21:00:00-03:00",
  capabilities: [{
    id: "memory.records.read", version: 1, label: "Leer memoria local", description: "Lee registros locales validados.", domain: "memory", kind: "query", maturity: "partial", adapter: "memory", operations: ["load_memory"], state: "idle", risk: "medium", effects: ["localRead"], dataScopes: ["memoryRecords"], requirements: ["Memoria válida"], permission: { mode: "implicitRead", enforcedBy: "currentUi", summary: "Lectura local." }, health: { status: "healthy", summary: "Disponible.", checkedAt: "2026-08-09T21:00:00-03:00" }, lastExecution: null,
  }],
};

function manifest(): SkillManifest {
  return {
    schemaVersion: 1,
    skillId: "local.revisar-memoria",
    version: 1,
    revisionId: "9f8dc476-51f6-4a7d-858a-c18c9b953bf9",
    title: "Revisar memoria local",
    description: "Prepara una lectura visible sin modificar registros.",
    purpose: "Permitir una revisión humana antes de decidir cambios.",
    provenance: { author: "Carlos Nuñez", origin: "localUser", createdAt: "2026-08-09T21:00:00-03:00", updatedAt: "2026-08-09T21:00:00-03:00", parentRevisionId: null },
    status: "draft",
    declaredRisk: "medium",
    execution: { mode: "simulationOnly", enabled: false, allowNetwork: false, allowProcessLaunch: false, allowLocalWrite: false },
    requiredCapabilities: [{ capabilityId: "memory.records.read", operations: ["load_memory"], reason: "Preparar una vista local." }],
    inputs: [],
    outputs: [{ id: "summary", label: "Resumen", description: "Resultado visible.", kind: "text", sensitive: true }],
    preconditions: [{ id: "confirm-review", label: "Confirmar", description: "Confirmación del usuario.", kind: "manualConfirmation", reference: "user" }],
    steps: [{ id: "read-memory", title: "Preparar lectura", description: "Paso simulado y visible.", kind: "capability", capabilityId: "memory.records.read", operation: "load_memory", inputIds: [] }],
    successChecks: [{ id: "summary-present", label: "Resumen preparado", description: "Comprueba el resultado esperado.", kind: "outputPresent", reference: "summary" }],
  };
}

function simulation() {
  return {
    schemaVersion: 1,
    method: "r4-static-plan-v1",
    generatedAt: "2026-08-10T00:00:00-03:00",
    registrySchemaVersion: 1,
    manifestSha256: "a".repeat(64),
    planSha256: "b".repeat(64),
    skill: { skillId: manifest().skillId, version: 1, revisionId: manifest().revisionId, title: manifest().title, status: "draft", declaredRisk: "medium" },
    inputs: [{ id: "query", label: "Consulta privada", kind: "text", required: true, sensitive: true }],
    outputs: [{ id: "summary", label: "Resumen", kind: "text", sensitive: true }],
    requiredCapabilities: [{
      capabilityId: "memory.records.read", label: "Leer memoria local", maturity: "partial", state: "idle", health: "healthy", risk: "medium",
      operations: ["load_memory"], effects: ["localRead"], dataScopes: ["memoryRecords"], requirements: ["Memoria válida"],
      permission: { mode: "implicitRead", enforcedBy: "currentUi", requiresUserDecision: false, summary: "Lectura local." },
    }],
    preconditions: [{ id: "confirm-review", label: "Confirmar", kind: "manualConfirmation", reference: "user", evaluated: false }],
    steps: [{ position: 1, stepId: "read-memory", title: "Preparar lectura", kind: "capability", capabilityId: "memory.records.read", operation: "load_memory", inputIds: ["query"], readiness: "available", blockCodes: [] }],
    successChecks: [{ id: "summary-present", label: "Resumen preparado", kind: "outputPresent", reference: "summary", evaluated: false }],
    blocks: [
      { code: "executionDisabled", capabilityId: null, stepId: null, summary: "La ejecución está deshabilitada." },
      { code: "statusNotApproved", capabilityId: null, stepId: null, summary: "El borrador no está aprobado." },
    ],
    canExecute: false,
    adapterInvocationCount: 0,
    sideEffectsApplied: false,
  };
}

describe("R4 skill manifest", () => {
  it("conserva procedencia R5 opcional y cerrada", () => {
    const candidate = manifest();
    candidate.provenance.procedure = {
      decisionId: "11111111-1111-4111-8111-111111111111",
      candidateId: "22222222-2222-4222-8222-222222222222",
      fingerprint: `sha256:${"a".repeat(64)}`,
      candidateSha256: `sha256:${"b".repeat(64)}`,
    };
    const parsed = parseSkillManifest(candidate, registry);
    expect(parsed.provenance.procedure?.candidateId).toBe("22222222-2222-4222-8222-222222222222");
    expect(() => parseSkillManifest({ ...candidate, provenance: { ...candidate.provenance, procedure: { ...candidate.provenance.procedure, fingerprint: "invalid" } } }, registry)).toThrow(/SHA-256/i);
  });
  it("acepta un borrador cerrado contra una capacidad R1 real", () => {
    const parsed = parseNewSkillDraft(manifest(), registry);
    expect(parsed.execution.enabled).toBe(false);
    expect(parsed.requiredCapabilities[0].operations).toEqual(["load_memory"]);
  });

  it("rechaza campos desconocidos y modos de ejecución", () => {
    expect(() => parseNewSkillDraft({ ...manifest(), script: "powershell" }, registry)).toThrow(/campos/);
    expect(() => parseNewSkillDraft({ ...manifest(), execution: { ...manifest().execution, enabled: true } }, registry)).toThrow(/simulationOnly/);
  });

  it("rechaza capacidades y operaciones que R1 no registra", () => {
    const unknown = manifest();
    unknown.requiredCapabilities[0].capabilityId = "system.shell.execute";
    unknown.steps[0].capabilityId = "system.shell.execute";
    expect(() => parseSkillManifest(unknown, registry)).toThrow(/no está registrada/);

    const operation = manifest();
    operation.requiredCapabilities[0].operations = ["delete_everything"];
    operation.steps[0].operation = "delete_everything";
    expect(() => parseSkillManifest(operation, registry)).toThrow(/no pertenece/);
  });

  it("rechaza riesgo menor, privilegios sobrantes y referencias inválidas", () => {
    expect(() => parseSkillManifest({ ...manifest(), declaredRisk: "low" }, registry)).toThrow(/riesgo/);
    const unused = manifest();
    unused.steps = [{ ...unused.steps[0], kind: "manual", capabilityId: null, operation: null }];
    expect(() => parseSkillManifest(unused, registry)).toThrow();
    const badReference = manifest();
    badReference.successChecks[0].reference = "missing";
    expect(() => parseSkillManifest(badReference, registry)).toThrow(/referencia/);
  });

  it("protege rutas y exige el estado inicial draft", () => {
    const path = manifest();
    path.inputs = [{ id: "folder", label: "Carpeta", description: "Ruta local.", kind: "path", required: true, sensitive: false }];
    expect(() => parseSkillManifest(path, registry)).toThrow(/sensitive/);
    expect(() => parseNewSkillDraft({ ...manifest(), status: "approved" }, registry)).toThrow(/draft/);
  });

  it("valida el snapshot cerrado del almacén de borradores", () => {
    const parsed = parseSkillDraftStoreSnapshot({
      schemaVersion: 1,
      storagePath: "E:\\CeqiaData\\skills",
      existed: true,
      drafts: [{
        skillId: "local.revisar-memoria",
        title: "Revisar memoria local",
        version: 1,
        revisionId: manifest().revisionId,
        updatedAt: manifest().provenance.updatedAt,
        declaredRisk: "medium",
        sha256: "a".repeat(64),
        backupAvailable: false,
      }],
    });
    expect(parsed.drafts[0].skillId).toBe("local.revisar-memoria");
  });

  it("rechaza índices ambiguos o con integridad inválida", () => {
    const summary = {
      skillId: "local.revisar-memoria", title: "Revisar memoria local", version: 1,
      revisionId: manifest().revisionId, updatedAt: manifest().provenance.updatedAt,
      declaredRisk: "medium", sha256: "a".repeat(64), backupAvailable: false,
    };
    expect(() => parseSkillDraftStoreSnapshot({ schemaVersion: 1, storagePath: "E:\\skills", existed: true, drafts: [summary, summary] })).toThrow(/repetidos/);
    expect(() => parseSkillDraftStoreSnapshot({ schemaVersion: 1, storagePath: "E:\\skills", existed: true, drafts: [{ ...summary, sha256: "fake" }] })).toThrow(/sha256/);
  });

  it("acepta registros draft y rechaza estados activables", () => {
    const record = { manifest: manifest(), sha256: "b".repeat(64), storagePath: "E:\\skills\\draft.json", backupAvailable: true };
    expect(parseSkillDraftRecord(record, registry).backupAvailable).toBe(true);
    expect(() => parseSkillDraftRecord({ ...record, manifest: { ...manifest(), status: "approved" } }, registry)).toThrow(/status draft/);
  });

  it("valida snapshots R4.4 sin ejecución y con revisiones inmutables", () => {
    const parsed = parseSkillLifecycleSnapshot({
      schemaVersion: 1,
      storagePath: "E:\\CeqiaData\\skills",
      existed: true,
      skills: [{
        skillId: manifest().skillId,
        title: manifest().title,
        version: 1,
        revisionId: "5c848f83-37df-4b32-8124-6b06402dd195",
        status: "approved",
        updatedAt: "2026-08-10T12:00:00Z",
        sha256: "c".repeat(64),
        revisionCount: 3,
        executionEnabled: false,
      }],
    });
    expect(parsed.skills[0].status).toBe("approved");
    expect(() => parseSkillLifecycleSnapshot({ ...parsed, skills: [{ ...parsed.skills[0], executionEnabled: true }] })).toThrow(/ejecución/);
  });

  it("valida el resultado correlacionado de una transición R4.4", () => {
    const approved = { ...manifest(), revisionId: "5c848f83-37df-4b32-8124-6b06402dd195", status: "approved" as const, provenance: { ...manifest().provenance, updatedAt: "2026-08-10T12:00:00Z", parentRevisionId: manifest().revisionId } };
    const parsed = parseSkillLifecycleTransitionResult({
      operationId: "123e4567-e89b-42d3-a456-426614174001",
      action: "approve",
      manifest: approved,
      sha256: "d".repeat(64),
      storagePath: "E:\\CeqiaData\\skills\\revisions\\approved.json",
      revisionCount: 3,
      executionEnabled: false,
    }, registry);
    expect(parsed.manifest.execution.enabled).toBe(false);
    expect(() => parseSkillLifecycleTransitionResult({ ...parsed, executionEnabled: true }, registry)).toThrow(/ejecución/);
  });

  it("reabre una revisión gobernada sin aceptar ejecución ni una huella alterada", () => {
    const approved = { ...manifest(), revisionId: "5c848f83-37df-4b32-8124-6b06402dd195", status: "approved" as const, provenance: { ...manifest().provenance, updatedAt: "2026-08-10T12:00:00Z", parentRevisionId: manifest().revisionId } };
    const record = {
      manifest: approved,
      sha256: "e".repeat(64),
      storagePath: "E:\\CeqiaData\\skills\\revisions\\approved.json",
      revisionCount: 3,
      executionEnabled: false,
    };
    expect(parseSkillLifecycleRecord(record, registry).manifest.status).toBe("approved");
    expect(() => parseSkillLifecycleRecord({ ...record, sha256: "altered" }, registry)).toThrow(/sha256/);
    expect(() => parseSkillLifecycleRecord({ ...record, executionEnabled: true }, registry)).toThrow(/ejecución/);
  });

  it("valida un plan R4.3 cerrado sin ejecución ni valores sensibles", () => {
    const parsed = parseSkillSimulationResult(simulation());
    expect(parsed.canExecute).toBe(false);
    expect(parsed.adapterInvocationCount).toBe(0);
    expect(parsed.inputs[0]).toEqual({ id: "query", label: "Consulta privada", kind: "text", required: true, sensitive: true });
  });

  it("rechaza resultados que aparentan ejecución o efectos", () => {
    expect(() => parseSkillSimulationResult({ ...simulation(), canExecute: true })).toThrow(/no puede declarar ejecución/);
    expect(() => parseSkillSimulationResult({ ...simulation(), sideEffectsApplied: true })).toThrow(/efectos/);
    expect(() => parseSkillSimulationResult({ ...simulation(), adapterInvocationCount: 1 })).toThrow(/adaptadores/);
  });

  it("exige el bloqueo global y coherencia por paso", () => {
    expect(() => parseSkillSimulationResult({ ...simulation(), blocks: simulation().blocks.slice(1) })).toThrow(/bloqueo global/);
    const badStep = { ...simulation().steps[0], readiness: "blocked", blockCodes: [] };
    expect(() => parseSkillSimulationResult({ ...simulation(), steps: [badStep] })).toThrow(/bloqueos/);
  });

  it("rechaza campos que podrían introducir contenido no contratado", () => {
    expect(() => parseSkillSimulationResult({ ...simulation(), inputValues: { query: "secreto" } })).toThrow(/campos/);
    const input = { ...simulation().inputs[0], value: "secreto" };
    expect(() => parseSkillSimulationResult({ ...simulation(), inputs: [input] })).toThrow(/campos/);
  });
});
