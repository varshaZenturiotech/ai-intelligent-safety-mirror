/**
 * Helmet Fit & Calibration Configurations
 */

export interface HelmetCalibration {
  verticalOffsetPx: number;
  scaleMultiplier: number;
  pitchDeg: number;
  depthOffsetPx: number;
  smoothingTauMs: number;
  enableYaw: boolean;
  yawSensitivity: number;
  enablePitch: boolean;
  pitchSensitivity: number;
}

export const DEFAULT_CALIBRATION: HelmetCalibration = {
  verticalOffsetPx: 0,
  scaleMultiplier: 1.0,
  pitchDeg: -4,
  depthOffsetPx: 0,
  smoothingTauMs: 60,
  enableYaw: true,
  yawSensitivity: 1.15,
  enablePitch: true,
  pitchSensitivity: 0.85,
};

export const HELMET_FIT: Record<string, number> = {
  /** Outer helmet shell width as a multiple of head width. (1.25 matches standard industrial safety helmet fit) */
  widthRatio: 1.25,
  /** Rim height above the eye line (places rim cleanly on forehead above eyebrows). */
  rimAboveEyes: 0.50,
  /** Rim height above the ear midpoint (fallback). */
  rimAboveEars: 0.40,
  /** Rim height above the nose tip (fallback). */
  rimAboveNose: 0.52,
  /** Head width as a multiple of interpupillary distance (IPD). */
  headWidthPerIpd: 2.1,
  /** Allowed range of ear distance relative to IPD. */
  earToIpdMin: 1.9,
  earToIpdMax: 2.6,
  /** Static pitch of the helmet in degrees. */
  pitchDeg: -4,
  /** Helmet shell colour (hex number). */
  colorHex: 0xf2b705,
  /** Small manual nudges. */
  nudgeUp: 0,
  nudgeRight: 0,
};

export function applyHelmetTuningKey(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return false;
  let handled = true;
  switch (e.key) {
    case "ArrowUp": HELMET_FIT.nudgeUp += 0.02; break;
    case "ArrowDown": HELMET_FIT.nudgeUp -= 0.02; break;
    case "ArrowRight": HELMET_FIT.nudgeRight -= 0.02; break;
    case "ArrowLeft": HELMET_FIT.nudgeRight += 0.02; break;
    case "+": case "=": HELMET_FIT.widthRatio += 0.05; break;
    case "-": case "_": HELMET_FIT.widthRatio = Math.max(0.5, HELMET_FIT.widthRatio - 0.05); break;
    default: handled = false;
  }
  if (handled) {
    console.log(
      `[HELMET_FIT] rimAboveEyes=${HELMET_FIT.rimAboveEyes.toFixed(2)} widthRatio=${HELMET_FIT.widthRatio.toFixed(2)} nudgeUp=${HELMET_FIT.nudgeUp.toFixed(2)} nudgeRight=${HELMET_FIT.nudgeRight.toFixed(2)}`
    );
  }
  return handled;
}
