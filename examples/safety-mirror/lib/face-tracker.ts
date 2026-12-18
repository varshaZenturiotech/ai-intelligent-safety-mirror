/**
 * face-tracker.ts — FaceLandmarker wrapper that returns the head's 3D rotation.
 *
 * MediaPipe gives a 4x4 "facial transformation matrix" (canonical face -> detected face).
 * That matrix contains rotation, translation AND a uniform scale (the canonical face is in cm),
 * so we DECOMPOSE it. Feeding it to Quaternion.setFromRotationMatrix would be wrong.
 * Only the rotation is used; position and size still come from your pose/head anchor.
 *
 * Needs the model file at  public/mediapipe/models/face_landmarker.task
 * If it is missing, createFaceTracker() returns null and the app keeps using pose-only tracking.
 */
import * as THREE from "three";
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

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

type VisionFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

export const FACE_MODEL_PATH = "/mediapipe/models/face_landmarker.task";

/**
 * Tuning knobs. The matrix is applied in raw (un-mirrored) camera space, same as pose
 * landmarks, because video and Three.js canvas share one CSS-mirrored wrapper (transform: scaleX(-1)).
 * All invert flags are false by default so yaw, pitch, and roll match natural mirror reflection.
 */
export const FACE_TUNING = {
  fixDeg: { x: 0, y: 0, z: 0 },
  invertYaw: false,
  invertPitch: false,
  invertRoll: false,
  minFaceDetectionConfidence: 0.5,
  minFacePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
};

export interface FaceReading {
  /** Head rotation as [x, y, z, w], Three.js convention. */
  quaternion: [number, number, number, number];
}

export interface FaceTracker {
  detect(video: HTMLVideoElement, timestampMs: number): FaceReading | null;
  close(): void;
}

export async function createFaceTracker(vision: VisionFileset): Promise<FaceTracker | null> {
  const make = (delegate: "GPU" | "CPU") =>
    FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: FACE_MODEL_PATH, delegate },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: FACE_TUNING.minFaceDetectionConfidence,
      minFacePresenceConfidence: FACE_TUNING.minFacePresenceConfidence,
      minTrackingConfidence: FACE_TUNING.minTrackingConfidence,
    });

  let landmarker: FaceLandmarker;
  try {
    landmarker = await make("GPU");
  } catch (gpuErr) {
    console.warn("FaceLandmarker GPU init failed, trying CPU:", gpuErr);
    try {
      landmarker = await make("CPU");
    } catch (cpuErr) {
      console.warn(
        `FaceLandmarker unavailable (is ${FACE_MODEL_PATH} present?). Falling back to pose-only head tracking.`,
        cpuErr
      );
      return null;
    }
  }

  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const fixQ = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(FACE_TUNING.fixDeg.x),
      THREE.MathUtils.degToRad(FACE_TUNING.fixDeg.y),
      THREE.MathUtils.degToRad(FACE_TUNING.fixDeg.z)
    )
  );
  const needsFlip = FACE_TUNING.invertYaw || FACE_TUNING.invertPitch || FACE_TUNING.invertRoll;

  let lastTimestamp = -1;

  return {
    detect(video, timestampMs) {
      if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        return null;
      }

      // MediaPipe requires strictly monotonically increasing timestamps in VIDEO mode
      const safeTimestamp = timestampMs <= lastTimestamp ? lastTimestamp + 1 : timestampMs;
      lastTimestamp = safeTimestamp;

      try {
        const result = landmarker.detectForVideo(video, safeTimestamp);
        const m = result.facialTransformationMatrixes?.[0];
        if (!m || !result.faceLandmarks || result.faceLandmarks.length === 0) return null;

        mat.fromArray(m.data); // MediaPipe matrices are column-major, like Three.js
        mat.decompose(pos, quat, scl);
        if (![quat.x, quat.y, quat.z, quat.w].every(Number.isFinite) || scl.x < 1e-4) return null;
        quat.normalize();

        if (needsFlip) {
          euler.setFromQuaternion(quat, "ZXY"); // x = pitch, y = yaw, z = roll
          if (FACE_TUNING.invertPitch) euler.x = -euler.x;
          if (FACE_TUNING.invertYaw) euler.y = -euler.y;
          if (FACE_TUNING.invertRoll) euler.z = -euler.z;
          quat.setFromEuler(euler);
        }
        quat.multiply(fixQ);

        return { quaternion: [quat.x, quat.y, quat.z, quat.w] };
      } catch (err) {
        return null;
      }
    },
    close() {
      landmarker.close();
    },
  };
}