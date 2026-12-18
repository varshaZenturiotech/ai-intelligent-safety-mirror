# AI Intelligent Safety Mirror

Visual safety-awareness mirror prototype showing the original webcam feed with MediaPipe landmark detection and 3D equipment placement.

## Phase 4: Simple Three.js Shoulder Anchor Object

Phase 4 introduces an aligned transparent Three.js overlay anchoring a simple 3D geometric object (cyan specular sphere) to the midpoint of the shoulders:
- **Modular Architecture**:
  - `lib/anchor-calc.ts`: Calculates the midpoint between left shoulder (11) and right shoulder (12), validating each independently. Does not require full-body readiness.
  - `lib/coordinates.ts`: Maps normalized image coordinates $[0, 1] \times [0, 1]$ directly to Three.js centered orthographic camera coordinates $[-W/2, W/2] \times [-H/2, H/2]$.
  - `components/ThreeOverlay.tsx`: Transparent WebGL overlay rendering the 3D anchor object.
- **Unified Visual Mirroring**: The Three.js canvas is mounted alongside the video and 2D skeleton canvas inside the single aspect-contained visual container (`transform: scaleX(-1)`). No manual horizontal inversion is applied in coordinate conversion.
- **Time-Based Exponential Smoothing**: Smooths motion jitter using $\alpha = 1 - \exp(-dt / \tau)$ ($\tau = 80$ ms). Snaps immediately on first acquisition or reacquisition without interpolating from stale coordinates.
- **Zero React State Per Frame**: High-frequency landmark updates pass directly via refs (`latestAnchorRef`) to the Three.js render loop without triggering React re-renders.
- **Independent Toggles**: Separate UI buttons allow toggling the 2D skeleton overlay and 3D anchor object independently.

## Coordinate Mapping Definition

- **Normalized Space**: $(u, v) \in [0.0, 1.0] \times [0.0, 1.0]$ where $(0, 0)$ is top-left, $(1, 1)$ is bottom-right.
- **Orthographic Camera Bounds**:
  - $left = -W / 2$, $right = W / 2$
  - $top = H / 2$, $bottom = -H / 2$
  - $near = 0.1$, $far = 1000$
  - Position: $(0, 0, 100)$, looking at $(0, 0, 0)$
- **Transformation Formula**:
  - $x = (u - 0.5) \times W$
  - $y = (0.5 - v) \times H$
  - $z = 0$
- **Mirroring**: Handled by the shared container wrapper (`transform: scaleX(-1)`).

## Quick Start

```bash
cd examples/safety-mirror
npm ci
npm run build
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and click **Start Camera**.
