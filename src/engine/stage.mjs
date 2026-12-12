/**
 * ORBITAL — rendering core.
 *
 * A small, hand-rolled Three.js "stage" shared by all scenes:
 *   · ACES tone mapping + bloom + film grain/vignette
 *   · a real star sphere built from the Hipparcos catalogue (5,044 stars)
 *   · physically-motivated body materials (albedo / night lights / bump / clouds)
 *   · a shader atmosphere with Rayleigh-ish scattering + Mie forward glow
 *   · a procedural ring shader with per-radius optical depth
 *   · a gravitational-lensing black hole (screen-space deflection)
 *
 * Nothing here touches the DOM; every scene module drives it through a tiny API.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ────────────────────────────── textures ─────────────────────────────────── */

export class TextureLibrary {
  constructor(renderer, base = './assets/textures/') {
    this.renderer = renderer;
    this.base = base;
    this.loader = new THREE.TextureLoader();
    this.cache = new Map();
    this.pending = new Set();
    this.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }

  url(file) { return this.base + file; }

  /** Returns a texture immediately; loads in the background and hot-swaps. */
  get(file, { srgb = true, repeat = false, onLoad } = {}) {
    const key = `${file}|${srgb}|${repeat}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const texture = new THREE.Texture();
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = this.anisotropy;
    if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    this.cache.set(key, texture);
    const job = this.loader.loadAsync(this.url(file))
      .then((loaded) => {
        loaded.colorSpace = texture.colorSpace;
        loaded.anisotropy = this.anisotropy;
        if (repeat) loaded.wrapS = loaded.wrapT = THREE.RepeatWrapping;
        texture.image = loaded.image;
        texture.needsUpdate = true;
        texture.userData.ready = true;
        onLoad?.(texture);
      })
      .catch(() => { texture.userData.failed = true; })
      .finally(() => this.pending.delete(job));
    this.pending.add(job);
    return texture;
  }

  /** Await everything currently queued (used by the boot sequence). */
  idle() { return Promise.allSettled([...this.pending]); }
}

/* ────────────────────────────── shaders ──────────────────────────────────── */

const STAR_VERT = /* glsl */`
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  uniform float uSize;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uSize * uPixelRatio, 1.0, 22.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const STAR_FRAG = /* glsl */`
  varying vec3 vColor;
  uniform float uOpacity;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;
    // Tight core + soft halo so stars read as points, not blobs.
    float core = pow(1.0 - d, 6.0);
    float halo = pow(1.0 - d, 1.6) * 0.25;
    gl_FragColor = vec4(vColor * (core + halo), (core + halo) * uOpacity);
  }
`;

const ATMO_VERT = /* glsl */`
  varying vec3 vNormalW;
  varying vec3 vPositionW;
  void main() {
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPositionW = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * Atmospheric shell. Two effects in one pass:
 *  1. A limb halo — strongest where the surface normal is perpendicular to view,
 *     tinted by the sun-facing side (Rayleigh-ish: blue scatters more).
 *  2. A forward-scatter glow — bright when looking toward the sun through the limb.
 */
const ATMO_FRAG = /* glsl */`
  varying vec3 vNormalW;
  varying vec3 vPositionW;
  uniform vec3 uColor;
  uniform vec3 uSunDirection;
  uniform float uIntensity;
  uniform float uPower;
  uniform float uGlow;

  void main() {
    vec3 viewDir = normalize(cameraPosition - vPositionW);
    vec3 normal = normalize(vNormalW);
    float rim = 1.0 - abs(dot(viewDir, normal));
    rim = pow(clamp(rim, 0.0, 1.0), uPower);

    float sunFacing = dot(normal, normalize(uSunDirection));
    float lit = smoothstep(-0.45, 0.9, sunFacing);

    // Forward scattering: when the sun is behind the limb, it blooms.
    float forward = pow(clamp(dot(viewDir, -normalize(uSunDirection)), 0.0, 1.0), 3.0);

    float alpha = rim * lit * uIntensity;
    vec3 color = uColor * (0.65 + forward * uGlow * 1.8);
    alpha += rim * forward * uGlow * 0.55 * uIntensity;

    gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
  }
`;

const RING_VERT = /* glsl */`
  varying vec2 vUv;
  varying vec3 vPositionW;
  varying vec3 vNormalW;
  void main() {
    vUv = uv;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPositionW = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * Saturn's rings. The alpha strip is a radial profile of optical depth; we sample
 * it outward from the inner edge, add a Cassini-division gap, planet shadow, and
 * a subtle forward-scatter brightening when backlit.
 */
const RING_FRAG = /* glsl */`
  varying vec2 vUv;
  varying vec3 vPositionW;
  varying vec3 vNormalW;
  uniform sampler2D uMap;
  uniform vec3 uSunDirection;
  uniform vec3 uPlanetCenter;
  uniform float uOpacity;
  uniform float uInner;
  uniform float uOuter;

  void main() {
    // RingGeometry UVs run 0..1 across the strip both ways; rebuild radial t.
    float t = vUv.x;
    vec4 profile = texture2D(uMap, vec2(t, 0.5));
    float density = profile.a > 0.02 ? profile.a : 1.0;
    vec3 tint = profile.rgb;

    // Impressionistic gaps: Cassini division + Encke gap.
    float cassini = smoothstep(0.02, 0.06, abs(t - 0.62));
    float encke = smoothstep(0.004, 0.012, abs(t - 0.86));
    density *= cassini * encke;

    // Radial fine structure so it never looks like a flat disc.
    float grain = 0.86 + 0.14 * sin(t * 420.0) * sin(t * 71.0);
    density *= grain;

    // Soft edges.
    density *= smoothstep(0.0, 0.035, t) * (1.0 - smoothstep(0.965, 1.0, t));

    // Shadow cast by the planet. Project the point onto the sun ray through the
    // planet centre: if it falls inside the planet radius, it is in shadow.
    vec3 toSun = normalize(uSunDirection);
    vec3 rel = vPositionW - uPlanetCenter;
    float along = dot(rel, toSun);
    vec3 perp = rel - toSun * along;
    float d = length(perp);
    float shadow = along < 0.0 ? smoothstep(0.92, 1.12, d) : 1.0;

    // Backlit rings glow.
    vec3 viewDir = normalize(cameraPosition - vPositionW);
    float back = pow(clamp(dot(viewDir, toSun), 0.0, 1.0), 4.0);
    vec3 color = tint * (0.9 + back * 0.8) * shadow;

    gl_FragColor = vec4(color, density * uOpacity * 0.95);
  }
`;

/* Gravitational lensing.
 * Published technique (after the "black hole" examples circulating in the
 * Three.js community, itself derived from Riccardo Antonelli's approach):
 * each eye ray is bent by the impact parameter, so the broadside of the
 * accretion disk is mapped onto the shadow's rim as the photon ring. */
const LENS_VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BH_ORIGIN = /* glsl */`
  // screen-space position + radius of the black hole
  uniform vec3 uCenter;      // NDC x,y and packed radius
  uniform float uRadius;     // NDC radius (y-scaled)
  uniform float uAspect;
  uniform float uStrength;
  uniform float uTime;

  vec3 rayDirection(vec2 uv) {
    vec2 xy = uv * vec2(uAspect, 1.0);
    vec2 center = uCenter.xy * vec2(uAspect, 1.0);
    vec2 delta = xy - center;
    float r = length(delta);
    // Deflection falls off with impact parameter; clamp just outside the shadow.
    float bend = uStrength / (r * r + 0.0004);
    vec2 dir = normalize(delta + 1e-5);
    vec2 bent = -dir * bend * 0.02;
    // Photon ring: a bright thin annulus at the shadow edge.
    float ring = smoothstep(1.35, 1.0, r / uRadius) * smoothstep(0.92, 1.02, r / uRadius);
    return vec3(bent, ring);
  }

  vec3 diskColor(float r, float phi) {
    // Radial temperature falloff + turbulent azimuthal structure.
    float t = clamp(1.0 - (r - 1.55) / 1.5, 0.0, 1.0);
    float turb = 0.72 + 0.28 * sin(phi * 7.0 + uTime * 0.9 + r * 11.0)
                      * sin(phi * 3.0 - uTime * 1.4 + r * 5.0);
    vec3 hot = vec3(1.0, 0.93, 0.82);
    vec3 cool = vec3(1.0, 0.36, 0.05);
    return mix(cool, hot, pow(t, 1.6)) * (0.55 + 0.45 * turb) * pow(t, 0.55);
  }
`;

const LENS_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  ${BH_ORIGIN}

  void main() {
    vec3 r = rayDirection(vUv - 0.5);
    vec2 offset = r.xy;

    // Sample the rendered scene with the bent offset — this is what makes the
    // background smear into an Einstein ring around the shadow.
    vec2 uv = vUv + offset;
    vec3 color = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;

    // Accretion disk: build a plane through the hole, seen edge-on-ish.
    vec2 xy = (vUv - 0.5) * vec2(uAspect, 1.0);
    vec2 center = uCenter.xy * vec2(uAspect, 1.0);
    vec2 p = xy - center;

    float tilt = 0.28;
    float y = p.y / tilt;
    float rho = length(vec2(p.x, y));
    float phi = atan(y, p.x);

    float inner = uRadius * 1.55;
    float outer = uRadius * 4.2;
    float band = smoothstep(inner, inner * 1.22, rho) * (1.0 - smoothstep(outer * 0.72, outer, rho));

    // The disk passes behind the hole: hide the far side inside the shadow.
    float shadow = 1.0 - smoothstep(uRadius * 0.96, uRadius * 1.04, rho);
    band *= (1.0 - shadow * 0.82);

    vec3 disk = diskColor(rho / uRadius, phi) * band * 2.4;

    // Doppler beaming: the approaching side is brighter.
    float beaming = 0.55 + 0.75 * clamp(-sin(phi), -1.0, 1.0);
    disk *= beaming;

    color += disk;
    color += vec3(1.0, 0.86, 0.72) * r.z * 1.6;      // photon ring
    color *= 1.0 - shadow * 1.05;                    // the shadow itself

    gl_FragColor = vec4(color, 1.0);
  }
`;

const FINAL_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform float uVignette;
  uniform float uGrain;
  uniform vec2 uResolution;

  // Integer-ish hash. The old sin-based one produced a visible diagonal
  // lattice: it was fed vUv * uResolution where uResolution is in CSS pixels,
  // but the buffer is rendered at devicePixelRatio, so adjacent fragments
  // sampled almost the same input and the noise clumped into a weave.
  // gl_FragCoord is already in device pixels, so grain is now one texel wide.
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec3 color = texture2D(tDiffuse, vUv).rgb;

    // Vignette
    vec2 q = vUv - 0.5;
    float vig = 1.0 - dot(q, q) * uVignette;
    color *= vig;

    // Fine film grain — keeps gradients from banding on cheap panels.
    // Tinted by luminance so it reads as film, not static, and kept subtle
    // enough that it never turns the background into visible noise.
    float n = hash(gl_FragCoord.xy + fract(uTime) * 137.0);
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color += (n - 0.5) * uGrain * (0.35 + luma * 0.65);

    // Gentle teal/orange split for a cinematic feel.
    color.r *= 1.015;
    color.b *= 1.03;

    gl_FragColor = vec4(color, 1.0);
  }
`;


/* ────────────────────────────── the stage ────────────────────────────────── */

export class Stage {
  constructor(canvas, { onFailure } = {}) {
    this.canvas = canvas;
    this.onFailure = onFailure;
    this.disposed = false;

    const renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
      stencil: false,
    });
    renderer.setClearColor(0x05070c, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 5000);
    this.camera.position.set(0, 0, 8);

    this.textures = new TextureLibrary(renderer);

    // Lights. The key light is the sun; a faint fill keeps night sides readable.
    this.sun = new THREE.DirectionalLight(0xfff4e6, 3.1);
    this.sun.position.set(5, 2.5, 4);
    this.scene.add(this.sun);
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;
    this.fill = new THREE.HemisphereLight(0x2a3f66, 0x080a10, 0.28);
    this.scene.add(this.fill);

    this.sunDirection = new THREE.Vector3(0.8, 0.35, 0.5).normalize();

    // Post chain
    const size = new THREE.Vector2(1, 1);
    this.composer = new EffectComposer(renderer);
    this.renderScenePass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderScenePass);

    this.bloom = new UnrealBloomPass(size, 0.72, 0.62, 0.72);
    this.composer.addPass(this.bloom);

    this.gradePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uTime: { value: 0 },
        uVignette: { value: 0.85 },
        uGrain: { value: 0.018 },
        uResolution: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: FINAL_FRAG,
    });
    this.composer.addPass(this.gradePass);
    this.composer.addPass(new OutputPass());

    // Black-hole lensing pass. Created lazily so the cost is only paid if used.
    this.lensPass = null;

    this.clock = new THREE.Clock();
    this.motion = true;
    this.quality = 'high';
    this.pixelRatio = Math.min(devicePixelRatio || 1, 1.75);
    this.frameCallbacks = [];
    this._starMaterials = [];   // kept so setQuality can rescale star points
    this.running = false;
    this.fps = 60;
    this._fpsAccum = 0;
    this._fpsFrames = 0;

    // Coalesce resize events into one per animation frame. Reallocating the
    // composer's render targets on every event is a real stutter when a window
    // is dragged, and high-DPI displays fire them in bursts.
    this._resizePending = false;
    this._onResize = () => {
      if (this._resizePending) return;
      this._resizePending = true;
      requestAnimationFrame(() => { this._resizePending = false; this.resize(); });
    };
    addEventListener('resize', this._onResize, { passive: true });
    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.stop();
      this.onFailure?.();
    });
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    // EffectComposer.setSize forwards to every pass, which would give bloom a
    // full-resolution target. Bloom is a multi-mip blur chain and was the single
    // largest cost in the frame (~16 fps on integrated graphics); running it at
    // half resolution is 4x cheaper and visually indistinguishable because the
    // output is blurred anyway. Re-set it after the composer so ours wins.
    this.composer.setSize(w, h);
    this.bloom.setSize(Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5)));
    this.gradePass.uniforms.uResolution.value.set(w, h);
    if (this.lensPass) this.lensPass.uniforms.uAspect.value = w / h;
    for (const material of this._starMaterials) material.uniforms.uPixelRatio.value = this.pixelRatio;
  }

  setQuality(quality) {
    this.quality = quality;
    const cap = quality === 'high' ? 1.75 : quality === 'medium' ? 1.25 : 1;
    this.pixelRatio = Math.min(devicePixelRatio || 1, cap);
    this.bloom.strength = quality === 'low' ? 0.5 : 0.72;
    // Low means low: drop the bloom chain rather than just dimming it. It is
    // the most expensive pass in the frame by a wide margin.
    this.bloom.enabled = quality !== 'low';
    this.resize();
  }

  /**
   * Build and compile every program before the first visible frame.
   *
   * Without this, the first render after the boot overlay fades pays for every
   * shader compile at once — a multi-hundred-millisecond freeze that reads as
   * "the background lags the moment it appears". Rendering one warm-up frame
   * behind the overlay moves that cost to where nobody can see it.
   */
  async warmUp(camera = this.camera) {
    try {
      await this.renderer.compileAsync?.(this.scene, camera);
      if (!this.renderer.compileAsync) this.renderer.compile(this.scene, camera);
    } catch { /* compiling is an optimisation, never a requirement */ }
    this.renderer.setRenderTarget(null);
    // The first composer render compiles the post-processing chain, which
    // compileAsync does not cover (those materials are not in the scene
    // graph). Doing it here keeps that cost behind the boot overlay.
    this.composer.render(0);
  }

  /**
   * Watch the first few seconds of real frames and step the pixel ratio down if
   * the device cannot hold a usable frame rate. High-DPI Windows laptops are the
   * usual culprit: a 1.75 ratio at 1440p is ~2.5× the pixels of the same scene
   * at 1080p, and the page should not be a slideshow because of it.
   */
  startAdaptive() {
    this._adaptElapsed = 0;
    this._adaptSteps = 0;
  }

  setMotion(motion) { this.motion = motion; }

  /** Direction the scene's sun comes from, in world space, normalised. */
  setSunDirection(x, y, z) {
    this.sunDirection.set(x, y, z).normalize();
    this.sun.position.copy(this.sunDirection).multiplyScalar(12);
    this.sunTarget.position.set(0, 0, 0);
  }

  onFrame(callback) { this.frameCallbacks.push(callback); return () => {
    this.frameCallbacks = this.frameCallbacks.filter((cb) => cb !== callback);
  }; }

  /* ── Reusable builders ──────────────────────────────────────────────────── */

  /** A sphere with optional atmosphere halo, night lights, clouds and bump. */
  createBody(options = {}) {
    const {
      radius = 1, texture, nightTexture, cloudTexture, bumpTexture, bumpScale = 0.02,
      color = 0xffffff, emissiveColor = null, emissiveMap = null, emissiveIntensity = 1,
      atmosphere = false, atmosphereColor = '#6ba7ff', atmospherePower = 2.4,
      atmosphereIntensity = 0.9, atmosphereGlow = 1, roughness = 0.92, metalness = 0,
      segments = 96,
    } = options;

    const group = new THREE.Group();
    group.userData.isBody = true;

    const geometry = new THREE.SphereGeometry(radius, segments, Math.round(segments / 2));
    const material = new THREE.MeshStandardMaterial({
      color, roughness, metalness,
      map: null,
      bumpMap: null, bumpScale,
      emissive: new THREE.Color(emissiveColor ?? 0x000000),
      emissiveIntensity,
    });
    if (texture) material.map = this.textures.get(texture);
    if (bumpTexture) material.bumpMap = this.textures.get(bumpTexture, { srgb: false });
    if (emissiveMap) {
      material.emissiveMap = this.textures.get(emissiveMap);
      material.emissive = new THREE.Color(emissiveColor ?? 0xffffff);
    }

    const sphere = new THREE.Mesh(geometry, material);
    sphere.userData.body = true;
    group.add(sphere);

    let night = null;
    if (nightTexture) {
      // Night-side city lights: additive, masked by the terminator in the shader
      // would be ideal; instead we use an emissive map on a slightly inflated shell
      // so the lights never wash out the day side at high exposure.
      const nightMat = new THREE.MeshBasicMaterial({
        map: this.textures.get(nightTexture),
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      night = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.001, segments, segments / 2), nightMat);
      night.visible = false;
      group.add(night);
    }

    let clouds = null;
    if (cloudTexture) {
      const cloudMat = new THREE.MeshStandardMaterial({
        map: this.textures.get(cloudTexture),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        roughness: 1,
        alphaMap: null,
        blending: THREE.NormalBlending,
      });
      clouds = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.012, segments, segments / 2), cloudMat);
      group.add(clouds);
    }

    let halo = null;
    if (atmosphere) {
      halo = this.createAtmosphere(radius * 1.045, {
        color: atmosphereColor,
        power: atmospherePower,
        intensity: atmosphereIntensity,
        glow: atmosphereGlow,
      });
      group.add(halo);
    }

    group.userData.parts = { sphere, material, night, clouds, halo };
    return group;
  }

  createAtmosphere(radius, { color = '#6ba7ff', power = 2.4, intensity = 0.9, glow = 1 }) {
    const material = new THREE.ShaderMaterial({
      vertexShader: ATMO_VERT,
      fragmentShader: ATMO_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uSunDirection: { value: new THREE.Vector3(1, 0, 0) },
        uIntensity: { value: intensity },
        uPower: { value: power },
        uGlow: { value: glow },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 96, 48), material);
    mesh.userData.isAtmosphere = true;
    return mesh;
  }

  /** Saturn/Uranus ring: a radial optical-depth strip sampled by a shader. */
  createRings({ inner, outer, texture, opacity = 0.9, segments = 220 }) {
    const material = new THREE.ShaderMaterial({
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      uniforms: {
        uMap: { value: this.textures.get(texture) },
        uSunDirection: { value: this.sunDirection },
        uPlanetCenter: { value: new THREE.Vector3() },
        uOpacity: { value: opacity },
        uInner: { value: inner },
        uOuter: { value: outer },
      },
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const geometry = new THREE.RingGeometry(inner, outer, segments, 1);
    // Remap UVs so u runs radially (RingGeometry's default UV is planar).
    const pos = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      const r = Math.sqrt(x * x + y * y);
      uv.setXY(i, (r - inner) / (outer - inner), 0.5);
    }
    uv.needsUpdate = true;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.userData.isRing = true;
    return mesh;
  }

  /**
   * The night sky. Stars are placed from the Hipparcos catalogue (ra/dec in
   * radians, apparent magnitude, B−V colour index) on a sphere of radius `scale`.
   */
  async createStarField({ scale = 900, count = 5044, brightness = 1 } = {}) {
    const data = await import('../data/hipparcos.mjs');
    const catalogue = data.default ?? data.stars;
    const n = Math.min(count, catalogue.length);

    // The catalogue is static, so the geometry is built once and shared by
    // every scene. Ten scenes used to rebuild 5,044 stars apiece on every
    // chapter change — a visible hitch on the scroll, for identical output.
    // It is built on a unit sphere; each scene scales the object instead.
    this._starGeometry ??= this._buildStarGeometry(catalogue, n);

    const material = new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      uniforms: {
        uPixelRatio: { value: this.pixelRatio },
        uOpacity: { value: 1 },
        uSize: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._starMaterials.push(material);

    const points = new THREE.Points(this._starGeometry, material);
    points.scale.setScalar(scale);
    // Point size is screen-space, so brightness cannot ride on scale — it is a
    // per-scene multiplier on the baked base size.
    material.uniforms.uSize.value = brightness;
    points.frustumCulled = false;
    points.name = 'starfield';
    return points;
  }

  /** Baked once, at unit radius. See createStarField. */
  _buildStarGeometry(catalogue, n) {
    const positions = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const sizes = new Float32Array(n);
    const color = new THREE.Color();

    for (let i = 0; i < n; i++) {
      const [ra, dec, mag, bv] = catalogue[i];
      const cosDec = Math.cos(dec);
      positions[i * 3] = Math.cos(ra) * cosDec;
      positions[i * 3 + 1] = Math.sin(dec);
      positions[i * 3 + 2] = Math.sin(ra) * cosDec;

      // B−V → approximate blackbody RGB.
      const { r, g, b } = bvToRgb(bv);
      const flux = Math.pow(10, -0.4 * (mag - 0.6));
      color.setRGB(r, g, b);
      const scaled = Math.min(1, 0.35 + flux * 0.9);
      colors[i * 3] = color.r * scaled;
      colors[i * 3 + 1] = color.g * scaled;
      colors[i * 3 + 2] = color.b * scaled;

      sizes[i] = Math.max(0.7, Math.min(6.2, flux * 5.2 + 0.7));
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    return geometry;
  }

  /** Enable the lensing pass with the given NDC centre + radius. */
  enableLensing(center = { x: 0, y: 0 }, radius = 0.35) {
    if (!this.lensPass) {
      this.lensPass = new ShaderPass({
        uniforms: {
          tDiffuse: { value: null },
          uCenter: { value: new THREE.Vector3(center.x, center.y, 0) },
          uRadius: { value: radius },
          uAspect: { value: this.camera.aspect },
          uStrength: { value: 1.6 },
          uTime: { value: 0 },
        },
        vertexShader: LENS_VERT,
        fragmentShader: LENS_FRAG,
      });
      this.composer.insertPass(this.lensPass, this.composer.passes.length - 2);
    }
    this.lensPass.uniforms.uCenter.value.set(center.x, center.y, 0);
    this.lensPass.uniforms.uRadius.value = radius;
    this.lensPass.uniforms.uAspect.value = this.camera.aspect;
    this.lensPass.uniforms.uTime.value = 0;
    return this.lensPass;
  }

  /**
   * Turn the lensing pass off.
   *
   * This used to only null the reference, leaving the pass in the composer
   * array — so after visiting the black hole, every later chapter was still
   * being warped by residual uniforms. It has to be removed.
   */
  disableLensing() {
    if (this.lensPass) {
      this.composer.removePass(this.lensPass);
      this.lensPass.dispose?.();
      this.lensPass = null;
    }
  }

  /* ── Loop ───────────────────────────────────────────────────────────────── */

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    const loop = () => {
      if (!this.running || this.disposed) return;
      this._raf = requestAnimationFrame(loop);
      const delta = Math.min(this.clock.getDelta(), 0.05);
      this.time = (this.time ?? 0) + (this.motion ? delta : 0);

      // FPS meter (smoothed)
      this._fpsAccum += delta; this._fpsFrames++;
      if (this._fpsAccum > 0.5) {
        this.fps = Math.round(this._fpsFrames / this._fpsAccum);
        this._fpsAccum = 0; this._fpsFrames = 0;
        this._adaptQuality();
      }

      // A single misbehaving scene must not take the whole site down with it.
      // Isolate each frame callback, log once, and keep rendering.
      for (const cb of this.frameCallbacks) {
        try {
          cb(this.time, delta);
        } catch (error) {
          this._reportFrameError(error);
        }
      }

      this.gradePass.uniforms.uTime.value = this.time;
      if (this.lensPass) this.lensPass.uniforms.uTime.value = this.time;

      try { this.composer.render(); }
      catch { this.stop(); this.onFailure?.(); }
    };
    this._raf = requestAnimationFrame(loop);
  }

  /**
   * Drop the render resolution once if the first seconds are too slow, then
   * leave it alone. Measured over ~2.5 s of real frames so a single hitch
   * during scene build cannot trigger it, and it only ever steps down —
   * oscillating between resolutions would be worse than either.
   */
  /**
   * Periodic quality governor.
   *
   * Re-checks every few seconds rather than once at boot: the hero scene ran at
   * 60 fps so a one-shot check disabled nothing, and then the atlas — three
   * times the fill cost — chugged with no recourse. Bounded to three steps so
   * it settles instead of oscillating.
   */
  _adaptQuality() {
    this._adaptElapsed = (this._adaptElapsed ?? 0) + 0.5;
    // Ignore the first 3 s: shader warm-up and scene build are not steady state.
    if (this._adaptElapsed < 3) return;

    const slow = this.fps < 40;
    if (!slow) {
      // Recovered: forget the accumulated slow time but never upgrade, because
      // oscillating between resolutions is worse than staying one step down.
      this._slowFor = 0;
      return;
    }
    // Require two consecutive slow windows so a single hitch cannot trigger it.
    this._slowFor = (this._slowFor ?? 0) + 0.5;
    if (this._slowFor < 1.5) return;
    this._slowFor = 0;
    if ((this._adaptSteps ?? 0) >= 3) return;
    this._adaptSteps = (this._adaptSteps ?? 0) + 1;

    if (this.pixelRatio > 0.75) {
      this.pixelRatio = Math.max(0.75, this.pixelRatio - 0.25);
      this.resize();
      console.info(`ORBITAL: ${this.fps} fps — render scale ${this.pixelRatio.toFixed(2)}×`);
    } else if (this.bloom.enabled) {
      this.bloom.enabled = false;
      console.info(`ORBITAL: ${this.fps} fps — bloom disabled`);
    }
  }

  /**
   * Frame callbacks are user code (scene updates, DOM projection). If one
   * throws, the loop would otherwise die silently and the page would freeze
   * on its last frame. Log the first few distinct messages and carry on.
   */
  _reportFrameError(error) {
    this._frameErrors ??= new Set();
    const message = error?.message ?? String(error);
    if (this._frameErrors.has(message) || this._frameErrors.size >= 5) return;
    this._frameErrors.add(message);
    console.error('ORBITAL: a frame callback failed —', error);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
  }

  dispose() {
    this.disposed = true;
    this.stop();
    removeEventListener('resize', this._onResize);
    this.scene.traverse((object) => {
      object.geometry?.dispose?.();
      if (Array.isArray(object.material)) object.material.forEach((m) => m.dispose());
      else object.material?.dispose?.();
    });
    this.composer.dispose?.();
    this.renderer.dispose();
  }
}

/* B−V colour index → RGB, after the standard piecewise approximation. */
export function bvToRgb(bv) {
  const t = Math.max(-0.4, Math.min(2.0, bv));
  let r, g, b;
  if (t < 0.0)      { r = 0.61 + 0.11 * t + 0.1 * t * t; g = 0.70 + 0.07 * t + 0.1 * t * t; b = 1.0; }
  else if (t < 0.4) { r = 0.83 + 0.17 * t; g = 0.87 + 0.11 * t; b = 1.0; }
  else if (t < 0.8) { r = 1.0; g = 0.98 - 0.16 * (t - 0.4) / 0.4; b = 1.0 - 0.5 * (t - 0.4) / 0.4; }
  else              { r = 1.0; g = 0.82 - 0.5 * (t - 0.8) / 1.2; b = 0.5 - 0.4 * (t - 0.8) / 1.2; }
  return { r, g, b };
}
