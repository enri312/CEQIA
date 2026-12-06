import { describe, expect, it, vi } from "vitest";
import { approveWorkspaceAction, cancelWorkspaceApproval, prepareWorkspaceApproval } from "./workspace-approval";

const digest = "sha256:" + "a".repeat(64);
function setup() {
  const now = Date.now();
  const createdAt = new Date(now - 2000).toISOString();
  const expiresAt = new Date(now + 55_000).toISOString();
  const request = {
    schemaVersion: 1, requestId: "request-workspace-test", idempotencyKey: "nod-chat-workspace-test",
    capabilityId: "workspace.files.operate", capabilityVersion: 1, operation: "operateWorkspaceFiles",
    mode: "oneShot", purpose: "Guardar archivo de prueba", resource: { kind: "directory", stableId: "nyxia-workspace-01", label: "Espacio de trabajo" },
    dataScopes: ["workspaceFiles", "auditMetadata"], effects: ["localWrite"], risk: "high",
    createdAt, decisionExpiresAt: expiresAt, requestedDurationSeconds: null, maximumDurationSeconds: null,
    executionPlanDigest: digest, previewDigest: digest, state: "awaitingDecision", summary: "Una sola escritura", warnings: [],
  };
  const grant = {
    schemaVersion: 1, grantId: "grant-workspace-test", requestId: request.requestId, previewDigest: digest,
    capabilityId: request.capabilityId, operation: request.operation, mode: "oneShot", issuedAt: createdAt, expiresAt,
    remainingUses: 1, state: "approved",
  };
  const proposal = { tool: "write_file", arguments: { subpath: "nota-prueba.md", content: "Hola\nCarlos\u202e" } };
  const call = vi.fn(async (command: string, _payload: { input: unknown }): Promise<unknown> => {
    switch (command) {
      case "prepare_permission_request": return request;
      case "decide_permission_request": return grant;
      case "execute_nod_tool_grant": return { grant: { ...grant, remainingUses: 0, state: "completed" }, tool: proposal.tool, result: {} };
      default: return null;
    }
  });
  return { call, grant, proposal, request };
}

describe("aprobación del espacio de trabajo", () => {
  it("muestra ruta y contenido exactos y solo ejecuta luego de aprobar el mismo plan", async () => {
    const { call, proposal, request, grant } = setup();
    const pending = await prepareWorkspaceApproval(proposal, call);
    expect(call.mock.calls.map(([name]) => name)).toEqual(["prepare_permission_request"]);
    expect(pending.details).toBe('Archivo: "nota-prueba.md"\nContenido exacto: "Hola\\nCarlos\\u202e"\nReemplazar si existe: false');
    expect(await approveWorkspaceAction(pending, () => true, call)).toBe("Archivo guardado.");
    expect(call.mock.calls.slice(1)).toEqual([
      ["decide_permission_request", { input: { requestId: request.requestId, previewDigest: digest, decision: "approve" } }],
      ["execute_nod_tool_grant", { input: { grantId: grant.grantId, tool: proposal.tool, args: proposal.arguments } }],
    ]);
  });

  it("cancelar no concede ni ejecuta permisos", async () => {
    const { call, proposal, request } = setup();
    await cancelWorkspaceApproval(await prepareWorkspaceApproval(proposal, call), call);
    expect(call.mock.calls.slice(1)).toEqual([["cancel_permission_request", { input: { requestId: request.requestId } }]]);
  });

  it("rechaza sin conceder un permiso vencido o parámetros que no se pueden revisar", async () => {
    const { call, proposal } = setup();
    await expect(prepareWorkspaceApproval({ ...proposal, arguments: { ...proposal.arguments, overwrite: "false" } }, call)).rejects.toThrow(/parámetros/);
    expect(call).not.toHaveBeenCalled();
    const pending = await prepareWorkspaceApproval(proposal, call);
    pending.request.decisionExpiresAt = new Date(Date.now() - 1).toISOString();
    await expect(approveWorkspaceAction(pending, () => true, call)).rejects.toThrow(/no está disponible/);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("revoca el permiso sin ejecutar si se cerró la pantalla al recibirlo", async () => {
    const { call, proposal, grant } = setup();
    const pending = await prepareWorkspaceApproval(proposal, call);
    const open = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    await expect(approveWorkspaceAction(pending, open, call)).rejects.toThrow(/ya no corresponde/);
    expect(call.mock.calls.at(-1)).toEqual(["revoke_permission_grant", { input: { grantId: grant.grantId } }]);
    expect(call.mock.calls.some(([name]) => name === "execute_nod_tool_grant")).toBe(false);
  });
});
