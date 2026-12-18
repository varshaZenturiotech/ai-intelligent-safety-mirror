"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  PoseLandmarker,
  FilesetResolver,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import {
  type TrackingStatus,
  type TrackingMetrics,
  type TrackingConfig,
  type LandmarkReadiness,
  DEFAULT_TRACKING_CONFIG,
  evaluatePoseReadiness,
  isValidLandmark,
} from "../lib/pose-quality";
import {
  calculateShoulderAnchor,
  calculateHeadAnchor,
  calculateBodyAnchor,
  type ShoulderAnchor,
  type HeadAnchor,
  type BodyAnchor,
  INVALID_SHOULDER_ANCHOR,
  INVALID_HEAD_ANCHOR,
  INVALID_BODY_ANCHOR,
} from "../lib/anchor-calc";
import { createFaceTracker, type FaceTracker, type FaceReading } from "../lib/face-tracker";
import { BodyYawEstimator, refineBodyAnchor } from "../lib/body-orientation";

// Suppress Emscripten / WebAssembly stderr diagnostic messages (e.g. TFLite XNNPACK delegate INFO)
// from triggering Next.js dev error overlay.
if (typeof window !== "undefined") {
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    const msg = typeof args[0] === "string" ? args[0] : "";
    if (
      msg.includes("XNNPACK delegate") ||
      msg.includes("INFO: Created TensorFlow Lite") ||
      msg.startsWith("INFO:") ||
      msg.includes("landmark_projection_calculator") ||
      msg.includes("Using NORM_RECT without IMAGE_DIMENSIONS") ||
      msg.includes("OpenGL error checking is disabled") ||
      msg.includes("gl_context.cc")
    ) {
      console.info(...args);
      return;
    }
    originalError.apply(console, args as [unknown, ...unknown[]]);
  };
}

interface UsePoseLandmarkerOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  isCameraRunning: boolean;
  showSkeleton: boolean;
  config?: TrackingConfig;
}

export function usePoseLandmarker({
  videoRef,
  canvasRef,
  isCameraRunning,
  showSkeleton,
  config = DEFAULT_TRACKING_CONFIG,
}: UsePoseLandmarkerOptions) {
  const [trackingStatus, setTrackingStatus] = useState<TrackingStatus>("idle");
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<LandmarkReadiness>(() =>
    evaluatePoseReadiness(undefined, config)
  );
  const [metrics, setMetrics] = useState<TrackingMetrics>({
    inferenceTimeMs: 0,
    processingFps: 0,
  });

  // Track isCameraRunning in a ref so model loading can read it without re-running
  const isCameraRunningRef = useRef<boolean>(isCameraRunning);
  useEffect(() => {
    isCameraRunningRef.current = isCameraRunning;
  }, [isCameraRunning]);

  // MediaPipe landmarker instance ref
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  // FaceLandmarker runs alongside pose and supplies the 3D head rotation (optional: null if its model is missing)
  const faceTrackerRef = useRef<FaceTracker | null>(null);
  const faceErrorLoggedRef = useRef<boolean>(false);
  const isModelReadyRef = useRef<boolean>(false);
  const initGenRef = useRef<number>(0);

  // Inference loop control refs
  const loopGenRef = useRef<number>(0);
  const isProcessingRef = useRef<boolean>(false);
  const lastTimestampRef = useRef<number>(0);
  const lastProcessedTimeRef = useRef<number>(0);

  // Performance metrics tracking refs
  const frameTimesRef = useRef<number[]>([]);
  const lastUiUpdateRef = useRef<number>(0);

  // Keep latest landmarks and anchors in refs for consumers without React re-renders
  const latestLandmarksRef = useRef<NormalizedLandmark[] | null>(null);
  const latestAnchorRef = useRef<ShoulderAnchor>(INVALID_SHOULDER_ANCHOR);
  const latestHeadAnchorRef = useRef<HeadAnchor>(INVALID_HEAD_ANCHOR);
  const latestBodyAnchorRef = useRef<BodyAnchor>(INVALID_BODY_ANCHOR);

  // Clear 2D overlay canvas
  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, [canvasRef]);

  // Model Initialization: Load once on mount from locally served assets
  useEffect(() => {
    let active = true;
    const thisInitGen = ++initGenRef.current;

    async function loadModel() {
      if (isCameraRunningRef.current) {
        setTrackingStatus("model loading");
      }
      setTrackingError(null);

      try {
        // Load WASM files locally from /mediapipe/wasm
        const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
        if (!active || thisInitGen !== initGenRef.current) return;

        let landmarker: PoseLandmarker;
        try {
          // Attempt GPU delegate first
          landmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: "/mediapipe/models/pose_landmarker_lite.task",
              delegate: "GPU",
            },
            runningMode: "VIDEO",
            numPoses: 1,
          });
        } catch (gpuErr) {
          console.warn("GPU delegate initialization failed, falling back to CPU:", gpuErr);
          if (!active || thisInitGen !== initGenRef.current) return;

          // Fallback to CPU delegate if GPU is not available
          landmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: "/mediapipe/models/pose_landmarker_lite.task",
              delegate: "CPU",
            },
            runningMode: "VIDEO",
            numPoses: 1,
          });
        }

        if (!active || thisInitGen !== initGenRef.current) {
          landmarker.close();
          return;
        }

        // Face rotation tracker (never blocks pose tracking if it fails to load)
        const faceTracker = await createFaceTracker(vision);
        if (!active || thisInitGen !== initGenRef.current) {
          faceTracker?.close();
          landmarker.close();
          return;
        }
        faceTrackerRef.current = faceTracker;

        landmarkerRef.current = landmarker;
        isModelReadyRef.current = true;

        // If camera is already active, immediately transition to "no pose"
        if (isCameraRunningRef.current) {
          setTrackingStatus("no pose");
        } else {
          setTrackingStatus("idle");
        }
      } catch (err) {
        if (!active || thisInitGen !== initGenRef.current) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Failed to initialize MediaPipe Pose Landmarker.";
        console.error("MediaPipe initialization error:", err);
        setTrackingError(msg);
        setTrackingStatus("tracking error");
      }
    }

    loadModel();

    return () => {
      active = false;
      initGenRef.current++;
      isModelReadyRef.current = false;
      if (landmarkerRef.current) {
        landmarkerRef.current.close();
        landmarkerRef.current = null;
      }
      if (faceTrackerRef.current) {
        faceTrackerRef.current.close();
        faceTrackerRef.current = null;
      }
    };
  }, []);

  // Main Tracking & Inference Loop
  useEffect(() => {
    if (!isCameraRunning) {
      // Invalidate loop and clear state
      loopGenRef.current++;
      latestLandmarksRef.current = null;
      latestAnchorRef.current = INVALID_SHOULDER_ANCHOR;
      latestHeadAnchorRef.current = INVALID_HEAD_ANCHOR;
      latestBodyAnchorRef.current = INVALID_BODY_ANCHOR;
      clearCanvas();
      setTrackingStatus("idle");
      setReadiness(evaluatePoseReadiness(undefined, config));
      setMetrics({ inferenceTimeMs: 0, processingFps: 0 });
      return;
    }

    // Camera is running: set initial state based on model readiness
    if (isModelReadyRef.current) {
      setTrackingStatus("no pose");
    } else {
      setTrackingStatus("model loading");
    }

    const currentLoopGen = ++loopGenRef.current;
    // Holds front/back state + last yaw between frames (reset when the camera restarts)
    const bodyYawEstimator = new BodyYawEstimator();
    let rvfcId: number | null = null;
    let rafId: number | null = null;

    // Drawing helper
    function drawOverlay(landmarks: NormalizedLandmark[] | null, isReady: boolean) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;

      if (width === 0 || height === 0) return;

      // Ensure internal resolution matches client display size & DPR
      const targetCanvasWidth = Math.round(width * dpr);
      const targetCanvasHeight = Math.round(height * dpr);
      if (canvas.width !== targetCanvasWidth || canvas.height !== targetCanvasHeight) {
        canvas.width = targetCanvasWidth;
        canvas.height = targetCanvasHeight;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      if (!showSkeleton || !landmarks || landmarks.length === 0) {
        ctx.restore();
        return;
      }

      // Draw skeleton connections
      const connections = PoseLandmarker.POSE_CONNECTIONS;
      ctx.lineWidth = isReady ? 2.5 : 1.75;
      ctx.strokeStyle = isReady ? "#34d399" : "#fbbf24"; // emerald-400 / amber-400

      for (const conn of connections) {
        const p1 = landmarks[conn.start];
        const p2 = landmarks[conn.end];
        if (
          isValidLandmark(p1, config.visibilityThreshold) &&
          isValidLandmark(p2, config.visibilityThreshold)
        ) {
          ctx.beginPath();
          ctx.moveTo(p1.x * width, p1.y * height);
          ctx.lineTo(p2.x * width, p2.y * height);
          ctx.stroke();
        }
      }

      // Draw landmark joints
      for (const lm of landmarks) {
        if (isValidLandmark(lm, config.visibilityThreshold)) {
          const cx = lm.x * width;
          const cy = lm.y * height;

          ctx.beginPath();
          ctx.arc(cx, cy, isReady ? 3.5 : 2.5, 0, 2 * Math.PI);
          ctx.fillStyle = isReady ? "#ffffff" : "#fef3c7";
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = isReady ? "#065f46" : "#78350f";
          ctx.stroke();
        }
      }

      ctx.restore();
    }

    // Step function called for each new video frame
    function processFrame(now: number) {
      if (currentLoopGen !== loopGenRef.current) return;

      const currentVideo = videoRef.current;
      const landmarker = landmarkerRef.current;

      // Video must have valid dimensions and active data
      if (
        !currentVideo ||
        !landmarker ||
        !isModelReadyRef.current ||
        currentVideo.readyState < 2 ||
        currentVideo.videoWidth === 0 ||
        currentVideo.videoHeight === 0
      ) {
        scheduleNextFrame();
        return;
      }

      // Prevent overlapping detection calls
      if (isProcessingRef.current) {
        scheduleNextFrame();
        return;
      }

      isProcessingRef.current = true;
      const inferenceStartTime = performance.now();

      try {
        // Enforce strictly increasing timestamps for VIDEO mode
        let timestamp = performance.now();
        if (timestamp <= lastTimestampRef.current) {
          timestamp = lastTimestampRef.current + 1;
        }
        lastTimestampRef.current = timestamp;

        // Perform detection
        const result = landmarker.detectForVideo(currentVideo, timestamp);
        const elapsed = performance.now() - inferenceStartTime;

        // FPS tracking
        if (lastProcessedTimeRef.current > 0) {
          const delta = timestamp - lastProcessedTimeRef.current;
          if (delta > 0) {
            frameTimesRef.current.push(delta);
            if (frameTimesRef.current.length > 20) {
              frameTimesRef.current.shift();
            }
          }
        }
        lastProcessedTimeRef.current = timestamp;

        const hasPoses = result.landmarks && result.landmarks.length > 0;
        const currentLandmarks = hasPoses ? result.landmarks[0] : null;
        latestLandmarksRef.current = currentLandmarks;

        // Compute anchors for 3D overlay (independent of full-body readiness)
        const anchor = calculateShoulderAnchor(currentLandmarks, config.visibilityThreshold);
        latestAnchorRef.current = anchor;

        const videoAspect =
          currentVideo.videoWidth > 0 && currentVideo.videoHeight > 0
            ? currentVideo.videoWidth / currentVideo.videoHeight
            : 4 / 3;
        // Head rotation from FaceLandmarker (same frame + timestamp). null when the face is lost,
        // e.g. when the user turns past ~60-70 degrees or faces away: the overlay then falls back to pose.
        let faceReading: FaceReading | null = null;
        const faceTracker = faceTrackerRef.current;
        if (faceTracker) {
          try {
            faceReading = faceTracker.detect(currentVideo, timestamp);
          } catch (faceErr) {
            if (!faceErrorLoggedRef.current) {
              faceErrorLoggedRef.current = true;
              console.warn("Face detection error (pose-only fallback continues):", faceErr);
            }
          }
        }

        // Body anchor: 2D position from normalized landmarks, yaw + facing from metric WORLD landmarks
        const baseBody = calculateBodyAnchor(currentLandmarks, config.visibilityThreshold, videoAspect);
        let bodyAnchor = baseBody;
        if (baseBody.valid) {
          const world = result.worldLandmarks && result.worldLandmarks.length > 0 ? result.worldLandmarks[0] : null;
          const noseVis = currentLandmarks && currentLandmarks[0] ? currentLandmarks[0].visibility ?? 0 : 0;
          const orientation = bodyYawEstimator.update(world, {
            frontVisible: faceReading !== null || noseVis >= 0.5,
            backConfident: faceReading === null && noseVis < 0.3,
          });
          // If world landmarks are unavailable this frame, the 2D yaw from calculateBodyAnchor is kept
          if (orientation) bodyAnchor = refineBodyAnchor(baseBody, orientation, videoAspect);
        } else {
          bodyYawEstimator.reset();
        }
        latestBodyAnchorRef.current = bodyAnchor;

        // Head anchor uses the refined body so head and torso agree on yaw / front / back
        const poseHeadAnchor = calculateHeadAnchor(
          currentLandmarks,
          config.visibilityThreshold,
          videoAspect,
          bodyAnchor
        );
        const headAnchor: HeadAnchor = poseHeadAnchor.valid
          ? {
              ...poseHeadAnchor,
              faceQuat: faceReading ? faceReading.quaternion : null,
              faceTracked: faceReading !== null,
            }
          : poseHeadAnchor;
        latestHeadAnchorRef.current = headAnchor;

        // Evaluate readiness
        const poseReadiness = evaluatePoseReadiness(
          currentLandmarks || undefined,
          config
        );

        // Determine tracking quality state
        let nextStatus: TrackingStatus = "no pose";
        if (hasPoses) {
          nextStatus = poseReadiness.overallReady
            ? "tracking ready"
            : "partial/uncertain body";
        }

        // Draw overlay immediately on frame
        drawOverlay(currentLandmarks, poseReadiness.overallReady);

        // Update status immediately so badges and guidance react without lag
        setTrackingStatus(nextStatus);
        setReadiness(poseReadiness);

        // Throttle numeric metrics (FPS, inference ms) to ~4Hz to prevent UI overhead
        if (now - lastUiUpdateRef.current > 250) {
          lastUiUpdateRef.current = now;

          let avgFps = 0;
          if (frameTimesRef.current.length > 0) {
            const avgDelta =
              frameTimesRef.current.reduce((a, b) => a + b, 0) /
              frameTimesRef.current.length;
            avgFps = avgDelta > 0 ? Math.round(1000 / avgDelta) : 0;
          }

          setMetrics({
            inferenceTimeMs: Math.round(elapsed * 10) / 10,
            processingFps: avgFps,
          });
        }
      } catch (err) {
        console.error("Pose detection inference error:", err);
        setTrackingError("Error during pose inference.");
        setTrackingStatus("tracking error");
      } finally {
        isProcessingRef.current = false;
        scheduleNextFrame();
      }
    }

    // Schedule next frame using requestVideoFrameCallback when available (Chrome, Edge), fallback to rAF (Firefox, Safari)
    function scheduleNextFrame() {
      if (currentLoopGen !== loopGenRef.current) return;

      const currentVideo = videoRef.current;
      if (
        currentVideo &&
        "requestVideoFrameCallback" in currentVideo
      ) {
        rvfcId = (
          currentVideo as HTMLVideoElement & {
            requestVideoFrameCallback: (
              cb: (now: number, metadata: unknown) => void
            ) => number;
          }
        ).requestVideoFrameCallback((now) => {
          processFrame(now);
        });
      } else {
        rafId = requestAnimationFrame((now) => {
          processFrame(now);
        });
      }
    }

    // Start loop
    scheduleNextFrame();

    return () => {
      loopGenRef.current++;
      if (
        rvfcId !== null &&
        videoRef.current &&
        "cancelVideoFrameCallback" in videoRef.current
      ) {
        (
          videoRef.current as HTMLVideoElement & {
            cancelVideoFrameCallback: (id: number) => void;
          }
        ).cancelVideoFrameCallback(rvfcId);
      }
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      clearCanvas();
    };
  }, [isCameraRunning, showSkeleton, config, videoRef, canvasRef, clearCanvas]);

  return {
    trackingStatus,
    trackingError,
    readiness,
    metrics,
    latestLandmarksRef,
    latestAnchorRef,
    latestHeadAnchorRef,
    latestBodyAnchorRef,
  };
}