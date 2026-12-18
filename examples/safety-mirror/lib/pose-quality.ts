import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

export type TrackingStatus =
  | "idle"
  | "model loading"
  | "no pose"
  | "partial/uncertain body"
  | "tracking ready"
  | "tracking error";

export interface TrackingMetrics {
  inferenceTimeMs: number;
  processingFps: number;
}

export interface TrackingConfig {
  visibilityThreshold: number;
  minPresenceConfidence: number;
}

export const DEFAULT_TRACKING_CONFIG: TrackingConfig = {
  visibilityThreshold: 0.5,
  minPresenceConfidence: 0.5,
};

export interface LandmarkReadiness {
  head: boolean;
  shoulders: boolean;
  hips: boolean;
  knees: boolean;
  ankles: boolean;
  overallReady: boolean;
  guidance: string;
}

// Landmark index constants
export const POSE_LANDMARKS = {
  NOSE: 0,
  LEFT_EYE_INNER: 1,
  LEFT_EYE: 2,
  LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4,
  RIGHT_EYE: 5,
  RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

/**
 * Validates a single landmark point:
 * 1. Coordinates must be finite numbers.
 * 2. Coordinates must be within normalized image bounds [0.0, 1.0].
 * 3. Visibility score must meet or exceed the threshold.
 */
export function isValidLandmark(
  lm: NormalizedLandmark | undefined,
  minVisibility: number
): boolean {
  if (!lm) return false;
  if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y) || !Number.isFinite(lm.z)) {
    return false;
  }
  // Image boundary check
  if (lm.x < 0 || lm.x > 1 || lm.y < 0 || lm.y > 1) {
    return false;
  }
  // Visibility confidence check (if reported by model)
  if (typeof lm.visibility === "number" && lm.visibility < minVisibility) {
    return false;
  }
  return true;
}

/**
 * Evaluates whether key full-body landmarks (head, shoulders, hips, knees, ankles)
 * are sufficiently detected and in-frame for safety-awareness positioning.
 *
 * NOTE: This is a front-facing visual awareness heuristic, NOT a safety certification
 * or personal protective equipment (PPE) compliance check.
 */
export function evaluatePoseReadiness(
  landmarks: NormalizedLandmark[] | undefined,
  config: TrackingConfig = DEFAULT_TRACKING_CONFIG
): LandmarkReadiness {
  if (!landmarks || landmarks.length === 0) {
    return {
      head: false,
      shoulders: false,
      hips: false,
      knees: false,
      ankles: false,
      overallReady: false,
      guidance: "Step in front of the mirror to begin tracking.",
    };
  }

  const { visibilityThreshold } = config;

  // Head check: nose or ears/eyes
  const headValid =
    isValidLandmark(landmarks[POSE_LANDMARKS.NOSE], visibilityThreshold) ||
    (isValidLandmark(landmarks[POSE_LANDMARKS.LEFT_EYE], visibilityThreshold) &&
      isValidLandmark(landmarks[POSE_LANDMARKS.RIGHT_EYE], visibilityThreshold));

  // Shoulders check: both shoulders should be in-frame
  const shouldersValid =
    isValidLandmark(landmarks[POSE_LANDMARKS.LEFT_SHOULDER], visibilityThreshold) &&
    isValidLandmark(landmarks[POSE_LANDMARKS.RIGHT_SHOULDER], visibilityThreshold);

  // Hips check
  const hipsValid =
    isValidLandmark(landmarks[POSE_LANDMARKS.LEFT_HIP], visibilityThreshold) &&
    isValidLandmark(landmarks[POSE_LANDMARKS.RIGHT_HIP], visibilityThreshold);

  // Knees check
  const kneesValid =
    isValidLandmark(landmarks[POSE_LANDMARKS.LEFT_KNEE], visibilityThreshold) &&
    isValidLandmark(landmarks[POSE_LANDMARKS.RIGHT_KNEE], visibilityThreshold);

  // Ankles check
  const anklesValid =
    isValidLandmark(landmarks[POSE_LANDMARKS.LEFT_ANKLE], visibilityThreshold) &&
    isValidLandmark(landmarks[POSE_LANDMARKS.RIGHT_ANKLE], visibilityThreshold);

  const overallReady = headValid && shouldersValid && hipsValid && kneesValid && anklesValid;

  let guidance = "Tracking Ready — Stand facing the mirror";
  if (!overallReady) {
    if (!headValid) {
      guidance = "Step back or adjust camera: head must be visible in frame";
    } else if (!shouldersValid || !hipsValid) {
      guidance = "Center your upper body and torso within the mirror frame";
    } else if (!kneesValid || !anklesValid) {
      guidance = "Step back until full legs and feet are visible";
    } else {
      guidance = "Position your full body inside the mirror frame";
    }
  }

  return {
    head: headValid,
    shoulders: shouldersValid,
    hips: hipsValid,
    knees: kneesValid,
    ankles: anklesValid,
    overallReady,
    guidance,
  };
}
