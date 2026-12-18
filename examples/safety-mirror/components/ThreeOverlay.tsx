"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import type { ShoulderAnchor, HeadAnchor, BodyAnchor } from "../lib/anchor-calc";
import {
  createSafetyHelmet,
  measureModel,
} from "../lib/ppe-models";
import {
  HELMET_FIT,
  type HelmetCalibration,
  DEFAULT_CALIBRATION,
} from "../lib/helmet-fit";
import {
  computeSmoothingAlpha,
  smoothPoint2D,
  type Point2D,
} from "../lib/coordinates";
import {
  PLANE_Z,
  addLights,
  createOccluders,
  createPerspectiveCamera,
  preparePpeModel,
  resizePerspectiveCamera,
  uvToWorld,
  worldPerPixel,
  type OccluderSet,
} from "../lib/perspectiveRig";

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
/** After the face is lost, the head's offset from the torso fades to zero over this long. */
const FACE_LOST_FADE_MS = 800;

export type ModelDisplayMode = "helmet" | "sphere";

export interface MotionTelemetry {
  rollDeg: number;
  yawDeg: number;
  pitchDeg: number;
  isFacingBack: boolean;
  headWidthPx: number;
  scaleFactor: number;
}

interface ThreeOverlayProps {
  width: number;
  height: number;
  headAnchorRef?: React.RefObject<HeadAnchor | null>;
  bodyAnchorRef?: React.RefObject<BodyAnchor | null>;
  shoulderAnchorRef?: React.RefObject<ShoulderAnchor | null>;
  isLive: boolean;
  visible: boolean;
  displayMode?: ModelDisplayMode | string;
  calibration?: HelmetCalibration;
  /** Show the invisible head/neck occluders as red wireframes so you can align them. */
  debugOccluders?: boolean;
  onModelLoaded?: () => void;
  onMotionTelemetry?: (data: MotionTelemetry) => void;
  onError?: (error: string) => void;
}

export function ThreeOverlay({
  width,
  height,
  headAnchorRef,
  bodyAnchorRef,
  shoulderAnchorRef,
  isLive,
  visible,
  displayMode = "helmet",
  calibration = DEFAULT_CALIBRATION,
  debugOccluders = false,
  onModelLoaded,
  onMotionTelemetry,
  onError,
}: ThreeOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const dimsRef = useRef<{ width: number; height: number }>({ width, height });
  useEffect(() => {
    dimsRef.current = { width, height };
  }, [width, height]);

  const isLiveRef = useRef<boolean>(isLive);
  useEffect(() => {
    isLiveRef.current = isLive;
  }, [isLive]);

  const visibleRef = useRef<boolean>(visible);
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  const displayModeRef = useRef<ModelDisplayMode | string>(displayMode);
  useEffect(() => {
    displayModeRef.current = displayMode;
  }, [displayMode]);

  const calibrationRef = useRef<HelmetCalibration>(calibration);
  useEffect(() => {
    calibrationRef.current = calibration;
  }, [calibration]);

  const headAnchorRefCurrent = useRef(headAnchorRef);
  useEffect(() => {
    headAnchorRefCurrent.current = headAnchorRef;
  }, [headAnchorRef]);

  const bodyAnchorRefCurrent = useRef(bodyAnchorRef);
  useEffect(() => {
    bodyAnchorRefCurrent.current = bodyAnchorRef;
  }, [bodyAnchorRef]);

  const shoulderAnchorRefCurrent = useRef(shoulderAnchorRef);
  useEffect(() => {
    shoulderAnchorRefCurrent.current = shoulderAnchorRef;
  }, [shoulderAnchorRef]);

  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const onModelLoadedRef = useRef(onModelLoaded);
  useEffect(() => {
    onModelLoadedRef.current = onModelLoaded;
  }, [onModelLoaded]);

  const onMotionTelemetryRef = useRef(onMotionTelemetry);
  useEffect(() => {
    onMotionTelemetryRef.current = onMotionTelemetry;
  }, [onMotionTelemetry]);

  // Head smoothing state refs (position is in world units at the working plane)
  const smoothedHeadPosRef = useRef<Point2D>({ x: 0, y: 0 });
  const smoothedHeadScaleRef = useRef<number>(1);
  // Head rotation is one smoothed quaternion (face matrix when tracked, pose fallback otherwise)
  const smoothedHeadQuatRef = useRef<THREE.Quaternion>(new THREE.Quaternion());
  // Head rotation relative to the torso, remembered from the last frame the face was tracked
  const faceOffsetQuatRef = useRef<THREE.Quaternion>(new THREE.Quaternion());
  const hasFaceOffsetRef = useRef<boolean>(false);
  const lastFaceSeenRef = useRef<number>(0);
  const hasPreviousHeadPosRef = useRef<boolean>(false);

  // Shoulder sphere smoothing state refs
  const smoothedShoulderPosRef = useRef<Point2D>({ x: 0, y: 0 });
  const hasPreviousShoulderPosRef = useRef<boolean>(false);

  const lastTimeRef = useRef<number>(0);
  const lastTelemetryUpdateRef = useRef<number>(0);
  const helmetWidthUnitsRef = useRef<number>(2.3);

  // Three.js instances ref
  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    occluders: OccluderSet;
    shoulderSphereMesh: THREE.Mesh;
    shoulderSphereGeo: THREE.BufferGeometry;
    shoulderSphereMat: THREE.Material;
    // Head Hierarchy
    headPositionGroup: THREE.Group;
    headRollGroup: THREE.Group;
    headCalibrationGroup: THREE.Group;
    headScaleGroup: THREE.Group;
    helmetModel: THREE.Group;
  } | null>(null);

  // Initialize Three.js scene & Procedural 3D Safety Helmet ONCE on mount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
      renderer.setClearColor(0x000000, 0);
    } catch (err) {
      console.error("WebGLRenderer initialization failed:", err);
      onErrorRef.current?.("WebGL is not supported or was disabled by browser policy.");
      return;
    }

    const scene = new THREE.Scene();

    const w = dimsRef.current.width || 640;
    const h = dimsRef.current.height || 480;

    // Perspective camera at the origin looking down -Z.
    const camera = createPerspectiveCamera(w, h);

    // World-unit lights + shadow maps
    addLights(scene, renderer);

    // Reusable objects so the render loop does not allocate every frame
    const tmpWorld = new THREE.Vector3();
    const targetQ = new THREE.Quaternion();
    const bodyYawQ = new THREE.Quaternion();
    const offsetQ = new THREE.Quaternion();
    const pitchOffsetQ = new THREE.Quaternion();
    const poseEuler = new THREE.Euler();

    // 1. Shoulder Midpoint Reference Sphere
    const shoulderSphereGeo = new THREE.SphereGeometry(1, 32, 24);
    const shoulderSphereMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      roughness: 0.25,
      metalness: 0.35,
      emissive: 0x083344,
    });
    const shoulderSphereMesh = new THREE.Mesh(shoulderSphereGeo, shoulderSphereMat);
    shoulderSphereMesh.visible = false;
    scene.add(shoulderSphereMesh);

    // Invisible depth-only occluders + shadow receivers (head/neck)
    const occluders = createOccluders();
    occluders.setDebug(false);

    // 2. Head Hierarchy (3D Safety Helmet)
    // scene -> headPositionGroup (X, Y, Z translation)
    //          -> headRollGroup (Z-roll in-plane rotation)
    //             -> headCalibrationGroup (Y-yaw turn + X-pitch nod)
    //                -> headScaleGroup (proportional 3D scale)
    const headPositionGroup = new THREE.Group();
    const headRollGroup = new THREE.Group();
    const headCalibrationGroup = new THREE.Group();
    const headScaleGroup = new THREE.Group();

    headCalibrationGroup.add(headScaleGroup);
    headRollGroup.add(headCalibrationGroup);
    headPositionGroup.add(headRollGroup);
    headPositionGroup.visible = false;
    scene.add(headPositionGroup);

    // Build Procedural Safety Helmet
    const helmetModel = createSafetyHelmet();
    helmetWidthUnitsRef.current = measureModel(helmetModel).x || 2.1;
    preparePpeModel(helmetModel); // renderOrder 1 + casts shadows
    headScaleGroup.add(helmetModel);

    // Head + neck occluder lives in the same local space as the helmet
    headScaleGroup.add(occluders.head);

    threeRef.current = {
      renderer,
      scene,
      camera,
      occluders,
      shoulderSphereMesh,
      shoulderSphereGeo,
      shoulderSphereMat,
      headPositionGroup,
      headRollGroup,
      headCalibrationGroup,
      headScaleGroup,
      helmetModel,
    };

    onModelLoadedRef.current?.();

    let rafId: number;

    function renderLoop(now: number) {
      rafId = requestAnimationFrame(renderLoop);

      const three = threeRef.current;
      if (!three) return;

      const currentDims = dimsRef.current;
      const isVisible = visibleRef.current;
      const isRunning = isLiveRef.current;
      const mode = displayModeRef.current;
      const calib = calibrationRef.current || DEFAULT_CALIBRATION;

      if (!isVisible || !isRunning || currentDims.width <= 0 || currentDims.height <= 0) {
        if (three.shoulderSphereMesh.visible || three.headPositionGroup.visible) {
          three.shoulderSphereMesh.visible = false;
          three.headPositionGroup.visible = false;
          hasPreviousHeadPosRef.current = false;
          hasPreviousShoulderPosRef.current = false;
          three.renderer.render(three.scene, three.camera);
        }
        return;
      }

      // World units per canvas pixel at the working plane
      const wpp = worldPerPixel(three.camera, currentDims.height);

      // Delta time calculation
      let dt = 0.016;
      if (lastTimeRef.current > 0) {
        dt = (now - lastTimeRef.current) / 1000;
      }
      lastTimeRef.current = now;
      const dtClamped = Math.max(0.001, Math.min(dt, 0.1));

      // Configure item visibility based on display mode
      const showHelmet = mode === "helmet" || mode === "full_ppe";
      const showSphere = mode === "sphere";

      three.helmetModel.visible = showHelmet;

      // ======================================================================
      // 1. HEAD PPE TRACKING (360° SAFETY HELMET)
      // ======================================================================
      const headAnchor = headAnchorRefCurrent.current?.current;

      if (showHelmet && headAnchor && headAnchor.valid) {
        // Target position: unproject the 2D landmark onto the working plane
        uvToWorld(three.camera, headAnchor.u, headAnchor.v, PLANE_Z, tmpWorld);
        const targetHeadPos: Point2D = {
          x: tmpWorld.x,
          y: tmpWorld.y + (calib.verticalOffsetPx || 0) * wpp,
        };

        // Scale in WORLD units from the measured cranial width
        const headWidthPx = headAnchor.widthNormalized * currentDims.width;
        const baseScale = (headWidthPx * wpp * HELMET_FIT.widthRatio) / helmetWidthUnitsRef.current;
        const targetScale = Math.max(10 * wpp, baseScale * (calib.scaleMultiplier || 1.0));

        // ---- HEAD ROTATION --------------------------------------------------
        const bodyForHead = bodyAnchorRefCurrent.current?.current;
        const bodyOk = !!bodyForHead && bodyForHead.valid;
        bodyYawQ.setFromAxisAngle(Y_AXIS, bodyOk ? bodyForHead.yawRadians : 0);

        if (headAnchor.faceTracked && headAnchor.faceQuat) {
          const [qx, qy, qz, qw] = headAnchor.faceQuat;
          targetQ.set(qx, qy, qz, qw);
          if (bodyOk) {
            faceOffsetQuatRef.current.copy(bodyYawQ).invert().multiply(targetQ);
            hasFaceOffsetRef.current = true;
          }
          lastFaceSeenRef.current = now;
        } else if (bodyOk && hasFaceOffsetRef.current) {
          const fade = THREE.MathUtils.clamp(1 - (now - lastFaceSeenRef.current) / FACE_LOST_FADE_MS, 0, 1);
          offsetQ.identity().slerp(faceOffsetQuatRef.current, fade);
          targetQ.copy(bodyYawQ).multiply(offsetQ);
        } else {
          poseEuler.set(headAnchor.pitchRadians, headAnchor.yawRadians, headAnchor.rollRadians, "ZXY");
          targetQ.setFromEuler(poseEuler);
        }

        // Calibration pitch trim
        targetQ.multiply(
          pitchOffsetQ.setFromAxisAngle(X_AXIS, THREE.MathUtils.degToRad(calib.pitchDeg ?? 0))
        );

        // Velocity-adaptive smoothing
        let dynamicTau = 0.055;
        if (hasPreviousHeadPosRef.current) {
          const distPx =
            Math.hypot(
              targetHeadPos.x - smoothedHeadPosRef.current.x,
              targetHeadPos.y - smoothedHeadPosRef.current.y
            ) / wpp;
          const velocity = distPx / dtClamped;
          dynamicTau = Math.max(0.025, Math.min(0.075, 0.075 - (velocity / 300) * 0.050));
        }
        const alpha = computeSmoothingAlpha(dtClamped, dynamicTau);

        if (!hasPreviousHeadPosRef.current) {
          smoothedHeadPosRef.current = { x: targetHeadPos.x, y: targetHeadPos.y };
          smoothedHeadScaleRef.current = targetScale;
          smoothedHeadQuatRef.current.copy(targetQ);
          hasPreviousHeadPosRef.current = true;
        } else {
          smoothedHeadPosRef.current = smoothPoint2D(smoothedHeadPosRef.current, targetHeadPos, alpha);
          smoothedHeadScaleRef.current += (targetScale - smoothedHeadScaleRef.current) * alpha;
          smoothedHeadQuatRef.current.slerp(targetQ, alpha);
        }

        three.headPositionGroup.position.set(
          smoothedHeadPosRef.current.x,
          smoothedHeadPosRef.current.y,
          PLANE_Z + (calib.depthOffsetPx || 0) * wpp
        );

        three.headPositionGroup.quaternion.copy(smoothedHeadQuatRef.current);
        three.headRollGroup.rotation.set(0, 0, 0);
        three.headCalibrationGroup.rotation.set(0, 0, 0);

        three.headScaleGroup.scale.set(
          smoothedHeadScaleRef.current,
          smoothedHeadScaleRef.current,
          smoothedHeadScaleRef.current
        );

        three.headPositionGroup.visible = true;

        // Telemetry update
        if (now - lastTelemetryUpdateRef.current > 100) {
          lastTelemetryUpdateRef.current = now;
          poseEuler.setFromQuaternion(smoothedHeadQuatRef.current, "ZXY");
          onMotionTelemetryRef.current?.({
            rollDeg: Math.round(THREE.MathUtils.radToDeg(poseEuler.z) * 10) / 10,
            yawDeg: Math.round(THREE.MathUtils.radToDeg(poseEuler.y) * 10) / 10,
            pitchDeg: Math.round(THREE.MathUtils.radToDeg(poseEuler.x) * 10) / 10,
            isFacingBack: headAnchor.isFacingBack,
            headWidthPx: Math.round(headWidthPx),
            scaleFactor: Math.round((smoothedHeadScaleRef.current / wpp) * 10) / 10,
          });
        }
      } else {
        three.headPositionGroup.visible = false;
        hasPreviousHeadPosRef.current = false;
      }

      // ======================================================================
      // 2. SHOULDER SPHERE REFERENCE TRACKING
      // ======================================================================
      const shoulderAnchor = shoulderAnchorRefCurrent.current?.current;

      if (showSphere && shoulderAnchor && shoulderAnchor.valid) {
        uvToWorld(three.camera, shoulderAnchor.u, shoulderAnchor.v, PLANE_Z, tmpWorld);
        const targetShoulderPos: Point2D = { x: tmpWorld.x, y: tmpWorld.y };

        const alphaSphere = computeSmoothingAlpha(dtClamped, 0.08);

        if (!hasPreviousShoulderPosRef.current) {
          smoothedShoulderPosRef.current = { x: targetShoulderPos.x, y: targetShoulderPos.y };
          hasPreviousShoulderPosRef.current = true;
        } else {
          smoothedShoulderPosRef.current = smoothPoint2D(
            smoothedShoulderPosRef.current,
            targetShoulderPos,
            alphaSphere
          );
        }

        three.shoulderSphereMesh.position.set(
          smoothedShoulderPosRef.current.x,
          smoothedShoulderPosRef.current.y,
          PLANE_Z
        );
        const sphereRadiusWorld = 18 * wpp;
        three.shoulderSphereMesh.scale.set(sphereRadiusWorld, sphereRadiusWorld, sphereRadiusWorld);
        three.shoulderSphereMesh.rotation.y += 0.02;
        three.shoulderSphereMesh.visible = true;
      } else {
        three.shoulderSphereMesh.visible = false;
        hasPreviousShoulderPosRef.current = false;
      }

      three.renderer.render(three.scene, three.camera);
    }

    rafId = requestAnimationFrame(renderLoop);

    return () => {
      cancelAnimationFrame(rafId);
      shoulderSphereGeo.dispose();
      shoulderSphereMat.dispose();
      occluders.dispose();
      renderer.dispose();
      threeRef.current = null;
    };
  }, []); // Run ONCE on mount!

  // Toggle occluder view for alignment
  useEffect(() => {
    threeRef.current?.occluders.setDebug(debugOccluders);
  }, [debugOccluders]);

  // Handle display resize and DPR adjustments
  useEffect(() => {
    const three = threeRef.current;
    if (!three || width <= 0 || height <= 0) return;

    const { renderer, camera } = three;

    resizePerspectiveCamera(camera, width, height);

    renderer.setSize(width, height, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  }, [width, height]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none"
      aria-hidden="true"
    />
  );
}
