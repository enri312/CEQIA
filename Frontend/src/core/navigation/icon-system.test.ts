import { describe, expect, it } from "vitest";
import bridgeBody from "../../../icons/embodiment-body-solver.svg?raw";
import bridgeFace from "../../../icons/embodiment-face-calibration.svg?raw";
import bridgeOverview from "../../../icons/governance-capability-registry.svg?raw";
import bridgePermissions from "../../../icons/governance-permission-controls.svg?raw";
import navActivity from "../../../icons/cognitive-activity-timeline.svg?raw";
import navAudit from "../../../icons/governance-audit-diagnostics.svg?raw";
import navAvatar from "../../../icons/embodiment-avatar-vrm.svg?raw";
import navBridges from "../../../icons/governance-permissions-gateway.svg?raw";
import navIdentification from "../../../icons/cognitive-conversation-channel.svg?raw";
import navMemory from "../../../icons/cognitive-memory-vault.svg?raw";
import navProcedures from "../../../icons/governance-procedure-observer.svg?raw";
import navSettings from "../../../icons/governance-system-settings.svg?raw";
import navSkills from "../../../icons/governance-skill-workshop.svg?raw";
import nucleusFlow from "../../../icons/cognitive-evidence-flow.svg?raw";
import nucleusPlanner from "../../../icons/cognitive-action-planner.svg?raw";
import nucleusState from "../../../icons/cognitive-state-controls.svg?raw";
import nucleusVolume from "../../../icons/cognitive-neural-volume.svg?raw";
import viewPan from "../../../icons/camera-pan-control.svg?raw";
import viewReset from "../../../icons/camera-reset-control.svg?raw";
import viewRotate from "../../../icons/camera-orbit-control.svg?raw";
import viewZoomIn from "../../../icons/camera-zoom-in-control.svg?raw";
import viewZoomOut from "../../../icons/camera-zoom-out-control.svg?raw";
import appCeqia from "../../../icons/app-ceqia.svg?raw";

const iconFileNames = Object.keys(import.meta.glob("../../../icons/*.svg", { query: "?raw", import: "default" }))
  .map((path) => path.split("/").at(-1))
  .sort();

const expectedIconFileNames = [
  "app-ceqia.svg",
  "camera-orbit-control.svg",
  "camera-pan-control.svg",
  "camera-reset-control.svg",
  "camera-zoom-in-control.svg",
  "camera-zoom-out-control.svg",
  "cognitive-action-planner.svg",
  "cognitive-activity-timeline.svg",
  "cognitive-evidence-flow.svg",
  "cognitive-conversation-channel.svg",
  "cognitive-memory-vault.svg",
  "cognitive-neural-volume.svg",
  "cognitive-state-controls.svg",
  "conversation-camera-screen.svg",
  "conversation-context-permissions.svg",
  "conversation-tools.svg",
  "conversation-transcription-test.svg",
  "embodiment-avatar-vrm.svg",
  "embodiment-body-solver.svg",
  "embodiment-face-calibration.svg",
  "governance-audit-diagnostics.svg",
  "governance-capability-registry.svg",
  "governance-permission-controls.svg",
  "governance-permissions-gateway.svg",
  "governance-procedure-observer.svg",
  "governance-skill-workshop.svg",
  "governance-system-settings.svg",
  "memory-self-study-sources.svg",
  "memory-conversation-learning.svg",
].sort();

const functionalIcons = {
  bridgeBody, bridgeFace, bridgeOverview, bridgePermissions, navActivity, navAudit, navAvatar,
  navBridges, navIdentification, navMemory, navProcedures, navSettings, navSkills,
  nucleusFlow, nucleusPlanner, nucleusState, nucleusVolume, viewPan, viewReset,
  viewRotate, viewZoomIn, viewZoomOut,
};

const expectedSemantics: Record<keyof typeof functionalIcons, string> = {
  bridgeBody: "body-solver rig inverse-kinematics no-sensor-data",
  bridgeFace: "face-calibration camera-off landmarks-reserved",
  bridgeOverview: "capability-registry domain-inventory maturity-state-health read-only-inspection",
  bridgePermissions: "permission-decisions temporary-grants revocation",
  navActivity: "live-timeline cognitive-events",
  navAudit: "audit integrity diagnostic evidence",
  navAvatar: "local-vrm-inspection rig manual-motor read-only-boundaries",
  navBridges: "permission-gateway grants leases revocation",
  navIdentification: "conversation-channel text-dialogue filtered-voice-session contextual-vision speech-output session-controls",
  navMemory: "layered-memory rag lifecycle archive backup",
  navProcedures: "observed-repetition evidence owner-decision",
  navSettings: "settings inference privacy hardware fiber-optic-bus",
  navSkills: "skill-workshop draft simulation approval",
  nucleusFlow: "cognitive-flow evidenced-links input-memory-output",
  nucleusPlanner: "governed-arbitration empty-planning-bench uncalculated-metrics no-selection no-execution owner-temporal-dock",
  nucleusState: "observable-internal-state technical-signals session-controls retrieved-memory",
  nucleusVolume: "dual-lobe fiber-optic memories provenance",
  viewPan: "camera pan tactile-control",
  viewReset: "camera reset home-dock",
  viewRotate: "camera three-axis orbit",
  viewZoomIn: "camera optical zoom-in",
  viewZoomOut: "camera optical zoom-out",
};

describe("sistema de iconos funcionales", () => {
  it("usa nombres descriptivos por dominio y función", () => {
    expect(iconFileNames).toEqual(expectedIconFileNames);
  });

  it("distingue autoestudio con fuentes de aprendizaje por conversación", () => {
    const icons = import.meta.glob("../../../icons/memory-*.svg", { query: "?raw", import: "default", eager: true });
    const study = String(icons["../../../icons/memory-self-study-sources.svg"]);
    const conversation = String(icons["../../../icons/memory-conversation-learning.svg"]);
    expect(study).toContain('data-part="exercise-verification-seal"');
    expect(conversation).toContain('data-part="retained-memory-card"');
    for (const svg of [study, conversation]) {
      expect(svg).toContain('viewBox="0 0 200 200"');
      expect(svg).toContain('data-motion="static"');
      expect(svg).not.toMatch(/<script|<foreignObject|<animate|\bon[a-z]+\s*=|\b(?:href|src)\s*=/i);
      const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
      for (const ref of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(ref[1]);
    }
  });

  it("reconoce los cuatro iconos locales de las herramientas de Conversación", () => {
    const tools = import.meta.glob("../../../icons/conversation-*.svg", { query: "?raw", import: "default", eager: true });
    expect(Object.keys(tools)).toHaveLength(4);
    expect(new Set(Object.values(tools)).size).toBe(4);
    for (const [path, raw] of Object.entries(tools)) {
      const source = String(raw);
      const name = path.split("/").at(-1)?.replace(/\.svg$/, "");
      const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
      expect(source).toContain('data-visual-style="cristal-nocturno"');
      expect(source).toContain('data-motion="static"');
      expect(source).toContain('viewBox="0 0 96 96"');
      expect(source).toMatch(/<title>[^<]+<\/title>/);
      expect(source).not.toMatch(/<script\b|<foreignObject\b|\son[a-z]+\s*=|\b(?:href|src)\s*=/i);
      for (const id of ids) expect(id.startsWith("ceqia-" + name + "-")).toBe(true);
      for (const paint of source.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(paint[1]);
    }
  });

  it("mantiene el catálogo utilizado y con diseños distintos", () => {
    const sources = Object.values(functionalIcons);
    expect(sources).toHaveLength(22);
    expect(new Set(sources).size).toBe(sources.length);
  });

  it("distingue actividad temporal de auditoría forense", () => {
    expect(navActivity).toContain('data-semantic="live-timeline cognitive-events"');
    expect(navAudit).toContain('data-semantic="audit integrity diagnostic evidence"');
    expect(navAudit).not.toBe(navActivity);
  });

  it("mantiene el diálogo y la voz como protagonistas junto al panel de sesión", () => {
    expect(navIdentification).toContain('data-part="user-text-turn"');
    expect(navIdentification).toContain('data-part="ceqia-answer-turn"');
    expect(navIdentification).toContain('data-part="prominent-microphone"');
    expect(navIdentification).toMatch(/data-part="session-controls-side-panel"[\s\S]*data-part="contextual-visual-lens"[\s\S]*data-detail="three-disclosure-drawers"/);
  });

  it.each(Object.entries(expectedSemantics))(
    "%s representa el contenido real de su pantalla",
    (name, semantic) => {
      const source = functionalIcons[name as keyof typeof functionalIcons];
      expect(source).toContain(`data-semantic="${semantic}"`);
    },
  );

  it.each(Object.entries(functionalIcons))("%s declara una fuente SVG utilizable", (_name, source) => {
    expect(source).toMatch(/^\s*(?:<\?xml[^>]*>\s*)?<svg\b/);
    expect(source).toContain('viewBox="0 0 200 200"');
    expect(source).toContain('role="img"');
    expect(source).toMatch(/aria-label="[^"]+"/);
    expect(source).toMatch(/<title>[^<]+<\/title>/);
    expect(source).toContain("<defs>");
    expect(source).toMatch(/<(?:linearGradient|radialGradient)\b/);
    expect(source).toMatch(/<(?:path|circle|rect|polygon|ellipse)\b/);
  });

  it.each(Object.entries(functionalIcons))("%s es local y no ejecutable", (_name, source) => {
    expect(source).not.toMatch(/<script\b/i);
    expect(source).not.toMatch(/\son[a-z]+\s*=/i);
    expect(source).not.toMatch(/@import\b/i);
    expect(source).not.toMatch(/(?:href|src)=["'](?:https?:|data:|\/\/)/i);
    expect(source).not.toMatch(/<foreignObject\b/i);
  });

  it.each(Object.entries(functionalIcons))("%s contiene un motivo propio y usa referencias de pintura locales", (_name, source) => {
    const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    const icon = source.match(/data-icon="([^"]+)"/)?.[1];
    expect(source).toMatch(/data-visual-style="[a-z][a-z0-9-]*"/);
    expect(source).toMatch(/data-part="[a-z-]+"/);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id.startsWith(`ceqia-${icon}-`)).toBe(true);
    for (const match of source.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(match[1]);
    expect(source).not.toMatch(/<text\b|<image\b/);
    if (source.includes("@keyframes")) {
      expect(source).toContain("@media(prefers-reduced-motion:no-preference)");
    } else {
      expect(source).toContain('data-motion="static"');
    }
  });

  it("mantiene el acabado de cristal nocturno en los iconos funcionales y los núcleos", () => {
    const workspaces = import.meta.glob("../../../icons/dashboard/*.svg", {
      query: "?raw", import: "default", eager: true,
    });
    expect(Object.values(workspaces)).toHaveLength(3);
    for (const source of [...Object.values(functionalIcons), ...Object.values(workspaces)]) {
      expect(source).toContain('data-visual-style="cristal-nocturno"');
    }
  });

  it("representa la doble esfera del Volumen con fibras y no una silueta anatómica", () => {
    expect(nucleusVolume).toContain('data-part="dual-lobe-volume"');
    expect(nucleusVolume).toContain('data-part="fiber-lobe-left"');
    expect(nucleusVolume).toContain('data-part="fiber-lobe-right"');
    expect(nucleusVolume).toContain('data-part="cross-lobe-filaments"');
    expect(nucleusVolume).not.toMatch(/cortex|dendrites|organic-neural-volume/);
  });

  it("distingue las siluetas de las herramientas que comparten pantalla", () => {
    const motifs = Object.values(functionalIcons).map(source => source.match(/data-part="([^"]+)"/)?.[1]);
    expect(new Set(motifs).size).toBe(22);
    expect(bridgeOverview).toContain('data-part="domain-backplane"');
    expect(bridgePermissions).not.toBe(navBridges);
    expect(bridgePermissions).not.toBe(bridgeOverview);
    expect(bridgePermissions).toContain('data-part="local-access-gate"');
    expect(bridgePermissions).toContain('data-part="temporary-access-clock"');
    expect(bridgePermissions).toContain('data-part="access-revocation"');
    expect(navAudit).toContain('data-part="integrity-inspection-lens"');
    expect(navBridges).toContain('data-part="permission-shield"');
    expect(navActivity).toContain('data-part="event-spool"');
    expect(navAudit).toContain('data-part="operation-journal"');
    expect(navAudit).toContain('data-part="passive-diagnostic-bank"');
    expect(viewZoomIn).toContain('data-part="magnify"');
    expect(viewZoomOut).toContain('data-part="reduce"');
    expect(viewPan).toContain('data-part="four-directions"');
    expect(viewReset).toContain('data-part="return-home"');
    expect(viewRotate).toContain('data-part="orbit-pivot"');
  });

  it("usa el monograma estático de CEQIA como emblema", () => {
    expect(appCeqia).toContain('aria-label="Emblema de CEQIA"');
    expect(appCeqia).toContain('viewBox="0 0 512 512"');
    expect(appCeqia).toContain('data-visual-style="ceqia-signal"');
    expect(appCeqia).toContain('data-part="ceqia-monogram"');
    expect(appCeqia).toContain('data-motion="static"');
    expect(appCeqia).not.toMatch(/@keyframes|\banimation\s*:|<animate\b|<animateTransform\b|<animateMotion\b|<set\b|<script\b|<foreignObject\b/i);
  });

});
