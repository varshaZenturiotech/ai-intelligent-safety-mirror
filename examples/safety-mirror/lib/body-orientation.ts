/**
 * body-orientation.ts — torso yaw from MediaPipe *world* landmarks (metres), step 3.
 *
 * Why: the old yaw used atan2(-dz * 2.0, dx) on NORMALIZED landmarks. Their z is a noisy,
 * image-width-relative depth, hence the fudge factor. World landmarks are metric, so
 * atan2(-dz, dx) on the shoulder/hip line is geometrically correct without any fudge.
 *
 * Front vs back cannot be read from the shoulder line alone (it looks the same rotated by 180°,
 * and MediaPipe may swap left/right labels when someone faces away). So the line is folded to
 * (-90°, +90°] and the 180° ambiguity is resolved from:
 *   - visibility cues (face tracked / nose visible) when the body is near front or back, and
 *   - temporal continuity (nearest candidate to the previous yaw) near the profile, where the
 *     cues are unreliable. This avoids the 180° flip at the side view.
 *
 * Pure TypeScript, no Three.js, so it is easy to unit test.
 */
import type { Landmark } from "@mediapipe/tasks-vision";
import type { BodyAnchor } from "./anchor-calc";

const L_SHOULDER = 11;
const R_SHOULDER = 12;
const L_HIP = 23;
const R_HIP = 24;

export const BODY_ORIENTATION_TUNING = {
  /** -1 ensures yaw turns synchronously with the CSS scaleX(-1) mirror view. */
  worldZSign: -1,
  minShoulderVisibility: 0.35,
  minHipVisibility: 0.5,
  /** Hip line weight relative to the shoulder line (hips are steadier but often out of frame). */
  hipWeight: 0.7,
  /** Within +-this of front/back the visibility cues decide; outside it continuity decides. */
  reliableHalfAngleDeg: 50,
  switchToBackFrames: 10,
  switchToFrontFrames: 3,
};

export interface BodyCue {
  /** Face tracked, or nose clearly visible: the person is facing the camera. */
  frontVisible: boolean;
  /** No face and no nose: the person is probably facing away. */
  backConfident: boolean;
}

export interface BodyOrientation {
  /** Continuous yaw in (-PI, PI]; 0 = facing the camera, +-PI = back to the camera. */
  yaw: number;
  facingBack: boolean;
  /** True when both hips were visible enough to be used. */
  hipsUsed: boolean;
  /** Real shoulder width / shoulder-to-hip distance, from 3D world landmarks (yaw-invariant). */
  widthToTorsoRatio: number;
}

const wrapPi = (a: number) => {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x <= -Math.PI) x += 2 * Math.PI;
  return x;
};
const angDist = (a: number, b: number) => Math.abs(wrapPi(a - b));
const vis = (l: Landmark | undefined) => (l && typeof l.visibility === "number" ? l.visibility : 0);

export class BodyYawEstimator {
  private facingBack = false;
  private frontStreak = 0;
  private backStreak = 0;
  private lastYaw = 0;

  reset() {
    this.facingBack = false;
    this.frontStreak = 0;
    this.backStreak = 0;
    this.lastYaw = 0;
  }

  update(world: Landmark[] | null | undefined, cue: BodyCue): BodyOrientation | null {
    const T = BODY_ORIENTATION_TUNING;
    if (!world || world.length <= R_HIP) return null;

    const ls = world[L_SHOULDER];
    const rs = world[R_SHOULDER];
    if (vis(ls) < T.minShoulderVisibility || vis(rs) < T.minShoulderVisibility) return null;

    // Shoulder line: right shoulder -> left shoulder (same direction convention as before)
    let vx = ls.x - rs.x;
    let vz = (ls.z - rs.z) * T.worldZSign;
    const sLen = Math.hypot(vx, vz);
    if (sLen < 1e-6) return null;
    vx /= sLen;
    vz /= sLen;

    // Add the hip line when both hips are visible
    const lh = world[L_HIP];
    const rh = world[R_HIP];
    const hipsUsed = vis(lh) >= T.minHipVisibility && vis(rh) >= T.minHipVisibility;
    let ax = vx;
    let az = vz;
    if (hipsUsed) {
      let hx = lh.x - rh.x;
      let hz = (lh.z - rh.z) * T.worldZSign;
      const hLen = Math.hypot(hx, hz);
      if (hLen > 1e-6) {
        hx /= hLen;
        hz /= hLen;
        // Only blend when the two lines roughly agree (guards against one bad estimate)
        if (hx * vx + hz * vz > 0) {
          ax = vx + T.hipWeight * hx;
          az = vz + T.hipWeight * hz;
        }
      }
    }
    // Raw yaw: front ~ 0, left shoulder moving toward the camera (dz < 0) -> positive, same as before
    const raw = Math.atan2(-az, ax);

    // Fold the line orientation into (-90, +90]
    let folded = raw;
    if (folded > Math.PI / 2) folded -= Math.PI;
    else if (folded <= -Math.PI / 2) folded += Math.PI;

    const candFront = folded;
    const candBack = folded >= 0 ? folded - Math.PI : folded + Math.PI;

    const reliable = Math.abs(folded) < (T.reliableHalfAngleDeg * Math.PI) / 180;

    if (cue.frontVisible) {
      this.backStreak = 0;
      this.frontStreak++;
      if (this.facingBack && this.frontStreak >= T.switchToFrontFrames) this.facingBack = false;
    } else if (cue.backConfident) {
      this.frontStreak = 0;
      this.backStreak++;
      if (!this.facingBack && this.backStreak >= T.switchToBackFrames) this.facingBack = true;
    } else if (!reliable) {
      // Profile zone: only switch when front face/nose is NOT visible
      this.facingBack = angDist(candBack, this.lastYaw) < angDist(candFront, this.lastYaw);
      this.frontStreak = 0;
      this.backStreak = 0;
    } else {
      this.frontStreak = 0;
      this.backStreak = 0;
    }

    const yaw = this.facingBack ? candBack : candFront;
    this.lastYaw = yaw;

    // Yaw-invariant width/torso ratio from 3D (metres)
    let ratio = 0;
    if (hipsUsed) {
      const smx = (ls.x + rs.x) / 2, smy = (ls.y + rs.y) / 2, smz = (ls.z + rs.z) / 2;
      const hmx = (lh.x + rh.x) / 2, hmy = (lh.y + rh.y) / 2, hmz = (lh.z + rh.z) / 2;
      const torso = Math.hypot(smx - hmx, smy - hmy, smz - hmz);
      const width = Math.hypot(ls.x - rs.x, ls.y - rs.y, ls.z - rs.z);
      if (torso > 0.15) ratio = width / torso;
    }

    return { yaw, facingBack: this.facingBack, hipsUsed, widthToTorsoRatio: ratio };
  }
}

/**
 * Returns a copy of the 2D body anchor with the metric yaw/facing and a de-foreshortened
 * shoulder width. The old code scaled the harness by the *projected* shoulder width, which
 * shrinks to nothing in the side view; trueShoulderWidth stays constant while turning.
 */
export function refineBodyAnchor(body: BodyAnchor, o: BodyOrientation, aspect: number): BodyAnchor {
  if (!body.valid) return body;

  const cosY = Math.abs(Math.cos(o.yaw));
  const fromWidth = body.shoulderWidth / Math.max(cosY, 0.4); // fine when facing front/back

  let trueWidth = fromWidth;
  if (o.hipsUsed && o.widthToTorsoRatio > 0) {
    // Torso length on screen (shoulder mid -> hip mid), normalized by image width
    const torsoLen =
      Math.hypot((body.hipMidU - body.shoulderMidU) * aspect, body.hipMidV - body.shoulderMidV) / aspect;
    const fromTorso = torsoLen * o.widthToTorsoRatio;
    const w = cosY * cosY; // trust the projected width near front/back, the torso near the profile
    trueWidth = w * fromWidth + (1 - w) * fromTorso;
  } else {
    trueWidth = body.shoulderWidth / Math.max(cosY, 0.55);
  }

  return {
    ...body,
    yawRadians: o.yaw,
    isFacingBack: o.facingBack,
    trueShoulderWidth: trueWidth,
  };
}