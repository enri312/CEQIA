import { prepareCeqia } from "./avatar-ceqia";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { VRMHumanBoneName, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import type { VRM } from "@pixiv/three-vrm";
import {
  advanceFootLockOffset,
  bakeFootLockOffset,
  computeLocomotionWeights,
  footGroundCorrection,
  loadMixamoAnimation,
  locomotionCycleRate,
  type AvatarAnimationId,
  type AvatarAnimationUrls,
  type LocomotionAnimationId,
} from "./avatar-animation";
import {
  AVATAR_DIAGNOSTIC_DURATION_SECONDS,
  advanceManualAvatarMotion,
  diagnosticManualInputAt,
  manualAvatarSpeed,
  readManualAvatarInput,
  selectManualGamepad,
  smoothManualAvatarInput,
  type GamepadSnapshot,
  type ManualAvatarInput,
  type ManualAvatarMotion,
} from "./manual-avatar-control";
import { applyAvatarClothingSurfaceDetail, avatarClothingFinish } from "./avatar-appearance";
import { createAvatarClothingDetail } from "./avatar-clothing-detail";
import { buildZephirIdle, createZephirPresence, type ZephirAssets } from "./avatar-zephir";
import { createZephirSeat } from "./avatar-zephir-seat";

import { mountAvatarChat } from "./avatar-chat";
import { createZephirFace } from "./avatar-zephir-face";
import {
  AVATAR_HEIGHT_METRES,
  createAvatarScale,
  offsetAvatarJointWorldY,
} from "./avatar-scale";
import { footIKTargetNeedsReanchor, solveTwoBoneFootIK } from "./avatar-foot-ik";
import { catalogAvatarExpressions } from "./avatar-expression-catalog";
import { mountAvatarConversation } from "./avatar-conversation";
import {
  advanceAvatarBodyState,
  bodyStateAnimation,
  isBodyTransition,
  type AvatarBodyState,
} from "./avatar-body-state";

const locomotionAnimationIds = ["idle", "forward", "backward", "left", "right", "run", "turn-left", "turn-right"] as const;

export type AvatarTelemetry = {
  name: string;
  authors: string[];
  copyright: string;
  metaVersion: string;
  boneCount: number;
  expressionCount: number;
  expressionNames: string[];
  springJointCount: number;
  colliderCount: number;
  creditRequired: boolean;
  redistributionAllowed: boolean;
  modification: string;
};

export type AvatarMotorTransition = {
  source: "humanGamepad" | "localDiagnostic" | "humanPosture";
  state: AvatarBodyState;
  animation: AvatarAnimationId;
};

type ViewerState = "loading" | "ready" | "error";
type PoseMode = "idle" | "reference";
type ManualMode = "off" | "gamepad" | "diagnostic";
type ManualControlTelemetry = {
  state: "off" | "waiting" | "connected";
  device: string;
  input: ManualAvatarInput;
};
type BodyMotionTelemetry = {
  animation: AvatarAnimationId;
  speed: number;
  lockedFoot: "left" | "right" | null;
  footOffset: number;
  groundCorrection: number;
  ikApplied: boolean;
  ikResidual: number;
};
type MToonClothingMaterial = THREE.Material & {
  readonly isMToonMaterial: true;
  color: THREE.Color;
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  normalScale: THREE.Vector2;
  alphaToCoverage: boolean;
  userData: Record<string, unknown>;
  emissive: THREE.Color;
  emissiveIntensity: number;
  shadeColorFactor: THREE.Color;
  shadingToonyFactor: number;
  parametricRimColorFactor: THREE.Color;
  rimLightingMixFactor: number;
  parametricRimFresnelPowerFactor: number;
  parametricRimLiftFactor: number;
};

function isMToonClothingMaterial(material: THREE.Material): material is MToonClothingMaterial {
  return (material as Partial<MToonClothingMaterial>).isMToonMaterial === true
    && avatarClothingFinish(material.name) !== null;
}

function enhanceAvatarClothing(root: THREE.Object3D, maximumAnisotropy: number) {
  const styled = new Set<THREE.Material>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = true;
    object.receiveShadow = true;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (styled.has(material) || !isMToonClothingMaterial(material)) continue;
      styled.add(material);
      const finish = avatarClothingFinish(material.name)!;
      material.color.lerp(new THREE.Color(finish.tint), finish.tintMix);
      material.shadeColorFactor.lerp(new THREE.Color(finish.shade), finish.shadeMix);
      material.parametricRimColorFactor.lerp(new THREE.Color(finish.rim), finish.rimMix);
      material.shadingToonyFactor = THREE.MathUtils.lerp(material.shadingToonyFactor, finish.toonFactor, .45);
      material.rimLightingMixFactor = Math.max(material.rimLightingMixFactor, .22);
      material.parametricRimFresnelPowerFactor = THREE.MathUtils.lerp(material.parametricRimFresnelPowerFactor, finish.rimPower, .45);
      material.parametricRimLiftFactor = Math.max(material.parametricRimLiftFactor, .015);
      if (finish.emissive !== undefined) {
        material.emissive.lerp(new THREE.Color(finish.emissive), .30);
        material.emissiveIntensity = Math.max(material.emissiveIntensity, finish.emissiveIntensity ?? 0);
      }
      applyAvatarClothingSurfaceDetail(material, maximumAnisotropy);
      material.needsUpdate = true;
    }
  });
}

function readTelemetry(vrm: VRM): AvatarTelemetry {
  const meta = vrm.meta;
  const isVrm1 = "authors" in meta;
  return {
    name: isVrm1 ? meta.name || "CEQIA" : meta.title || "CEQIA",
    authors: isVrm1 ? meta.authors : meta.author ? [meta.author] : [],
    copyright: isVrm1 ? meta.copyrightInformation ?? "No indicado" : "No indicado",
    metaVersion: meta.metaVersion,
    boneCount: Object.keys(vrm.humanoid.humanBones).length,
    expressionCount: vrm.expressionManager?.expressions.length ?? 0,
    expressionNames: catalogAvatarExpressions(vrm.expressionManager?.expressions.map((expression) => expression.expressionName) ?? []),
    springJointCount: vrm.springBoneManager?.joints.size ?? 0,
    colliderCount: vrm.springBoneManager?.colliders.length ?? 0,
    creditRequired: isVrm1 ? meta.creditNotation === "required" : true,
    redistributionAllowed: isVrm1 ? Boolean(meta.allowRedistribution) : false,
    modification: isVrm1 ? meta.modification ?? "no indicada" : "no indicada",
  };
}

function poseRotation(x: number, y: number, z: number) {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "XYZ")).toArray();
}

function applyPose(vrm: VRM, mode: PoseMode) {
  if (mode === "reference") {
    vrm.humanoid.resetNormalizedPose();
  } else {
    vrm.humanoid.setNormalizedPose({
      [VRMHumanBoneName.LeftUpperArm]: { rotation: poseRotation(0, 0, -1.30) },
      [VRMHumanBoneName.RightUpperArm]: { rotation: poseRotation(0, 0, 1.30) },
      [VRMHumanBoneName.LeftLowerArm]: { rotation: poseRotation(0, -0.10, -0.08) },
      [VRMHumanBoneName.RightLowerArm]: { rotation: poseRotation(0, 0.10, 0.08) },
    });
  }
  vrm.humanoid.update();
}

function applyManualPose(vrm: VRM, input: ManualAvatarInput, gaitPhase: number, gaitIntensity: number) {
  const cycle = Math.sin(gaitPhase);
  const doubleCycle = Math.sin(gaitPhase * 2);
  const planar = Math.hypot(input.moveX, input.moveZ);
  const forwardWeight = planar > .01 ? Math.abs(input.moveZ) / planar : 0;
  const strafeWeight = planar > .01 ? Math.abs(input.moveX) / planar : 0;
  const turnWeight = planar > .01 ? Math.min(.35, Math.abs(input.turn)) : Math.min(1, Math.abs(input.turn));
  const forwardStride = cycle * gaitIntensity * forwardWeight * (Math.abs(input.moveZ) > .01 ? -Math.sign(input.moveZ) : 1);
  const strafeStride = cycle * gaitIntensity * strafeWeight * Math.sign(input.moveX);
  const turnStride = cycle * gaitIntensity * turnWeight * Math.sign(input.turn);
  const leftLift = Math.max(0, forwardStride) * .30 + Math.max(0, strafeStride) * .12 + Math.max(0, turnStride) * .08;
  const rightLift = Math.max(0, -forwardStride) * .30 + Math.max(0, -strafeStride) * .12 + Math.max(0, -turnStride) * .08;
  const leftHipPitch = forwardStride * .27 + turnStride * .03;
  const rightHipPitch = -forwardStride * .27 - turnStride * .03;
  const leftKnee = gaitIntensity * .025 + leftLift;
  const rightKnee = gaitIntensity * .025 + rightLift;
  const bodyStride = forwardStride + strafeStride * .22 + turnStride * .14;
  const lateralLean = input.moveX * -.045;
  const turnLean = input.turn * -.025;
  vrm.humanoid.setNormalizedPose({
    [VRMHumanBoneName.Hips]: { rotation: poseRotation(0, input.turn * .025, doubleCycle * gaitIntensity * .022 + lateralLean) },
    [VRMHumanBoneName.LeftUpperLeg]: { rotation: poseRotation(leftHipPitch, turnStride * .08, -strafeStride * .05) },
    [VRMHumanBoneName.RightUpperLeg]: { rotation: poseRotation(rightHipPitch, -turnStride * .08, strafeStride * .05) },
    [VRMHumanBoneName.LeftLowerLeg]: { rotation: poseRotation(leftKnee, 0, 0) },
    [VRMHumanBoneName.RightLowerLeg]: { rotation: poseRotation(rightKnee, 0, 0) },
    [VRMHumanBoneName.LeftFoot]: { rotation: poseRotation(-leftHipPitch * .42 - leftKnee * .30, turnStride * .08, 0) },
    [VRMHumanBoneName.RightFoot]: { rotation: poseRotation(-rightHipPitch * .42 - rightKnee * .30, -turnStride * .08, 0) },
    [VRMHumanBoneName.LeftToes]: { rotation: poseRotation(Math.max(0, forwardStride) * .10, 0, 0) },
    [VRMHumanBoneName.RightToes]: { rotation: poseRotation(Math.max(0, -forwardStride) * .10, 0, 0) },
    [VRMHumanBoneName.LeftUpperArm]: { rotation: poseRotation(-bodyStride * .30, 0, -1.30 + input.leftTrigger * .72) },
    [VRMHumanBoneName.RightUpperArm]: { rotation: poseRotation(bodyStride * .30, 0, 1.30 - input.rightTrigger * .72) },
    [VRMHumanBoneName.LeftLowerArm]: { rotation: poseRotation(0, -.10, -.08 - input.leftTrigger * .32) },
    [VRMHumanBoneName.RightLowerArm]: { rotation: poseRotation(0, .10, .08 + input.rightTrigger * .32) },
    [VRMHumanBoneName.Spine]: { rotation: poseRotation(input.moveZ * -.035, -bodyStride * .03, lateralLean + turnLean) },
    [VRMHumanBoneName.Chest]: { rotation: poseRotation(0, bodyStride * .05, -lateralLean * .45) },
    [VRMHumanBoneName.Head]: { rotation: poseRotation(0, -bodyStride * .016, -(lateralLean + turnLean) * .35) },
  });
  vrm.humanoid.update();
}

const idleManualInput: ManualAvatarInput = { moveX: 0, moveZ: 0, turn: 0, leftTrigger: 0, rightTrigger: 0, jump: false };

export type AvatarSceneState = {
  state: ViewerState;
  error: string;
  pose: PoseMode;
  mode: ManualMode;
  bodyState: AvatarBodyState;
  control: ManualControlTelemetry;
  motion: BodyMotionTelemetry;
};

const restingMotion: BodyMotionTelemetry = { animation: "idle", speed: 0, lockedFoot: null, footOffset: 0, groundCorrection: 0, ikApplied: false, ikResidual: 0 };

export function mountAvatarScene(host: HTMLDivElement, options: {
  sourceUrl: string;
  animationUrls: AvatarAnimationUrls;
  zephirAssets?: ZephirAssets;
  publish: (patch: Partial<AvatarSceneState>) => void;
  onTelemetry: (telemetry: AvatarTelemetry | null) => void;
  onMotorTransition: (transition: AvatarMotorTransition) => void;
}) {
  const { sourceUrl, animationUrls, zephirAssets = {}, publish, onTelemetry, onMotorTransition } = options;
  let resetView = () => {};
  let applyViewerPose = (_mode: PoseMode) => {};
  let resetManual = () => {};
  let manualMode: ManualMode = import.meta.env.VITE_CEQIA_AVATAR_DIAGNOSTIC === "1" ? "diagnostic" : "off";
  let pose: PoseMode = "idle";
  let postureRequested = false;
  publish({ mode: manualMode, pose, bodyState: "standing-idle", control: { state: "off", device: "", input: idleManualInput }, motion: restingMotion });

  function setManualMode(mode: ManualMode) {
    manualMode = mode;
    publish({ mode });
    if (mode === "off") {
      publish({ control: { state: "off", device: "", input: idleManualInput }, motion: restingMotion });
      queueMicrotask(() => { if (!disposed && manualMode === "off") resetManual(); });
    }
  }

  const abortController = new AbortController();
  let disposed = false;
  let frame = 0;
  let ceqia: Awaited<ReturnType<typeof prepareCeqia>> = null;
  let currentVrm: VRM | null = null;
  let clothingDetail: ReturnType<typeof createAvatarClothingDetail> | null = null;
  let animationMixer: THREE.AnimationMixer | null = null;
  let animationActions: Partial<Record<AvatarAnimationId, THREE.AnimationAction>> = {};
  let animationCapabilities = new Set<AvatarAnimationId>();
  let animationPlaybackEnabled = false;
  let dominantAnimation: AvatarAnimationId = "idle";
  let jumpWasPressed = false;
  let bodyState: AvatarBodyState = "standing-idle";
  let transitionAction: THREE.AnimationAction | null = null;
  let groundCorrection = 0;
  let referenceFootY: number | null = null;
  let normalizedHips: THREE.Object3D | null = null;
  let normalizedLeftUpperLeg: THREE.Object3D | null = null;
  let normalizedLeftLowerLeg: THREE.Object3D | null = null;
  let normalizedLeftFoot: THREE.Object3D | null = null;
  let normalizedRightUpperLeg: THREE.Object3D | null = null;
  let normalizedRightLowerLeg: THREE.Object3D | null = null;
  let normalizedRightFoot: THREE.Object3D | null = null;
  let lockedFoot: "left" | "right" | null = null;
  let ikApplied = false;
  let ikResidual = 0;
  let footLockOffset = { x: 0, z: 0 };
  let manualMotion: ManualAvatarMotion = { x: 0, z: 0, yaw: 0 };
  let gaitPhase = 0;
  let gaitIntensity = 0;
  let diagnosticElapsed = 0;
  let smoothedInput = idleManualInput;
  let manualWasEnabled = false;
  let nextManualTelemetryAt = 0;
  const initialAvatarPosition = new THREE.Vector3();
  const initialAvatarQuaternion = new THREE.Quaternion();
  const leftFootWorld = new THREE.Vector3();
  const rightFootWorld = new THREE.Vector3();
  const footLockAnchor = new THREE.Vector2();
  const footIKTarget = new THREE.Vector3();

  const applyLocomotionBlend = (input: ManualAvatarInput) => {
    const weights = computeLocomotionWeights(input.moveX, input.moveZ, input.turn);
    dominantAnimation = locomotionAnimationIds.reduce((dominant, id) => weights[id] > weights[dominant] ? id : dominant, "idle" as LocomotionAnimationId);
    const movement = Math.min(1, Math.hypot(input.moveX, input.moveZ) + Math.abs(input.turn) * .38);
    for (const id of locomotionAnimationIds) {
      const action = animationActions[id];
      if (!action) continue;
      action.enabled = true;
      action.setEffectiveWeight(weights[id]);
      action.setEffectiveTimeScale(action.getClip().duration * locomotionCycleRate(id, movement));
      if (!action.isScheduled()) action.play();
    }
    animationPlaybackEnabled = true;
  };

  const fadeOtherActions = (selected: THREE.AnimationAction, seconds = .18) => {
    for (const action of Object.values(animationActions)) {
      if (action && action !== selected) action.fadeOut(seconds);
    }
  };

  const playOneShot = (id: AvatarAnimationId, reverse = false) => {
    const action = animationActions[id];
    if (!action) return null;
    fadeOtherActions(action);
    action.reset();
    action.enabled = true;
    action.setEffectiveWeight(1);
    action.setEffectiveTimeScale(reverse ? -1 : 1);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    if (reverse) action.time = action.getClip().duration;
    action.fadeIn(.18).play();
    dominantAnimation = id;
    animationPlaybackEnabled = true;
    return action;
  };

  const playLoop = (id: AvatarAnimationId) => {
    const action = animationActions[id];
    if (!action) return false;
    fadeOtherActions(action, .24);
    action.reset();
    action.enabled = true;
    action.setEffectiveWeight(1);
    action.setEffectiveTimeScale(1);
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
    action.fadeIn(.24).play();
    dominantAnimation = id;
    animationPlaybackEnabled = true;
    return true;
  };

  const enterBodyState = (next: AvatarBodyState, input: ManualAvatarInput) => {
    if (next === bodyState) return;
    bodyState = next;
    publish({ bodyState: next });
    transitionAction = null;
    if (next === "starting-walk") transitionAction = playOneShot("start-walking");
    else if (next === "jumping") transitionAction = playOneShot("jump");
    else if (next === "sitting-down") transitionAction = playOneShot("standing-up", true);
    else if (next === "standing-up") transitionAction = playOneShot("standing-up");
    else if (next === "sitting-idle") playLoop("sitting-idle");
    else applyLocomotionBlend(next === "locomoting" ? input : idleManualInput);
    onMotorTransition({
      source: manualMode === "diagnostic"
        ? "localDiagnostic"
        : manualMode === "gamepad" ? "humanGamepad" : "humanPosture",
      state: next,
      animation: next === "locomoting" ? dominantAnimation : bodyStateAnimation(next),
    });
  };

  const restoreIdle = () => {
    jumpWasPressed = false;
    dominantAnimation = "idle";
    if (bodyState !== "standing-idle") enterBodyState("standing-idle", idleManualInput);
    else if (animationActions.idle) applyLocomotionBlend(idleManualInput);
    else applyPose(currentVrm!, "idle");
  };

  publish({ state: "loading" });
  publish({ error: "" });
  onTelemetry(null);

  const scene = new THREE.Scene();
  // El fondo del visor queda en CSS, sin añadir geometría a la escena.
  scene.background = null;
  scene.fog = new THREE.FogExp2(0x090e20, 0.045);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  camera.position.set(0, 1, 5);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch (cause) {
    publish({ state: "error" });
    publish({ error: `WebGL no está disponible: ${String(cause)}` });
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0x090e20, 0);

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.setAttribute("aria-label", "Visor tridimensional local del avatar CEQIA");
  renderer.domElement.tabIndex = 0;
  host.appendChild(renderer.domElement);
  const avatarConversation = mountAvatarConversation(host);
  const interactionDock = document.createElement("section");
  interactionDock.className = "avatar-interaction-dock";
  interactionDock.setAttribute("aria-label", "Interacción con CEQIA");
  host.closest(".avatar-viewer-shell")?.append(interactionDock);
  const zephirControls = document.createElement("div");
  zephirControls.className = "avatar-zephir-controls";
  zephirControls.setAttribute("role", "group");
  zephirControls.setAttribute("aria-label", "Posturas del avatar");
  const postureTitle = document.createElement("span");
  postureTitle.className = "avatar-interaction-label";
  postureTitle.textContent = "Posturas";
  zephirControls.append(postureTitle);
  interactionDock.append(zephirControls);
  const zephirPresence = createZephirPresence(zephirAssets);
  const zephirFace = createZephirFace(zephirAssets.expressions,host);
  const floorSeat = createZephirSeat(host, zephirAssets.floorSit, zephirAssets.floorRise, "floor", zephirControls);
  const chairSeat = createZephirSeat(host, zephirAssets.chairSit, zephirAssets.chairRise, "chair", zephirControls);
  const avatarChat = mountAvatarChat(interactionDock, {
    onResponse(answer, plan) {
      if(ceqia)ceqia.respond(plan);
      else zephirFace.respond(answer.memoryContextMode === "full" ? "concentracion" : "neutral");
    },
    async localAction(posture) {

      if (posture === "visorOn" || posture === "visorOff") {
        if (!await ceqia?.requestVisor(posture === "visorOn")) return "El visor no está disponible.";
        return posture === "visorOn" ? "Activo el visor." : "Recojo el visor.";
      }
      if (posture !== "stand" && posture !== "floor" && posture !== "chair") {
        if (!await ceqia?.requestAction(posture)) return "No puedo ejecutar esa acción desde la posición actual.";
        return "Ejecuto la animación original.";
      }
      if (ceqia?.busy) return "Esperá a que termine la acción actual.";
      const applied = posture === "stand" ? floorSeat.request("stand") || chairSeat.request("stand")
        : posture === "floor" ? !chairSeat.active && floorSeat.request("sit")
        : !floorSeat.active && chairSeat.request("sit");
      if (!applied) return "No puedo cambiar a esa postura desde la posición actual.";
      if (posture === "stand") return "Me levanto.";
      return posture === "floor" ? "Me siento en el piso." : "Me siento en la silla.";
    },
  });

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.screenSpacePanning = true;
  controls.enablePan = true;
  controls.target.set(0, 1, 0);

  const ambient = new THREE.HemisphereLight(0xe4f1ff, 0x25243c, 2.1);
  const keyLight = new THREE.DirectionalLight(0xfff4ed, 2.65);
  keyLight.position.set(1.7, 5.4, 3.4);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = .1;
  keyLight.shadow.camera.far = 12;
  keyLight.shadow.camera.left = -3;
  keyLight.shadow.camera.right = 3;
  keyLight.shadow.camera.top = 4;
  keyLight.shadow.camera.bottom = -1;
  keyLight.shadow.bias = -.00025;
  keyLight.shadow.normalBias = .012;
  const rimLight = new THREE.DirectionalLight(0x7bd7ff, 2.1);
  rimLight.position.set(-3, 2.2, -2.8);
  const fabricFill = new THREE.DirectionalLight(0xe1ddff, .9);
  fabricFill.position.set(-2.4, 1.8, 2.6);
  const violetRim = new THREE.DirectionalLight(0xb59af1, .7);
  violetRim.position.set(2.8, 1.9, -2.5);
  scene.add(ambient, keyLight, rimLight, fabricFill, violetRim);

  const shadowGround = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.ShadowMaterial({ color: 0x020617, opacity: .19 }),
  );
  shadowGround.rotation.x = -Math.PI / 2;
  shadowGround.receiveShadow = true;
  scene.add(shadowGround);

  let resizeFrame = 0;
  let viewportWidth = 0;
  let viewportHeight = 0;
  const scheduleResize = () => {
    if (disposed || resizeFrame) return;
    resizeFrame = window.requestAnimationFrame(() => {
      resizeFrame = 0;
      if (disposed) return;
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height || (width === viewportWidth && height === viewportHeight)) return;
      viewportWidth = width;
      viewportHeight = height;
      if (ceqia) renderer.setPixelRatio(Math.min(1, Math.sqrt(1_000_000 / (width * height))));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    });
  };
  const resizeObserver = new ResizeObserver(scheduleResize);
  resizeObserver.observe(host);
  scheduleResize();

  let seatCameraY = 0;
  const clock = new THREE.Clock();
  const render = () => {
    if (disposed) return;
    const delta = Math.min(clock.getDelta(), .05);
    const activeMode = manualMode;
    if (currentVrm && activeMode !== "off") {
      manualWasEnabled = true;
      const gamepads = activeMode === "gamepad" && typeof navigator.getGamepads === "function"
        ? Array.from(navigator.getGamepads()) as (GamepadSnapshot | null)[]
        : [];
      const gamepad = activeMode === "gamepad" ? selectManualGamepad(gamepads) : null;
      if (activeMode === "diagnostic" || gamepad) {
        diagnosticElapsed = activeMode === "diagnostic" ? diagnosticElapsed + delta : 0;
        const diagnosticComplete = activeMode === "diagnostic" && diagnosticElapsed >= AVATAR_DIAGNOSTIC_DURATION_SECONDS;
        if (diagnosticComplete) {
          manualMode = "off";
          setManualMode("off");
        }
        const targetInput = activeMode === "diagnostic"
          ? diagnosticComplete ? idleManualInput : diagnosticManualInputAt(diagnosticElapsed)
          : readManualAvatarInput(gamepad!);
        smoothedInput = smoothManualAvatarInput(smoothedInput, targetInput, delta);
        const input = smoothedInput;
        const movement = Math.min(1, Math.hypot(input.moveX, input.moveZ) + Math.abs(input.turn) * .38);
        const jumpPressed = input.jump && !jumpWasPressed;
        jumpWasPressed = input.jump;
        const transitionFinished = isBodyTransition(bodyState) && (!transitionAction || !transitionAction.isRunning());
        const nextBodyState = advanceAvatarBodyState(bodyState, {
          movement,
          forward: input.moveZ < -.08 && Math.abs(input.moveZ) >= Math.abs(input.moveX),
          jumpPressed,
          togglePosture: postureRequested,
          transitionFinished,
        }, animationCapabilities);
        postureRequested = false;
        if (nextBodyState !== bodyState) enterBodyState(nextBodyState, input);
        if (bodyState === "locomoting") applyLocomotionBlend(input);
        const targetGait = Math.min(1, Math.hypot(input.moveX, input.moveZ) + Math.abs(input.turn) * .55);
        gaitIntensity += (targetGait - gaitIntensity) * Math.min(1, delta * 8);
        if (targetGait > .02) gaitPhase += delta * (4.2 + targetGait * 4.8);
        const motionInput = bodyState === "locomoting" || bodyState === "starting-walk" ? input : idleManualInput;
        manualMotion = advanceManualAvatarMotion(manualMotion, motionInput, delta);
        currentVrm.scene.position.set(
          initialAvatarPosition.x + manualMotion.x + footLockOffset.x,
          initialAvatarPosition.y + Math.abs(Math.sin(gaitPhase * 2)) * gaitIntensity * .008,
          initialAvatarPosition.z + manualMotion.z + footLockOffset.z,
        );
        currentVrm.scene.quaternion.copy(initialAvatarQuaternion);
        currentVrm.scene.rotateY(manualMotion.yaw);
        if ((!animationMixer || Object.keys(animationActions).length === 0) && (bodyState === "locomoting" || bodyState === "starting-walk")) {
          applyManualPose(currentVrm, motionInput, gaitPhase, gaitIntensity);
        }
        if (performance.now() >= nextManualTelemetryAt) {
          nextManualTelemetryAt = performance.now() + 160;
          publish({ control: {
            state: "connected",
            device: activeMode === "diagnostic" ? "SECUENCIA LOCAL · 10 S · SIN PERSISTENCIA" : gamepad!.id,
            input,
          } });
          publish({ motion: {
            animation: isBodyTransition(bodyState) || bodyState === "sitting-idle"
              ? bodyStateAnimation(bodyState)
              : Math.hypot(input.moveX, input.moveZ) <= .08 && Math.abs(input.turn) > .08
              ? input.turn > 0 ? "turn-right" : "turn-left"
              : dominantAnimation,
            speed: manualAvatarSpeed(input) * Math.min(1, Math.hypot(input.moveX, input.moveZ)),
            lockedFoot,
            footOffset: Math.hypot(footLockOffset.x, footLockOffset.z),
            groundCorrection,
            ikApplied,
            ikResidual,
          } });
        }
      } else if (performance.now() >= nextManualTelemetryAt) {
        manualMotion = { x: 0, z: 0, yaw: 0 };
        footLockOffset = { x: 0, z: 0 };
        lockedFoot = null;
        ikApplied = false;
        ikResidual = 0;
        gaitPhase = 0;
        gaitIntensity = 0;
        smoothedInput = idleManualInput;
        currentVrm.scene.position.copy(initialAvatarPosition);
        currentVrm.scene.quaternion.copy(initialAvatarQuaternion);
        restoreIdle();
        nextManualTelemetryAt = performance.now() + 300;
        publish({ control: { state: "waiting", device: "", input: idleManualInput } });
        publish({ motion: { animation: "idle", speed: 0, lockedFoot: null, footOffset: 0, groundCorrection: 0, ikApplied: false, ikResidual: 0 } });
      }
    } else if (currentVrm) {
      if (manualWasEnabled) {
        manualWasEnabled = false;
        manualMotion = { x: 0, z: 0, yaw: 0 };
        footLockOffset = { x: 0, z: 0 };
        lockedFoot = null;
        ikApplied = false;
        ikResidual = 0;
        gaitPhase = 0;
        gaitIntensity = 0;
        diagnosticElapsed = 0;
        smoothedInput = idleManualInput;
        currentVrm.scene.position.copy(initialAvatarPosition);
        currentVrm.scene.quaternion.copy(initialAvatarQuaternion);
        if (bodyState === "locomoting" || bodyState === "starting-walk" || bodyState === "jumping") restoreIdle();
      }
      const transitionFinished = isBodyTransition(bodyState) && (!transitionAction || !transitionAction.isRunning());
      const nextBodyState = advanceAvatarBodyState(bodyState, {
        movement: 0,
        forward: false,
        jumpPressed: false,
        togglePosture: postureRequested,
        transitionFinished,
      }, animationCapabilities);
      postureRequested = false;
      if (nextBodyState !== bodyState) enterBodyState(nextBodyState, idleManualInput);
    }
    animationMixer?.update(delta);
    if (
      currentVrm && animationPlaybackEnabled
      && (bodyState === "standing-idle" || bodyState === "starting-walk" || bodyState === "locomoting")
      && referenceFootY != null
      && normalizedHips && normalizedLeftFoot && normalizedRightFoot
    ) {
      currentVrm.scene.updateMatrixWorld(true);
      normalizedLeftFoot.getWorldPosition(leftFootWorld);
      normalizedRightFoot.getWorldPosition(rightFootWorld);
      const leftY = leftFootWorld.y;
      const rightY = rightFootWorld.y;
      const targetCorrection = footGroundCorrection(leftY, rightY, referenceFootY);
      groundCorrection += (targetCorrection - groundCorrection) * Math.min(1, delta * 18);
      offsetAvatarJointWorldY(normalizedHips, groundCorrection);
      currentVrm.scene.updateMatrixWorld(true);
      normalizedLeftFoot.getWorldPosition(leftFootWorld);
      normalizedRightFoot.getWorldPosition(rightFootWorld);

      const footLockEligible = Math.hypot(smoothedInput.moveX, smoothedInput.moveZ) + Math.abs(smoothedInput.turn) * .38 > .08;
      const lockedPosition = footLockEligible
        ? lockedFoot === "left" ? leftFootWorld : lockedFoot === "right" ? rightFootWorld : null
        : null;
      if (!footLockEligible) {
        manualMotion = bakeFootLockOffset(manualMotion, footLockOffset);
        footLockOffset = { x: 0, z: 0 };
        lockedFoot = null;
        ikApplied = false;
        ikResidual = 0;
      } else if (!lockedPosition || lockedPosition.y > referenceFootY + .05) {
        const candidate = leftFootWorld.y <= rightFootWorld.y
          ? { id: "left" as const, position: leftFootWorld }
          : { id: "right" as const, position: rightFootWorld };
        if (candidate.position.y <= referenceFootY + .035) {
          if (candidate.id !== lockedFoot) {
            manualMotion = bakeFootLockOffset(manualMotion, footLockOffset);
            footLockOffset = { x: 0, z: 0 };
          }
          lockedFoot = candidate.id;
          footLockAnchor.set(candidate.position.x, candidate.position.z);
        } else {
          manualMotion = bakeFootLockOffset(manualMotion, footLockOffset);
          footLockOffset = { x: 0, z: 0 };
          lockedFoot = null;
        }
      }

      const anchoredPosition = lockedFoot === "left" ? leftFootWorld : lockedFoot === "right" ? rightFootWorld : null;
      if (anchoredPosition && footIKTargetNeedsReanchor(
        anchoredPosition,
        { x: footLockAnchor.x, z: footLockAnchor.y },
      )) {
        manualMotion = bakeFootLockOffset(manualMotion, footLockOffset);
        footLockOffset = { x: 0, z: 0 };
        footLockAnchor.set(anchoredPosition.x, anchoredPosition.z);
      }

      const plantedPosition = lockedFoot === "left" ? leftFootWorld : lockedFoot === "right" ? rightFootWorld : null;
      const previousOffset = footLockOffset;
      footLockOffset = advanceFootLockOffset(
        footLockOffset,
        plantedPosition
          ? { x: footLockAnchor.x - plantedPosition.x, z: footLockAnchor.y - plantedPosition.z }
          : { x: 0, z: 0 },
        delta,
        Boolean(plantedPosition),
      );
      currentVrm.scene.position.x += footLockOffset.x - previousOffset.x;
      currentVrm.scene.position.z += footLockOffset.z - previousOffset.z;
      const upperLeg = lockedFoot === "left" ? normalizedLeftUpperLeg : lockedFoot === "right" ? normalizedRightUpperLeg : null;
      const lowerLeg = lockedFoot === "left" ? normalizedLeftLowerLeg : lockedFoot === "right" ? normalizedRightLowerLeg : null;
      const foot = lockedFoot === "left" ? normalizedLeftFoot : lockedFoot === "right" ? normalizedRightFoot : null;
      if (upperLeg && lowerLeg && foot) {
        currentVrm.scene.updateMatrixWorld(true);
        footIKTarget.set(footLockAnchor.x, referenceFootY, footLockAnchor.y);
        const result = solveTwoBoneFootIK({ upperLeg, lowerLeg, foot }, footIKTarget);
        ikApplied = result.applied;
        ikResidual = result.residual;
      } else {
        ikApplied = false;
        ikResidual = 0;
      }
    } else {
      groundCorrection = 0;
      lockedFoot = null;
      ikApplied = false;
      ikResidual = 0;
      const previousOffset = footLockOffset;
      footLockOffset = advanceFootLockOffset(footLockOffset, { x: 0, z: 0 }, delta, false);
      if (currentVrm) {
        currentVrm.scene.position.x += footLockOffset.x - previousOffset.x;
        currentVrm.scene.position.z += footLockOffset.z - previousOffset.z;
      }
    }
    const vrm = currentVrm;
    const settled = !!vrm && pose === "idle" && bodyState === "standing-idle" && activeMode === "off";
    const resolveBone = (bone: VRMHumanBoneName) => vrm?.humanoid.getNormalizedBoneNode(bone) ?? null;
    floorSeat.apply(delta, settled && !chairSeat.active && !ceqia?.busy, resolveBone);
    chairSeat.apply(delta, settled && !floorSeat.active && !ceqia?.busy, resolveBone);
    const thinkingPose = zephirPresence.apply(delta, !ceqia?.authored && settled && !floorSeat.active && !chairSeat.active, resolveBone, avatarConversation.processing) || Boolean(ceqia?.authored && settled && avatarConversation.processing && !floorSeat.active && !chairSeat.active);
    const thinkingState = thinkingPose ? "active" : "rest";
    if (host.dataset.thinkingPose !== thinkingState) host.dataset.thinkingPose = thinkingState;
    try {
      if(!ceqia)zephirFace.apply(vrm,delta);
      const slot=ceqia?.before(delta,avatarChat.voice?.playing??false,avatarChat.voice?.lips()??{level:0,bright:0},settled && !avatarConversation.processing,settled && !floorSeat.active && !chairSeat.active,avatarConversation.processing)??0;
      vrm?.update(delta);
      ceqia?.after(chairSeat.sample??floorSeat.sample,slot);
      zephirFace.afterVrmUpdate();
      if (ceqia) {
        // Translate both ends of the orbit, preserving manual zoom and rotation.
        const y = -Math.min(.39, floorSeat.drop * .52) - Math.min(.12, chairSeat.drop * .30);
        camera.position.y += y - seatCameraY;
        controls.target.y += y - seatCameraY;
        seatCameraY = y;
      }
      controls.update();
      renderer.render(scene, camera);
    } finally {
      ceqia?.restore();
      zephirFace.restore();
      zephirPresence.restore();
      floorSeat.restore();
      chairSeat.restore();
    }
    frame = window.requestAnimationFrame(render);
  };
  render();

  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));

  const load = async () => {
    try {
      const response = await fetch(sourceUrl, { signal: abortController.signal });
      if (!response.ok) throw new Error(`No se pudo leer el archivo local (${response.status})`);
      const data = await response.arrayBuffer();
      if (disposed) return;
      const gltf = await loader.parseAsync(data, "");
      if (disposed) {
        const abandoned = gltf.userData.vrm as VRM | undefined;
        if (abandoned) VRMUtils.deepDispose(abandoned.scene);
        return;
      }
      const vrm = gltf.userData.vrm as VRM | undefined;
      if (!vrm) throw new Error("El archivo no contiene una extensión VRM reconocible");
      ceqia=await prepareCeqia(gltf,vrm,zephirControls,renderer.domElement,zephirAssets.expressions,zephirAssets.authored);
      if(disposed){ceqia?.dispose();VRMUtils.deepDispose(vrm.scene);return}
      if(ceqia){
        renderer.toneMapping=THREE.NoToneMapping;
        renderer.shadowMap.enabled=false;
        renderer.setPixelRatio(Math.min(1, Math.sqrt(1_000_000 / Math.max(1, viewportWidth * viewportHeight))));
        shadowGround.visible=false;
        ambient.color.set(0xffffff);
        ambient.groundColor.set(0xc7d1ef);
        ambient.intensity=1.53;
        keyLight.color.set(0xfff2e9);
        keyLight.intensity=1.87;
        keyLight.position.set(2,4,3);
        scene.remove(rimLight,fabricFill,violetRim);
      }
      currentVrm = vrm;
      initialAvatarPosition.copy(vrm.scene.position);
      initialAvatarQuaternion.copy(vrm.scene.quaternion);
      enhanceAvatarClothing(vrm.scene, renderer.capabilities.getMaxAnisotropy());
      clothingDetail = createAvatarClothingDetail(vrm.scene, renderer.capabilities.getMaxAnisotropy());
      clothingDetail.setStrength(.7);
      applyPose(vrm, "idle");
      vrm.update(0);
      const avatarScale = createAvatarScale(vrm.scene);

      const loadedAnimations = await Promise.allSettled(
        (Object.entries(animationUrls) as [AvatarAnimationId, string][]).map(async ([id, url]) => [id, await loadMixamoAnimation(url, vrm, id)] as const),
      );
      if (disposed) return;
      animationMixer = new THREE.AnimationMixer(vrm.scene);
      animationActions = {};
      for (const result of loadedAnimations) {
        if (result.status === "fulfilled") {
          const [id, clip] = result.value;
          animationActions[id] = animationMixer.clipAction(clip);
        } else {
          console.error("No se pudo cargar una animación corporal", result.reason);
        }
      }
      const zephirIdle = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? buildZephirIdle(zephirAssets.fullIdle, bone => vrm.humanoid.getNormalizedBoneNode(bone)) : null;
      if (zephirIdle) animationActions.idle = animationMixer.clipAction(zephirIdle);
      renderer.domElement.dataset.avatarIdle = zephirIdle ? "zephir" : "original";
      animationCapabilities = new Set(Object.keys(animationActions) as AvatarAnimationId[]);
      normalizedHips = vrm.humanoid.getNormalizedBoneNode(VRMHumanBoneName.Hips);
      normalizedLeftUpperLeg = vrm.humanoid.getNormalizedBoneNode(VRMHumanBoneName.LeftUpperLeg);
      normalizedLeftLowerLeg = vrm.humanoid.getNormalizedBoneNode(VRMHumanBoneName.LeftLowerLeg);
      normalizedLeftFoot = vrm.humanoid.getNormalizedBoneNode(VRMHumanBoneName.LeftFoot);
      normalizedRightUpperLeg = vrm.humanoid.getNormalizedBoneNode(VRMHumanBoneName.RightUpperLeg);
      normalizedRightLowerLeg = vrm.humanoid.getNormalizedBoneNode(VRMHumanBoneName.RightLowerLeg);
      normalizedRightFoot = vrm.humanoid.getNormalizedBoneNode(VRMHumanBoneName.RightFoot);
      applyLocomotionBlend(idleManualInput);
      animationMixer.update(0);
      vrm.scene.updateMatrixWorld(true);
      if (normalizedLeftFoot && normalizedRightFoot) {
        referenceFootY = Math.min(
          normalizedLeftFoot.getWorldPosition(new THREE.Vector3()).y,
          normalizedRightFoot.getWorldPosition(new THREE.Vector3()).y,
        );
      }
      const originalReferenceFootY = referenceFootY;
      applyViewerPose = (mode) => {
        if (mode === "reference") {
          animationMixer?.stopAllAction();
          animationPlaybackEnabled = false;
          applyPose(vrm, mode);
        } else if (animationActions.idle) applyLocomotionBlend(idleManualInput);
        else applyPose(vrm, mode);
      };
      resetManual = () => {
        manualMotion = { x: 0, z: 0, yaw: 0 };
        footLockOffset = { x: 0, z: 0 };
        lockedFoot = null;
        gaitPhase = 0;
        gaitIntensity = 0;
        diagnosticElapsed = 0;
        smoothedInput = idleManualInput;
        vrm.scene.position.copy(initialAvatarPosition);
        vrm.scene.quaternion.copy(initialAvatarQuaternion);
        restoreIdle();
      };
      publish({ pose: "idle" });
      vrm.scene.traverse((object) => { object.frustumCulled = false; });
      scene.add(vrm.scene);

      initialAvatarPosition.y = avatarScale.setHeight(AVATAR_HEIGHT_METRES);
      referenceFootY = originalReferenceFootY == null ? null : avatarScale.scaleWorldY(originalReferenceFootY);
      vrm.update(0);
      const box = new THREE.Box3().setFromObject(vrm.scene, true);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const verticalDistance = size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * .5)));
            shadowGround.position.y = avatarScale.floorY - .003;

      const resetCamera = () => {
        const horizontalDistance = size.x / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * .5)) * camera.aspect);
        const distance = Math.max(1.3, verticalDistance * 1.13, horizontalDistance * 1.16);
        seatCameraY = 0;
        controls.target.copy(center);
        camera.position.set(center.x, center.y + size.y * .015, center.z + distance);
        camera.near = Math.max(.01, distance / 100);
        camera.far = Math.max(100, distance * 12);
        camera.updateProjectionMatrix();
        controls.minDistance = Math.max(.3, distance * .28);
        controls.maxDistance = distance * 3.2;
        controls.update();
      };
      resetView = resetCamera;
      resetCamera();
      onTelemetry(readTelemetry(vrm));
      publish({ state: "ready" });
    } catch (cause) {
      if (disposed || abortController.signal.aborted) return;
      publish({ state: "error" });
      publish({ error: String(cause) });
    }
  };
  void load();

  function dispose() {
    disposed = true;
    abortController.abort();
    window.cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    window.cancelAnimationFrame(resizeFrame);
    controls.dispose();
    resetView = () => undefined;
    applyViewerPose = () => undefined;
    resetManual = () => undefined;
    manualMode = "off";
    clothingDetail?.dispose();
    ceqia?.dispose();
    zephirFace.dispose();
    if (currentVrm) {
      scene.remove(currentVrm.scene);
      VRMUtils.deepDispose(currentVrm.scene);
    }
    animationMixer?.stopAllAction();
    animationMixer = null;
    animationActions = {};
    animationCapabilities.clear();
    shadowGround.geometry.dispose();
    (shadowGround.material as THREE.Material).dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    zephirPresence.dispose();
    floorSeat.dispose();
    chairSeat.dispose();
    avatarChat.dispose();
    interactionDock.remove();
    renderer.domElement.remove();
    avatarConversation.dispose();
  }
  return {
    dispose,
    resetCamera: () => resetView(),
    togglePosture() {
      if(ceqia && !floorSeat.active && chairSeat.request(chairSeat.active?"stand":"sit"))return;
      if (floorSeat.active || chairSeat.active) return;
      if (currentVrm && pose !== "reference" && !isBodyTransition(bodyState) && animationUrls["standing-up"] && animationUrls["sitting-idle"]) postureRequested = true;
    },
    togglePose() {
      if (floorSeat.active || chairSeat.active) return;
      if (!currentVrm || manualMode !== "off" || bodyState !== "standing-idle") return;
      pose = pose === "idle" ? "reference" : "idle";
      applyViewerPose(pose);
      publish({ pose });
    },
    toggleManual(mode: "gamepad" | "diagnostic") {
      if (floorSeat.active || chairSeat.active) return;
      if (!currentVrm) return;
      if (pose === "reference") applyViewerPose("idle");
      pose = "idle";
      publish({ pose });
      setManualMode(manualMode === mode ? "off" : mode);
    },
  };
}
