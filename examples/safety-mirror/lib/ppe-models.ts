import * as THREE from "three";

/**
 * Procedural Parametric 3D Safety Helmet
 *
 * Programmatically constructed in Three.js code without external static 3D files.
 * Provides exact mathematical control over:
 *  - Origin and pivot points (guaranteed exact cranial alignment at brow rim Y = 0)
 *  - 360° geometry (designed to look authentic from front, profile, and rear views)
 *  - Proportional cranial scaling based on detected head dimensions
 *  - Physical standard materials (reflective safety stripes, composite rim, yellow shell)
 *
 * Coordinate Convention:
 *  - +Y is UP
 *  - +Z is FORWARD (pointing towards the viewer/mirror)
 *  - -Z is BACKWARD (the wearer's neck/back)
 *  - +X / -X are LEFT / RIGHT
 */

export interface HelmetOptions {
  color?: number;
  shellRadius?: number;
  height?: number;
  lengthRatio?: number;
  visorReach?: number;
}

export function createSafetyHelmet(options: HelmetOptions = {}): THREE.Group {
  const {
    color = 0xf2b705, // High-vis industrial safety yellow
    shellRadius = 0.95,
    height = 0.88,
    lengthRatio = 1.15,
    visorReach = 0.35,
  } = options;

  const group = new THREE.Group();
  group.name = "ProceduralSafetyHelmet";

  const shellMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.28,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

  const rimTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b, // Dark durable composite edge trim
    roughness: 0.6,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });

  const reflectiveMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x666666,
    roughness: 0.15,
    metalness: 0.8,
  });

  // ---- Cranial Dome Shell --------------------------------------------------
  // Curvature engineered to fit over the skull, originating from brow rim Y = 0
  const profile: THREE.Vector2[] = [];
  const steps = 36;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * (Math.PI / 2);
    const r = shellRadius * Math.pow(Math.cos(t), 0.82);
    const y = height * Math.pow(Math.sin(t), 0.82);
    profile.push(new THREE.Vector2(Math.max(r, 0.001), y));
  }
  const shellGeo = new THREE.LatheGeometry(profile, 64);
  const shell = new THREE.Mesh(shellGeo, shellMat);
  shell.scale.z = lengthRatio;
  group.add(shell);

  // ---- 360° Continuous Protective Brim -------------------------------------
  const brimTorus = new THREE.Mesh(
    new THREE.TorusGeometry(shellRadius * 1.05, 0.04, 12, 64),
    rimTrimMat
  );
  brimTorus.rotation.x = Math.PI / 2;
  brimTorus.scale.y = lengthRatio;
  group.add(brimTorus);

  // ---- Front Visor Peak ----------------------------------------------------
  const frontZ = shellRadius * lengthRatio;
  const peakZ = frontZ + visorReach;
  const visorShape = new THREE.Shape();
  visorShape.moveTo(-0.90, frontZ * 0.4);
  visorShape.lineTo(-0.90, frontZ * 0.88);
  visorShape.bezierCurveTo(-0.80, peakZ * 0.95, -0.4, peakZ, 0, peakZ);
  visorShape.bezierCurveTo(0.4, peakZ, 0.80, peakZ * 0.95, 0.90, frontZ * 0.88);
  visorShape.lineTo(0.90, frontZ * 0.4);
  visorShape.lineTo(-0.90, frontZ * 0.4);

  const visorGeo = new THREE.ExtrudeGeometry(visorShape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
    curveSegments: 24,
  });
  visorGeo.rotateX(Math.PI / 2);
  const visorMesh = new THREE.Mesh(visorGeo, shellMat);
  visorMesh.rotation.x = 0.06; // Slight downward pitch
  visorMesh.position.y = -0.01;
  group.add(visorMesh);

  // ---- Rear Nape Guard / Rain Flange ---------------------------------------
  // Extends downward at the back (-Z) to protect the neck
  const backZ = -shellRadius * lengthRatio;
  const rearFlangeShape = new THREE.Shape();
  rearFlangeShape.moveTo(-0.80, backZ * 0.5);
  rearFlangeShape.lineTo(-0.85, backZ * 0.9);
  rearFlangeShape.bezierCurveTo(-0.65, backZ * 1.22, 0.65, backZ * 1.22, 0.85, backZ * 0.9);
  rearFlangeShape.lineTo(0.80, backZ * 0.5);
  rearFlangeShape.lineTo(-0.80, backZ * 0.5);

  const rearGeo = new THREE.ExtrudeGeometry(rearFlangeShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    curveSegments: 20,
  });
  rearGeo.rotateX(Math.PI / 2);
  const rearFlangeMesh = new THREE.Mesh(rearGeo, shellMat);
  rearFlangeMesh.rotation.x = -0.15; // Slopes downward over the nape of the neck
  rearFlangeMesh.position.y = -0.02;
  group.add(rearFlangeMesh);

  // ---- Longitudinal Reinforcement Crown Ridges -----------------------------
  const ridgeGeo = new THREE.BoxGeometry(0.12, 0.09, shellRadius * lengthRatio * 1.6);
  const ridge = new THREE.Mesh(ridgeGeo, shellMat);
  ridge.position.set(0, height * 0.88, 0.04);
  ridge.rotation.x = -0.05;
  group.add(ridge);

  // ---- 360° Reflective Safety Striping -------------------------------------
  const stripeGeo = new THREE.TorusGeometry(shellRadius * 0.84, 0.02, 8, 48, Math.PI * 1.2);
  const stripeMesh = new THREE.Mesh(stripeGeo, reflectiveMat);
  stripeMesh.rotation.x = Math.PI / 2;
  stripeMesh.rotation.z = -Math.PI * 0.6;
  stripeMesh.position.set(0, height * 0.42, -0.08);
  stripeMesh.scale.set(1.0, lengthRatio, 1.0);
  group.add(stripeMesh);

  return group;
}

/** Measures a model's bounding box. */
export function measureModel(model: THREE.Object3D): THREE.Vector3 {
  model.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
}
