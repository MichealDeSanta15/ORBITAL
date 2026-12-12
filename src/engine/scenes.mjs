/**
 * Scenes for the scroll narrative.
 *
 * Each scene owns its own Three.js content and exposes:
 *   enter(stage), update(time, delta), exit(), focus(id), setPointer(x, y)
 *
 * The director cross-fades between scenes with a short camera dolly + opacity,
 * so transitions feel like edits rather than switches.
 */
import * as THREE from 'three';
import { bodies, orbitalPosition, nextPerihelion, hotspotsFor } from '../data.mjs';

const { clamp } = await import('../data.mjs');

/* ─────────────────────────────── helpers ─────────────────────────────────── */

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const lerp = (a, b, t) => a + (b - a) * t;

function drift(object, time, amount = 0.02, speed = 0.15) {
  object.position.y += Math.sin(time * speed) * amount * 0.02;
  object.rotation.z = Math.sin(time * speed * 0.7) * amount * 0.06;
}

/**
 * Release a subtree's GPU resources.
 *
 * Textures are deliberately left alone: TextureLibrary caches them by file and
 * shares them across scenes, so disposing one would blank that map everywhere
 * else it appears.
 */
function disposeSubtree(root) {
  root.traverse((object) => {
    object.geometry?.dispose?.();
    if (Array.isArray(object.material)) object.material.forEach((m) => m.dispose?.());
    else object.material?.dispose?.();
  });
}

/**
 * A soft radial puff, generated on a canvas.
 *
 * Sprites need a map, and shipping a PNG for it would add weight for something
 * this trivial. A 128px radial gradient is a few lines, generated once per page.
 */
let puffTextureCache = null;
function makePuffTexture() {
  if (puffTextureCache) return puffTextureCache;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.32)');
  gradient.addColorStop(0.7, 'rgba(255,255,255,0.06)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  puffTextureCache = texture;
  return texture;
}

/** Add and return a wrapper group. */
function layer(parent, name) {
  const group = new THREE.Group();
  group.name = name;
  parent.add(group);
  return group;
}

/* ─────────────────────────────── ORIGIN ──────────────────────────────────── */

export class OriginScene {
  constructor(stage) { this.stage = stage; this.time = 0; }

  async enter() {
    const { stage } = this;
    this.root = layer(stage.scene, 'origin');
    this.starfield = await stage.createStarField({ scale: 700 });
    this.root.add(this.starfield);

    // Earth, lit from the left so the terminator falls across the copy.
    const earth = stage.createBody({
      radius: 2.6,
      texture: 'earth_day.jpg',
      nightTexture: 'earth_night.jpg',
      cloudTexture: 'earth_clouds.jpg',
      bumpTexture: 'earth_bump.jpg',
      atmosphere: true,
      atmosphereColor: '#4b9bff',
      atmosphereIntensity: 1.05,
      atmospherePower: 2.2,
      segments: 128,
    });
    earth.position.set(2.1, -0.1, 0);
    this.root.add(earth);
    this.earth = earth;

    // A faint ringed planet behind Earth, for depth. It used to sit at
    // (-5.5, 2.2, -6), which projected it straight over the "O" in the hero
    // headline — and with its rings at opacity 0 it read as a brown smudge
    // rather than a planet. Now it peeks out from behind Earth's upper right,
    // with the rings visible enough to be recognisable.
    const saturn = stage.createBody({
      radius: 0.62, texture: 'saturn.jpg', atmosphere: true, atmosphereColor: '#e5cf9f',
      atmosphereIntensity: 0.3, atmospherePower: 2.6, segments: 64,
    });
    const rings = stage.createRings({ inner: 1.28, outer: 2.35, texture: 'saturn_ring.png', opacity: 0.55 });
    rings.rotation.x = -Math.PI / 2 + 0.34;
    saturn.add(rings);
    saturn.position.set(5.4, 2.6, -7.5);
    this.root.add(saturn);
    this.saturn = saturn;
    this.rings = rings;

    stage.setSunDirection(-1, 0.15, 0.35);
    stage.camera.position.set(0, 0, 9);
    stage.camera.lookAt(0, 0, 0);
    stage.gradePass.uniforms.uVignette.value = 0.95;
  }

  update(time, delta) {
    this.time += delta;
    const { stage } = this;
    if (this.earth) {
      this.earth.rotation.y += delta * 0.035;
      const parts = this.earth.userData.parts;
      parts.clouds.rotation.y = this.earth.rotation.y * 1.12;
      // Night lights + atmosphere follow the sun.
      parts.night.rotation.y = this.earth.rotation.y;
      parts.halo.material.uniforms.uSunDirection.value.copy(stage.sunDirection);
      parts.night.material.opacity = 0.9;
    }
    // Orbit camera very subtly with the pointer.
    const px = stage.pointer?.x ?? 0, py = stage.pointer?.y ?? 0;
    stage.camera.position.x += (px * 0.55 - stage.camera.position.x) * 0.03;
    stage.camera.position.y += (-py * 0.35 - stage.camera.position.y) * 0.03;
    stage.camera.lookAt(0.5, 0, 0);
    if (this.saturn) { this.saturn.rotation.y += delta * 0.05; this.starfield.rotation.y += delta * 0.0006; }
    if (this.rings) {
      this.rings.material.uniforms.uPlanetCenter.value.copy(this.saturn.position);
      this.rings.material.uniforms.uSunDirection.value.copy(stage.sunDirection);
    }
  }

  exit() { this.root.visible = false; }
  dispose() { this.stage.scene.remove(this.root); }
}

/* ─────────────────────────────── DEPARTURE ───────────────────────────────── */

export class DepartureScene {
  constructor(stage) { this.stage = stage; }

  async enter() {
    const { stage } = this;
    this.root = layer(stage.scene, 'departure');
    this.starfield = await stage.createStarField({ scale: 700, brightness: 0.8 });
    this.root.add(this.starfield);

    const earth = stage.createBody({
      radius: 3.4, texture: 'earth_day.jpg', nightTexture: 'earth_night.jpg',
      cloudTexture: 'earth_clouds.jpg', bumpTexture: 'earth_bump.jpg',
      atmosphere: true, atmosphereColor: '#4b9bff', atmosphereIntensity: 1.2, segments: 128,
    });
    earth.position.set(2.9, 0, -1);
    this.root.add(earth);
    this.earth = earth;

    // The Moon, at roughly true separation scaled to the frame.
    const moon = stage.createBody({ radius: 0.92, texture: 'moon.jpg', bumpTexture: 'moon_bump.jpg', segments: 64 });
    moon.position.set(-3.2, 0.9, -2.5);
    this.root.add(moon);
    this.moon = moon;

    stage.setSunDirection(-0.9, 0.3, 0.6);
    stage.camera.position.set(0, 0, 10);
  }

  update(time, delta) {
    const { stage } = this;
    this.earth.rotation.y += delta * 0.03;
    const parts = this.earth.userData.parts;
    parts.clouds.rotation.y = this.earth.rotation.y * 1.2;
    parts.halo.material.uniforms.uSunDirection.value.copy(stage.sunDirection);
    this.moon.rotation.y += delta * 0.01;
    this.moon.position.x = -3.2 + Math.sin(time * 0.06) * 0.35;
    this.moon.position.z = -2.5 + Math.cos(time * 0.06) * 0.3;
    stage.starfieldRotation = time * 0.0004;
    this.starfield.rotation.y = time * 0.0006;
    stage.gradePass.uniforms.uVignette.value = 0.9;
  }

  exit() { this.root.visible = false; }
  dispose() { this.stage.scene.remove(this.root); }
}

/* ─────────────────────────────── ATLAS ───────────────────────────────────── */

export class AtlasScene {
  constructor(stage) {
    this.stage = stage;
    this.current = null;
    this.rotation = 14 * Math.PI / 180;
    this.autoSpin = true;
    // Drag-to-spin with inertia: velocity decays so a flick keeps turning.
    this.angularVelocity = 0;
    this.dragging = false;
    this.lastPointerX = 0;
    this.bindDrag();
  }

  /** Pointer drag spins the globe; releasing carries the momentum. */
  bindDrag() {
    const canvas = this.stage.canvas;
    const onDown = (event) => {
      this.dragging = true;
      this.autoSpin = false;
      this.lastPointerX = event.clientX;
      this.angularVelocity = 0;
      canvas.setPointerCapture?.(event.pointerId);
    };
    const onMove = (event) => {
      if (!this.dragging) return;
      const dx = event.clientX - this.lastPointerX;
      this.lastPointerX = event.clientX;
      const delta = dx * 0.005;
      this.rotation += delta;
      // Remember the last frame's angular speed for the inertia hand-off.
      this.angularVelocity = delta;
    };
    const onUp = () => { this.dragging = false; };

    this._dragHandlers = { onDown, onMove, onUp };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
  }

  unbindDrag() {
    const canvas = this.stage.canvas;
    const { onDown, onMove, onUp } = this._dragHandlers ?? {};
    if (!onUp) return;
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
  }

  async enter() {
    const { stage } = this;
    this.root = layer(stage.scene, 'atlas');
    this.starfield = await stage.createStarField({ scale: 700, brightness: 0.7 });
    this.root.add(this.starfield);
    stage.setSunDirection(-0.55, 0.18, 0.82);
    stage.camera.position.set(0, 0.15, 8.6);
    stage.focusAt = new THREE.Vector3(0.9, 0, 0);
    this.root2 = layer(stage.scene, 'atlas-secondary');

    // Annotations are DOM, not geometry: text in WebGL at this size would need a
    // texture atlas, and DOM gives us crisp type and real hit targets.
    this.hotspotLayer = document.createElement('div');
    this.hotspotLayer.className = 'hotspot-layer';
    // On body, not inside .stage: that container is z-index 0 behind the
    // content, so labels parented to it are invisible.
    document.body.append(this.hotspotLayer);
    this.hotspotNodes = new Map();

    this.load('earth');
  }

  load(id) {
    if (this.current?.id === id) return;
    if (this.current) {
      this.root.remove(this.current.group);
      // Dispose geometries AND materials. Only geometry was released before,
      // so every world you clicked left its albedo, atmosphere, night-lights
      // and cloud shaders on the GPU — 25 bodies' worth of shader programs by
      // the end of a browse.
      disposeSubtree(this.current.group);
    }
    const body = bodies[id] ?? bodies.earth;
    const radius = 2.55;
    const group = this.stage.createBody({
      radius,
      texture: body.texture,
      nightTexture: body.night,
      cloudTexture: body.clouds,
      bumpTexture: body.bump,
      bumpScale: 0.035,
      atmosphere: Boolean(body.atmosphereColor),
      atmosphereColor: body.atmosphereColor ?? '#6ba7ff',
      atmosphereIntensity: body.atmoStrength ? body.atmoStrength * 1.1 : 0.9,
      // 96 rather than 128: the globe fills the viewport, so this is fill-rate
      // bound, and the silhouette is identical at this size.
      segments: 96,
    });
    if (body.emissive) {
      const m = group.userData.parts.material;
      m.emissiveMap = m.map;
      m.emissive = new THREE.Color(body.palette[1]);
      m.emissiveIntensity = 1.35;
      m.map = null;
      m.roughness = 1;
    }

    // Rings (Saturn). Tilt for the planet's true obliquity.
    if (body.ring) {
      const scaled = radius * 1.0;
      const rings = this.stage.createRings({
        inner: scaled * 1.28, outer: scaled * 2.35, texture: body.ring, opacity: 0.95,
      });
      rings.rotation.x = -Math.PI / 2 + 0.06;
      group.add(rings);
      group.userData.rings = rings;
      group.rotation.z = 0.0;
      group.rotation.x = body.tilt && body.tilt > 60 ? 0.45 : 0.1;
    }
    group.position.set(0.9, 0, 0);
    group.rotation.y = this.rotation;

    // Leave room for the moon neighbours when applicable.
    const moons = [];
    if (id === 'earth') {
      const moonBody = bodies.moon;
      const m = this.stage.createBody({ radius: radius * 0.2724, texture: moonBody.texture, bumpTexture: moonBody.bump, segments: 64 });
      group.parent;
      this.root.add(m);
      m.userData.orbitRadius = radius * 3.2;
      moons.push(m);
    }
    this.moons = moons;
    this.root.add(group);
    if (this.hotspotLayer) this.hotspotLayer.style.display = '';
    this.current = { id, group, radius, tilt: (body.tilt ?? 0) * Math.PI / 180 };
    this.hotspots = hotspotsFor(id);
    this.clearHotspots();
    this.introT = 0;
  }

  /** One small panel, reused, anchored to whichever annotation was clicked. */
  showHotspotNote(spot, anchor) {
    if (!this.notePanel) {
      this.notePanel = document.createElement('div');
      this.notePanel.className = 'hotspot-note';
      this.notePanel.setAttribute('role', 'status');
      this.hotspotLayer.append(this.notePanel);
      // A single document listener closes it; stopPropagation on the button
      // keeps the click that opened it from closing it again.
      this._closeNote = () => { if (this.notePanel) this.notePanel.classList.remove('show'); };
      document.addEventListener('click', this._closeNote);
    }
    this.notePanel.innerHTML = `<b>${spot.name}</b><span>${spot.note}</span>`;
    const rect = anchor.getBoundingClientRect();
    this.notePanel.style.left = `${rect.left + rect.width / 2}px`;
    this.notePanel.style.top = `${rect.bottom + 10}px`;
    this.notePanel.classList.add('show');
  }

  /** Remove every hotspot label (on body change or teardown). */
  clearHotspots() {
    for (const node of this.hotspotNodes?.values() ?? []) node.remove();
    this.hotspotNodes?.clear();
    this.notePanel?.classList.remove('show');
  }

  /**
   * Place each hotspot label where its lat/lon projects on the spinning globe,
   * hiding any that have rotated round the back.
   */
  paintHotspots() {
    if (!this.hotspotLayer || !this.current) return;
    // Re-assert visibility every frame rather than only on load(): re-entering
    // the atlas with the same body selected skips load(), so exit()'s hide
    // would otherwise stick and the labels would never come back.
    if (this.hotspotLayer.style.display === 'none') this.hotspotLayer.style.display = '';
    const group = this.current.group;
    // The renderer updates world matrices during composer.render(), which runs
    // *after* this callback — so without this the projection uses last frame's
    // transform (or identity on the first frame) and every label gets culled.
    group.updateMatrixWorld(true);
    const radius = this.current.radius;
    const rect = this.stage.canvas.getBoundingClientRect();
    const camera = this.stage.camera;
    const world = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const toCamera = new THREE.Vector3();
    const seen = new Set();

    for (const spot of this.hotspots ?? []) {
      const lat = THREE.MathUtils.degToRad(spot.lat);
      const lon = THREE.MathUtils.degToRad(spot.lon);
      // Equirectangular mapping: lon 0 faces +Z on the standard texture layout.
      normal.set(
        Math.cos(lat) * Math.sin(lon),
        Math.sin(lat),
        Math.cos(lat) * Math.cos(lon),
      );
      world.copy(normal).multiplyScalar(radius * 1.02);
      group.localToWorld(world);

      // Back-face cull: if the surface normal points away, the label is behind.
      const worldNormal = normal.clone().transformDirection(group.matrixWorld);
      toCamera.copy(camera.position).sub(world).normalize();
      const facing = worldNormal.dot(toCamera);
      if (facing < 0.12) continue;

      const projected = world.clone().project(camera);
      if (projected.z > 1) continue;
      const x = (projected.x * 0.5 + 0.5) * rect.width;
      const y = (-projected.y * 0.5 + 0.5) * rect.height;
      if (x < -40 || x > rect.width + 40 || y < -30 || y > rect.height + 30) continue;

      seen.add(spot.name);
      let node = this.hotspotNodes.get(spot.name);
      if (!node) {
        node = document.createElement('button');
        node.type = 'button';
        node.className = 'hotspot';
        node.innerHTML = `<span class="hotspot-dot"></span><span class="hotspot-label">${spot.name}</span>`;
        // The note is shown in a popover on click rather than a title tooltip:
        // tooltips are unavailable to touch and awkward for keyboard users.
        node.addEventListener('click', (event) => {
          event.stopPropagation();
          this.showHotspotNote(spot, node);
        });
        this.hotspotLayer.append(node);
        this.hotspotNodes.set(spot.name, node);
      }
      // Fade as the feature turns away, so it does not pop out of existence.
      node.style.opacity = String(Math.min(1, (facing - 0.12) * 4).toFixed(2));
      node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }

    for (const [name, node] of this.hotspotNodes) {
      if (!seen.has(name)) { node.remove(); this.hotspotNodes.delete(name); }
    }
  }

  update(time, delta) {
    this.introT = Math.min(1, (this.introT ?? 0) + delta * 2.2);
    const e = easeInOut(this.introT);
    const { stage } = this;
    if (this.current) {
      const { group } = this.current;
      if (this.autoSpin) group.rotation.y += delta * 0.12;
      else group.rotation.y = this.rotation;
      const parts = group.userData.parts;
      // Not every body has an atmosphere shell — Mars and Mercury do not — so
      // this must be guarded or selecting them takes the whole scene down.
      if (parts.halo) parts.halo.material.uniforms.uSunDirection.value.copy(stage.sunDirection);
      if (parts.clouds) parts.clouds.rotation.y = group.rotation.y * 1.15;
      if (parts.night) parts.night.rotation.y = group.rotation.y;
      if (group.userData.rings) {
        const rings = group.userData.rings;
        rings.material.uniforms.uPlanetCenter.value.copy(group.position);
        rings.material.uniforms.uSunDirection.value.copy(stage.sunDirection);
        rings.rotation.z += delta * 0.012;
      }
      group.scale.setScalar(0.94 + e * 0.06);
    }
    for (const m of this.moons ?? []) {
      const angle = time * 0.18;
      m.position.set(0.9 + Math.cos(angle) * m.userData.orbitRadius, Math.sin(angle) * 0.28, Math.sin(angle) * m.userData.orbitRadius * 0.42);
      m.rotation.y = -angle;
    }
    const px = stage.pointer?.x ?? 0, py = stage.pointer?.y ?? 0;
    stage.camera.position.x += (px * 0.55 - stage.camera.position.x) * 0.04;
    stage.camera.position.y += (-py * 0.3 + 0.15 - stage.camera.position.y) * 0.04;
    stage.camera.lookAt(0.9, 0, 0);
    this.starfield.rotation.y = time * 0.0004;
    this.paintHotspots();
  }

  exit() {
    this.root.visible = false;
    // The hotspot labels live on document.body, not in the scene graph, so
    // hiding the root does not hide them — they would float over whichever
    // chapter comes next.
    if (this.hotspotLayer) this.hotspotLayer.style.display = 'none';
  }

  dispose() {
    if (this._closeNote) document.removeEventListener('click', this._closeNote);
    this.hotspotLayer?.remove();
    this.unbindDrag();
    this.stage.scene.remove(this.root);
  }
}

/* ─────────────────────────────── NEBULA ──────────────────────────────────── */

/**
 * The stellar nursery, as a scroll-driven descent.
 *
 * Rather than two chapters that cut between an exterior and an interior, this
 * is one continuous journey: the camera starts outside a cloud of layered
 * noise, pushes through the outer shells, and ends among the gas with the
 * proto-stars around it. Scroll position drives the camera, so the visitor is
 * travelling rather than watching.
 */
export class NebulaScene {
  constructor(stage) {
    this.stage = stage;
    this.progress = 0;      // 0 = outside, 1 = deep inside
    this.smooth = 0;        // eased toward progress each frame
  }

  async enter() {
    const { stage } = this;
    this.root = layer(stage.scene, 'nebula');
    this.starfield = await stage.createStarField({ scale: 600, brightness: 0.55 });
    this.root.add(this.starfield);

    const makeCloudShader = (hue) => new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uHue: { value: new THREE.Color(hue) },
        uOpacity: { value: 0 }, uSeed: { value: Math.random() * 10 },
      },
      vertexShader: /* glsl */`
        varying vec3 vPos;
        void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
      `,
      fragmentShader: /* glsl */`
        varying vec3 vPos;
        uniform float uTime; uniform vec3 uHue; uniform float uOpacity; uniform float uSeed;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
        float noise(vec3 p){
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float n = mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
                        mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z);
          return n;
        }
        float fbm(vec3 p){
          float v = 0.0, a = 0.5;
          for(int i=0;i<4;i++){ v += a * noise(p); p *= 2.02; a *= 0.5; }
          return v;
        }
        void main(){
          vec3 p = normalize(vPos) * 3.2 + uSeed;
          float n = fbm(p + vec3(0.0, uTime * 0.012, uTime * 0.008));
          n = smoothstep(0.34, 0.78, n);
          float n2 = fbm(p * 2.6 - vec3(uTime * 0.02, 0.0, 0.0));
          float dust = smoothstep(0.55, 0.9, n2);
          vec3 col = uHue * n * (1.0 - dust * 0.7);
          col += vec3(1.0, 0.72, 0.5) * pow(n, 4.0) * 0.4;
          gl_FragColor = vec4(col, n * uOpacity);
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });

    this.shells = [];
    const hues = ['#7b3fb0', '#2f6fa8', '#c2598a', '#3f8fa0'];
    for (let i = 0; i < 3; i++) {
      const material = makeCloudShader(hues[i % hues.length]);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(7.5 + i * 2.8, 96, 48), material);
      mesh.rotation.set(i * 0.7, i * 1.3, i * 0.4);
      this.root.add(mesh);
      this.shells.push(mesh);
    }

    // The inner gas, revealed only once the camera is among it.
    const puffTexture = makePuffTexture();
    this.puffs = [];
    const palette = [0x7b3fb0, 0x2f6fa8, 0xc2598a, 0xff9a5c];
    for (let i = 0; i < 40; i++) {
      const material = new THREE.SpriteMaterial({
        map: puffTexture, color: palette[i % palette.length],
        transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const puff = new THREE.Sprite(material);
      const angle = Math.random() * Math.PI * 2;
      const radius = 2 + Math.random() * 11;
      puff.position.set(Math.cos(angle) * radius, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 22);
      const scale = 3 + Math.random() * 8;
      puff.scale.set(scale, scale * (0.7 + Math.random() * 0.5), 1);
      puff.userData.baseOpacity = 0.05 + Math.random() * 0.1;
      puff.userData.phase = Math.random() * Math.PI * 2;
      this.root.add(puff);
      this.puffs.push(puff);
    }

    // The star that the collapse produces: off until the last beat.
    this.ignition = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 32),
      new THREE.MeshBasicMaterial({ color: 0xfff3d6, transparent: true, opacity: 0 }),
    );
    this.ignition.scale.setScalar(0.001);
    this.root.add(this.ignition);

    // Proto-stars, which only matter at the end of the descent.
    this.embers = [];
    for (let i = 0; i < 26; i++) {
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.035 + Math.random() * 0.06, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xffd9a0 }),
      );
      sphere.material.color.setHSL(0.09 + Math.random() * 0.07, 0.85, 0.75);
      const r = 1.2 + Math.random() * 3.6;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      sphere.position.set(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi) * 0.7, r * Math.sin(phi) * Math.sin(theta));
      sphere.userData.phase = Math.random() * Math.PI * 2;
      this.root.add(sphere);
      this.embers.push(sphere);
    }

    stage.setSunDirection(1, 0, 0);
    this.entryZ = 34;
    stage.camera.position.set(0, 0, this.entryZ);
  }

  /** Scroll position, 0 outside … 1 deep inside. */
  setProgress(value) { this.progress = Math.max(0, Math.min(1, value)); }

  update(time, delta) {
    const { stage } = this;
    // Critically damped enough to feel smooth without lagging behind the scroll.
    this.smooth += (this.progress - this.smooth) * Math.min(1, delta * 4.5);
    const p = this.smooth;

    // Camera descends from 34 units out to 1.5 units from the core. The easing
    // is non-linear so most of the approach happens early and the last stretch
    // — actually entering the gas — takes the back half of the scroll.
    const eased = p * p * (3 - 2 * p);
    stage.camera.position.z = this.entryZ - eased * (this.entryZ - 1.5);
    stage.camera.position.x = Math.sin(time * 0.12) * (1 - p) * 1.6;
    stage.camera.position.y = Math.sin(time * 0.17) * (1 - p) * 1.1;
    // Without an explicit lookAt the camera keeps whatever orientation the
    // previous chapter left it in — the final beat rendered an empty frame
    // because it was pointing away from the cloud.
    stage.camera.lookAt(0, 0, 0);

    // Shells fade out as the camera passes through them.
    for (let i = 0; i < this.shells.length; i++) {
      const shell = this.shells[i];
      // Fade each shell out well before the camera reaches it: a 64-segment
      // sphere seen from a unit away shows its triangles as flat facets.
      const fade = 1 - Math.max(0, p - i * 0.1) / 0.2;
      shell.material.uniforms.uOpacity.value = Math.max(0, Math.min(1, fade)) * 0.42;
      shell.material.uniforms.uTime.value = time;
      shell.rotation.y += delta * (0.008 + i * 0.004);
      shell.visible = shell.material.uniforms.uOpacity.value > 0.01;
    }

    // Inner gas fades in through the second half.
    const inner = Math.max(0, (p - 0.45) / 0.55);
    for (const puff of this.puffs) {
      puff.material.opacity = inner * puff.userData.baseOpacity * (1 + p * 1.6)
        * (0.7 + 0.3 * Math.sin(time * 0.5 + puff.userData.phase));
    }

    // Embers ignite at the very end, and the new star turns on with them.
    const ignite = Math.max(0, (p - 0.78) / 0.22);
    this.ignition.material.opacity = ignite;
    this.ignition.scale.setScalar(0.001 + ignite * ignite * 2.6);
    for (const ember of this.embers) {
      const twinkle = 0.6 + 0.4 * Math.sin(time * 1.7 + ember.userData.phase);
      ember.scale.setScalar(Math.max(0.001, ignite * twinkle));
    }

    this.starfield.rotation.y = time * 0.0006;
    // Pull the vignette in as we descend, closing the frame around the core.
    stage.gradePass.uniforms.uVignette.value = 0.85 + p * 0.55;
  }

  exit() {
    this.root.visible = false;
    this.stage.gradePass.uniforms.uVignette.value = 0.85;
  }

  dispose() { this.stage.scene.remove(this.root); }
}

/* ─────────────────────────────── HORIZON ─────────────────────────────────── */

/**
 * A Schwarzschild black hole, ray-marched.
 *
 * This is the real thing rather than a billboard: for every pixel the fragment
 * shader integrates the null geodesic of a photon falling through a
 * Schwarzschild metric,
 *
 *     d²r⃗/dλ² = −(3/2) h² r⃗ / |r|⁵          (units where r_s = 1)
 *
 * which is the Cartesian form of the orbit equation u″ + u = 3M u². Everything
 * the film's Gargantua is famous for falls out of that integration rather than
 * being drawn on top:
 *
 *   · the accretion disk's far side arches *over* the shadow and *under* it,
 *     because those rays are bent around the hole before reaching the camera;
 *   · a photon ring at the shadow's edge, where light orbits before escaping;
 *   · the shadow itself, where rays are captured (r < 1);
 *   · Doppler beaming, so the side rotating toward the viewer is far brighter;
 *   · gravitational redshift, dimming and reddening the inner disk.
 *
 * The disk is sampled wherever a ray crosses the equatorial plane, and the
 * background is a procedural star field sampled along the *bent* direction, so
 * the stars lens into arcs as well.
 *
 * Rendered as a back-faced sphere around the camera, so it works inside the
 * normal scene graph with the existing bloom and grade chain.
 */
export class HorizonScene {
  constructor(stage) {
    this.stage = stage;
    this.progress = 0;
    this.smooth = 0;
  }

  async enter() {
    const { stage } = this;
    this.root = layer(stage.scene, 'horizon');

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(600, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        uniforms: {
          uCameraPos: { value: new THREE.Vector3() },
          uTime: { value: 0 },
          uDiskInner: { value: 2.7 },
          uDiskOuter: { value: 15.5 },
          uExposure: { value: 1.0 },
          uInside: { value: 0.0 },
        },
        vertexShader: /* glsl */`
          varying vec3 vWorld;
          void main() {
            vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */`
          precision highp float;
          varying vec3 vWorld;

          uniform vec3 uCameraPos;
          uniform float uTime;
          uniform float uDiskInner;
          uniform float uDiskOuter;
          uniform float uExposure;
          uniform float uInside;

          // ── noise ──────────────────────────────────────────────────────────
          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }
          float hash31(vec3 p) {
            p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
            p *= 17.0;
            return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
          }
          float noise2(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash21(i), hash21(i + vec2(1,0)), f.x),
                       mix(hash21(i + vec2(0,1)), hash21(i + vec2(1,1)), f.x), f.y);
          }
          float fbm2(vec2 p) {
            float v = 0.0, a = 0.5;
            for (int i = 0; i < 5; i++) { v += a * noise2(p); p *= 2.07; a *= 0.5; }
            return v;
          }

          // ── background stars ───────────────────────────────────────────────
          vec3 starField(vec3 dir) {
            vec3 col = vec3(0.0);
            // Three octaves of point lattices on the sphere.
            for (int k = 0; k < 3; k++) {
              float scale = 130.0 + float(k) * 190.0;
              vec3 p = dir * scale;
              vec3 cell = floor(p);
              float h = hash31(cell);
              float threshold = 0.9955 - float(k) * 0.0008;
              if (h > threshold) {
                // Sub-cell offset so stars are not on lattice points.
                vec3 off = vec3(hash31(cell + 1.7), hash31(cell + 3.1), hash31(cell + 5.3)) - 0.5;
                float d = length(fract(p) - 0.5 - off * 0.6);
                float bright = smoothstep(0.5, 0.0, d) * (0.6 + 0.4 * hash31(cell + 9.1));
                // Slight colour variation.
                vec3 tint = mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.85, 0.6), hash31(cell + 2.2));
                col += tint * bright * (1.6 - float(k) * 0.3);
              }
            }
            return col;
          }

          void main() {
            vec3 ro = uCameraPos;
            vec3 rd = normalize(vWorld - uCameraPos);

            // If the camera is inside the horizon, there is no view out.
            if (uInside > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

            // Null geodesic integration.
            vec3 pos = ro;
            vec3 vel = rd;
            vec3 h = cross(pos, vel);
            float h2 = dot(h, h);

            vec3 emission = vec3(0.0);
            float transmittance = 1.0;
            bool captured = false;

            const int STEPS = 110;
            for (int i = 0; i < STEPS; i++) {
              float r2 = dot(pos, pos);
              float r = sqrt(r2);

              if (r < 1.0) { captured = true; break; }
              // Far away and receding: nothing left to hit.
              if (r > 90.0 && dot(pos, vel) > 0.0) break;

              // Adaptive step: fine near the hole, coarse far out.
              float dt = clamp(r * 0.035, 0.008, 0.85);

              vec3 prev = pos;
              vec3 accel = -1.5 * h2 * pos / (r2 * r2 * r);
              vel += accel * dt;
              pos += vel * dt;

              // Did this step cross the equatorial plane?
              if (prev.y * pos.y < 0.0) {
                float t = prev.y / (prev.y - pos.y);
                vec3 hit = mix(prev, pos, t);
                float rr = length(hit.xz);

                if (rr > uDiskInner && rr < uDiskOuter) {
                  float radial = (rr - uDiskInner) / (uDiskOuter - uDiskInner);
                  float ang = atan(hit.z, hit.x);

                  // Filaments run *along* the orbit, with only gentle radial
                  // banding. Strong concentric rings read as knit fabric; along-
                  // orbit streaks read as plasma.
                  float streak = fbm2(vec2(ang * 30.0 + rr * 0.7, rr * 2.0 - uTime * 0.35));
                  float fine   = noise2(vec2(ang * 110.0 + rr * 2.0, rr * 12.0 - uTime * 1.1));
                  float rings  = 0.5 + 0.5 * sin(rr * 26.0 + streak * 9.0);
                  // Very fine concentric arcs, low amplitude: this is the
                  // diffraction-grating texture in the reference. Coarse or
                  // high-contrast versions of it read as knit fabric instead.
                  float ringsFine = 0.5 + 0.5 * sin(rr * 165.0 - streak * 14.0);

                  // Contrast is deliberately narrow: 0.4 → 1.0, not 0 → 1.
                  float lanes = mix(0.42, 1.0, smoothstep(0.25, 0.8, streak));
                  float filaments = lanes
                    * (0.85 + 0.15 * fine)
                    * (0.92 + 0.08 * rings)
                    * (0.9 + 0.1 * ringsFine);

                  // Temperature: white-hot at the inner edge, deep red outside.
                  vec3 hot  = vec3(1.0, 0.97, 0.90);
                  vec3 warm = vec3(1.0, 0.72, 0.32);
                  vec3 cool = vec3(0.85, 0.22, 0.03);
                  vec3 deep = vec3(0.35, 0.06, 0.01);
                  vec3 diskCol = mix(hot, warm, smoothstep(0.0, 0.18, radial));
                  diskCol = mix(diskCol, cool, smoothstep(0.18, 0.62, radial));
                  diskCol = mix(diskCol, deep, smoothstep(0.62, 1.0, radial));

                  // A bright, narrow inner rim just outside the ISCO.
                  float innerRim = exp(-pow((radial - 0.04) / 0.07, 2.0));
                  diskCol += vec3(1.0, 0.95, 0.85) * innerRim * 1.4;

                  // Orbital velocity (Keplerian, r_s = 1 units).
                  float vmag = sqrt(0.5 / max(rr, 1.5));
                  vec3 vdir = normalize(vec3(-hit.z, 0.0, hit.x));
                  float approach = dot(vdir, -normalize(vel));
                  float doppler = pow(1.0 / max(0.1, 1.0 - vmag * approach), 2.4);
                  float redshift = sqrt(max(0.0, 1.0 - 1.0 / max(rr, 1.01)));

                  float brightness = filaments * doppler * redshift;
                  diskCol *= brightness * 3.1;

                  // Soft outer edge only — the inner edge stays sharp.
                  diskCol *= 1.0 - smoothstep(0.82, 1.0, radial);

                  float density = clamp(0.55 + 0.45 * filaments, 0.0, 1.0);
                  emission += diskCol * transmittance * density;
                  transmittance *= clamp(1.0 - density * 0.9, 0.0, 1.0);
                  if (transmittance < 0.02) break;
                }
              }
            }

            vec3 col;
            if (captured) {
              // Pure shadow. The photon ring's brightness comes from the disk
              // crossings immediately outside this radius.
              col = vec3(0.0);
            } else {
              // Background, sampled along the direction the ray ended up going.
              col = starField(normalize(vel)) * transmittance;
            }

            col += emission;

            // A little glow around the ring, standing in for the glare a real
            // image would have. Cheap, and it is what makes it read as "hot".
            col *= uExposure;
            col = col / (1.0 + col * 0.85);   // softer rolloff: keeps the disk orange

            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    this.root.add(this.sky);

    // The interior tunnel, revealed after the horizon is crossed.
    this.interior = layer(this.root, 'interior');
    this.interior.visible = false;

    this.tunnel = new THREE.Mesh(
      new THREE.CylinderGeometry(7, 2.2, 60, 96, 1, true),
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
        vertexShader: /* glsl */`
          varying vec2 vUv; varying vec3 vPos;
          void main(){ vUv = uv; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */`
          varying vec2 vUv; varying vec3 vPos;
          uniform float uTime; uniform float uOpacity;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          void main(){
            float angle = atan(vPos.z, vPos.x) / 6.2831853 + 0.5;
            float depth = vUv.y;
            float streak = pow(abs(sin(angle * 220.0 + hash(vec2(floor(depth * 90.0), 0.0)) * 6.28)), 30.0);
            float flow = fract(depth * 3.0 + uTime * 0.45);
            float pulse = smoothstep(0.0, 0.5, flow) * (1.0 - smoothstep(0.5, 1.0, flow));
            float light = streak * (0.3 + 0.7 * pulse);
            vec3 near = vec3(1.0, 0.62, 0.28);
            vec3 far  = vec3(0.55, 0.75, 1.0);
            vec3 col = mix(near, far, smoothstep(0.0, 0.85, depth));
            gl_FragColor = vec4(col * light * 0.75, light * uOpacity);
          }`,
        transparent: true, depthWrite: false, side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.tunnel.rotation.x = Math.PI / 2;
    this.tunnel.position.z = -26;
    this.interior.add(this.tunnel);

    this.mouth = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.55, 96),
      new THREE.MeshBasicMaterial({
        color: 0xbfe0ff, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    this.mouth.position.z = -33;
    this.interior.add(this.mouth);

    this.motes = new THREE.Points(
      (() => {
        const geometry = new THREE.BufferGeometry();
        const count = 380;
        const positions = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          const angle = Math.random() * Math.PI * 2;
          const radius = 1.2 + Math.random() * 5.5;
          positions[i * 3] = Math.cos(angle) * radius;
          positions[i * 3 + 1] = Math.sin(angle) * radius;
          positions[i * 3 + 2] = -Math.random() * 60;
        }
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        return geometry;
      })(),
      new THREE.PointsMaterial({
        color: 0xcfe4ff, size: 0.03, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    this.interior.add(this.motes);

    stage.setSunDirection(-1, 0.1, 0.2);
    // Slightly above the disk plane, so the near edge is seen at the angle the
    // film used rather than edge-on.
    this.entryZ = 22;
    stage.camera.position.set(0, 2.2, this.entryZ);
    stage.camera.lookAt(0, 0, 0);
  }

  setProgress(value) { this.progress = Math.max(0, Math.min(1, value)); }

  update(time, delta) {
    const { stage } = this;
    this.smooth += (this.progress - this.smooth) * Math.min(1, delta * 4.5);
    const p = this.smooth;

    const approach = Math.min(1, p / 0.72);
    // Quadratic ease keeps the iconic full view on screen through the middle of
    // the descent and only closes in at the end.
    const eased = approach * approach;
    const inside = Math.max(0, (p - 0.72) / 0.28);

    // 20 → 13.5 r_s. Stops outside the disk's outer edge (12.5) so the near
    // side reads as a band rather than smearing across the lower frame. The
    // shadow's apparent radius is b_crit = 3√3/2 · r_s ≈ 2.6,
    // so it looks 2.6× bigger than the horizon implies; anything under ~10 r_s
    // fills the frame.
    stage.camera.position.set(
      Math.sin(time * 0.07) * (1 - p) * 0.8,
      1.4 - eased * 0.7,
      this.entryZ - eased * (this.entryZ - 13.5),
    );
    // Aim below the hole so it sits in the upper half of the frame: the copy
    // occupies the lower left, and a centred subject was hidden behind it.
    stage.camera.lookAt(0, -2.0 + eased * 1.1, 0);

    const uniforms = this.sky.material.uniforms;
    uniforms.uCameraPos.value.copy(stage.camera.position);
    uniforms.uTime.value = time;
    uniforms.uExposure.value = 1.15 + eased * 0.2;
    // Inside the horizon the shader has nothing to show; fade it out.
    uniforms.uInside.value = inside > 0.02 ? 1 : 0;

    this.interior.visible = inside > 0.02;
    this.tunnel.material.uniforms.uTime.value = time;
    this.tunnel.material.uniforms.uOpacity.value = Math.min(1, inside * 1.6) * 0.7;
    this.mouth.material.opacity = Math.min(1, inside * 1.6) * (0.55 + 0.25 * Math.sin(time * 2.1));
    this.motes.material.opacity = Math.min(1, inside * 1.6) * 0.5;

    if (this.interior.visible) {
      const positions = this.motes.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        let z = positions.getZ(i) + delta * 14 * (0.4 + inside);
        if (z > 4) z = -60;
        positions.setZ(i, z);
      }
      positions.needsUpdate = true;
      this.motes.rotation.z += delta * 0.12;
    }

    stage.gradePass.uniforms.uVignette.value = 0.9 + p * 0.45;
  }

  exit() {
    this.root.visible = false;
    this.stage.gradePass.uniforms.uVignette.value = 0.85;
  }

  dispose() { this.stage.scene.remove(this.root); }
}

/* ─────────────────────────────── GALAXIES ────────────────────────────────── */

export class GalaxyScene {
  constructor(stage) { this.stage = stage; }

  async enter() {
    const { stage } = this;
    this.root = layer(stage.scene, 'galaxies');

    // Galactic disc: 4 logarithmic spiral arms with dust lanes.
    const count = 42000;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const color = new THREE.Color();
    const arms = 4, radiusMax = 11;

    for (let i = 0; i < count; i++) {
      const r = 0.25 + Math.pow(Math.random(), 0.62) * radiusMax;
      const arm = i % arms;
      const spin = r * 0.62;
      const jitter = (Math.random() - 0.5) * (0.55 + r * 0.13);
      const angle = arm * (Math.PI * 2 / arms) + spin + jitter;
      const thickness = Math.max(0.05, 0.62 - r / radiusMax * 0.58) * (0.6 + Math.random() * 0.9);
      const y = (Math.random() - 0.5) * thickness;
      // Bulge: denser, redder stars at the centre.
      let x = Math.cos(angle) * r, z = Math.sin(angle) * r;
      if (r < 2) { x *= 0.85; z *= 0.85; }
      positions[i * 3] = x;
      positions[i * 3 + 1] = y + (r < 2.6 ? (Math.random() - 0.5) * 0.9 : 0);
      positions[i * 3 + 2] = z;

      const t = r / radiusMax;
      if (t < 0.18) color.setHSL(0.09, 0.5, 0.86);
      else if (Math.random() > 0.72) color.setHSL(0.58, 0.35, 0.78);
      else color.setHSL(0.55 + Math.random() * 0.1, 0.22, 0.7);
      colors[i * 3] = color.r; colors[i * 3 + 1] = color.g; colors[i * 3 + 2] = color.b;
      sizes[i] = 0.5 + Math.random() * 1.5;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: stage.pixelRatio }, uOpacity: { value: 0 }, uSize: { value: 1 } },
      vertexShader: `attribute vec3 aColor; attribute float aSize; varying vec3 vColor; uniform float uPixelRatio; void main(){ vColor = aColor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = clamp(aSize * uPixelRatio * 1.4, 0.6, 8.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vColor; uniform float uOpacity; void main(){ vec2 uv = gl_PointCoord - 0.5; float d = length(uv) * 2.0; if(d > 1.0) discard; float g = pow(1.0 - d, 2.5); gl_FragColor = vec4(vColor, g * uOpacity); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.galaxy = new THREE.Points(geometry, material);
    this.galaxy.rotation.set(1.05, 0, 0.24);
    this.root.add(this.galaxy);

    // Core glow sprite.
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xffe7c2, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.root.add(core);
    this.core = core;

    this.starfield = await stage.createStarField({ scale: 800, brightness: 0.4 });
    this.root.add(this.starfield);
    stage.setSunDirection(1, 0, 0);
    stage.camera.position.set(0, 7.5, 13);
    stage.focusAt = new THREE.Vector3(0, 0, 0);
    this.introT = 0;
  }

  update(time, delta) {
    this.introT = Math.min(1, (this.introT ?? 0) + delta * 0.8);
    const o = easeInOut(this.introT);
    this.galaxy.material.uniforms.uOpacity.value = o * 0.95;
    this.core.material.opacity = o * 0.5;
    this.galaxy.rotation.y += delta * 0.012;
    this.core.rotation.y += delta * 0.01;
    this.starfield.rotation.y = time * 0.0003;

    const px = this.stage.pointer?.x ?? 0, py = this.stage.pointer?.y ?? 0;
    const targetY = 7.5 + py * 2.2;
    const targetX = px * 2.6;
    this.stage.camera.position.y += (targetY - this.stage.camera.position.y) * 0.03;
    this.stage.camera.position.x += (targetX - this.stage.camera.position.x) * 0.03;
    this.stage.camera.lookAt(0, 0, 0);
  }

  exit() { this.root.visible = false; }
  dispose() { this.stage.scene.remove(this.root); }
}

/* ─────────────────────────────── ORRERY ──────────────────────────────────── */

/**
 * Live Solar System. Positions come from orbital elements for the displayed
 * date; planetary radii are exaggerated (and scalable), which is disclosed in
 * the UI.
 */
export class OrreryScene {
  constructor(stage) {
    this.stage = stage;
    this.date = new Date();
    this.speedIndex = 2;
    this.logScale = true;
    this.showOrbits = true;
    this.showBelts = true;
    this.showTrails = true;
    this._showLabels = true;
    this.focus = 'earth';
    this.orbitBodies = [];
    this.timeAccum = 0;
  }

  async enter() {
    const { stage } = this;
    this.root = layer(stage.scene, 'orrery');
    this.starfield = await stage.createStarField({ scale: 700, brightness: 0.6 });
    this.root.add(this.starfield);

    // Sun
    const sun = stage.createBody({
      radius: 1.4, texture: 'sun.jpg', emissive: true,
      emissiveColor: '#ffb04a', emissiveIntensity: 2.6, segments: 64,
    });
    sun.userData.parts.material.emissiveMap = sun.userData.parts.material.map;
    sun.userData.parts.material.map = null;
    this.root.add(sun);
    this.sun = sun;
    const sunLight = new THREE.PointLight(0xffd8a8, 220, 260, 1.6);
    this.root.add(sunLight);

    // Planets
    const order = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
    this.orbitBodies = order.map((id) => {
      const body = bodies[id];
      const visualRadius = 0.18 + Math.log10(body.radiusKm / 2000 + 1) * 0.30;
      const group = stage.createBody({
        radius: visualRadius, texture: body.texture, atmosphere: Boolean(body.atmosphereColor),
        atmosphereColor: body.atmosphereColor ?? '#6ba7ff', atmosphereIntensity: 0.5,
        segments: body.group === 'planet' && body.radiusKm > 20000 ? 64 : 40,
      });
      this.root.add(group);
      let rings = null;
      if (body.ring) {
        rings = stage.createRings({
          inner: visualRadius * 1.3, outer: visualRadius * 2.3, texture: body.ring, opacity: 0.9,
        });
        group.add(rings);
        group.rotation.x = (body.tilt ?? 0) * Math.PI / 180 * 0.7;
      }
      return { id, body, group, rings, visualRadius, orbitLine: null };
    });

    this.buildOrbits();
    this.buildTrails();
    this.buildBelts();

    // Moons marker for Earth
    this.earthMoon = stage.createBody({ radius: 0.05, texture: 'moon.jpg', segments: 20 });
    this.root.add(this.earthMoon);

    // Pick-up targets for clicking
    this.root.userData.pick = this.orbitBodies;

    stage.setSunDirection(1, 0.2, 0.3);
    stage.camera.position.set(0, 16, 20);
    this.cameraYaw = 0.6;
    this.cameraDistance = 26;
    stage.focusAt = new THREE.Vector3(0, 0, 0);
    this.applyPositions();
  }

  /** Radius scaling: true ratios are unusable beyond Mars, so log by default. */
  orbitRadius(body) {
    const au = body.a;
    return this.logScale
      ? 3.4 + Math.log10(au * 10 + 1) * 6.2
      : au * 2.4;
  }

  buildOrbits() {
    for (const entry of this.orbitBodies) {
      if (entry.orbitLine) { this.root.remove(entry.orbitLine); entry.orbitLine.geometry.dispose(); }
      const r = this.orbitRadius(entry.body);
      const points = [];
      const e = entry.body.ecc ?? 0;
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * Math.PI * 2;
        const rr = r * (1 - e * e) / (1 + e * Math.cos(a));
        points.push(new THREE.Vector3(Math.cos(a) * rr, 0, Math.sin(a) * rr));
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const material = new THREE.LineBasicMaterial({
        color: entry.id === this.focus ? 0xffb84d : 0x3a4a63,
        transparent: true,
        opacity: entry.id === this.focus ? 0.9 : 0.32,
      });
      const line = new THREE.LineLoop(geometry, material);
      line.visible = this.showOrbits;
      this.root.add(line);
      entry.orbitLine = line;
    }
  }

  buildBelts() {
    const makeBelt = (count, rMin, rMax, size, color, spread) => {
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const r = rMin + Math.random() * (rMax - rMin);
        const a = Math.random() * Math.PI * 2;
        positions[i * 3] = Math.cos(a) * r;
        positions[i * 3 + 1] = (Math.random() - 0.5) * spread;
        positions[i * 3 + 2] = Math.sin(a) * r;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.PointsMaterial({
        color, size, transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
      });
      const points = new THREE.Points(geometry, material);
      this.root.add(points);
      return points;
    };
    if (this.belts) this.belts.forEach((b) => this.root.remove(b));
    const asteroidR = this.logScale ? this.orbitRadius(bodies.ceres) : 5.4;
    const kuiperR = this.logScale ? this.orbitRadius(bodies.eris) : 58;
    this.belts = [
      makeBelt(2600, asteroidR - 0.7, asteroidR + 0.7, 0.035, 0x8a7a66, 0.25),
      makeBelt(3200, kuiperR - 2.4, kuiperR + 2.4, 0.045, 0x5f7f9c, 1.4),
    ];
    for (const belt of this.belts) belt.visible = this.showBelts;
  }

  applyPositions() {
    for (const entry of this.orbitBodies) {
      const pos = orbitalPosition(entry.body, this.date);
      const angle = pos.angle ?? Math.atan2(pos.z, pos.x);
      const r = this.orbitRadius(entry.body);
      // Use the computed eccentric radius ratio for the visual radius.
      const rr = this.logScale
        ? r * (0.97 + 0.03 * Math.cos(angle * 2))
        : (pos.r / entry.body.a) * r;
      entry.group.position.set(Math.cos(angle) * rr, 0, Math.sin(angle) * rr);
      if (entry.rings) {
        entry.rings.material.uniforms.uPlanetCenter.value.copy(entry.group.position);
        entry.rings.material.uniforms.uSunDirection.value.set(0, 0, 0);
      }
      if (entry.id === 'earth' && this.earthMoon) {
        const m = new Date(this.date).getTime() / 86400000;
        const a = (m % 27.32) / 27.32 * Math.PI * 2;
        this.earthMoon.position.set(
          entry.group.position.x + Math.cos(a) * 0.32,
          0,
          entry.group.position.z + Math.sin(a) * 0.32,
        );
      }
    }
  }

  /**
   * A motion trail behind each planet.
   *
   * Because positions are deterministic, the trail is just the body's last few
   * weeks of orbit evaluated from the same elements — no per-frame buffer to
   * accumulate, and it is correct the instant the date changes.
   */
  buildTrails() {
    if (this.trails) this.trails.forEach((trail) => {
      this.root.remove(trail);
      trail.geometry.dispose();
      trail.material.dispose();
    });
    this.trails = [];
    if (!this.showTrails) return;

    const STEPS = 34;
    for (const entry of this.orbitBodies) {
      // Trail length scales with the orbit: about 12% of one period.
      const spanDays = (entry.body.period ?? 1) * 365.25 * 0.12;
      const points = [];
      for (let i = STEPS; i >= 0; i--) {
        const when = new Date(this.date.getTime() - (i / STEPS) * spanDays * 86400000);
        const pos = orbitalPosition(entry.body, when);
        const angle = pos.angle ?? Math.atan2(pos.z, pos.x);
        const r = this.orbitRadius(entry.body);
        const rr = this.logScale
          ? r * (0.97 + 0.03 * Math.cos(angle * 2))
          : (pos.r / entry.body.a) * r;
        points.push(new THREE.Vector3(Math.cos(angle) * rr, 0, Math.sin(angle) * rr));
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const colors = new Float32Array(points.length * 3);
      const tint = new THREE.Color(entry.body.palette[0]);
      for (let i = 0; i < points.length; i++) {
        const fade = i / (points.length - 1);       // 0 at the oldest point
        colors[i * 3] = tint.r * fade;
        colors[i * 3 + 1] = tint.g * fade;
        colors[i * 3 + 2] = tint.b * fade;
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const material = new THREE.LineBasicMaterial({
        vertexColors: true, transparent: true, opacity: 0.75,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const line = new THREE.Line(geometry, material);
      line.visible = this.showOrbits;
      this.root.add(line);
      this.trails.push(line);
    }
  }

  /** Raycast the current pointer against the planet meshes. */
  pickAt(clientX, clientY) {
    const rect = this.stage.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, this.stage.camera);
    const meshes = this.orbitBodies.map((entry) => entry.group.children[0]).filter(Boolean);
    const hit = raycaster.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    return this.orbitBodies.find((entry) => entry.group.children[0] === hit.object)?.id ?? null;
  }

  setDate(date) { this.date = date; this.applyPositions(); this.buildTrails(); this.updateReadout(); }
  setSpeed(index) { this.speedIndex = index; }
  setLogScale(value) {
    this.logScale = value;
    this.buildOrbits(); this.buildBelts(); this.applyPositions(); this.buildTrails();
  }
  setFocus(id) {
    this.focus = id;
    for (const entry of this.orbitBodies) {
      if (entry.orbitLine) {
        entry.orbitLine.material.color.setHex(entry.id === id ? 0xffb84d : 0x3a4a63);
        entry.orbitLine.material.opacity = entry.id === id ? 0.9 : 0.32;
      }
    }
    this.updateReadout();
  }

  updateReadout() {
    const entry = this.orbitBodies.find((e) => e.id === this.focus);
    if (!entry || !this.onReadout) return;
    const pos = orbitalPosition(entry.body, this.date);
    const speed = entry.body.period ? (2 * Math.PI * entry.body.a * 1.496e8) / (entry.body.period * 365.25 * 86400) : 0;
    this.onReadout({
      name: entry.body.name,
      distance: `${pos.r.toFixed(3)} AU`,
      speed: speed ? `${speed.toFixed(2)} km/s` : '—',
      light: `${(pos.r * 8.317).toFixed(1)} min`,
      perihelion: nextPerihelion(entry.body, this.date),
      date: this.date,
    });
  }

  /** Seconds of simulated time per real second, on a log ladder. */
  get timeScale() {
    return [0, 3600, 86400, 86400 * 10, 86400 * 100, 86400 * 365, 86400 * 3650, 86400 * 36500][this.speedIndex] ?? 86400;
  }

  update(time, delta) {
    // Advance the clock.
    this.timeAccum += delta * this.timeScale;
    const advanceDays = this.timeAccum / 86400;
    if (advanceDays > 0.0005) {
      this.date = new Date(this.date.getTime() + advanceDays * 86400000);
      this.timeAccum = 0;
      this.applyPositions();
      // Refresh the readout at ~4 Hz. Cheap, and it makes the panel feel live
      // without rewriting DOM text on every frame.
      this.readoutAccum = (this.readoutAccum ?? 0) + delta;
      if (this.readoutAccum > 0.25) {
        this.readoutAccum = 0;
        this.updateReadout();
      }
    }

    for (const entry of this.orbitBodies) {
      entry.group.rotation.y += delta * (entry.body.day ? (1 / Math.abs(entry.body.day)) * 6 : 0.1);
      if (entry.group.userData.parts?.halo) {
        entry.group.userData.parts.halo.material.uniforms.uSunDirection.value.set(
          entry.group.position.x - this.sun.position.x, 0, entry.group.position.z,
        ).normalize().negate();
      }
    }
    this.sun.rotation.y += delta * 0.02;
    this.starfield.rotation.y = time * 0.0002;
    if (this.belts) for (const belt of this.belts) belt.rotation.y += delta * 0.004;

    // Camera: orbit + smooth follow of the focus target.
    const stage = this.stage;
    if (stage.controls) {
      // OrbitControls drives the camera.
    } else {
      const px = stage.pointer?.x ?? 0;
      this.cameraYaw += (px * 0.5 - (this.cameraYaw - 0.6)) * 0.02;
      stage.camera.position.set(
        Math.sin(this.cameraYaw + 0.6) * this.cameraDistance,
        16,
        Math.cos(this.cameraYaw + 0.6) * this.cameraDistance,
      );
      stage.camera.lookAt(0, 0, 0);
    }

    if (this.showLabels) this.projectLabels();
  }

  /**
   * Screen-space labels for the orrery. Cheap enough to run every frame: eight
   * planets plus the Sun, projected through the live camera. The layer's
   * visibility is driven here rather than in enter()/exit() so a cached scene
   * (the director keeps instances) self-heals when it becomes active again.
   */
  projectLabels() {
    const layerEl = document.getElementById('orrery-labels');
    if (!layerEl) return;
    layerEl.classList.toggle('hidden', !this.showLabels);
    if (!this.showLabels) return;

    const { stage } = this;
    const width = stage.canvas.clientWidth || window.innerWidth;
    const height = stage.canvas.clientHeight || window.innerHeight;
    const vector = new THREE.Vector3();

    const targets = this.orbitBodies.map((e) => ({ id: e.id, name: e.body.name, group: e.group }));
    targets.push({ id: 'sun', name: 'Sun', group: this.sun });

    for (const target of targets) {
      if (!this._labelNodes) this._labelNodes = new Map();
      let node = this._labelNodes.get(target.id);
      if (!node) {
        node = document.createElement('span');
        node.className = 'orrery-label';
        layerEl.appendChild(node);
        this._labelNodes.set(target.id, node);
      }
      node.textContent = target.name;

      vector.copy(target.group.position).project(stage.camera);
      const visible = vector.z < 1 && Math.abs(vector.x) < 1.08 && Math.abs(vector.y) < 1.08;
      node.classList.toggle('hidden', !visible);
      if (!visible) continue;

      node.style.transform =
        `translate(-50%, -50%) translate(${((vector.x * 0.5 + 0.5) * width).toFixed(1)}px, `
        + `${((-vector.y * 0.5 + 0.5) * height).toFixed(1)}px)`;
      node.classList.toggle('focus', target.id === this.focus);
    }
  }

  set showLabels(value) {
    this._showLabels = value;
    document.getElementById('orrery-labels')?.classList.toggle('hidden', !value);
  }

  get showLabels() { return this._showLabels !== false; }

  exit() {
    this.root.visible = false;
    document.getElementById('orrery-labels')?.classList.add('hidden');
  }
  dispose() { this.stage.scene.remove(this.root); }
}

/* ─────────────────────────────── MISSIONS ────────────────────────────────── */

export class MissionsScene {
  constructor(stage) { this.stage = stage; }

  async enter() {
    const { stage } = this;
    this.root = layer(stage.scene, 'missions');
    this.starfield = await stage.createStarField({ scale: 700, brightness: 0.65 });
    this.root.add(this.starfield);

    // A probe drifting across frame, plus Mars for scale.
    const mars = stage.createBody({
      radius: 1.9, texture: 'mars.jpg', bumpTexture: 'mars_bump.jpg', atmosphere: true,
      atmosphereColor: '#e08a5e', atmosphereIntensity: 0.35, segments: 96,
    });
    mars.position.set(3.4, 0.2, -1.5);
    this.root.add(mars);
    this.mars = mars;

    const probe = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd8cfbe, roughness: 0.45, metalness: 0.65 });
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.05, 0.1, 24, 1, true), bodyMat);
    dish.rotation.x = 0.5;
    probe.add(dish);
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), bodyMat);
    probe.add(bus);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.9, 6), bodyMat);
    mast.rotation.z = Math.PI / 2.6;
    probe.add(mast);
    probe.position.set(-2.4, 1.2, 0.5);
    probe.scale.setScalar(0.9);
    this.root.add(probe);
    this.probe = probe;

    stage.setSunDirection(1, 0.3, 0.4);
    stage.camera.position.set(0, 0.3, 9.5);
    stage.focusAt = new THREE.Vector3(1.2, 0, 0);
  }

  update(time, delta) {
    this.mars.rotation.y += delta * 0.05;
    const parts = this.mars.userData.parts;
    parts.halo.material.uniforms.uSunDirection.value.copy(this.stage.sunDirection);
    this.probe.rotation.y += delta * 0.22;
    this.probe.rotation.x = Math.sin(time * 0.4) * 0.12;
    this.probe.position.x = -2.4 + Math.sin(time * 0.16) * 0.4;
    this.probe.position.y = 1.2 + Math.sin(time * 0.3) * 0.12;
    this.starfield.rotation.y = time * 0.0006;
  }

  exit() { this.root.visible = false; }
  dispose() { this.stage.scene.remove(this.root); }
}

/* ─────────────────────────────── LADDER ──────────────────────────────────── */

/**
 * The scale ladder: a single slider drives an exponential zoom through 10
 * orders of magnitude, with labels anchoring each stop.
 */
export class LadderScene {
  constructor(stage) { this.stage = stage; this.level = 1; this.target = 1; }

  async enter() {
    const { stage } = this;
    this.root = layer(stage.scene, 'ladder');
    this.starfield = await stage.createStarField({ scale: 700, brightness: 0.55 });
    this.root.add(this.starfield);

    this.subjects = [];
    const earth = stage.createBody({
      radius: 1.0, texture: 'earth_day.jpg', cloudTexture: 'earth_clouds.jpg',
      atmosphere: true, atmosphereColor: '#4b9bff', segments: 96,
    });
    this.root.add(earth);
    this.subjects.push({ id: 'earth', object: earth, scale: 1 });

    const sun = stage.createBody({
      radius: 1.0, texture: 'sun.jpg', emissive: true, emissiveColor: '#ffb04a',
      emissiveIntensity: 2.2, segments: 64,
    });
    sun.userData.parts.material.emissiveMap = sun.userData.parts.material.map;
    sun.userData.parts.material.map = null;
    this.root.add(sun);
    this.sun = sun;

    stage.setSunDirection(-0.7, 0.25, 0.6);
    stage.camera.position.set(0, 0, 7);
    stage.focusAt = new THREE.Vector3(0, 0, 0);
  }

  setLevel(level) { this.target = level; }

  update(time, delta) {
    // Exponential zoom: each level is 10×.
    this.level = lerp(this.level, this.target, 0.06);
    const zoom = Math.pow(10, (this.level - 1) * 0.62);
    const { stage } = this;
    if (this.level > 4.2) {
      // Sun dominates
      const t = clamp((this.level - 4.2) / 3, 0, 1);
      this.sun.scale.setScalar(lerp(0.3, 6, t));
      this.sun.position.set(lerp(0, -1.5, t), 0, -2);
      this.subjects[0].object.scale.setScalar(1.0);
      stage.camera.position.z = 7 + t * 3;
    } else {
      this.sun.scale.setScalar(0.35);
      this.sun.position.set(-2.4, 0.3, -3);
      this.subjects[0].object.scale.setScalar(lerp(0.5, 3.2, clamp(this.level / 4.2, 0, 1)));
      stage.camera.position.z = 7;
    }
    this.sun.visible = this.level > 2.4;
    this.subjects[0].object.rotation.y += delta * 0.05;
    this.subjects[0].object.userData.parts.clouds.rotation.y = this.subjects[0].object.rotation.y * 1.1;
    this.subjects[0].object.userData.parts.halo.material.uniforms.uSunDirection.value.copy(stage.sunDirection);
    this.starfield.rotation.y = time * 0.0005;
    this.starfield.material.uniforms.uOpacity.value = 0.5 + Math.min(1, this.level / 9) * 0.5;
  }

  exit() { this.root.visible = false; }
  dispose() { this.stage.scene.remove(this.root); }
}

/* ─────────────────────────────── BEYOND ──────────────────────────────────── */

export class BeyondScene {
  constructor(stage) { this.stage = stage; }

  async enter() {
    const { stage } = this;
    this.root = layer(stage.scene, 'beyond');
    this.starfield = await stage.createStarField({ scale: 700, brightness: 0.85 });
    this.root.add(this.starfield);

    const earth = stage.createBody({
      radius: 0.9, texture: 'earth_day.jpg', cloudTexture: 'earth_clouds.jpg',
      nightTexture: 'earth_night.jpg', atmosphere: true, atmosphereColor: '#4b9bff',
      atmosphereIntensity: 1.1, segments: 96,
    });
    earth.position.set(-1.1, -0.2, 1.4);
    this.root.add(earth);
    this.earth = earth;

    stage.setSunDirection(-1, 0.2, 0.5);
    stage.camera.position.set(0, 0, 9);
    stage.focusAt = new THREE.Vector3(-1.1, 0, 0);
  }

  update(time, delta) {
    this.earth.rotation.y += delta * 0.04;
    const parts = this.earth.userData.parts;
    parts.clouds.rotation.y = this.earth.rotation.y * 1.1;
    parts.halo.material.uniforms.uSunDirection.value.copy(this.stage.sunDirection);
    this.starfield.rotation.y = time * 0.0004;
    const px = this.stage.pointer?.x ?? 0, py = this.stage.pointer?.y ?? 0;
    const c = this.stage.camera;
    c.position.x += (px * 1.4 - c.position.x) * 0.03;
    c.position.y += (-py * 0.9 - c.position.y) * 0.03;
    c.lookAt(-0.6, 0, 0);
  }

  exit() { this.root.visible = false; }
  dispose() { this.stage.scene.remove(this.root); }
}

/* ────────────────────────────── director ─────────────────────────────────── */

const SCENE_CLASSES = {
  origin: OriginScene,
  departure: DepartureScene,
  atlas: AtlasScene,
  orrery: OrreryScene,
  nebula: NebulaScene,
  horizon: HorizonScene,
  galaxies: GalaxyScene,
  ladder: LadderScene,
  missions: MissionsScene,
  beyond: BeyondScene,
};

export class SceneDirector {
  constructor(stage) {
    this.stage = stage;
    this.scenes = {};
    this.active = null;
    this.activeName = null;
    this.building = new Set();
  }

  async go(name) {
    if (name === this.activeName || this.building.has(name)) return;
    if (!SCENE_CLASSES[name]) return;
    this.building.add(name);
    const previous = this.active;

    try {
      if (!this.scenes[name]) {
        const SceneClass = SCENE_CLASSES[name];
        const instance = new SceneClass(this.stage);
        await instance.enter();
        this.scenes[name] = instance;
      }
      const next = this.scenes[name];
      // Only one scene may be visible. Exiting just the immediate previous was
      // not enough: a jump across several chapters (deep link, keyboard nav,
      // scrollTo) leaves the skipped scenes' roots visible, and their geometry
      // then floats in the middle of the new one.
      for (const [otherName, other] of Object.entries(this.scenes)) {
        if (otherName !== name && other?.root) other.root.visible = false;
      }
      if (next.root) next.root.visible = true;
      this.active = next;
      this.activeName = name;
      // Prime the scene so the first frame is not a pop. A scene that throws
      // here is broken but must not take the director (and the page) down.
      try {
        next.update(0, 0.016);
      } catch (error) {
        console.error(`ORBITAL: scene "${name}" failed its first frame`, error);
        this.failed ??= new Set();
        this.failed.add(name);
      }
      // Let the controller attach live readouts to a scene that may have been
      // built lazily, long after its controls were wired.
      this.onScene?.(name, next);
      previous?.exit?.();
      this.dispatchFocus();
    } catch (error) {
      // A scene that cannot even be constructed still leaves the chapter's
      // text on screen — that is the whole point of the fallback design.
      console.error(`ORBITAL: scene "${name}" could not be built`, error);
      this.failed ??= new Set();
      this.failed.add(name);
      // Deliberately do not set activeName here: it would claim the broken
      // scene is on screen and stop a later retry from ever running.
    } finally {
      this.building.delete(name);
    }
  }

  /** Forward a property/method to the active scene if it supports it. */
  dispatch(method, ...args) {
    const scene = this.active;
    if (scene && typeof scene[method] === 'function') return scene[method](...args);
  }

  dispatchFocus() {
    const scene = this.active;
    if (this.pendingFocus && scene && typeof scene.load === 'function') {
      scene.load(this.pendingFocus);
      this.pendingFocus = null;
    }
  }

  focus(id) {
    if (this.active && typeof this.active.load === 'function') this.active.load(id);
    else this.pendingFocus = id;
  }

  update(time, delta) {
    // Only the active scene animates; others sit frozen off-screen. Failures
    // are already isolated by the stage's frame loop, but swallowing them here
    // keeps the director state coherent if it is ticked directly.
    try {
      this.active?.update?.(time, delta);
    } catch (error) {
      if (this.activeName && !this.failed?.has(this.activeName)) {
        console.error(`ORBITAL: scene "${this.activeName}" threw during update`, error);
        (this.failed ??= new Set()).add(this.activeName);
      }
    }
  }

  resize() { /* scenes read camera on demand */ }
}
