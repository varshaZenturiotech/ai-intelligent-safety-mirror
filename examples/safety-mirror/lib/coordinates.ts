/**
 * Coordinate Mapping and Smoothing Utilities for Three.js Overlay
 *
 * Visual Coordinates:
 * - Normalized image space: u in [0.0, 1.0] (0 = left, 1 = right), v in [0.0, 1.0] (0 = top, 1 = bottom).
 * - Orthographic Camera Space:
 *     left   = -W / 2
 *     right  =  W / 2
 *     top    =  H / 2
 *     bottom = -H / 2
 *     near   =  0.1
 *     far    =  1000
 *
 * Direct Transformation:
 *     x = (u - 0.5) * W
 *     y = (0.5 - v) * H
 *     z = 0
 *
 * NOTE ON MIRRORING:
 * The Three.js canvas resides inside the shared visual wrapper div alongside the video.
 * That wrapper has CSS `transform: scaleX(-1)` applied.
 * Therefore, we do NOT negate or manually flip x here; the wrapper's single visual transform
 * handles mirroring for the video, skeleton, and Three.js canvas simultaneously.
 */

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Converts normalized image coordinates (u, v) in [0, 1]
 * to Three.js centered orthographic camera coordinates (x, y)
 * given CSS display dimensions (width, height).
 */
export function normalizedToThreeCoords(
  u: number,
  v: number,
  width: number,
  height: number
): Point2D {
  return {
    x: (u - 0.5) * width,
    y: (0.5 - v) * height,
  };
}

/**
 * Computes the exponential smoothing factor alpha:
 *     alpha = 1 - exp(-dt / tau)
 * where:
 *     dt  = elapsed delta time in seconds
 *     tau = smoothing time constant in seconds (e.g. 0.08s = 80ms)
 */
export function computeSmoothingAlpha(dtSeconds: number, tauSeconds = 0.08): number {
  if (dtSeconds <= 0 || tauSeconds <= 0) return 1.0;
  return 1.0 - Math.exp(-dtSeconds / tauSeconds);
}

/**
 * Exponentially smooths a point toward a target.
 */
export function smoothPoint2D(
  current: Point2D,
  target: Point2D,
  alpha: number
): Point2D {
  return {
    x: current.x + alpha * (target.x - current.x),
    y: current.y + alpha * (target.y - current.y),
  };
}
