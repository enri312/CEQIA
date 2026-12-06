import { invoke } from "@tauri-apps/api/core";
import { createCancelPermissionInput, createPermissionDecisionInput, createRevokePermissionInput,
  parsePermissionGrant, parsePreparedPermissionRequest, type PreparedPermissionRequest } from "../governance/permissions";

const capabilityId = "workspace.files.operate";
const operation = "operateWorkspaceFiles";

const labels = {
  write_file: "Guardar archivo",
  move_file: "Mover archivo",
  delete_file: "Enviar archivo a la papelera local",
  execute_terminal: "Ejecutar una tarea local predefinida",
} as const;
type Tool = keyof typeof labels;
export type WorkspaceApproval = { tool: Tool; args: Record<string, string | boolean>; request: PreparedPermissionRequest; label: string; details: string };
type Call = (cmd: string, payload: { input: unknown }) => Promise<unknown>;
const call: Call = (cmd, payload) => invoke(cmd, payload);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseProposal(value: unknown) {
  if (!isRecord(value) || typeof value.tool !== "string" || !Object.hasOwn(labels, value.tool) || !isRecord(value.arguments)) {
    throw new Error("La propuesta del espacio de trabajo no es válida.");
  }
  const tool = value.tool as Tool;
  const args = value.arguments;
  const shape: Record<string, "string" | "boolean"> = tool === "write_file"
    ? { subpath: "string", content: "string", ...(Object.hasOwn(args, "overwrite") ? { overwrite: "boolean" as const } : {}) }
    : tool === "move_file" ? { source: "string", destination: "string" }
    : tool === "delete_file" ? { subpath: "string" }
    : args.task === "validate_json" ? { task: "string", subpath: "string" } : { task: "string" };
  if (Object.keys(args).length !== Object.keys(shape).length
      || Object.entries(shape).some(([key, type]) => !Object.hasOwn(args, key) || typeof args[key] !== type)
      || (tool === "execute_terminal" && args.task !== "validate_json" && args.task !== "python_version")) {
    throw new Error("La propuesta contiene parámetros no admitidos.");
  }
  const snapshot = Object.freeze({ ...args }) as WorkspaceApproval["args"];
  const visible = Object.entries(snapshot).map(([key, value]) => {
    const names: Record<string, string> = { subpath: "Archivo", content: "Contenido exacto", overwrite: "Reemplazar si existe", source: "Origen", destination: "Destino", task: "Tarea" };
    // Keep controls, bidi overrides and whitespace visible instead of altering the approved data.
    const printable = JSON.stringify(value).replace(/[\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu, char =>
      "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
    return names[key] + ": " + printable;
  });
  if (tool === "write_file" && !Object.hasOwn(snapshot, "overwrite")) visible.push("Reemplazar si existe: false");
  return { tool, args: snapshot, label: labels[tool], details: visible.join("\n") };
}

export async function prepareWorkspaceApproval(value: unknown, invokeCommand: Call = call): Promise<WorkspaceApproval> {
  const proposal = parseProposal(value);
  const request = parsePreparedPermissionRequest(await invokeCommand("prepare_permission_request", { input: {
    idempotencyKey: "nod-chat-" + crypto.randomUUID(), capabilityId, operation,
    purpose: proposal.label + " en el espacio de trabajo local.",
    parameters: { tool: proposal.tool, args: proposal.args },
  } }));
  if (request.capabilityId !== capabilityId || request.operation !== operation || request.mode !== "oneShot"
      || request.resource.kind !== "directory" || request.risk !== "high") {
    throw new Error("El permiso no corresponde a la acción mostrada.");
  }
  return { ...proposal, request };
}

export async function cancelWorkspaceApproval(pending: WorkspaceApproval, invokeCommand: Call = call) {
  await invokeCommand("cancel_permission_request", { input: createCancelPermissionInput(pending.request.requestId) });
}

export async function approveWorkspaceAction(pending: WorkspaceApproval, stillOpen: () => boolean, invokeCommand: Call = call) {
  if (!stillOpen() || Date.parse(pending.request.decisionExpiresAt) <= Date.now()) {
    throw new Error("La autorización ya no está disponible. Pedí de nuevo la acción.");
  }
  const grant = parsePermissionGrant(await invokeCommand("decide_permission_request", {
    input: createPermissionDecisionInput(pending.request, "approve"),
  }));
  if (!stillOpen() || grant.requestId !== pending.request.requestId || grant.capabilityId !== capabilityId
      || grant.previewDigest !== pending.request.previewDigest || grant.operation !== operation || grant.mode !== "oneShot" || grant.state !== "approved") {
    await invokeCommand("revoke_permission_grant", { input: createRevokePermissionInput(grant.grantId) }).catch(() => undefined);
    throw new Error("El permiso ya no corresponde a una acción pendiente.");
  }
  const receipt = await invokeCommand("execute_nod_tool_grant", { input: {
    grantId: grant.grantId, tool: pending.tool, args: pending.args,
  } });
  if (!isRecord(receipt) || receipt.tool !== pending.tool) throw new Error("No se pudo verificar el resultado de la acción.");
  const completed = parsePermissionGrant(receipt.grant);
  if (completed.grantId !== grant.grantId || completed.state !== "completed") {
    throw new Error("No se pudo verificar que la acción se completó.");
  }
  const result = isRecord(receipt.result) ? receipt.result : {};
  if (pending.tool === "execute_terminal" && typeof result.output === "string" && result.output.trim()) {
    return "Tarea completada: " + result.output;
  }
  if (pending.tool === "delete_file" && typeof result.recoverable_at === "string") {
    return "Archivo enviado a la papelera local: " + result.recoverable_at;
  }
  return pending.tool === "write_file" ? "Archivo guardado." : pending.tool === "move_file" ? "Archivo movido." : "Acción completada.";
}
