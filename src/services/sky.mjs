/**
 * Sky view — what is actually overhead right now.
 *
 * Two modes share one projection:
 *   · drag          — look around with the pointer (works everywhere)
 *   · compass       — DeviceOrientation drives the camera (phones/tablets)
 *
 * The stars are the same Hipparcos catalogue the 3D scenes use, converted from
 * equatorial coordinates to alt/az for the observer's latitude, longitude and
 * the current sidereal time. The planets come from the same orbital model as
 * the orrery. Nothing here is decorative.
 *
 * AR: on browsers that expose a camera we can paint the sky over the video
 * feed. That is the whole trick — no WebXR session, no marker, no special
 * hardware — so it works on a plain phone browser.
 */
import * as THREE from 'three';
import { bodies } from '../data.mjs';
import { moonPhase } from './moon.mjs';
import { constellations } from '../data/constellations.mjs';

export { moonPhase };

const DEG = Math.PI / 180;

/* ── astronomy ────────────────────────────────────────────────────────────── */

/** Greenwich mean sidereal time, in degrees, from the IAU 1982 expression. */
export function gmstDegrees(date = new Date()) {
  const julianDate = date.getTime() / 86400000 + 2440587.5;
  const T = (julianDate - 2451545.0) / 36525;
  return ((280.46061837 + 360.98564736629 * (julianDate - 2451545.0)
    + 0.000387933 * T * T - (T * T * T) / 38710000) % 360 + 360) % 360;
}

/**
 * Convert equatorial (right ascension, declination) to horizontal
 * (altitude, azimuth) for an observer.
 * @param {number} raHours   right ascension in hours
 * @param {number} decDeg    declination in degrees
 * @param {number} latDeg    observer latitude
 * @param {number} lonDeg    observer longitude (east positive)
 * @param {Date}   date
 */
export function equatorialToHorizontal(raHours, decDeg, latDeg, lonDeg, date = new Date()) {
  const lst = (gmstDegrees(date) + lonDeg) * DEG;      // local sidereal time, radians
  const ra = raHours * 15 * DEG;                       // hours → radians
  const dec = decDeg * DEG;
  const lat = latDeg * DEG;

  const hourAngle = lst - ra;
  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(hourAngle);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const cosAz = (Math.sin(dec) - Math.sin(alt) * Math.sin(lat)) / (Math.cos(alt) * Math.cos(lat) || 1e-9);
  let az = Math.acos(Math.max(-1, Math.min(1, cosAz)));
  if (Math.sin(hourAngle) > 0) az = 2 * Math.PI - az;

  return { alt: alt / DEG, az: az / DEG };
}

/**
 * Ecliptic longitude of a body for a date, from the same J2000 elements the
 * orrery uses. Good to a fraction of a degree for the inner planets, which is
 * all a naked-eye sky view needs.
 */
export function eclipticLongitude(body, date = new Date()) {
  if (!body.a || !body.period) return null;
  const J2000 = Date.UTC(2000, 0, 1, 12);
  const days = (date.getTime() - J2000) / 86400000;
  const meanMotion = 360 / (body.period * 365.25);
  const mean = ((body.longitude0 ?? 0) + meanMotion * days) * DEG;
  const e = body.ecc ?? 0;
  // One Newton step on Kepler's equation is plenty at this precision.
  let E = mean;
  for (let i = 0; i < 5; i++) E -= (E - e * Math.sin(E) - mean) / (1 - e * Math.cos(E));
  const trueAnomaly = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  return ((trueAnomaly + (body.perihelion ?? 0) * DEG) / DEG + 360) % 360;
}

/** Approximate RA/Dec of a planet seen from Earth. */
export function planetPosition(body, date = new Date()) {
  const lon = eclipticLongitude(body, date);
  if (lon === null) return null;
  const earthLon = eclipticLongitude(bodies.earth, date) ?? 0;

  // Geocentric ecliptic longitude — this ignores the planet's distance, so a
  // superior planet drifts slightly, but the direction is right.
  const geoLon = lon * DEG;
  const earthRadius = 1;                                   // AU
  const planetRadius = body.a;
  const deltaLon = (lon - earthLon) * DEG;
  // Law of cosines for the heliocentric triangle, then the angle at Earth.
  const distance = Math.hypot(
    earthRadius - planetRadius * Math.cos(deltaLon),
    planetRadius * Math.sin(deltaLon),
  );
  const elongation = Math.atan2(planetRadius * Math.sin(deltaLon), planetRadius * Math.cos(deltaLon) - earthRadius);
  const ecliptic = geoLon + elongation;

  // Ecliptic → equatorial (obliquity 23.44°).
  const obliq = 23.4393 * DEG;
  const ra = Math.atan2(Math.sin(ecliptic) * Math.cos(obliq), Math.cos(ecliptic));
  const dec = Math.asin(Math.sin(ecliptic) * Math.sin(obliq));

  return {
    raHours: ((ra / DEG) / 15 + 24) % 24,
    decDeg: dec / DEG,
    distanceAu: distance,
    magnitude: -4.5 + 2.5 * Math.log10(Math.max(distance * distance, 0.001)),
  };
}

/* ── catalogue ────────────────────────────────────────────────────────────── */

let cataloguePromise;
const loadCatalogue = () => (cataloguePromise ??= import('../data/hipparcos.mjs')
  .then((module) => module.default ?? module.stars));

/* ── renderer ─────────────────────────────────────────────────────────────── */

const SKY_FOV = 70;

export class SkyView {
  constructor(canvas, { onStatus } = {}) {
    this.canvas = canvas;
    this.onStatus = onStatus;
    this.yaw = 0;          // radians, 0 = north
    this.pitch = 20 * DEG; // radians above the horizon
    this.observer = null;  // { lat, lon }
    this.cameraMode = false;
    this.compassMode = false;
    this.running = false;
    this.stars = [];
    this.planets = [];

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(SKY_FOV, 1, 0.1, 4000);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
    this.renderer.setClearColor(0x000000, 0);
  }

  async init() {
    const catalogue = await loadCatalogue();
    // [ra, dec, mag, bv] with ra/dec in radians.
    this.stars = catalogue.map(([ra, dec, mag, bv]) => ({
      raHours: (ra / DEG) / 15,
      decDeg: dec / DEG,
      mag,
      bv,
    }));
    this.buildStars();
    this.buildPlanets();
    this.buildHorizon();
    this.buildConstellations();
    this.resize();
    return this;
  }

  buildStars() {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(this.stars.length * 3);
    const colors = new Float32Array(this.stars.length * 3);
    const sizes = new Float32Array(this.stars.length);
    this.starLookup = [];

    const color = new THREE.Color();
    for (let i = 0; i < this.stars.length; i++) {
      const star = this.stars[i];
      const alt = star.decDeg * DEG;
      const az = star.raHours * 15 * DEG;
      positions[i * 3] = Math.cos(alt) * Math.sin(az) * 100;
      positions[i * 3 + 1] = Math.sin(alt) * 100;
      positions[i * 3 + 2] = -Math.cos(alt) * Math.cos(az) * 100;

      const flux = Math.pow(10, -0.4 * (star.mag - 1.5));
      color.setRGB(1, 0.97, 0.92);
      colors[i * 3] = color.r * Math.min(1, 0.5 + flux);
      colors[i * 3 + 1] = color.g * Math.min(1, 0.5 + flux);
      colors[i * 3 + 2] = color.b * Math.min(1, 0.5 + flux);
      // Naked-eye stars are small but not invisible; the first pass rendered
      // them so faint the sky looked empty on a bright screen.
      sizes[i] = Math.max(1.1, Math.min(6.5, flux * 5.5 + 1.1));
      this.starLookup.push(star);
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    this.starMaterial = new THREE.ShaderMaterial({
      vertexShader: `
        attribute float aSize;
        attribute vec3 aColor;
        uniform float uPixelRatio;
        varying vec3 vColor;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio, 1.4, 14.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv) * 2.0;
          if (d > 1.0) discard;
          float core = pow(1.0 - d, 3.2);
          float halo = pow(1.0 - d, 1.4) * 0.35;
          gl_FragColor = vec4(vColor * (core + halo), (core + halo) * 0.95);
        }`,
      uniforms: { uPixelRatio: { value: Math.min(devicePixelRatio || 1, 1.75) } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.starPoints = new THREE.Points(geometry, this.starMaterial);
    this.starPoints.frustumCulled = false;
    this.scene.add(this.starPoints);
  }

  /**
   * Constellation stick figures.
   *
   * One LineSegments buffer for all of them: 12 figures is ~50 segments, and
   * rebuilding the geometry whenever the observer or time changes is cheaper
   * than tracking them individually.
   */
  buildConstellations() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(constellations.length * 6 * 3), 3));
    this.constellationLines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      color: 0x4a6a8a, transparent: true, opacity: 0.35, depthWrite: false,
    }));
    this.constellationLines.frustumCulled = false;
    this.scene.add(this.constellationLines);
  }

  /** Re-project the figures for the current observer and time. */
  placeConstellations(now, lat, lon) {
    if (!this.constellationLines) return;
    const attribute = this.constellationLines.geometry.attributes.position;
    let index = 0;
    const radius = 99;
    for (const figure of constellations) {
      for (const [from, to] of figure.segments) {
        for (const [raHours, decDeg] of [from, to]) {
          const { alt, az } = equatorialToHorizontal(raHours, decDeg, lat, lon, now);
          const altRad = alt * DEG;
          const azRad = az * DEG;
          attribute.setXYZ(
            index++,
            Math.cos(altRad) * Math.sin(azRad) * radius,
            Math.sin(altRad) * radius,
            -Math.cos(altRad) * Math.cos(azRad) * radius,
          );
        }
      }
    }
    // Unused tail (geometry was sized for every segment).
    while (index < attribute.count) attribute.setXYZ(index++, 0, 0, 0);
    attribute.needsUpdate = true;
  }

  /** A horizon ring and cardinal points, so the view is orientable. */
  buildHorizon() {
    const points = [];
    for (let i = 0; i <= 96; i++) {
      const az = (i / 96) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.sin(az) * 90, 0, -Math.cos(az) * 90));
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    this.horizon = new THREE.Line(geometry, new THREE.LineBasicMaterial({
      color: 0x2b3a4a, transparent: true, opacity: 0.7,
    }));
    this.scene.add(this.horizon);

    // Cardinal markers as small billboarded sprites would need a texture; a
    // DOM layer is cheaper and crisper.
    this.cardinals = document.createElement('div');
    this.cardinals.className = 'sky-cardinals';
    this.canvas.parentElement.append(this.cardinals);
    for (const [label, az] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) {
      const node = document.createElement('span');
      node.className = 'sky-cardinal';
      node.textContent = label;
      node.dataset.az = String(az);
      this.cardinals.append(node);
    }
  }

  /** Place the cardinal labels on the horizon ring. */
  paintCardinals() {
    if (!this.cardinals) return;
    const rect = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector3();
    for (const node of this.cardinals.children) {
      const az = Number(node.dataset.az) * DEG;
      v.set(Math.sin(az) * 90, 0, -Math.cos(az) * 90).project(this.camera);
      const x = (v.x * 0.5 + 0.5) * rect.width;
      const y = (-v.y * 0.5 + 0.5) * rect.height;
      const visible = v.z < 1 && x > -30 && x < rect.width + 30;
      node.style.opacity = visible ? '1' : '0';
      node.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
  }

  buildPlanets() {
    this.planetGroup = new THREE.Group();
    this.scene.add(this.planetGroup);
    // A DOM label layer, because text rendered in WebGL at this scale is
    // either unreadable or costs a whole extra texture atlas.
    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'sky-labels';
    this.canvas.parentElement.append(this.labelLayer);
    this.labelNodes = new Map();
  }

  /** Project each visible planet to screen space and move its label there. */
  paintLabels() {
    if (!this.labelLayer) return;
    const rect = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector3();
    const seen = new Set();

    for (const planet of this.planets) {
      if (planet.alt < 0) continue;
      v.copy(planet.mesh.position).project(this.camera);
      const x = (v.x * 0.5 + 0.5) * rect.width;
      const y = (-v.y * 0.5 + 0.5) * rect.height;
      const onScreen = v.z < 1 && x > -40 && x < rect.width + 40 && y > -30 && y < rect.height + 30;
      if (!onScreen) continue;

      seen.add(planet.body.id);
      let node = this.labelNodes.get(planet.body.id);
      if (!node) {
        node = document.createElement('span');
        node.className = 'sky-label';
        node.textContent = planet.body.name;
        this.labelLayer.append(node);
        this.labelNodes.set(planet.body.id, node);
      }
      node.style.transform = `translate(${x}px, ${y}px) translate(-50%, -160%)`;
    }

    for (const [id, node] of this.labelNodes) {
      if (!seen.has(id)) { node.remove(); this.labelNodes.delete(id); }
    }
  }

  setObserver(lat, lon) {
    this.observer = { lat, lon };
    this.refresh();
    this.onStatus?.(this.summary());
    return this.summary();
  }

  /** Recompute alt/az for the current observer and time. */
  refresh(now = new Date()) {
    if (!this.observer) return;
    const { lat, lon } = this.observer;

    // Re-place every star for this observer.
    const positions = this.starPoints.geometry.attributes.position;
    for (let i = 0; i < this.stars.length; i++) {
      const star = this.stars[i];
      const { alt, az } = equatorialToHorizontal(star.raHours, star.decDeg, lat, lon, now);
      const altRad = alt * DEG;
      const azRad = az * DEG;
      const radius = 100;
      positions.setXYZ(
        i,
        Math.cos(altRad) * Math.sin(azRad) * radius,
        Math.sin(altRad) * radius,
        -Math.cos(altRad) * Math.cos(azRad) * radius,
      );
    }
    positions.needsUpdate = true;
    this.placeConstellations(now, lat, lon);

    // Planets: small labelled discs.
    this.planetGroup.clear();
    this.planets = [];
    for (const body of Object.values(bodies)) {
      // Earth is where the observer is standing — it is not in the sky. The
      // Sun is kept: it very much is.
      if (!body.a || body.id === 'earth') continue;
      const position = planetPosition(body, now);
      if (!position) continue;
      const { alt, az } = equatorialToHorizontal(
        position.raHours, position.decDeg, lat, lon, now,
      );
      if (alt < -8) continue; // below the horizon

      const altRad = alt * DEG;
      const azRad = az * DEG;
      const radius = 96;
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(body.id === 'jupiter' ? 1.5 : 1.0, 12, 12),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(body.palette[0]),
          transparent: true,
          opacity: 0.95,
        }),
      );
      mesh.position.set(
        Math.cos(altRad) * Math.sin(azRad) * radius,
        Math.sin(altRad) * radius,
        -Math.cos(altRad) * Math.cos(azRad) * radius,
      );
      this.planetGroup.add(mesh);
      this.planets.push({ body, alt, az, mesh });
    }
    this.onStatus?.(this.summary());
  }

  summary() {
    if (!this.observer) return 'No location set.';
    const visible = this.planets.filter((p) => p.alt > 0);
    if (!visible.length) return 'No planets above the horizon right now.';
    return `Above the horizon: ${visible.map((p) => p.body.name).join(', ')}.`;
  }

  resize() {
    const stage = this.canvas.parentElement;
    const w = stage?.clientWidth || 1;
    const h = stage?.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.starMaterial.uniforms.uPixelRatio.value = Math.min(devicePixelRatio || 1, 1.75);
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this._raf = requestAnimationFrame(loop);
      // Aim the camera: yaw 0 = north, increasing east; pitch = elevation.
      const distance = 60;
      const x = Math.sin(this.yaw) * Math.cos(this.pitch) * distance;
      const y = Math.sin(this.pitch) * distance;
      const z = -Math.cos(this.yaw) * Math.cos(this.pitch) * distance;
      this.camera.position.set(-x, -y, -z);
      this.camera.lookAt(0, 0, 0);
      this.renderer.render(this.scene, this.camera);
      this.paintLabels();
      this.paintCardinals();
    };
    loop();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
  }

  /** Pointer drag to look around. */
  drag(dx, dy) {
    this.yaw += dx * 0.004;
    this.pitch = Math.max(-60 * DEG, Math.min(85 * DEG, this.pitch + dy * 0.004));
  }

  /** Feed a DeviceOrientation event straight in. */
  orient(alpha, beta) {
    if (!this.compassMode) return;
    // alpha is degrees clockwise from north; beta tilts the view up/down.
    this.yaw = alpha * DEG;
    this.pitch = Math.max(-60 * DEG, Math.min(85 * DEG, (beta - 45) * DEG));
  }

  dispose() {
    this.stop();
    this.labelLayer?.remove();
    this.cardinals?.remove();
    this.horizon?.geometry.dispose();
    this.horizon?.material.dispose();
    this.constellationLines?.geometry.dispose();
    this.constellationLines?.material.dispose();
    this.starPoints?.geometry.dispose();
    this.starMaterial?.dispose();
    this.renderer.dispose();
  }
}
