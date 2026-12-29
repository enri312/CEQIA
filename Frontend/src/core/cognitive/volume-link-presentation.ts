import type { CognitiveVolumeEdge } from "./cognitive-volume";

export type VolumeLinkEmphasis = "hidden" | "quiet" | "focused";

export function volumeLinkEmphasis(
  edge: CognitiveVolumeEdge, focusId: string | null, signalsActive: boolean, recordedRoutes: ReadonlySet<string>,
): VolumeLinkEmphasis {
  if (focusId) return edge.from === focusId || edge.to === focusId ? "focused" : "hidden";
  if (edge.kind === "context" || edge.kind === "alias") return "quiet";
  return volumeLinkIsLive(edge, signalsActive, recordedRoutes) ? "quiet" : "hidden";
}

export function volumeLinkIsLive(edge: CognitiveVolumeEdge, signalsActive: boolean, recordedRoutes: ReadonlySet<string>): boolean {
  if (!signalsActive || edge.signal <= 0 || edge.evidenceCount <= 0) return false;
  return edge.kind === "audit" && recordedRoutes.has(edge.id.slice("audit:".length));
}
