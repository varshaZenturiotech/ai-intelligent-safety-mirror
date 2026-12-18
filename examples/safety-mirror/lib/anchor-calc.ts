import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { POSE_LANDMARKS, isValidLandmark } from "./pose-quality";
import { HELMET_FIT } from "./helmet-fit";

export interface ShoulderAnchor {
  valid: boolean;
  u: number; // Normalized horizontal center [0.0, 1.0]
  v: number; // Normalized vertical center [0.0, 1.0]
  spanNormalized: number; // Euclidean distance between shoulders in normalized space
  visibility: number; // Minimum visibility of the two shoulders
}

export const INVALID_SHOULDER_ANCHOR: ShoulderAnchor = {
  valid: false,
  u: 0.5,
  v: 0.5,
  spanNormalized: 0,
  visibility: 0,
};

export interface HeadAnchor {
  valid: boolean;
  u: number; // Normalized horizontal center [0.0, 1.0]
  v: number; // Normalized vertical position of the helmet rim / brow level
  widthNormalized: number; // Estimated head width as a fraction of image width
  rollRadians: number; // In-plane roll angle for Three.js rotation.z (radians)
  yawRadians: number; // Continuous 360° yaw angle for Three.js rotation.y (radians, -PI to +PI)
  pitchRadians: number; // Pitch angle for Three.js rotation.x (radians, -PI/2 to +PI/2)
  isFacingBack: boolean; // True when the person's back is turned to the camera
  visibility: number; // Quality / visibility confidence
  /** Head rotation [x, y, z, w] from FaceLandmarker's 4x4 matrix; null when the face is not tracked. */
  faceQuat: [number, number, number, number] | null;
  faceTracked: boolean; // True when faceQuat is fresh this frame
}

export const INVALID_HEAD_ANCHOR: HeadAnchor = {
  valid: false,
  u: 0.5,
  v: 0.5,
  widthNormalized: 0,
  rollRadians: 0,
  yawRadians: 0,
  pitchRadians: 0,
  isFacingBack: false,
  visibility: 0,
  faceQuat: null,
  faceTracked: false,
};

export interface BodyAnchor {
  valid: boolean;
  midU: number; // Torso center horizontal
  midV: number; // Torso center vertical
  shoulderMidU: number;
  shoulderMidV: number;
  hipMidU: number;
  hipMidV: number;
  shoulderWidth: number;
  torsoHeight: number;
  yawRadians: number; // 360° body yaw
  rollRadians: number; // Torso roll
  pitchRadians: number;
  isFacingBack: boolean;
  visibility: number;
  /** Shoulder width de-foreshortened for yaw (normalized by image width). Use this to scale the harness. */
  trueShoulderWidth: number;
}

export const INVALID_BODY_ANCHOR: BodyAnchor = {
  valid: false,
  midU: 0.5,
  midV: 0.5,
  shoulderMidU: 0.5,
  shoulderMidV: 0.4,
  hipMidU: 0.5,
  hipMidV: 0.8,
  shoulderWidth: 0,
  torsoHeight: 0,
  yawRadians: 0,
  rollRadians: 0,
  pitchRadians: 0,
  isFacingBack: false,
  visibility: 0,
  trueShoulderWidth: 0,
};

/**
 * Calculates the midpoint anchor between the left shoulder (landmark 11)
 * and right shoulder (landmark 12).
 */
export function calculateShoulderAnchor(
  landmarks: NormalizedLandmark[] | undefined | null,
  minVisibility = 0.4
): ShoulderAnchor {
  if (!landmarks || landmarks.length < 13) {
    return INVALID_SHOULDER_ANCHOR;
  }

  const leftShoulder = landmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rightShoulder = landmarks[POSE_LANDMARKS.RIGHT_SHOULDER];

  const leftValid = isValidLandmark(leftShoulder, minVisibility);
  const rightValid = isValidLandmark(rightShoulder, minVisibility);

  if (!leftValid || !rightValid) {
    return INVALID_SHOULDER_ANCHOR;
  }

  const u = (leftShoulder.x + rightShoulder.x) / 2;
  const v = (leftShoulder.y + rightShoulder.y) / 2;

  const dx = rightShoulder.x - leftShoulder.x;
  const dy = rightShoulder.y - leftShoulder.y;
  const spanNormalized = Math.sqrt(dx * dx + dy * dy);

  const leftVis = typeof leftShoulder.visibility === "number" ? leftShoulder.visibility : 1.0;
  const rightVis = typeof rightShoulder.visibility === "number" ? rightShoulder.visibility : 1.0;
  const visibility = Math.min(leftVis, rightVis);

  return {
    valid: true,
    u,
    v,
    spanNormalized,
    visibility,
  };
}

/**
 * Calculates continuous 360-degree body and torso tracking from shoulders and hips.
 * Tracks full rotation: front (0°), side profiles (±90°), and back (180°).
 */
export function calculateBodyAnchor(
  landmarks: NormalizedLandmark[] | undefined | null,
  minVisibility = 0.35,
  aspect = 4 / 3
): BodyAnchor {
  if (!landmarks || landmarks.length < 13) {
    return INVALID_BODY_ANCHOR;
  }

  const P = (l: NormalizedLandmark) => ({ x: l.x * aspect, y: l.y, z: l.z ?? 0 });
  const vis = (l: NormalizedLandmark) => (typeof l.visibility === "number" ? l.visibility : 1.0);

  const ls = landmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rs = landmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  const lsValid = isValidLandmark(ls, minVisibility);
  const rsValid = isValidLandmark(rs, minVisibility);

  if (!lsValid || !rsValid) {
    return INVALID_BODY_ANCHOR;
  }

  const pLs = P(ls);
  const pRs = P(rs);

  // Vector across shoulders: from right shoulder (12) to left shoulder (11)
  // In MediaPipe: 11 is person's left, 12 is person's right.
  // Front-facing: dx = x11 - x12 > 0 (left shoulder is on image right).
  // Back-facing: dx = x11 - x12 < 0 (left shoulder is on image left).
  const dx = pLs.x - pRs.x;
  const dy = pLs.y - pRs.y;
  const dz = pLs.z - pRs.z;

  const shoulderWidth = Math.hypot(dx, dy) / aspect;
  const shoulderMidU = (ls.x + rs.x) / 2;
  const shoulderMidV = (ls.y + rs.y) / 2;

  // Check hips for torso height and hip center
  let hipMidU = shoulderMidU;
  let hipMidV = shoulderMidV + shoulderWidth * 1.2;
  let torsoHeight = shoulderWidth * 1.2;

  if (landmarks.length > POSE_LANDMARKS.RIGHT_HIP) {
    const lh = landmarks[POSE_LANDMARKS.LEFT_HIP];
    const rh = landmarks[POSE_LANDMARKS.RIGHT_HIP];
    if (isValidLandmark(lh, minVisibility) && isValidLandmark(rh, minVisibility)) {
      hipMidU = (lh.x + rh.x) / 2;
      hipMidV = (lh.y + rh.y) / 2;
      torsoHeight = Math.hypot((lh.x - ls.x) * aspect, lh.y - ls.y);
    }
  }

  const midU = (shoulderMidU + hipMidU) / 2;
  const midV = (shoulderMidV + hipMidV) / 2;

  // 360-degree body yaw:
  // dz is depth difference across shoulders, dx is horizontal span.
  // Sign is oriented so rotation reflects synchronously in CSS scaleX(-1) mirror view.
  let yaw = Math.atan2(dz * 2.0, dx);

  // If face landmarks are clearly visible, they confirm front-facing
  const nose = landmarks[POSE_LANDMARKS.NOSE];
  const noseValid = isValidLandmark(nose, 0.45);
  const isFacingBack = !noseValid && dx < 0;

  if (isFacingBack && Math.abs(yaw) < Math.PI / 2) {
    yaw = yaw >= 0 ? Math.PI - yaw : -Math.PI - yaw;
  }

  const roll = Math.atan2(-dy, dx);
  const visibility = Math.min(vis(ls), vis(rs));

  return {
    valid: true,
    midU,
    midV,
    shoulderMidU,
    shoulderMidV,
    hipMidU,
    hipMidV,
    shoulderWidth,
    torsoHeight,
    yawRadians: yaw,
    rollRadians: roll,
    pitchRadians: 0,
    isFacingBack,
    visibility,
    trueShoulderWidth: shoulderWidth, // refined later from world landmarks (see body-orientation.ts)
  };
}

/**
 * Calculates continuous 360-degree head and cranial tracking.
 * When the user turns their back to the camera, tracking smoothly continues using
 * the cervical spine and back of head geometry without dropping or disappearing.
 */
export function calculateHeadAnchor(
  landmarks: NormalizedLandmark[] | undefined | null,
  minVisibility = 0.35,
  aspect = 4 / 3,
  bodyOverride?: BodyAnchor // pass the world-landmark-refined body so head and torso agree on yaw / facing
): HeadAnchor {
  if (!landmarks || landmarks.length < 13) {
    return INVALID_HEAD_ANCHOR;
  }

  const vis = (l: NormalizedLandmark) => (typeof l.visibility === "number" ? l.visibility : 1.0);
  const P = (l: NormalizedLandmark) => ({ x: l.x * aspect, y: l.y, z: l.z ?? 0 });

  const body = bodyOverride ?? calculateBodyAnchor(landmarks, minVisibility, aspect);
  if (!body.valid) {
    return INVALID_HEAD_ANCHOR;
  }

  const leftEye = landmarks[POSE_LANDMARKS.LEFT_EYE];
  const rightEye = landmarks[POSE_LANDMARKS.RIGHT_EYE];
  const leftEar = landmarks[POSE_LANDMARKS.LEFT_EAR];
  const rightEar = landmarks[POSE_LANDMARKS.RIGHT_EAR];
  const nose = landmarks[POSE_LANDMARKS.NOSE];

  const eyesValid = isValidLandmark(leftEye, minVisibility) && isValidLandmark(rightEye, minVisibility);
  const earsValid = isValidLandmark(leftEar, minVisibility) && isValidLandmark(rightEar, minVisibility);
  const noseValid = isValidLandmark(nose, minVisibility);

  // Determine whether person is facing away (back of head visible)
  const isBackTurned = body.isFacingBack || (!eyesValid && !noseValid && body.shoulderWidth > 0.08);

  let u = body.shoulderMidU;
  let v = body.shoulderMidV - body.shoulderWidth * 0.42;
  let headWidth = body.shoulderWidth * 0.45;
  let roll = body.rollRadians;
  let yaw = body.yawRadians;
  let pitch = 0;
  let visibility = body.visibility;

  if (!isBackTurned) {
    // ---- FRONT OR SIDE PROFILE TRACKING ----
    if (eyesValid) {
      const pLe = P(leftEye);
      const pRe = P(rightEye);
      const dx = pLe.x - pRe.x;
      const dy = pLe.y - pRe.y;
      const ipd = Math.hypot(dx, dy);

      if (ipd > 1e-4) {
        roll = Math.atan2(-dy, dx);
        headWidth = (ipd * HELMET_FIT.headWidthPerIpd) / aspect;

        // Forehead rim anchor: sits on upper forehead above eyebrows (~3.5cm above eye center)
        const browOffset = ipd * HELMET_FIT.rimAboveEyes;
        const upX = -Math.sin(roll);
        const upY = -Math.cos(roll);

        const eyeMidU = (leftEye.x + rightEye.x) / 2;
        const eyeMidV = (leftEye.y + rightEye.y) / 2;

        u = eyeMidU + (upX * browOffset) / aspect;
        v = eyeMidV + upY * browOffset;
        visibility = Math.min(vis(leftEye), vis(rightEye));

        // Refine head yaw from eye-to-nose projection
        if (noseValid) {
          const pN = P(nose);
          const dLeft = Math.hypot(pN.x - pLe.x, pN.y - pLe.y);
          const dRight = Math.hypot(pN.x - pRe.x, pN.y - pRe.y);
          const sum = dLeft + dRight;
          if (sum > 0.01) {
            const asym = (dLeft - dRight) / sum;
            // Negated so rotation mirrors synchronously with CSS scaleX(-1) reflection
            const faceYaw = -Math.max(-0.9, Math.min(0.9, asym * 1.5));
            yaw = faceYaw * 0.7 + body.yawRadians * 0.3;
          }

          // Refine pitch from nose relative to eye-mouth line
          const eyeMidHeight = (pLe.y + pRe.y) / 2;
          const eyeToNose = pN.y - eyeMidHeight;
          const expectedEyeToNose = ipd * 0.45;
          const pitchRatio = (eyeToNose - expectedEyeToNose) / (ipd + 1e-4);
          pitch = Math.max(-0.4, Math.min(0.4, pitchRatio * 0.8));
        }
      }
    } else if (earsValid) {
      const pLe = P(leftEar);
      const pRe = P(rightEar);
      const dx = pLe.x - pRe.x;
      const dy = pLe.y - pRe.y;
      roll = Math.atan2(-dy, dx);
      headWidth = Math.hypot(dx, dy) / aspect;

      const earMidU = (leftEar.x + rightEar.x) / 2;
      const earMidV = (leftEar.y + rightEar.y) / 2;
      const browOffset = headWidth * HELMET_FIT.rimAboveEars;
      const upX = -Math.sin(roll);
      const upY = -Math.cos(roll);

      u = earMidU + (upX * browOffset) / aspect;
      v = earMidV + upY * browOffset;
      visibility = Math.min(vis(leftEar), vis(rightEar));
      yaw = body.yawRadians;
    } else if (noseValid) {
      const pN = P(nose);
      u = nose.x;
      v = nose.y - headWidth * HELMET_FIT.rimAboveNose;
      visibility = vis(nose) * 0.8;
      yaw = body.yawRadians;
    }
  } else {
    // ---- 360° REAR VIEW (BACK OF HEAD) ----
    // Person has turned 180°: eyes and nose are invisible.
    // Head center is anchored at cervical spine above the shoulder midpoint
    roll = body.rollRadians;
    yaw = body.yawRadians;
    // When facing away, ensure yaw reflects the 180° turn (around PI or -PI)
    if (Math.abs(yaw) < Math.PI / 2) {
      yaw = yaw >= 0 ? Math.PI - yaw : -Math.PI - yaw;
    }

    const upX = -Math.sin(roll);
    const upY = -Math.cos(roll);
    const neckLength = body.shoulderWidth * 0.44;

    u = body.shoulderMidU + (upX * neckLength) / aspect;
    v = body.shoulderMidV + upY * neckLength;
    headWidth = body.shoulderWidth * 0.42;
    visibility = body.visibility * 0.9;

    // Ears (landmarks 7 and 8) are often still detected from behind. When both are clearly
    // visible and their span is plausible, they pin the back of the head better than the
    // neck-above-shoulders estimate.
    if (isValidLandmark(leftEar, 0.5) && isValidLandmark(rightEar, 0.5)) {
      const pLe = P(leftEar);
      const pRe = P(rightEar);
      const earSpan = Math.hypot(pLe.x - pRe.x, pLe.y - pRe.y) / aspect;
      if (earSpan > body.shoulderWidth * 0.25 && earSpan < body.shoulderWidth * 0.7) {
        const earMidU = (leftEar.x + rightEar.x) / 2;
        const earMidV = (leftEar.y + rightEar.y) / 2;
        const crownOffset = earSpan * 0.35;
        u = earMidU + (upX * crownOffset) / aspect;
        v = earMidV + upY * crownOffset;
        headWidth = earSpan;
        visibility = Math.min(vis(leftEar), vis(rightEar));
      }
    }
  }

  return {
    valid: true,
    u,
    v,
    widthNormalized: headWidth,
    rollRadians: roll,
    yawRadians: yaw,
    pitchRadians: pitch,
    isFacingBack: isBackTurned,
    visibility,
    faceQuat: null,
    faceTracked: false,
  };
}