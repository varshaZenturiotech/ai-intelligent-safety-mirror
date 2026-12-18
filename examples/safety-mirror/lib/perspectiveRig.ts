/**
 * perspectiveRig.ts — helpers to move ThreeOverlay.tsx from the 2D orthographic camera
 * to a perspective camera with depth occlusion and real shadows.
 *
 * Scene units are "metres at the working plane": the person is treated as standing
 * on a plane PLANE_Z in front of the camera. All sizes derive from measured pixel widths
 * (head width, shoulder width), so the overlay scales correctly when the user steps closer.
 */
import * as THREE from "three";

export const PLANE_Z = -2.0; // working-plane depth (camera looks down -Z)
export const VERTICAL_FOV = 45; // degrees; calibrate to your webcam (see README note below)

export function createPerspectiveCamera(width: number, height: number): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(VERTICAL_FOV, width / Math.max(height, 1), 0.1, 100);
  cam.position.set(0, 0, 0);
  cam.lookAt(0, 0, -1);
  return cam;
}

export function resizePerspectiveCamera(cam: THREE.PerspectiveCamera, width: number, height: number) {
  cam.aspect = width / Math.max(height, 1);
  cam.updateProjectionMatrix();
}

/** World units covered by one canvas pixel at the working plane. */
export function worldPerPixel(cam: THREE.PerspectiveCamera, canvasHeight: number, depth = Math.abs(PLANE_Z)) {
  return (2 * depth * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) / Math.max(canvasHeight, 1);
}

/**
 * Normalized image coordinate (u, v in 0..1, v down) -> point on the plane z = PLANE_Z.
 * No x flip: the shared wrapper's CSS scaleX(-1) mirrors video and canvas together.
 */
export function uvToWorld(
  cam: THREE.PerspectiveCamera,
  u: number,
  v: number,
  z = PLANE_Z,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const dir = new THREE.Vector3(u * 2 - 1, -(v * 2 - 1), 0.5)
    .unproject(cam)
    .sub(cam.position)
    .normalize();
  const t = (z - cam.position.z) / dir.z;
  return out.copy(cam.position).addScaledVector(dir, t);
}

/* ------------------------------------------------------------------ */
/* Occluders: invisible geometry that writes depth only, plus a twin    */
/* that receives shadows. Build them in the SAME local space as the     */
/* helmet (head) or harness (body) so they scale/rotate with them.      */
/* ------------------------------------------------------------------ */

export interface OccluderConfig {
  /** Head centre relative to the helmet origin (helmet origin is at the brow seal). */
  headCenter: THREE.Vector3;
  /** Head ellipsoid radii in helmet-model units. Keep them SMALLER than the helmet shell. */
  headRadii: THREE.Vector3;
  neckRadius: number;
  neckLength: number;
  /** Torso centre relative to the shoulder midpoint, in shoulder-width units (shoulder span = 1). */
  torsoCenter: THREE.Vector3;
  torsoRadii: THREE.Vector3;
  shadowOpacity: number;
}

export const DEFAULT_OCCLUDERS: OccluderConfig = {
  headCenter: new THREE.Vector3(0, -0.75, -0.05),
  headRadii: new THREE.Vector3(0.72, 0.88, 0.82),
  neckRadius: 0.28,
  neckLength: 0.85,
  torsoCenter: new THREE.Vector3(0, -0.62, -0.02),
  torsoRadii: new THREE.Vector3(0.46, 0.7, 0.26),
  shadowOpacity: 0.22,
};

export interface OccluderSet {
  head: THREE.Group; // add to headScaleGroup
  torso: THREE.Group; // add to bodyScaleGroup
  setDebug: (on: boolean) => void; // show them as red wireframes to tune alignment
  dispose: () => void;
}

export function createOccluders(cfg: OccluderConfig = DEFAULT_OCCLUDERS): OccluderSet {
  const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
  const debugMat = new THREE.MeshBasicMaterial({ color: 0xff0033, wireframe: true });
  const geos: THREE.BufferGeometry[] = [];
  const occluders: THREE.Mesh[] = [];

  /** Depth-only mesh (renderOrder 0, drawn BEFORE the helmet) to occlude inside/rear geometry. */
  function pair(geo: THREE.BufferGeometry, scale: THREE.Vector3, pos: THREE.Vector3): THREE.Group {
    geos.push(geo);
    const g = new THREE.Group();
    g.position.copy(pos);

    const occ = new THREE.Mesh(geo, depthMat);
    occ.scale.copy(scale);
    occ.renderOrder = 0;
    occluders.push(occ);

    g.add(occ);
    return g;
  }

  const head = new THREE.Group();
  head.name = "headOccluders";
  head.add(pair(new THREE.SphereGeometry(1, 32, 24), cfg.headRadii, cfg.headCenter));
  const neckPos = cfg.headCenter.clone().add(new THREE.Vector3(0, -(cfg.headRadii.y + cfg.neckLength * 0.35), 0));
  head.add(
    pair(
      new THREE.CylinderGeometry(cfg.neckRadius, cfg.neckRadius * 1.15, cfg.neckLength, 20),
      new THREE.Vector3(1, 1, 1),
      neckPos
    )
  );

  const torso = new THREE.Group();
  torso.name = "torsoOccluders";
  torso.add(pair(new THREE.SphereGeometry(1, 32, 24), cfg.torsoRadii, cfg.torsoCenter));

  return {
    head,
    torso,
    setDebug(on) {
      for (const m of occluders) m.material = on ? debugMat : depthMat;
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      depthMat.dispose();
      debugMat.dispose();
    },
  };
}

/** Mark every mesh of a PPE model so it is drawn after the occluders without casting face shadows. */
export function preparePpeModel(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.renderOrder = 1;
      m.castShadow = false;
      m.receiveShadow = false;
    }
  });
}

/**
 * Lights in world units without projecting artificial shadows on the face.
 */
export function addLights(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  renderer.shadowMap.enabled = false;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.4));

  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(0.9, 1.4, PLANE_Z + 1.4);
  key.target.position.set(0, 0, PLANE_Z);
  key.castShadow = false;
  scene.add(key, key.target);

  const back = new THREE.DirectionalLight(0xffffff, 1.0);
  back.position.set(0, 1.0, PLANE_Z - 1.5);
  back.target.position.set(0, 0, PLANE_Z);
  scene.add(back, back.target);
}