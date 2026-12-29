import {
  cognitiveVolumeNodeColor, resolveCognitiveMemoryAppearance,
  type CognitiveVolumeGraph, type CognitiveVolumeNode,
} from "./cognitive-volume";
import { neuralSeed } from "./neural-geometry";
import { ambientFiberFrame, ambientVolumeFrame } from "./volume-ambient";
import { buildVolumeFiberLayout, lobeCenters, lobeMesh, memoryFiberTipRadius, memoryImpactGlow } from "./bilobed-volume";
import { volumeLearningScale } from "./volume-learning";
import { volumeLinkEmphasis, volumeLinkIsLive } from "./volume-link-presentation";

type Camera = { yaw: number; pitch: number; zoom: number; panX: number; panY: number };
type InteractionMode = "rotate" | "pan";
type ProjectedNode = { node: CognitiveVolumeNode; x: number; y: number; z: number; perspective: number; radius: number };
export type LearningArrival = { id: string; kind: "added" | "changed"; observedAt: number };

const initialCamera: Camera = { yaw: 0, pitch: .10, zoom: 1, panX: 0, panY: 0 };
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

/** Canvas drawing and native input handlers. The Dioxus view owns the DOM and its controls. */
export function mountVolumeScene(canvas: HTMLCanvasElement, initialGraph: CognitiveVolumeGraph, onPick: (id: string | null) => void, onZoom: (percent: number) => void) {
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  let camera = { ...initialCamera };
  let mode: InteractionMode = "rotate";
  let selectedId: string | null = null;
  let hoveredId: string | null = null;
  let automaticYaw = -.10;
  let orbit = false;
  let animationClock = 0;
  let redraw = () => {};
  let hitsAtLastPaint: ProjectedNode[] = [];
  let motionPaused = false;
  let reduceMotion = false;
  let learningPulseActive = false;
  let animateSignals = false;
  let studyStage: "consulting" | "checking" | null = null;
  let animatedRouteIds = new Set<string>();
  let graph = initialGraph;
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
    automaticYaw = -.10;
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
    return [...hitsAtLastPaint]
      .sort((left, right) => right.z - left.z)
      .find((projected) => Math.hypot(projected.x - x, projected.y - y) <= Math.max(projected.node.kind === "memory" ? 11 : 9, projected.radius + 5))?.node ?? null;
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
  const makeProjector = (atYaw: number, motion: ReturnType<typeof ambientVolumeFrame>) => {
    const yaw = atYaw + camera.yaw;
    const yawCosine = Math.cos(yaw), yawSine = Math.sin(yaw);
    const pitchCosine = Math.cos(camera.pitch), pitchSine = Math.sin(camera.pitch);
    const sx = growthScale * motion.xScale, sy = growthScale * motion.yScale, sz = growthScale * motion.zScale;
    const lift = motion.lift * growthScale;
    const scale = Math.min(width * .285, height * .57) * camera.zoom;
    const centerX = width / 2 + camera.panX, centerY = height / 2 + camera.panY;
    return (node: {x:number;y:number;z:number}) => {
      const x = node.x * sx, y = node.y * sy + lift, z = node.z * sz;
      const yawX = x * yawCosine - z * yawSine, yawZ = x * yawSine + z * yawCosine;
      const rotatedY = y * pitchCosine - yawZ * pitchSine, rotatedZ = y * pitchSine + yawZ * pitchCosine;
      const perspective = 3.4 / (3.4 - rotatedZ);
      return { x: centerX + yawX * scale * perspective, y: centerY + rotatedY * scale * perspective, z: rotatedZ, perspective };
    };
  };

  let previousTime = 0;
  let lastPaint = -Infinity;
  let layout = buildVolumeFiberLayout(graph.nodes);
  let nodesById = new Map(graph.nodes.map(node=>[node.id,node]));
  function syncFiberCount() {
    canvas.dataset.memoryFibers = String(layout.fibers.size);
    canvas.dataset.recalledFibers = String(graph.nodes.filter(node => node.memory?.retrieved).length);
    canvas.setAttribute("aria-description", layout.fibers.size === 1 ? "1 fibra de recuerdo retenido" : layout.fibers.size + " fibras de recuerdos retenidos");
    const count = canvas.parentElement?.querySelector<HTMLElement>("[data-memory-fiber-count]");
    if (count) count.textContent = layout.fibers.size === 1 ? "1 FIBRA" : layout.fibers.size + " FIBRAS";
  }

  const draw = (time: number) => {
    const hasSignal = !motionPaused && !reduceMotion && (learningPulseActive || animateSignals || studyStage !== null);
    const ambientMotion = !motionPaused && !reduceMotion && !document.hidden;
    const interval = ambientMotion || drag.active ? (hasSignal || orbit || drag.active ? 32 : 42) : 250;
    if (!reduceMotion && time - lastPaint < interval) {
      animationFrame = window.requestAnimationFrame(draw); return;
    }
    lastPaint = time;
    context.clearRect(0, 0, width, height);
    if (!hasVisual) { hitsAtLastPaint = []; return; }
    const elapsed = previousTime ? Math.min(48, time - previousTime) : 0;
    for (const [id, arrival] of arrivals) if (Date.now() - arrival.at >= 6_000) arrivals.delete(id);
    learningPulseActive = arrivals.size > 0;
    previousTime = time;
    if (ambientMotion) animationClock += elapsed;
    const animationTime = animationClock;
    const requestedFocus = selectedId ?? hoveredId; const focusId = requestedFocus && layout.positions.has(requestedFocus) ? requestedFocus : null;
    if (orbit && !reduceMotion && !motionPaused && !focusId && !drag.active) automaticYaw += elapsed * .000007;
    // One transform for shells, fibers, tips and hit targets. Study evidence
    // controls its own highlight; breathing does not stand for model activity.
    const breathing = ambientVolumeFrame(animationTime);
    const project = makeProjector(automaticYaw, breathing);
    const projected = new Map([...layout.positions].map(([id,point]) => [id,project(point)]));
    // The two closed shells frame the memory fibers, but are not graph edges.
    context.save();
    context.globalCompositeOperation = "lighter";
    context.lineCap = "round";
    const center = project({x:-.10,y:0,z:.04});
    const visualSize = Math.min(width * .285, height * .57) * growthScale * camera.zoom;
    const rgba = (color: readonly number[], alpha: number) => `rgba(${color.join(",")},${clamp(alpha,0,1)})`;
    const glowAt = (x: number, y: number, radius: number, color: readonly number[], intensity: number) => {
      const light = context.createRadialGradient(x, y, 0, x, y, Math.max(1, radius));
      light.addColorStop(0, rgba(color, intensity));
      light.addColorStop(.34, rgba(color, intensity*.43));
      light.addColorStop(1, rgba(color, 0));
      context.fillStyle = light;
      context.fillRect(x-radius,y-radius,radius*2,radius*2);
    };
    const ambientAlpha = focusId ? .34 : 1;
    glowAt(center.x,center.y,visualSize*.92,[105,224,244],.13*ambientAlpha*breathing.glow);
    glowAt(center.x,center.y,visualSize*.48,[177,231,246],.22*ambientAlpha*breathing.glow);
    // A bounded central highlight indicates actual local work, not a graph link.
    if (studyStage) {
      const intensity = ambientMotion ? .25 + .07 * Math.sin(animationTime * .005) : .25;
      glowAt(center.x, center.y, Math.min(30, visualSize * .21), studyStage === "consulting" ? [133,213,255] : [143,233,209], intensity);
    }
    // Exactly one data fiber per eligible memory. Its endpoint is also the
    // projected node and hit target; no independent decorative tips remain.
    for (const [id,fiber] of layout.fibers) {
      const node = nodesById.get(id);
      const end = projected.get(id);
      if (!node?.memory || !end) continue;
      const appearance = resolveCognitiveMemoryAppearance(node.memory);
      const nearFocus = !focusId || id === focusId || neighbors.get(focusId)?.has(id);
      const motion = ambientFiberFrame(animationTime,fiber.phase);
      const from=project(fiber.start);
      const mid=project({x:fiber.guide.x+motion.guideX,y:fiber.guide.y+motion.guideY,z:fiber.guide.z+motion.guideZ});
      const impact = memoryImpactGlow(node.memory.importance);
      const depth=clamp(.80+end.z*.33,.52,1.16)*appearance.opacity*(nearFocus ? 1 : .20);

      const recalled = node.memory.retrieved;
      const gradient=context.createLinearGradient(from.x,from.y,end.x,end.y);
      gradient.addColorStop(0,rgba([218,248,255],(.22+impact*.09)*depth));
      gradient.addColorStop(.56,rgba([177,231,246],(.28+impact*.19)*depth*motion.sheen));
      gradient.addColorStop(1,rgba(appearance.color,(.60+impact*.23)*depth*(.55+.45*motion.sheen)));
      if (recalled) {
        const emphasis = Math.max(depth, .40);
        gradient.addColorStop(.28,rgba([152,223,255],.54*emphasis));
        gradient.addColorStop(.82,rgba([198,244,255],.95*emphasis));
        context.shadowColor="rgba(113,216,255,.75)";
        context.shadowBlur=6;
      }
      context.strokeStyle=gradient;context.lineWidth=recalled ? 1.55 : .82+impact*.47;
      context.beginPath();context.moveTo(from.x,from.y);context.quadraticCurveTo(mid.x,mid.y,end.x,end.y);context.stroke();
      if (recalled) context.shadowBlur=0;
    }
    // Full shells: draw front and back at different contrast, never discard a hemisphere.
    context.globalCompositeOperation="source-over";
    const meshLayers = Array.from({length:6},()=>new Path2D());
    for (const {side,segments} of lobeMesh) {
      const middle=project(lobeCenters[side]);
      for(const [a,b] of segments) {
        const p=project(a),q=project(b);
        const near=(p.z+q.z)/2-middle.z;
        const layer = (side===1 ? 3 : 0)+(near<-.04 ? 0 : near<.20 ? 1 : 2);
        meshLayers[layer].moveTo(p.x,p.y); meshLayers[layer].lineTo(q.x,q.y);
      }
    }
    meshLayers.forEach((path,index)=>{
      context.lineWidth=index>=3 ? .75 : .60;
      context.strokeStyle=rgba([125,200,223],[.023,.046,.080,.040,.075,.12][index]*ambientAlpha*(.75+.25*breathing.glow));
      context.stroke(path);
    });
    context.restore();

    // The idle view belongs to the memory fibers. Evidence remains inspectable,
    // but only a live link, or one incident to the focused node, is drawn.
    context.save();
    context.lineCap = "round";
    for (const edge of graph.edges) {
      const from = projected.get(edge.from);
      const to = projected.get(edge.to);
      if (!from || !to) continue;
      const emphasis = volumeLinkEmphasis(edge, focusId, animateSignals, animatedRouteIds);
      if (emphasis === "hidden") continue;
      const focused = emphasis === "focused";
      const duration = 3_200;
      const bend = (neuralSeed(edge.id, 18) - .5) * .34;
      const dx = to.x - from.x, dy = to.y - from.y;
      if (Math.hypot(dx, dy) < 1) continue;
      const controlX = (from.x + to.x) / 2 - dy * bend;
      const controlY = (from.y + to.y) / 2 + dx * bend;
      const contextual = edge.kind === "context";
      const alias = edge.kind === "alias";
      const color = alias ? [255,103,185] : contextual ? [255,190,75] : edge.kind === "association" ? [196,181,253] : edge.kind === "retrieval" ? [182,225,249] : [111,213,200];
      context.setLineDash(contextual ? [5,4] : []);
      context.strokeStyle = rgba(color, alias ? 1 : contextual ? .92 : focused ? .52 : .23);
      context.lineWidth = alias ? 3 : contextual ? 2 : focused ? .95 : .7;
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.quadraticCurveTo(controlX, controlY, to.x, to.y);
      context.stroke();
      if (ambientMotion && volumeLinkIsLive(edge, animateSignals, animatedRouteIds)) {
        // A short light trace travels along the curve instead of two large dots.
        const phase = (animationTime / duration + neuralSeed(edge.id, 27)) % 1;
        const tail = Math.max(0, phase - .12);
        const pointAt = (t: number) => {
          const u = 1 - t;
          return { x: u*u*from.x+2*u*t*controlX+t*t*to.x, y: u*u*from.y+2*u*t*controlY+t*t*to.y };
        };
        const a = pointAt(tail), b = pointAt(phase);
        const fade = Math.min(1, phase / .09, (1 - phase) / .13);
        if (fade > 0 && Math.hypot(b.x-a.x,b.y-a.y) > .2) {
          const light = context.createLinearGradient(a.x,a.y,b.x,b.y);
          light.addColorStop(0, rgba(color, 0));
          light.addColorStop(1, rgba(color, fade * (focused ? .87 : .61)));
          context.lineWidth = focused ? 1.35 : 1;
          context.strokeStyle = light;
          context.beginPath();
          context.moveTo(a.x,a.y);
          for (let i = 1; i <= 5; i++) {
            const p = pointAt(tail + (phase - tail) * i / 5);
            context.lineTo(p.x,p.y);
          }
          context.stroke();
        }
      }
    }
    context.restore();

    context.globalCompositeOperation = "source-over";
    const ordered = graph.nodes.filter(node=>projected.has(node.id))
      .map((node) => ({ node, point: projected.get(node.id)! }))
      .sort((left, right) => left.point.z - right.point.z);
    const hits: ProjectedNode[] = [];
    for (const { node, point } of ordered) {
      const appearance = node.memory ? resolveCognitiveMemoryAppearance(node.memory) : null;
      const [red, green, blue] = appearance?.color ?? cognitiveVolumeNodeColor(node);
      const related = !focusId || node.id === focusId || neighbors.get(focusId)?.has(node.id) === true;

      const arrival = node.memory ? arrivals.get(node.memory.id) : undefined;
      const arrivalAge = arrival ? Date.now() - arrival.at : Infinity;
      const showArrival = arrivalAge < 6_000 && !reduceMotion && !motionPaused;
      const growth = arrival?.kind === "added" && showArrival ? .45 + .55 * clamp(arrivalAge / 1_400, 0, 1) : 1;
      const radius = node.kind === "memory"
        ? memoryFiberTipRadius(node.memory?.importance ?? null,point.perspective,camera.zoom)*growth
        : clamp(2.35 * Math.sqrt(point.perspective) * Math.pow(camera.zoom,.2),1.7,3.2);
      const selected = node.id === selectedId;
      const hovered = node.id === hoveredId;
      const stateAlpha = selected || hovered ? 1 : appearance?.opacity ?? .95;
      const alpha = stateAlpha * (related ? 1 : .24);
      const impact = node.memory && !appearance?.states.some(state => ["archived","suppressed","conflict","withdrawn","scheduled"].includes(state.id))
        ? memoryImpactGlow(node.memory.importance) : 0;
      context.shadowColor = `rgba(${red},${green},${blue},.82)`;
      context.shadowBlur = node.kind === "memory" ? (showArrival ? 8 : selected || hovered ? 6 : 1.5)
        : 0;
      if (impact > 0) {
        const haloRadius = radius * (2.7 + impact * .5);
        const halo = context.createRadialGradient(point.x,point.y,0,point.x,point.y,haloRadius);
        halo.addColorStop(0,`rgba(${red},${green},${blue},${alpha * (.46 + impact*.34)})`);
        halo.addColorStop(.42,`rgba(${red},${green},${blue},${alpha * .24})`);
        halo.addColorStop(1,`rgba(${red},${green},${blue},0)`);
        context.save();
        context.shadowBlur=0;context.globalCompositeOperation="lighter";context.fillStyle=halo;
        context.fillRect(point.x-haloRadius,point.y-haloRadius,haloRadius*2,haloRadius*2);
        context.restore();
      }
      if (node.kind === "process") {
        // An understated ring distinguishes an internal process from a fiber tip.
        const processAlpha = selected || hovered ? .92 : !related ? .11 : .48;
        context.lineWidth = selected || hovered ? 1.1 : .8;
        context.strokeStyle = rgba([red,green,blue],processAlpha);
        context.beginPath();
        context.arc(point.x,point.y,radius,0,Math.PI*2);
        context.stroke();
      } else {
        const core = context.createRadialGradient(point.x - radius * .32, point.y - radius * .38, .15, point.x, point.y, Math.max(radius * 1.04, 1));
        core.addColorStop(0, rgba([227,255,249],alpha + .15));
        core.addColorStop(.4, rgba([red,green,blue],alpha + impact*.15));
        core.addColorStop(1, rgba([Math.round(red * .22),Math.round(green * .22),Math.round(blue * .22)],alpha));
        context.fillStyle = core;
        context.beginPath();
        context.arc(point.x,point.y,radius,0,Math.PI*2);
        context.fill();
      }
      context.shadowBlur = 0;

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
        const labelWidth = Math.min(220, context.measureText(title).width + 16);
        const placeLeft = point.x + radius + 16 + labelWidth > width - 10;
        const labelX = placeLeft ? point.x - radius - 16 - labelWidth : point.x + radius + 16;
        const labelY = point.y - (selected ? 18 : 9);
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
    if (!reduceMotion && (ambientMotion || drag.active)) animationFrame = window.requestAnimationFrame(draw);
  };
  redraw = () => {
    window.cancelAnimationFrame(animationFrame);
    lastPaint = -Infinity;
    draw(performance.now());
  };
  syncFiberCount();
  resize();
  document.addEventListener("visibilitychange", redrawForVisibility);
  function redrawForVisibility() { redraw(); }

  return {
    dispose() {
      window.cancelAnimationFrame(animationFrame);
      observer.disconnect();
      document.removeEventListener("visibilitychange", redrawForVisibility);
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
      layout = buildVolumeFiberLayout(graph.nodes);
      nodesById = new Map(graph.nodes.map(node=>[node.id,node]));
      syncFiberCount();
      growthScale = volumeLearningScale(graph.persistentNodeCount);
      hasVisual = graph.nodes.length > 0;
      neighbors = collectNeighbors(graph);
      if (hoveredId && !neighbors.has(hoveredId)) {
        hoveredId = null;
        canvas.classList.remove("has-node-hover");
      }
      redraw();
    },
    setStudyStage(stage: "consulting" | "checking" | null) {
      if (stage === studyStage) return;
      studyStage = stage;
      if (stage) canvas.dataset.studyStage = stage;
      else delete canvas.dataset.studyStage;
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
