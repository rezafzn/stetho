import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { setFromZUp, zUpToYUp } from "./coords.js";

const QUAT_CAN_X90 = [0.7071067811865476, 0.0, 0.0, 0.7071067811865476];
const QUAT_PNEU_Z90 = [0.0, 0.0, 0.7071067811865476, 0.7071067811865476];
const GLB_PARTS = ["conveyor-belt", "aerosol-can", "mic-array", "pneumatic_1", "pneumatic_2"];

function applyZUpPlacement(obj, translation, quaternion) {
  obj.position.set(translation[0], translation[1], translation[2]);
  obj.quaternion.set(quaternion[0], quaternion[1], quaternion[2], quaternion[3]);
}

function cloneGltfScene(scene) {
  const cloned = scene.clone(true);
  cloned.traverse((child) => {
    if (!child.isMesh) return;
    if (Array.isArray(child.material)) {
      child.material = child.material.map((m) => m.clone());
    } else if (child.material) {
      child.material = child.material.clone();
    }
  });
  return cloned;
}

function tintObject(root, color, emissive) {
  root.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const m of mats) {
      if (m.color) m.color.setHex(color);
      if (m.emissive) m.emissive.setHex(emissive);
    }
  });
}

function nodeByName(manifest, name) {
  return (manifest?.nodes || []).find((n) => n.name === name) || null;
}

const COLORS = {
  belt: 0x2e9e52,
  beltDark: 0x1d6b38,
  can: 0x9aa0a6,
  canLeak: 0xc45a5e,
  canReject: 0xe08a3c,
  barrel: 0xd4b428,
  rod: 0x8d9399,
  baffle: 0x3a3d42,
  port: 0x7ec8ff,
  plane: 0x4cc38a,
};

function mat(color, extras = {}) {
  return new THREE.MeshStandardMaterial({ color, metalness: 0.18, roughness: 0.52, ...extras });
}

function racetrackBelt() {
  const group = new THREE.Group();
  const straight = new THREE.Mesh(new THREE.BoxGeometry(0.060, 0.005, 1.000), mat(COLORS.belt));
  straight.position.set(0, -0.0025, 0);
  group.add(straight);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.060, 0.085, 1.000), mat(0x1a1c1e));
  body.position.set(0, -0.0475, 0);
  group.add(body);
  for (const z of [-0.500, 0.500]) {
    const arc = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.060, 24, 1, false, 0, Math.PI), mat(COLORS.beltDark));
    arc.rotation.z = Math.PI / 2;
    arc.rotation.y = z > 0 ? 0 : Math.PI;
    arc.position.set(0, -0.045, z);
    group.add(arc);
  }
  return group;
}

function octagonBaffle() {
  // Build the SonicCam-64 baffle in Three.js Y-up:
  // local U → world +Z → Three +Y; local V → world −Y → Three +Z; thickness along Three X.
  const across = 0.176;
  const r = (across * 0.5) / Math.cos(Math.PI / 8);
  const halfT = 0.0045;
  const positions = [];
  const indices = [];
  const ring = [];
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    ring.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  const push = (x, y, z) => {
    positions.push(x, y, z);
    return positions.length / 3 - 1;
  };
  const front = ring.map(([u, v]) => push(-halfT, u, v));
  const back = ring.map(([u, v]) => push(halfT, u, v));
  const fc = push(-halfT, 0, 0);
  const bc = push(halfT, 0, 0);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    indices.push(fc, front[i], front[j]);
    indices.push(bc, back[j], back[i]);
    indices.push(front[i], back[i], back[j], front[i], back[j], front[j]);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return new THREE.Mesh(geom, mat(COLORS.baffle, { side: THREE.DoubleSide }));
}

export class LeakViewport {
  constructor(canvas) {
    this.canvas = canvas;
    this.assetMode = "parametric";
    this.sceneData = null;
    this.cadManifest = null;
    this.canTemplate = null;
    this.glbRod = null;
    this.cans = new Map();
    this.markers = [];
    this.rays = [];
    this.fps = 0;
    this._frames = 0;
    this._fpsT = performance.now();
    this._beltPhase = 0;
    this.toggles = { ports: true, plane: true, rays: false, axes: false, heat: true };

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "low-power" });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.01, 20);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0.08, 0.06, -0.08);

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.42));
    const key = new THREE.DirectionalLight(0xffffff, 0.95);
    key.position.set(0.6, 1.1, 0.4);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x88aacc, 0.25);
    fill.position.set(-0.8, 0.4, -0.6);
    this.scene.add(fill);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    // FreeCAD / physics stay Z-up. cadRoot applies (x, y, z) → (x, z, −y).
    this.cadRoot = new THREE.Group();
    this.cadRoot.rotation.x = -Math.PI / 2;
    this.cadRoot.visible = false;
    this.root.add(this.cadRoot);
    this._buildParametric();
    this.setCamera("iso");
    this.resize();
    window.addEventListener("resize", () => this.resize());
    if (typeof ResizeObserver !== "undefined" && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.canvas.parentElement);
    }
  }

  _buildParametric() {
    this.belt = racetrackBelt();
    this.root.add(this.belt);

    this.markerGroup = new THREE.Group();
    this.root.add(this.markerGroup);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.0015, 0.012), mat(0xd8dde3));
      this.markerGroup.add(m);
      this.markers.push(m);
    }

    this.arrayGroup = new THREE.Group();
    setFromZUp(this.arrayGroup, 0.335, 0.100, 0.090);
    this.baffleMesh = octagonBaffle();
    this.arrayGroup.add(this.baffleMesh);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.010, 0.090, 10), mat(0x2a2d31));
    stand.position.set(0.012, -0.045, 0);
    this.arrayGroup.add(stand);
    this.arrayStand = stand;
    this.portGroup = new THREE.Group();
    this.arrayGroup.add(this.portGroup);
    this.root.add(this.arrayGroup);

    this.pneu = new THREE.Group();
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0375, 0.0375, 0.155, 20), mat(COLORS.barrel));
    barrel.rotation.z = Math.PI / 2;
    // Barrel local Y 0→155 mm maps to world −X from Part origin X=−40 mm.
    setFromZUp(barrel, -0.040 - 0.0775, 0.0, 0.040);
    this.pneu.add(barrel);
    this.barrel = barrel;
    const flange = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.090, 0.090), mat(0xb89620));
    setFromZUp(flange, -0.040, 0.0, 0.040);
    this.pneu.add(flange);
    this.flange = flange;
    this.rod = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.0225, 0.135, 16), mat(COLORS.rod));
    this.rod.rotation.z = Math.PI / 2;
    this.pneu.add(this.rod);
    this.rodTip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.008, 16), mat(0x5c6166));
    this.rodTip.rotation.z = Math.PI / 2;
    this.pneu.add(this.rodTip);
    this.root.add(this.pneu);
    this._setStroke(0);

    this.plane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.240, 0.170),
      new THREE.MeshBasicMaterial({ color: COLORS.plane, transparent: true, opacity: 0.12, side: THREE.DoubleSide }),
    );
    // Inspection plane X=0, Y∈[-20,220] mm, Z∈[10,180] mm. Y-up: rotate so plane is YZ.
    this.plane.rotation.y = Math.PI / 2;
    setFromZUp(this.plane, 0.0, 0.100, 0.095);
    this.root.add(this.plane);

    this.heat = new THREE.Mesh(
      new THREE.PlaneGeometry(0.240, 0.170, 1, 1),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.heat.rotation.y = Math.PI / 2;
    setFromZUp(this.heat, 0.001, 0.100, 0.095);
    this.heat.visible = false;
    this.root.add(this.heat);
    this._heatTex = null;

    this.axes = new THREE.AxesHelper(0.12);
    this.axes.visible = false;
    this.root.add(this.axes);

    this.stationGroup = new THREE.Group();
    this.root.add(this.stationGroup);
    for (const [y, color] of [[0.430, 0x8a8a8a], [0.100, 0x4cc38a], [0.005, 0xe5a93c], [-0.430, 0x8a8a8a]]) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.070, 0.001, 0.002), new THREE.MeshBasicMaterial({ color }));
      setFromZUp(tick, 0, y, 0.001);
      this.stationGroup.add(tick);
    }

    this.canRoot = new THREE.Group();
    this.root.add(this.canRoot);
    this.rayGroup = new THREE.Group();
    this.root.add(this.rayGroup);
  }

  async loadScene(scene) {
    this.sceneData = scene;
    this.portGroup.clear();
    const portGeom = new THREE.SphereGeometry(0.0034, 10, 10);
    const portMat = new THREE.MeshBasicMaterial({ color: 0x8fe0ff });
    const origin = zUpToYUp(0.335, 0.100, 0.090);
    for (const mic of scene.microphones || []) {
      const dot = new THREE.Mesh(portGeom, portMat);
      const p = zUpToYUp(mic.x_m, mic.y_m, mic.z_m);
      // Sit the markers on the belt-facing (−X) baffle face (w = 0 plane).
      const faceNudge = scene.assets?.mode === "glb" ? -0.0015 : -0.0052;
      dot.position.set(p[0] - origin[0] + faceNudge, p[1] - origin[1], p[2] - origin[2]);
      this.portGroup.add(dot);
    }
    if (scene.assets?.mode === "glb") {
      await this._tryGlb();
    }
    this.assetMode = scene.assets?.mode === "glb" && this.canTemplate ? "glb" : (this.assetMode || "parametric");
  }

  async _tryGlb() {
    const loader = new GLTFLoader();
    try {
      const manifest = await fetch("/assets/cad/manifest.json").then((r) => {
        if (!r.ok) throw new Error("manifest missing");
        return r.json();
      });
      if (manifest.source !== "freecad") throw new Error("manifest is not FreeCAD");
      const loaded = {};
      for (const name of GLB_PARTS) {
        loaded[name] = await loader.loadAsync(`/assets/cad/${name}.glb`);
      }
      this.cadManifest = manifest;
      this._mountGlb(loaded, manifest);
      this.assetMode = "glb";
    } catch (err) {
      console.warn("GLB load failed; keeping parametric stand-ins", err);
      this.assetMode = "parametric";
      this.canTemplate = null;
      this.cadRoot.visible = false;
      this._setParametricVisible(true);
    }
  }

  _mountGlb(loaded, manifest) {
    while (this.cadRoot.children.length) this.cadRoot.remove(this.cadRoot.children[0]);
    this.glbRod = null;
    this.canTemplate = loaded["aerosol-can"].scene;

    const placeStatic = (name) => {
      const node = nodeByName(manifest, name);
      const wrap = new THREE.Group();
      wrap.name = name;
      applyZUpPlacement(
        wrap,
        node?.translation_m || [0, 0, 0],
        node?.quaternion_xyzw || [0, 0, 0, 1],
      );
      wrap.add(loaded[name].scene);
      this.cadRoot.add(wrap);
      return wrap;
    };

    placeStatic("conveyor-belt");
    placeStatic("mic-array");
    placeStatic("pneumatic_1");

    const rodNode = nodeByName(manifest, "pneumatic_2");
    const rod = new THREE.Group();
    rod.name = "pneumatic_2";
    applyZUpPlacement(
      rod,
      rodNode?.translation_m || [-0.040, 0.0, 0.040],
      rodNode?.quaternion_xyzw || QUAT_PNEU_Z90,
    );
    rod.add(loaded["pneumatic_2"].scene);
    this.cadRoot.add(rod);
    this.glbRod = rod;

    this.cadRoot.visible = true;
    this._setParametricVisible(false);
    this._rebuildCansForAssetMode();
    this._setStroke(0);
  }

  _setParametricVisible(visible) {
    this.belt.visible = visible;
    this.baffleMesh.visible = visible;
    this.arrayStand.visible = visible;
    this.barrel.visible = visible;
    this.flange.visible = visible;
    this.rod.visible = visible;
    this.rodTip.visible = visible;
  }

  _rebuildCansForAssetMode() {
    for (const rec of this.cans.values()) {
      this.canRoot.remove(rec.group);
      this.cadRoot.remove(rec.group);
    }
    this.cans.clear();
  }

  setToggle(name, on) {
    this.toggles[name] = on;
    if (name === "ports") this.portGroup.visible = on;
    if (name === "plane") this.plane.visible = on;
    if (name === "rays") this.rayGroup.visible = on;
    if (name === "axes") this.axes.visible = on;
    if (name === "heat") this.heat.visible = on && !!this._heatTex;
  }

  setCamera(preset) {
    const look = new THREE.Vector3(0.08, 0.07, -0.04);
    const poses = {
      iso: { pos: [0.92, 0.58, 0.78], target: [0.06, 0.06, -0.02] },
      front: { pos: [-0.22, 0.12, -0.10], target: [0.335, 0.09, -0.10] },
      top: { pos: [0.10, 1.15, -0.02], target: [0.08, 0.00, -0.02] },
      kicker: { pos: [-0.28, 0.18, 0.10], target: [-0.02, 0.05, 0.00] },
    };
    const cam = poses[preset] || poses.iso;
    this.camera.position.set(...cam.pos);
    this.controls.target.set(...cam.target);
    look.set(...cam.target);
    this.controls.update();
  }

  resize() {
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : this.canvas.getBoundingClientRect();
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  _setStroke(strokeS) {
    const s = Math.max(0, Math.min(1, strokeS || 0));
    const xOrigin = -0.040 + 0.075 * s;
    if (this.glbRod) {
      // Local Y = pnemOn maps to world +X after the Part +90° Z placement.
      this.glbRod.position.set(xOrigin, 0.0, 0.040);
      this.glbRod.quaternion.set(...QUAT_PNEU_Z90);
      return;
    }
    // Rod extends from origin toward +X; visual centre half a rod length ahead.
    setFromZUp(this.rod, xOrigin + 0.0675, 0.0, 0.040);
    setFromZUp(this.rodTip, xOrigin + 0.135, 0.0, 0.040);
  }

  _ensureCan(can) {
    let rec = this.cans.get(can.can_id);
    if (rec) return rec;
    const group = new THREE.Group();
    const pinhole = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 10, 10), new THREE.MeshBasicMaterial({ color: 0xff5533 }));
    pinhole.visible = false;
    group.add(pinhole);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.028, 0.070, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff6644, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
    );
    cone.visible = false;
    group.add(cone);

    if (this.canTemplate) {
      const body = cloneGltfScene(this.canTemplate);
      group.add(body);
      this.cadRoot.add(group);
      rec = { group, body, pinhole, cone, glb: true };
    } else {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0225, 0.0225, 0.166, 20),
        mat(COLORS.can, { emissive: 0x000000 }),
      );
      group.add(body);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.012, 16), mat(0xc5c9ce));
      cap.position.y = 0.089;
      group.add(cap);
      this.canRoot.add(group);
      rec = { group, body, pinhole, cone, glb: false };
    }
    this.cans.set(can.can_id, rec);
    return rec;
  }

  _updateHeat(acoustic) {
    if (!this.toggles.heat || !acoustic?.map_db) {
      this.heat.visible = false;
      return;
    }
    const n = acoustic.grid_n || 65;
    const raw = Uint8Array.from(atob(acoustic.map_db), (c) => c.charCodeAt(0));
    const map = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const canvas = this._heatCanvas || document.createElement("canvas");
    canvas.width = n;
    canvas.height = n;
    this._heatCanvas = canvas;
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(n, n);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < map.length; i++) {
      const v = map[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = Math.max(hi - lo, 1);
    for (let v = 0; v < n; v++) {
      for (let u = 0; u < n; u++) {
        const val = map[v * n + u];
        const t = (val - lo) / span;
        const i = ((n - 1 - u) * n + v) * 4;
        img.data[i] = Math.round(40 + 200 * t);
        img.data[i + 1] = Math.round(30 + 80 * (1 - Math.abs(t - 0.5) * 2));
        img.data[i + 2] = Math.round(40 + 40 * (1 - t));
        img.data[i + 3] = 180;
      }
    }
    ctx.putImageData(img, 0, 0);
    if (this._heatTex) this._heatTex.dispose();
    this._heatTex = new THREE.CanvasTexture(canvas);
    this._heatTex.magFilter = THREE.NearestFilter;
    this.heat.material.map = this._heatTex;
    this.heat.material.needsUpdate = true;
    this.heat.visible = true;
  }

  applyState(state, dt) {
    if (!state) return;
    const speed = state.belt?.v_belt_m_s || 0;
    this._beltPhase = (this._beltPhase + speed * dt) % 0.10;
    this.markers.forEach((m, i) => {
      const y = 0.50 - ((i * 0.10 + this._beltPhase) % 1.00);
      setFromZUp(m, 0, y, 0.001);
    });
    this._setStroke(state.actuator?.stroke_s || 0);

    const live = new Set();
    for (const can of state.cans || []) {
      live.add(can.can_id);
      const rec = this._ensureCan(can);
      const leaking = !!can.leak_source;
      const rejected = can.state === "REJECTED" || can.state === "REJECTING" || can.x_m > 0.001;
      const tint = rejected ? COLORS.canReject : leaking ? 0xe23b42 : COLORS.can;
      const emissive = leaking ? 0x7a1218 : 0x000000;
      if (rec.glb) {
        rec.group.position.set(can.x_m, can.y_m, can.z_m || 0.067);
        rec.group.quaternion.set(...QUAT_CAN_X90);
        if (rejected) {
          // Tip toward world +X around the belt axis while the can slides off.
          const tilt = Math.min(0.55, Math.max(0, can.x_m) * 3.2);
          const tiltQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tilt);
          rec.group.quaternion.premultiply(tiltQ);
        }
        tintObject(rec.body, tint, emissive);
      } else {
        const bottom = 0.00058;
        setFromZUp(rec.group, can.x_m, can.y_m, bottom + 0.083);
        rec.body.material.color.setHex(tint);
        rec.body.material.emissive.setHex(emissive);
      }
      rec.pinhole.visible = leaking;
      rec.cone.visible = leaking;
      if (leaking) {
        const ang = ((can.pinhole_angle_deg || 0) * Math.PI) / 180;
        const z = can.pinhole_z_m || 0.067;
        if (rec.glb) {
          // Can local frame: +90° X maps local Y → world Z. Inverse puts the
          // world pinhole offset into the CAD body frame.
          const dx = 0.0225 * Math.cos(ang);
          const dy = 0.0225 * Math.sin(ang);
          const dz = z - (can.z_m || 0.067);
          rec.pinhole.position.set(dx, dz, -dy);
          rec.cone.position.copy(rec.pinhole.position);
          rec.cone.rotation.set(0, 0, 0);
          rec.cone.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(dx, 0, -dy).normalize(),
          );
        } else {
          const bottom = 0.00058;
          rec.pinhole.position.set(0.0225 * Math.cos(ang), z - (bottom + 0.083), -0.0225 * Math.sin(ang));
          rec.cone.position.copy(rec.pinhole.position);
          rec.cone.rotation.z = Math.PI / 2;
          rec.cone.rotation.y = -ang;
        }
      }
    }
    for (const [id, rec] of this.cans) {
      if (!live.has(id)) {
        this.canRoot.remove(rec.group);
        this.cadRoot.remove(rec.group);
        this.cans.delete(id);
      }
    }

    this.rayGroup.clear();
    if (this.toggles.rays) {
      const origin = zUpToYUp(0.335, 0.100, 0.090);
      for (const can of state.cans || []) {
        if (!can.leak_source && can.state !== "IN_WINDOW") continue;
        const tgt = can.leak_xyz_m || [can.x_m, can.y_m, can.z_m];
        const end = zUpToYUp(tgt[0], tgt[1], tgt[2]);
        const geom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(...origin),
          new THREE.Vector3(...end),
        ]);
        this.rayGroup.add(new THREE.Line(geom, new THREE.LineBasicMaterial({ color: can.leak_source ? 0xff6644 : 0x4a90c8 })));
      }
    }

    this._updateHeat(state.acoustic);
    this.portGroup.visible = this.toggles.ports;
    this.plane.visible = this.toggles.plane;
    this.rayGroup.visible = this.toggles.rays;
    this.axes.visible = this.toggles.axes;
  }

  render(dt) {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this._frames += 1;
    const now = performance.now();
    if (now - this._fpsT >= 500) {
      this.fps = (this._frames * 1000) / (now - this._fpsT);
      this._frames = 0;
      this._fpsT = now;
    }
  }
}
