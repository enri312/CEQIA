import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { startSerializedPolling } from "../shared/polling";
import { parseKnowledgeGraphVolumeProjection, type KnowledgeGraphVolumeState } from "../memory/knowledge-graph-volume";
import type { SelfStudySnapshot } from "../memory/self-study";
import type { BrainSnapshot } from "./brain";
import { parseCoreActivitySnapshot, type CoreActivitySnapshot } from "./core-activity";
import { parseIdleSpikes, type IdleSpikes, buildCognitiveVolumeGraph, currentVolumeAssociations, type ConfirmedMemoryAssociation } from "./cognitive-volume";
import type { LearningArrival, mountVolumeScene } from "./volume-canvas";
import { buildVolumeLearningSnapshot, createVolumeLearningCheckpoint } from "./volume-learning";
import { projectLearningActivity, projectVolumeInspector, volumeActivityFrame, type VolumeLearningActivityState } from "./volume-projection";
import { canDrawVolumeFiber } from "./bilobed-volume";
import { buildVolumeSignalSnapshot } from "./volume-signals";
import { entitySummary, contextualPlan, pairKey, type Preferences } from "../memory/proposals";
import { confirmedVolumeRecall, projectVolumeLiveActivity } from "./volume-live-activity";

export type VolumeInputs = {
  snapshot: BrainSnapshot;
  desktopApp: boolean;
  learningReady: boolean;
  selfStudy?: SelfStudySnapshot | null;
  learningActivity?: VolumeLearningActivityState;
  onRefreshLearning: () => void;
};

export function createVolumeTransport(canvasId: string, readInput: () => VolumeInputs) {
  let reply: ((value: unknown) => void) | undefined;
  let disposed = false;
  let spikes: IdleSpikes | null = null;
  let stopSpikes: (() => void) | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let stopActivity: (() => void) | undefined;
  let lastSignalState: string | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let sourceKey: string | undefined;
  let sourceRevision = 0;
  let associationStatus: KnowledgeGraphVolumeState = "unavailable";
  let associations: readonly ConfirmedMemoryAssociation[] = [];
  let invalidatedCount = 0;
  let entityInfo = "";
  let contextEdges: typeof graph.edges = [];
  let activity: CoreActivitySnapshot | null = null;
  let activityStatus: "loading" | "ready" | "unavailable" = "unavailable";
  let graph = buildCognitiveVolumeGraph([], null);
  let nodes = new Map(graph.nodes.map(node => [node.id, node]));
  let sourceNodes: BrainSnapshot["memoryNodes"] | undefined;
  let identity = "";
  let validAssociations: ConfirmedMemoryAssociation[] = [];
  let canvas: ReturnType<typeof mountVolumeScene>;
  let attaching = false;
  let arrivalBuffer: LearningArrival[] = [];
  let view: Parameters<NonNullable<typeof canvas>["setView"]>[0] = { paused: false, reduced: false, orbit: false, mode: "rotate", selected: null };
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  const formatClock = new Intl.DateTimeFormat("es-PY", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  function sourceIdentity() {
    const memoryNodes = readInput().snapshot.memoryNodes;
    if (memoryNodes !== sourceNodes) {
      sourceNodes = memoryNodes;
      identity = JSON.stringify(memoryNodes.map(node => [node.id, node.version, node.label, node.content ?? null,node.status,node.layer,node.origin,node.accessibility,node.archived,node.suppressed,node.deletionScheduled])
        .sort((left, right) => String(left[0]).localeCompare(String(right[0]))));
    }
    return identity;
  }

  function syncStudyHighlight() {
    const { learningActivity } = readInput();
    const phase = learningActivity?.selfStudyPhase;
    canvas?.setStudyStage(learningActivity?.native && learningActivity.selfStudySource.status === "ready"
      && (phase === "consulting" || phase === "checking") ? phase : null);
  }

  function publishSignals() {
    const nowMs = Date.now();
    const signals = buildVolumeSignalSnapshot(activity, activityStatus === "ready", nowMs);
    lastSignalState = signals.state;
    if (view.reduced !== preference.matches) {
      view = { ...view, reduced: preference.matches };
      canvas?.setView(view);
    }
    canvas?.setSignals(signals.animatable, new Set(signals.routes.filter(route => route.animatable).map(route => route.id)));
    canvas?.updateArrivals([]);
    reply?.({ type: "signals", nowMs, signals, reduced: preference.matches });
  }

  function projectSelected() {
    const selected = view.selected ? nodes.get(view.selected) : undefined;
    return selected ? projectVolumeInspector(selected, new Map(readInput().snapshot.memoryNodes.map(memory => [memory.id, memory])), validAssociations) : null;
  }

  function publishGraph() {
    const { snapshot, desktopApp, selfStudy, learningReady, learningActivity } = readInput();
    validAssociations = currentVolumeAssociations(snapshot.memoryNodes, associations);
    const locallyInvalidated = associations.length - validAssociations.length;
    const graphStatus = locallyInvalidated ? "sourceChanged" : associationStatus;
    const confirmed = desktopApp ? confirmedVolumeRecall(snapshot.retrievedMemory) : new Set<string>();
    const recallFibers = new Set(snapshot.memoryNodes.filter(memory => confirmed.has(memory.id) && canDrawVolumeFiber(memory)).map(memory => memory.id));
    const volumeMemories = snapshot.memoryNodes.map(memory =>
      memory.retrieved === recallFibers.has(memory.id) ? memory : { ...memory, retrieved: recallFibers.has(memory.id) });
    graph = buildCognitiveVolumeGraph(volumeMemories, activity, validAssociations, activityStatus === "ready", desktopApp ? spikes : null);
    if (recallFibers.size && /^(alias|relation|event)-(choice|resolved):/.test(snapshot.retrievedMemory.responseId ?? "")) {
      for (const edge of graph.edges) {
        if(edge.kind==="retrieval" && edge.from.startsWith("memory:")) {
          edge.kind="alias";
          edge.signal=0;
        }
      }
    }
    nodes = new Map(graph.nodes.map(node => [node.id, node]));
    for(const edge of contextEdges) {
      if(nodes.has(edge.from) && nodes.has(edge.to)) graph.edges.push(edge);
    }
    if (view.selected && !nodes.has(view.selected)) {
      view = { ...view, selected: null };
      canvas?.setView(view);
    }
    canvas?.setGraph(graph);
    syncStudyHighlight();
    const dominant = snapshot.affectChannels.filter(channel => channel.availability === "ready" && channel.value > .001)
      .reduce<(typeof snapshot.affectChannels)[number] | undefined>((highest, channel) => !highest || channel.value > highest.value ? channel : highest, undefined);
    const study = selfStudy?.records;
    const liveActivity = projectVolumeLiveActivity(desktopApp, learningActivity?.selfStudySource.status ?? "loading", selfStudy ?? null, recallFibers, snapshot.retrievedMemory);
    if (desktopApp && entityInfo) liveActivity.memory = [liveActivity.memory,entityInfo].filter(Boolean).join(" · ");
    const checkpoint = learningReady ? createVolumeLearningCheckpoint(snapshot.memoryNodes) : null;
    const nowMs = Date.now();
    reply?.({
      type: "projection", projection: {
        frame: volumeActivityFrame(activity, activityStatus, nowMs), nodes: graph.nodes.map(({ id, label }) => ({ id, label })),
        totals: {
          records: graph.persistentNodeCount, retrieved: recallFibers.size, processes: graph.processNodeCount,
          associations: graph.persistentAssociationCount, edges: graph.edges.length,
          sharedOrigin: graph.edges.some(edge => edge.kind === "coLearning"),
        },
        graphStatus, invalidatedCount: Math.max(invalidatedCount, locallyInvalidated),
        byOrigin: buildVolumeLearningSnapshot(snapshot.memoryNodes).byOrigin,
        study: study ? {
          available: study.filter(record => record.active && record.lastPassed && record.passes > 0).length,
          attempts: study.reduce((sum, record) => sum + record.attempts, 0),
        } : null,
        learningActivity: learningActivity ? projectLearningActivity(learningActivity) : null,
        liveActivity,
        selected: projectSelected(), learningReady,
        checkpoint: checkpoint ? Object.entries(checkpoint).map(([id, token]) => ({ id, token, label: nodes.get(`memory:${id}`)?.label ?? id })) : null,
        dominant: dominant ? { color: dominant.color, label: `${dominant.label.toUpperCase()} · ESTIMACIÓN ${(dominant.value * 100).toFixed(0)}%` } : null,
        timestamp: { nowMs, clockLabel: formatClock.format(nowMs), isoTime: new Date(nowMs).toISOString() },
      },
    });
    publishSignals();
  }

  function refreshSources(force = false) {
    if (disposed || !reply) return;
    const { desktopApp } = readInput();
    const key = sourceIdentity();
    if (desktopApp && (force || key !== sourceKey)) {
      sourceKey = key;
      const revision = ++sourceRevision;
      associations = [];
      invalidatedCount = 0;
      associationStatus = "loading";
      entityInfo = "";
      contextEdges=[];
      const preferences=invoke<Preferences>("association_preferences").catch(()=>null);
      void Promise.all([invoke<unknown>("knowledge_graph_snapshot"), invoke<unknown>("knowledge_graph_associations")])
        .then(([snapshot, status]) => {
          if (disposed || revision !== sourceRevision || key !== sourceIdentity()) return;
          const data = parseKnowledgeGraphVolumeProjection(snapshot, status);
          associations = data.associations;
          invalidatedCount = data.invalidatedAssociationCount;
          associationStatus = data.state;
          publishGraph();
          void preferences.then(async prefs=>{
            if(disposed || revision!==sourceRevision || !prefs || !Array.isArray(prefs.rejected)) return;
            const visible=readInput().snapshot.memoryNodes.filter(n=>n.origin==="record" && n.layer==="episodic"
              && n.status==="confirmed" && !n.archived && !n.suppressed && !n.deletionScheduled && n.accessibility!=="dormant");
            const episodes=visible.map(n=>({id:n.id,kind:"Conversación",memoryType:n.layer,memoryStatus:n.status,intention:n.label}));
            const past=(status as {associations:{evidence:{recordId:string}[]}[]}).associations;
            const keys=new Set(past.map(({evidence:[a,b]})=>pairKey(a.recordId,b.recordId)));
            const plan=await contextualPlan(episodes,keys,prefs);
            if(disposed || revision!==sourceRevision || key!==sourceIdentity()) return;
            contextEdges=plan.links.map(({a,b})=>({
              id:"context:"+pairKey(a.id,b.id),kind:"context",from:"memory:"+a.id,to:"memory:"+b.id,evidenceCount:2,signal:0,
            }));
            entityInfo=entitySummary(visible.map(n=>n.label),prefs.rejected.length,plan.hints)
              + (plan.active.size?" · Motivos activos "+plan.active.size+" · Pares omitidos "+plan.prevented.size:"")
              + (contextEdges.length?" · Líneas ámbar discontinuas · "+contextEdges.length+" coincidencias sin confirmar":"");
            publishGraph();
          }).catch(()=>{ /* Never substitute guesses when context cannot be computed. */ });
        }).catch(() => {
          if (disposed || revision !== sourceRevision || key !== sourceIdentity()) return;
          associationStatus = "error";
          publishGraph();
        });
    }
    publishGraph();
  }

  async function attachCanvas() {
    if (attaching || canvas || disposed) return;
    const element = document.getElementById(canvasId);
    if (!(element instanceof HTMLCanvasElement)) return;
    attaching = true;
    try {
      const { mountVolumeScene } = await import("./volume-canvas");
      if (disposed || !element.isConnected) return;
      canvas = mountVolumeScene(element, graph, id => reply?.({ type: "picked", id }), percent => reply?.({ type: "zoom", percent }));
      if (!canvas) throw new Error("Canvas 2D no disponible");
      canvas.setView(view);
      syncStudyHighlight();
      canvas.updateArrivals(arrivalBuffer);
      arrivalBuffer = [];
      publishSignals();
    } catch {
      if (!disposed) reply?.({ type: "canvasError" });
    } finally { attaching = false; }
  }

  return {
    refreshSources,
    dispatch(raw: string, respond: (value: unknown) => void) {
      if (disposed) return;
      let action;
      try { action = JSON.parse(raw); } catch { return; }
      switch (action?.type) {
        case "connect":
          if (reply) return;
          reply = respond;
          preference.addEventListener("change", publishSignals);
          timer = setInterval(() => {
            const state = buildVolumeSignalSnapshot(activity, activityStatus === "ready").state;
            if (state !== lastSignalState) publishGraph();
            else publishSignals();
          }, 1_000);
          if (readInput().desktopApp) {
            void listen<unknown>("idle-snn-spikes", ({ payload }) => {
              const sample = parseIdleSpikes(payload);
              if (disposed || !sample) return;
              spikes = sample;
              clearTimeout(expiry);
              expiry = setTimeout(() => {
                spikes = null;
                if (!disposed) publishGraph();
              }, 8000);
              publishGraph();
            }).then(off => {
              if (disposed) off();
              else stopSpikes = off;
            }).catch(() => console.warn("No se pudo conectar la señal SNN del Volumen"));
            activityStatus = "loading";
            stopActivity = startSerializedPolling({
              intervalMs: 5_000,
              read: () => invoke("core_activity_snapshot").then(parseCoreActivitySnapshot),
              onValue: parsed => { activity = parsed; activityStatus = "ready"; refreshSources(); },
              onError: () => { activity = null; activityStatus = "unavailable"; refreshSources(); },
            });
          }
          refreshSources();
          break;
        case "attachCanvas": void attachCanvas(); break;
        case "refresh":
          readInput().onRefreshLearning();
          if (associationStatus === "error") refreshSources(true);
          break;
        case "view":
          view = {
            paused: action.paused === true, reduced: preference.matches,
            orbit: action.orbit === true, mode: action.pan === true ? "pan" : "rotate",
            selected: typeof action.selected === "string" && nodes.has(action.selected) ? action.selected : null,
          };
          canvas?.setView(view);
          if (action.focus === true) canvas?.focus();
          if (action.inspect === true) respond({ type: "inspector", id: view.selected, detail: projectSelected() });
          break;
        case "arrivals":
          if (canvas) canvas.updateArrivals(action.changes);
          else arrivalBuffer = action.changes;
          break;
        case "zoomIn": canvas?.zoomIn(); break;
        case "zoomOut": canvas?.zoomOut(); break;
        case "reset": canvas?.resetCamera(); break;
      }
    },
    dispose() {
      disposed = true;
      reply = undefined;
      stopActivity?.();
      stopSpikes?.();
      clearTimeout(expiry);
      clearInterval(timer);
      preference.removeEventListener("change", publishSignals);
      canvas?.dispose();
    },
  };
}
