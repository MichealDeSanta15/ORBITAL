/**
 * Free-flight engine for explore.html.
 *
 * The whole solar system in one scene, with distances compressed by a power law
 * (toggleable to true linear scale) and radii by a square root so every world is
 * visible at the same time. Camera motion is a hand-rolled orbit-and-dolly so
 * focusing on a new target is a single smooth tween rather than a jump.
 */
import * as THREE from 'three';
import { bodies, orbitalPosition } from '../data.mjs';

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/**
 * Distance layout, in scene units.
 *
 *  · compressed — a power law (au^0.55) so Mercury and Neptune share a frame.
 *  · true       — linear in AU, so the *ratios* between orbits are exact.
 *                 One AU is 46 units, which puts Mercury's perihelion (0.31 AU)
 *                 outside the Sun's drawn radius and keeps Pluto inside the
 *                 camera's far plane.
 *
 * In both modes planetary radii are square-root compressed (see visualRadius),
 * because a true-radius Earth would be a sub-pixel dot at Neptune's orbit.
 * The UI says so; "true" refers to distance alone.
 */
export const AU_UNITS = 46;

export function orbitRadius(au, compressed = true) {
  if (au === 0) return 0;
  return compressed ? 6 + Math.pow(au, 0.55) * 10 : AU_UNITS * au;
}

/* Radii: square-root compression, so the Sun stays dominant but the Moon is visible. */
export function visualRadius(radiusKm) {
  return 1.0 * Math.sqrt(radiusKm / 6371);
}

const SUN_RADIUS = 7;

export class Flight {
  constructor(stage) {
    this.stage = stage;
    this.entries = new Map();   // id -> { body, group, radius, orbit }
    this.compressed = true;
    // The simulation epoch. update() re-lays the planets every frame, so it
    // must use this rather than `new Date()` or time-warp has no effect.
    this.date = new Date();
    this.focusId = 'system';
    this.onSelect = null;
    this.onHover = null;

    // Camera rig: yaw/pitch/distance around a moving target point.
    this.rig = {
      target: new THREE.Vector3(0, 0, 0),
      yaw: 0.85, pitch: 0.52, distance: 62,
      goalTarget: new THREE.Vector3(0, 0, 0),
      goalDistance: 62,
    };
    this.dragging = false;
    this.dragged = 0;
    this.autoRotate = true;

    this.raycaster = new THREE.Raycaster();
    this.pointerNdc = new THREE.Vector2(2, 2);
    this.hoverId = null;
    this.clock = 0;
  }

  async build() {
    const { stage } = this;
    this.root = new THREE.Group();
    stage.scene.add(this.root);

    this.starfield = await stage.createStarField({ scale: 1400, brightness: 1.0 });
    this.root.add(this.starfield);

    // A faint galactic band behind everything.
    this.buildGalacticBand();

    // The Sun.
    const sunBody = bodies.sun;
    const sun = stage.createBody({
      radius: SUN_RADIUS, texture: sunBody.texture, emissive: true,
      emissiveColor: '#ffb545', emissiveIntensity: 2.4, segments: 64,
    });
    const sunMat = sun.userData.parts.material;
    sunMat.emissiveMap = sunMat.map;
    sunMat.map = null;
    sunMat.roughness = 1;
    this.root.add(sun);
    this.sun = sun;

    const light = new THREE.PointLight(0xffe6c2, 900, 4000, 1.7);
    this.root.add(light);
    this.light = light;

    // Planets, dwarf planets and moons.
    const satellites = [];
    for (const body of Object.values(bodies)) {
      if (body.id === 'sun' || body.group === 'exotic') continue;
      if (body.parent) { satellites.push(body); continue; }
      this.addWorld(body);
    }
    // Moons hang off their parent so they travel with it.
    for (const body of satellites) {
      const parent = this.entries.get(body.parent);
      const radius = Math.max(0.1, visualRadius(body.radiusKm) * 1.25);
      const group = stage.createBody({
        radius, texture: body.texture, bumpTexture: body.bump, segments: 36,
      });
      const orbit = group.userData.orbit = {
        parentId: body.parent,
        radius: Math.max(parent.radius * 2.4, 1.5),
        angle: Math.random() * Math.PI * 2,
        speed: 0.12,
      };
      group.position.copy(parent.group.position);
      this.root.add(group);
      this.entries.set(body.id, { body, group, radius, orbit, mesh: group.userData.parts.sphere });
    }

    // Other stars, placed on a wide arc far out.
    const exotics = Object.values(bodies).filter((b) => b.group === 'exotic');
    exotics.forEach((body, i) => {
      const radius = 2.2 + i * 0.7;
      const group = stage.createBody({
        radius, texture: body.texture, emissive: true, emissiveColor: body.palette[0],
        emissiveIntensity: 2.2, segments: 48,
      });
      const m = group.userData.parts.material;
      m.emissiveMap = m.map; m.map = null;
      const angle = -0.9 + i * 0.42;
      group.position.set(Math.cos(angle) * 150, 14 + i * 9, Math.sin(angle) * 150);
      this.root.add(group);
      this.entries.set(body.id, { body, group, radius, mesh: group.userData.parts.sphere });
    });

    this.buildOrbits();
    stage.setSunDirection(1, 0.3, 0.4);
    this.rig.distance = 62;
    this.applyRig(true);

    // Pointer wiring.
    const canvas = stage.canvas;
    canvas.style.pointerEvents = 'auto';
    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true; this.dragged = 0; this.lastX = e.clientX; this.lastY = e.clientY;
      this.autoRotate = false;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX, dy = e.clientY - this.lastY;
      this.lastX = e.clientX; this.lastY = e.clientY;
      this.dragged += Math.abs(dx) + Math.abs(dy);
      this.rig.yaw -= dx * 0.005;
      this.rig.pitch = Math.max(-1.35, Math.min(1.35, this.rig.pitch + dy * 0.004));
    });
    canvas.addEventListener('pointerup', (e) => {
      this.dragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
      if (this.dragged < 6) this.pick();
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = Math.exp(e.deltaY * 0.0011);
      this.rig.goalDistance = Math.max(1.4, Math.min(4000, this.rig.goalDistance * factor));
    }, { passive: false });
    canvas.addEventListener('pointerleave', () => {
      this.pointerNdc.set(2, 2);
      if (this.hoverId) { this.hoverId = null; this.onHover?.(null); }
    });
  }

  addWorld(body) {
    const radius = body.id === 'sun' ? SUN_RADIUS : Math.max(0.14, visualRadius(body.radiusKm));
    const group = this.stage.createBody({
      radius,
      texture: body.texture,
      nightTexture: body.night,
      cloudTexture: body.clouds,
      bumpTexture: body.bump,
      bumpScale: 0.03,
      atmosphere: Boolean(body.atmosphereColor),
      atmosphereColor: body.atmosphereColor ?? '#5aa9ff',
      atmosphereIntensity: body.id === 'earth' ? 1.1 : 0.55,
      segments: radius > 2 ? 72 : 44,
    });
    if (body.ring) {
      const rings = this.stage.createRings({
        inner: radius * 1.32, outer: radius * 2.3, texture: body.ring, opacity: 0.92,
      });
      rings.rotation.x = -Math.PI / 2 + 0.04;
      group.add(rings);
      group.userData.rings = rings;
    }
    if (body.tilt) group.rotation.z = (body.tilt * Math.PI) / 180 * 0.35;
    this.root.add(group);
    this.entries.set(body.id, {
      body, group, radius, mesh: group.userData.parts.sphere,
      orbit: body.a ? { au: body.a, angle: 0 } : null,
    });
    return group;
  }

  buildOrbits() {
    if (this.orbitGroup) {
      this.root.remove(this.orbitGroup);
      this.orbitGroup.traverse((o) => o.geometry?.dispose());
    }
    this.orbitGroup = new THREE.Group();
    this.root.add(this.orbitGroup);
    for (const [id, entry] of this.entries) {
      if (!entry.orbit?.au) continue;
      const r = orbitRadius(entry.orbit.au, this.compressed);
      const e = entry.body.ecc ?? 0;
      const points = [];
      for (let i = 0; i <= 160; i++) {
        const theta = (i / 160) * Math.PI * 2;
        const rr = r * (1 - e * e) / (1 + e * Math.cos(theta));
        points.push(new THREE.Vector3(Math.cos(theta) * rr, 0, Math.sin(theta) * rr));
      }
      const line = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: 0x2c3d55, transparent: true, opacity: 0.5 }),
      );
      line.userData.bodyId = id;
      this.orbitGroup.add(line);
    }
  }

  buildGalacticBand() {
    // Sparse star dust along a tilted plane, read as the Milky Way behind the scene.
    const count = 9000;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const r = 600 + Math.random() * 700;
      const spread = (Math.random() + Math.random() + Math.random() - 1.5) * 130;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = spread;
      positions[i * 3 + 2] = Math.sin(theta) * r;
      color.setHSL(0.09 + Math.random() * 0.5, 0.22, 0.55 + Math.random() * 0.35);
      colors[i * 3] = color.r; colors[i * 3 + 1] = color.g; colors[i * 3 + 2] = color.b;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(count).fill(1.1), 1));
    const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      vertexShader: `attribute vec3 aColor; attribute float aSize; varying vec3 vColor;
        void main(){ vColor=aColor; vec4 mv=modelViewMatrix*vec4(position,1.0);
        gl_PointSize = clamp(aSize * 1.4, 0.6, 3.0); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vColor; void main(){ vec2 d=gl_PointCoord-0.5;
        if(length(d)>0.5) discard; gl_FragColor=vec4(vColor, 0.5); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    points.rotation.set(1.1, 0.2, 0.3);
    this.root.add(points);
    this.band = points;
  }

  /* ── layout ────────────────────────────────────────────────────────────── */

  layout(date = new Date()) {
    for (const [id, entry] of this.entries) {
      if (id === 'sun') continue;
      if (entry.orbit?.au) {
        const pos = orbitalPosition(entry.body, date);
        const angle = Number.isFinite(pos.angle) ? pos.angle : 0;
        const r = orbitRadius(entry.orbit.au, this.compressed);
        const eccentric = this.compressed ? 1 : (pos.r / entry.body.a);
        entry.group.position.set(
          Math.cos(angle) * r * eccentric, 0, Math.sin(angle) * r * eccentric,
        );
      } else if (entry.orbit?.parentId) {
        const parent = this.entries.get(entry.orbit.parentId);
        if (!parent) continue;
        entry.orbit.angle += 0.002 * entry.orbit.speed * 60;
        const o = entry.orbit;
        entry.group.position.set(
          parent.group.position.x + Math.cos(o.angle) * parent.radius * 2.6,
          Math.sin(o.angle * 0.7) * parent.radius * 0.35,
          parent.group.position.z + Math.sin(o.angle) * parent.radius * 2.6,
        );
      }
    }
  }

  /** Advance (or set) the simulation epoch. */
  setDate(date) { this.date = date; this.layout(date); }

  setCompressed(value) {
    this.compressed = value;
    this.buildOrbits();
    this.layout();
    // True scale puts Pluto near 70 AU; pull back enough to see the system.
    if (this.focusId === 'system') this.rig.goalDistance = value ? 62 : 300;
  }

  /* ── focus ─────────────────────────────────────────────────────────────── */

  /**
   * WASD / arrow-key panning across the ecliptic plane.
   *
   * The camera keeps its own yaw, so movement is relative to the view
   * direction rather than to world axes — pressing W always goes "forward"
   * from where you are looking.
   */
  pan(dt, keys) {
    const speed = (this.rig.goalDistance * 0.85 + 2) * dt;
    let forward = 0;
    let strafe = 0;
    if (keys.has('w') || keys.has('arrowup')) forward += 1;
    if (keys.has('s') || keys.has('arrowdown')) forward -= 1;
    if (keys.has('a') || keys.has('arrowleft')) strafe -= 1;
    if (keys.has('d') || keys.has('arrowright')) strafe += 1;
    if (!forward && !strafe) return false;

    // Flatten the view direction onto the orbital plane: flying "up" out of
    // the system is disorienting, so pitch is ignored here.
    const fx = -Math.sin(this.rig.yaw);
    const fz = -Math.cos(this.rig.yaw);
    const sx = Math.cos(this.rig.yaw);
    const sz = -Math.sin(this.rig.yaw);

    const dx = (fx * forward + sx * strafe) * speed;
    const dz = (fz * forward + sz * strafe) * speed;
    this.rig.goalTarget.x += dx;
    this.rig.goalTarget.z += dz;
    this.rig.target.x += dx;
    this.rig.target.z += dz;
    this.autoRotate = false;
    return true;
  }

  focus(id, { notify = true } = {}) {
    this.focusId = id;
    this.autoRotate = false;
    if (id === 'system') {
      this.rig.goalTarget.set(0, 0, 0);
      this.rig.goalDistance = this.compressed ? 66 : 320;
      this.rig.pitch = 0.62;
    } else {
      const entry = this.entries.get(id);
      if (!entry) return;
      this.rig.goalTarget.copy(entry.group.position);
      this.rig.goalDistance = Math.max(2.2, entry.radius * 3.6);
      if (entry.body.group === 'moon') this.rig.goalDistance = Math.max(1.6, entry.radius * 5);
    }
    if (notify) this.onSelect?.(id);
  }

  /* ── picking ───────────────────────────────────────────────────────────── */

  pick() {
    this.raycaster.setFromCamera(this.pointerNdc, this.stage.camera);
    const meshes = [...this.entries.values()].map((e) => e.mesh).filter(Boolean);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (!hits.length) return;
    const hit = hits[0].object;
    for (const [id, entry] of this.entries) {
      if (entry.mesh === hit) { this.focus(id); return; }
    }
  }

  updateHover() {
    this.raycaster.setFromCamera(this.pointerNdc, this.stage.camera);
    const meshes = [...this.entries.values()].map((e) => e.mesh).filter(Boolean);
    const hits = this.raycaster.intersectObjects(meshes, false);
    let id = null;
    if (hits.length) {
      for (const [key, entry] of this.entries) {
        if (entry.mesh === hits[0].object) { id = key; break; }
      }
    }
    if (id !== this.hoverId) {
      this.hoverId = id;
      this.stage.canvas.style.cursor = id ? 'pointer' : 'grab';
      this.onHover?.(id);
    }
  }

  /* ── camera ────────────────────────────────────────────────────────────── */

  applyRig(snap = false) {
    const { rig } = this;
    const blend = snap ? 1 : 0.09;
    // Follow the target: fast when far away, so fly-to feels responsive.
    rig.target.lerp(rig.goalTarget, snap ? 1 : 0.12);
    rig.distance += (rig.goalDistance - rig.distance) * blend;

    const cosPitch = Math.cos(rig.pitch);
    const x = rig.target.x + Math.sin(rig.yaw) * cosPitch * rig.distance;
    const y = rig.target.y + Math.sin(rig.pitch) * rig.distance;
    const z = rig.target.z + Math.cos(rig.yaw) * cosPitch * rig.distance;

    const camera = this.stage.camera;
    camera.position.set(x, y, z);
    camera.lookAt(rig.target);
    // Keep the far plane sane for the enormous scene.
    if (camera.far < 4000) { camera.far = 6000; camera.updateProjectionMatrix(); }
  }

  update(time, delta) {
    this.clock += delta;
    this.layout(this.date);

    // Slow spin so nothing looks frozen.
    for (const [id, entry] of this.entries) {
      if (id === 'sun') continue;
      const day = Math.abs(entry.body.day ?? 24);
      const rate = day < 1 ? 0.2 : Math.min(0.5, 60 / day);
      entry.group.rotation.y += delta * rate * 0.35;
      const parts = entry.group.userData.parts;
      if (parts?.clouds) parts.clouds.rotation.y = entry.group.rotation.y * 1.1;
      if (parts?.halo) parts.halo.material.uniforms.uSunDirection.value.copy(entry.group.position).negate().normalize();
      if (entry.group.userData.rings) {
        const rings = entry.group.userData.rings;
        rings.material.uniforms.uPlanetCenter.value.copy(entry.group.position);
        rings.material.uniforms.uSunDirection.value.copy(entry.group.position).negate().normalize();
      }
    }

    this.sun.rotation.y += delta * 0.02;
    if (this.autoRotate) this.rig.yaw += delta * 0.028;
    else if (this.focusId === 'system') this.rig.yaw += delta * 0.006;

    // When following a world, keep the rig glued to it as it orbits.
    if (this.focusId !== 'system') {
      const entry = this.entries.get(this.focusId);
      if (entry) this.rig.goalTarget.copy(entry.group.position);
    }

    this.applyRig();
    this.starfield.rotation.y = time * 0.00035;
    if (this.band) this.band.rotation.y = time * 0.00012;
    if (!this.dragging) this.updateHover();
  }

  /** Screen-space positions of every world, for the DOM label layer. */
  projectLabels() {
    const camera = this.stage.camera;
    const width = this.stage.canvas.clientWidth;
    const height = this.stage.canvas.clientHeight;
    const vector = new THREE.Vector3();
    const labels = [];
    for (const [id, entry] of this.entries) {
      if (id === 'sun') continue;
      if (entry.body.group === 'moon') continue;
      vector.copy(entry.group.position).project(camera);
      if (vector.z > 1 || vector.z < -1) continue;
      labels.push({
        id,
        name: entry.body.name,
        x: (vector.x * 0.5 + 0.5) * width,
        y: (-vector.y * 0.5 + 0.5) * height,
        visible: Math.abs(vector.x) < 1.2 && Math.abs(vector.y) < 1.2,
      });
    }
    return labels;
  }

  animateIn() {
    this.rig.distance = 420;
    this.rig.goalDistance = 62;
    this.rig.pitch = 1.1;
  }
}
