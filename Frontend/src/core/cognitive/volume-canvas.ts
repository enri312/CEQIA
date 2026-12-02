import {
  cognitiveMemoryRadius, cognitiveVolumeNodeColor, resolveCognitiveMemoryAppearance,
  type CognitiveVolumeGraph, type CognitiveVolumeNode,
} from "./cognitive-volume";
import { neuralSeed } from "./neural-geometry";
import { layoutVolume, type VolumePosition } from "./volume-layout";
import { volumeLearningScale } from "./volume-learning";

type Camera = { yaw: number; pitch: number; zoom: number; panX: number; panY: number };
type InteractionMode = "rotate" | "pan";
type ProjectedNode = { node: CognitiveVolumeNode; x: number; y: number; z: number; perspective: number; radius: number };
export type LearningArrival = { id: string; kind: "added" | "changed"; observedAt: number };

const initialCamera: Camera = { yaw: .22, pitch: -.23, zoom: 1, panX: 0, panY: 0 };
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

/** Canvas drawing and native input handlers. The Dioxus view owns the DOM and its controls. */
export function mountVolumeScene(canvas: HTMLCanvasElement, initialGraph: CognitiveVolumeGraph, onPick: (id: string | null) => void, onZoom: (percent: number) => void) {
  const drawing = canvas.getContext("2d");
  if (!drawing) return undefined;
  const context = drawing;
  let camera = { ...initialCamera };
  let mode: InteractionMode = "rotate";
  let selectedId: string | null = null;
  let hoveredId: string | null = null;
  let automaticYaw = .08;
  let orbit = false;
  let animationClock = 0;
  let redraw = () => {};
  let hitsAtLastPaint: ProjectedNode[] = [];
  let motionPaused = false;
  let reduceMotion = false;
  let learningPulseActive = false;
  let animateSignals = false;
  let animatedRouteIds = new Set<string>();
  let graph = initialGraph;
  let layout = layoutVolume(graph.nodes);
  let growthScale = volumeLearningScale(graph.persistentNodeCount);
  let hasVisual = graph.nodes.length > 0;
  const arrivals = new Map<string, { at: number; kind: LearningArrival["kind"] }>();
  let neighbors = collectNeighbors(graph);
  function updateCamera() {
    onZoom(Math.round(camera.zoom * 100));
    redraw();
  }
  function changeZoom(factor: number) {
    camera.zoom = clamp(camera.zoom * factor, .55, 3.5);
    updateCamera();
  }
  function resetCamera() {
    camera = { ...initialCamera };
    automaticYaw = .08;
    updateCamera();
  }

  const drag = { active: false, pointerId: -1, x: 0, y: 0, originX: 0, originY: 0, mode: "rotate" as InteractionMode };
  let width = 1;
  let height = 1;
  let animationFrame = 0;

  const resize = () => {
    const bounds = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, bounds.width);
    height = Math.max(1, bounds.height);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    redraw();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  const hitTest = (clientX: number, clientY: number) => {
    const bounds = canvas.getBoundingClientRect();
    const x = clientX - bounds.left;
    const y = clientY - bounds.top;
    let closest: ProjectedNode | undefined;
    let distance = Infinity;
    for (const point of hitsAtLastPaint) {
      const candidate = Math.hypot(point.x - x, point.y - y);
      if (candidate > Math.max(9, point.radius + 5) || candidate > distance) continue;
      closest = point;
      distance = candidate;
    }
    return closest?.node ?? null;
  };

  const pointerDown = (event: PointerEvent) => {
    if (!hasVisual || drag.active || (event.button !== 0 && event.button !== 1)) return;
    drag.active = true;
    drag.pointerId = event.pointerId;
    drag.x = drag.originX = event.clientX;
    drag.y = drag.originY = event.clientY;
    drag.mode = event.shiftKey || event.button === 1 ? "pan" : mode;
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add("is-dragging");
    event.preventDefault();
  };
  const pointerMove = (event: PointerEvent) => {
    if (!drag.active) {
      const hit = hitTest(event.clientX, event.clientY);
      const nextId = hit?.id ?? null;
      if (hoveredId !== nextId) {
        hoveredId = nextId;
        canvas.classList.toggle("has-node-hover", Boolean(nextId));
        redraw();
      }
      return;
    }
    if (event.pointerId !== drag.pointerId) return;
    const deltaX = event.clientX - drag.x;
    const deltaY = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.mode === "rotate") {
      camera.yaw += deltaX * .0065;
      camera.pitch = clamp(camera.pitch + deltaY * .0055, -.82, .82);
    } else {
      camera.panX = clamp(camera.panX + deltaX, -width * .46, width * .46);
      camera.panY = clamp(camera.panY + deltaY, -height * .42, height * .42);
    }
    redraw();
  };
  const pointerUp = (event: PointerEvent) => {
    if (!drag.active || event.pointerId !== drag.pointerId) return;
    const moved = Math.hypot(event.clientX - drag.originX, event.clientY - drag.originY);
    drag.active = false;
    canvas.classList.remove("is-dragging");
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (moved <= 5 && event.button === 0) {
      onPick(hitTest(event.clientX, event.clientY)?.id ?? null);
    }
  };
  const pointerCancel = (event: PointerEvent) => {
    if (!drag.active || event.pointerId !== drag.pointerId) return;
    drag.active = false;
    canvas.classList.remove("is-dragging");
    redraw();
  };
  const pointerLeave = () => {
    if (drag.active) return;
    hoveredId = null;
    canvas.classList.remove("has-node-hover");
    redraw();
  };
  const wheel = (event: WheelEvent) => {
    if (!hasVisual) return;
    camera.zoom = clamp(camera.zoom * Math.exp(-event.deltaY * .0012), .55, 3.5);
    updateCamera();
    event.preventDefault();
  };
  const keyDown = (event: KeyboardEvent) => {
    if (!hasVisual) return;
    const panStep = event.shiftKey ? 24 : 0;
    if (event.key === "+" || event.key === "=") changeZoom(1.15);
    else if (event.key === "-" || event.key === "_") changeZoom(1 / 1.15);
    else if (event.key === "0") resetCamera();
    else if (event.key === "ArrowLeft") panStep ? camera.panX -= panStep : camera.yaw -= .09;
    else if (event.key === "ArrowRight") panStep ? camera.panX += panStep : camera.yaw += .09;
    else if (event.key === "ArrowUp") panStep ? camera.panY -= panStep : camera.pitch = clamp(camera.pitch - .08, -.82, .82);
    else if (event.key === "ArrowDown") panStep ? camera.panY += panStep : camera.pitch = clamp(camera.pitch + .08, -.82, .82);
    else return;
    updateCamera();
    event.preventDefault();
  };

  canvas.addEventListener("pointerdown", pointerDown);
  canvas.addEventListener("pointermove", pointerMove);
  canvas.addEventListener("pointerup", pointerUp);
  canvas.addEventListener("pointercancel", pointerCancel);
  canvas.addEventListener("lostpointercapture", pointerCancel);
  canvas.addEventListener("pointerleave", pointerLeave);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("dblclick", resetCamera);
  canvas.addEventListener("keydown", keyDown);
  const sceneScale = () => Math.min(width * .445, height * .59);
  const project = (node: VolumePosition, automaticYaw: number) => {
    const yaw = automaticYaw + camera.yaw;
    const yawCosine = Math.cos(yaw);
    const yawSine = Math.sin(yaw);
    const x = node.x * growthScale;
    const y = node.y * growthScale;
    const z = node.z * growthScale;
    const yawX = x * yawCosine - z * yawSine;
    const yawZ = x * yawSine + z * yawCosine;
    const pitchCosine = Math.cos(camera.pitch);
    const pitchSine = Math.sin(camera.pitch);
    const rotatedY = y * pitchCosine - yawZ * pitchSine;
    const rotatedZ = y * pitchSine + yawZ * pitchCosine;
    const perspective = 3.4 / (3.4 - rotatedZ);
    return {
      x: width / 2 + camera.panX + yawX * sceneScale() * perspective * camera.zoom,
      y: height / 2 + camera.panY + rotatedY * sceneScale() * perspective * camera.zoom,
      z: rotatedZ,
      perspective,
    };
  };

  let previousTime = 0;
  let lastPaint = -Infinity;
  function trace(points: readonly { x: number; y: number }[]) {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) context.lineTo(point.x, point.y);
    context.closePath();
  }

  function drawPanels() {
    for (const { left, right, top, bottom, color, label, count } of layout.panels) {
      const at = (x: number, y: number, z = 0) => project({ x, y, z }, automaticYaw);
      const corner = .04;
      const outline = [
        [left + corner, top], [right - corner, top], [right, top + corner], [right, bottom - corner],
        [right - corner, bottom], [left + corner, bottom], [left, bottom - corner], [left, top + corner],
      ] as const;
      const front = outline.map(([x, y]) => at(x, y));
      const back = outline.map(([x, y]) => at(x, y, -.11));
      const rgb = color.join(",");
      trace(back);
      context.fillStyle = `rgba(${rgb},.08)`;
      context.fill();
      context.strokeStyle = `rgba(${rgb},.24)`;
      context.lineWidth = 1;
      context.stroke();
      for (const index of [2, 4, 6, 7]) {
        const next = (index + 1) % front.length;
        trace([front[index], front[next], back[next], back[index]]);
        context.fill();
        context.stroke();
      }
      const tint = context.createLinearGradient(front[0].x, front[0].y, front[4].x, front[4].y);
      tint.addColorStop(0, `rgba(${rgb},.18)`);
      tint.addColorStop(1, "rgba(10,22,40,.88)");
      trace(front);
      context.fillStyle = tint;
      context.fill();
      context.strokeStyle = `rgba(${rgb},.43)`;
      context.stroke();

      const header = at(left + .055, top + (bottom - top) * .24);
      const headerEnd = at(right - .055, top + (bottom - top) * .24);
      if (headerEnd.x - header.x < 34) continue;
      const compact = headerEnd.x - header.x < 145;
      context.strokeStyle = `rgba(${rgb},.27)`;
      context.beginPath();
      context.moveTo(header.x, header.y);
      context.lineTo(headerEnd.x, headerEnd.y);
      context.stroke();
      context.font = `600 ${compact ? 8 : 11}px "Segoe UI", sans-serif`;
      context.fillStyle = `rgb(${rgb})`;
      const countText = String(count);
      const available = headerEnd.x - header.x - context.measureText(countText).width - 8;
      context.fillText(label.toUpperCase(), header.x, header.y - 5, available);
      context.textAlign = "right";
      context.fillText(countText, headerEnd.x, headerEnd.y - 5);
      context.textAlign = "left";
    }
  }

  const draw = (time: number) => {
    const hasSignal = !motionPaused && !reduceMotion && (learningPulseActive || animateSignals);
    const interval = !motionPaused && (hasSignal || orbit || drag.active) ? 32 : 250;
    if (!reduceMotion && time - lastPaint < interval) {
      animationFrame = window.requestAnimationFrame(draw); return;
    }
    lastPaint = time;
    context.clearRect(0, 0, width, height);
    if (!hasVisual) { hitsAtLastPaint = []; return; }
    const elapsed = previousTime ? Math.min(32, time - previousTime) : 0;
    previousTime = time;
    if (!motionPaused && !reduceMotion) animationClock += elapsed;
    const animationTime = animationClock;
    const focusId = selectedId ?? hoveredId;
    if (orbit && !reduceMotion && !motionPaused && !focusId && !drag.active) automaticYaw += elapsed * .000007;
    const projected = new Map([...layout.points].map(([id, point]) => [id, { ...project(point, automaticYaw), spacing: point.spacing }]));

    const glow = context.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, width * .28);
    glow.addColorStop(0, "rgba(14,116,144,.12)");
    glow.addColorStop(1, "rgba(2,6,23,0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);

    drawPanels();

    context.globalCompositeOperation = "lighter";
    for (const edge of graph.edges) {
      const from = projected.get(edge.from);
      const to = projected.get(edge.to);
      if (!from || !to) continue;
      const related = !focusId || edge.from === focusId || edge.to === focusId;
      const baseAlpha = edge.kind === "coLearning" ? .36 : edge.kind === "retrieval" ? .48 : edge.kind === "association" ? .26 + edge.signal * .32 : .18 + edge.signal * .5;
      const alpha = baseAlpha * (related ? 1 : .13);
      context.lineWidth = (edge.kind === "retrieval" ? 1.2 : edge.kind === "association" ? 1 : .7 + edge.signal) * (related ? 1 : .72);
      context.strokeStyle = edge.kind === "coLearning" ? `rgba(100,225,191,${alpha})` : edge.kind === "retrieval" ? `rgba(224,242,254,${alpha})` : edge.kind === "association" ? `rgba(196,181,253,${alpha})` : `rgba(45,212,191,${alpha})`;
      const bend = (neuralSeed(edge.id, 18) - .5) * .18;
      const dx = to.x - from.x, dy = to.y - from.y;
      const controlX = (from.x + to.x) / 2 - dy * bend;
      const controlY = (from.y + to.y) / 2 + dx * bend;
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.quadraticCurveTo(controlX, controlY, to.x, to.y);
      context.stroke();
      const recordedRouteIsCurrent = edge.kind !== "audit" || animatedRouteIds.has(edge.id.slice("audit:".length));
      if (animateSignals && !motionPaused && !reduceMotion && recordedRouteIsCurrent && edge.kind !== "association" && edge.kind !== "coLearning" && edge.signal > 0 && related) {
        const phase = (animationTime * (.0002 + edge.signal * .0002) + edge.evidenceCount * .07) % 1;
        context.fillStyle = edge.kind === "retrieval" ? "rgba(224,242,254,.9)" : "rgba(45,212,191,.82)";
        context.shadowColor = context.fillStyle;
        context.shadowBlur = 14;
        for (let packet = 0; packet < 2; packet++) {
          const position = (phase + packet / 2) % 1;
          context.beginPath();
          context.arc((1-position)**2*from.x+2*(1-position)*position*controlX+position**2*to.x, (1-position)**2*from.y+2*(1-position)*position*controlY+position**2*to.y, 3, 0, Math.PI * 2);
          context.fill();
        }
        context.shadowBlur = 0;
      }
    }

    context.globalCompositeOperation = "source-over";
    const ordered = graph.nodes
      .map((node) => ({ node, point: projected.get(node.id)! }))
      .sort((left, right) => left.point.z - right.point.z);
    const hits: ProjectedNode[] = [];
    for (const { node, point } of ordered) {
      const appearance = node.memory ? resolveCognitiveMemoryAppearance(node.memory) : null;
      const [red, green, blue] = appearance?.color ?? cognitiveVolumeNodeColor(node);
      const related = !focusId || node.id === focusId || neighbors.get(focusId)?.has(node.id) === true;
      const activityPulse = node.signal > 0 && node.processRegion !== "runtime" && related && animateSignals && !motionPaused && !reduceMotion ? .85 + Math.sin(animationTime * .004 + node.x * 5) * .15 : 1;
      const baseRadius = node.kind === "process" ? 4.6 + node.signal * 3.2 : cognitiveMemoryRadius(node.memory?.importance ?? null);
      const arrival = node.memory ? arrivals.get(node.memory.id) : undefined;
      const arrivalAge = arrival ? Date.now() - arrival.at : Infinity;
      const showArrival = arrivalAge < 6_000 && !reduceMotion && !motionPaused;
      const growth = arrival?.kind === "added" && showArrival ? .45 + .55 * clamp(arrivalAge / 1_400, 0, 1) : 1;
      const maxRadius = Math.max(1.8, Math.min(25, point.spacing * sceneScale() * camera.zoom * .34));
      const radius = clamp(baseRadius * point.perspective * Math.sqrt(camera.zoom) * growth, 1.8, maxRadius);
      const selected = node.id === selectedId;
      const hovered = node.id === hoveredId;
      const stateAlpha = selected || hovered ? 1 : appearance?.opacity ?? .95;
      const alpha = stateAlpha * (related ? 1 : .24);
      context.shadowColor = `rgba(${red},${green},${blue},.82)`;
      context.shadowBlur = showArrival ? 24 : selected || hovered ? 18 : node.signal > 0 ? 14 * activityPulse : 4;
      context.beginPath();
      if (node.kind === "process") {
        context.moveTo(point.x, point.y - radius);
        context.lineTo(point.x + radius, point.y);
        context.lineTo(point.x, point.y + radius);
        context.lineTo(point.x - radius, point.y);
        context.closePath();
      } else {
        context.arc(point.x, point.y, radius, 0, Math.PI * 2);
      }
      context.fillStyle = `rgba(${red},${green},${blue},${alpha * .37})`;
      context.fill();
      context.shadowBlur = 0;
      context.strokeStyle = `rgba(${red},${green},${blue},${alpha})`;
      context.lineWidth = selected || hovered ? 1.35 : .9;
      context.stroke();
      context.fillStyle = `rgba(${red},${green},${blue},${alpha})`;
      context.beginPath();
      context.arc(point.x, point.y, Math.max(.8, radius * .38), 0, Math.PI * 2);
      context.fill();

      const stateMarker = appearance?.states[0];
      if (stateMarker) {
        context.save();
        context.strokeStyle = `rgba(${stateMarker.color.join(",")},${related ? .88 : .24})`;
        context.lineWidth = 1.2;
        context.setLineDash([...stateMarker.dash]);
        context.beginPath();
        context.arc(point.x, point.y, radius + 3.5, 0, Math.PI * 2);
        context.stroke();
        context.restore();
      }
      if (node.memory?.retrieved || selected || hovered) {
        context.strokeStyle = "rgba(224,242,254,.88)";
        context.lineWidth = selected ? 1.4 : hovered ? 1.1 : .8;
        context.beginPath();
        context.arc(point.x, point.y, radius + (selected ? 7.5 : 6), 0, Math.PI * 2);
        context.stroke();
      }

      if (selected || hovered) {
        const title = node.label.slice(0, 34).toUpperCase();
        context.font = "700 10px Consolas, monospace";
        const labelWidth = Math.min(220, Math.max(32, width - 20), context.measureText(title).width + 16);
        const placeLeft = point.x + radius + 16 + labelWidth > width - 10;
        const labelX = clamp(placeLeft ? point.x - radius - 16 - labelWidth : point.x + radius + 16, 6, Math.max(6, width - labelWidth - 6));
        const labelY = clamp(point.y - (selected ? 18 : 9), 6, Math.max(6, height - 40));
        context.strokeStyle = `rgba(${red},${green},${blue},.52)`;
        context.lineWidth = .8;
        context.beginPath();
        context.moveTo(point.x + (placeLeft ? -radius - 3 : radius + 3), point.y);
        context.lineTo(placeLeft ? labelX + labelWidth : labelX, point.y);
        context.stroke();
        context.fillStyle = "rgba(3,10,19,.9)";
        context.fillRect(labelX, labelY, labelWidth, selected ? 34 : 19);
        context.strokeStyle = `rgba(${red},${green},${blue},.36)`;
        context.strokeRect(labelX + .5, labelY + .5, labelWidth - 1, (selected ? 34 : 19) - 1);
        context.fillStyle = "rgba(224,242,254,.94)";
        context.fillText(title, labelX + 8, labelY + 12, labelWidth - 16);
        if (selected) {
          context.font = "500 8px Consolas, monospace";
          context.fillStyle = "rgba(100,116,139,.94)";
          context.fillText(node.detail.slice(0, 46), labelX + 8, labelY + 26, labelWidth - 16);
        }
      }
      hits.push({ node, ...point, radius });
    }
    hitsAtLastPaint = hits;
    if (!reduceMotion && (hasSignal || (orbit && !motionPaused) || drag.active)) animationFrame = window.requestAnimationFrame(draw);
  };
  redraw = () => {
    window.cancelAnimationFrame(animationFrame);
    lastPaint = -Infinity;
    draw(performance.now());
  };
  resize();

  return {
    dispose() {
      window.cancelAnimationFrame(animationFrame);
      observer.disconnect();
      redraw = () => undefined;
      hitsAtLastPaint = [];
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointercancel", pointerCancel);
      canvas.removeEventListener("lostpointercapture", pointerCancel);
      canvas.removeEventListener("pointerleave", pointerLeave);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("dblclick", resetCamera);
      canvas.removeEventListener("keydown", keyDown);
    },
    setGraph(next: CognitiveVolumeGraph) {
      graph = next;
      layout = layoutVolume(graph.nodes);
      growthScale = volumeLearningScale(graph.persistentNodeCount);
      hasVisual = graph.nodes.length > 0;
      neighbors = collectNeighbors(graph);
      if (hoveredId && !neighbors.has(hoveredId)) {
        hoveredId = null;
        canvas.classList.remove("has-node-hover");
      }
      redraw();
    },
    setSignals(active: boolean, routes: Set<string>) {
      if (animateSignals === active && routes.size === animatedRouteIds.size && [...routes].every(route => animatedRouteIds.has(route))) return;
      animateSignals = active;
      animatedRouteIds = routes;
      redraw();
    },
    setView(next: { paused: boolean; reduced: boolean; orbit: boolean; mode: InteractionMode; selected: string | null }) {
      motionPaused = next.paused;
      reduceMotion = next.reduced;
      orbit = next.orbit;
      mode = next.mode;
      selectedId = next.selected;
      hasVisual = graph.nodes.length > 0;
      redraw();
    },
    updateArrivals(changes: LearningArrival[]) {
      for (const { id, kind, observedAt } of changes) arrivals.set(id, { at: observedAt, kind });
      for (const [id, arrival] of arrivals) if (Date.now() - arrival.at > 6_000) arrivals.delete(id);
      const next = arrivals.size > 0;
      if (next || learningPulseActive) {
        learningPulseActive = next;
        redraw();
      }
    },
    focus() { canvas.focus({ preventScroll: true }); },
    zoomIn() { changeZoom(1.18); },
    zoomOut() { changeZoom(1 / 1.18); },
    resetCamera,
  };
}

function collectNeighbors(graph: CognitiveVolumeGraph) {
  const neighbors = new Map(graph.nodes.map(node => [node.id, new Set<string>()]));
  for (const edge of graph.edges) {
    neighbors.get(edge.from)?.add(edge.to);
    neighbors.get(edge.to)?.add(edge.from);
  }
  return neighbors;
}
