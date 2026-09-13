import * as THREE from '../vendor/three.module.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/jsm/postprocessing/OutputPass.js';
import { seededRandom, clamp } from './data.mjs';

const ringVertex = `varying vec3 vLocal; void main(){vLocal=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const ringFragment = `uniform float uOpacity;uniform float uHole;uniform float uTime;varying vec3 vLocal;
void main(){float r=length(vLocal.xy);float t=(r-2.8)/2.8;float bands=sin(r*95.)*.15+sin(r*220.)*.1+.6;float edge=smoothstep(0.,.08,t)*(1.-smoothstep(.8,1.,t));float gap=.35+.65*smoothstep(0.,.015,abs(t-.49));vec3 col=mix(vec3(.65,.56,.4),vec3(.91,.83,.66),bands);if(uHole>.5){float angle=atan(vLocal.y,vLocal.x);bands=.7+.3*sin(angle*9.+r*18.-uTime*.7);col=mix(vec3(1.,.23,.045),vec3(1.,.88,.59),exp(-t*4.));gap=1.;}gl_FragColor=vec4(col,edge*bands*gap*uOpacity);}`;
const pointVertex = `attribute vec3 aColor;attribute float aSize;varying vec3 vColor;uniform float uPixelRatio;uniform float uSize;void main(){vColor=aColor;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=clamp(aSize*uSize*uPixelRatio*(130./max(1.,-mv.z)),1.,100.);gl_Position=projectionMatrix*mv;}`;
const pointFragment = `varying vec3 vColor;uniform float uOpacity;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;float glow=pow(1.-d,3.);gl_FragColor=vec4(vColor,glow*uOpacity);}`;

const AU_SCALE = 80;

const spaceObjects = {
  sun: { au: 0, scale: 15, type: 'star', color: 0xffffff, emissive: 0xffccaa },
  mercury: { au: 0.39, scale: 0.38, type: 'rock', color: 0xc8a183, tex: 'mercury' },
  venus: { au: 0.72, scale: 0.95, type: 'cloudy', color: 0xffffff, tex: 'venus_surface', cloudTex: 'venus_atmosphere' },
  earth: { au: 1.00, scale: 1, type: 'cloudy', color: 0xffffff, tex: 'earth', cloudTex: 'earth_clouds' },
  mars: { au: 1.52, scale: 0.53, type: 'rock', color: 0xffaa88, tex: 'mars' },
  ceres: { au: 2.77, scale: 0.1, type: 'rock', color: 0x888888, tex: 'moon' },
  jupiter: { au: 5.20, scale: 11.2, type: 'gas', color: 0xffffff, tex: 'jupiter' },
  saturn: { au: 9.58, scale: 9.45, type: 'ringed', color: 0xaaaaaa, tex: 'saturn' },
  uranus: { au: 19.22, scale: 4.0, type: 'gas', color: 0x88ccff, tex: 'uranus' },
  neptune: { au: 30.05, scale: 3.88, type: 'gas', color: 0x3366ff, tex: 'neptune' },
  pluto: { au: 39.48, scale: 0.18, type: 'rock', color: 0xc8a183, tex: 'mercury' },
  haumea: { au: 43.13, scale: 0.15, type: 'rock', color: 0xeeeeee, tex: 'moon' },
  makemake: { au: 45.43, scale: 0.14, type: 'rock', color: 0xd19a71, tex: 'mars' },
  eris: { au: 67.90, scale: 0.18, type: 'rock', color: 0xdddddd, tex: 'moon' },

  moon: { parent: 'earth', offset: [2.5, 0, 0], scale: 0.27, type: 'rock', color: 0xcccccc, tex: 'moon' },
  io: { parent: 'jupiter', offset: [15, 0, 0], scale: 0.28, type: 'rock', color: 0xffd700, tex: 'moon' },
  europa: { parent: 'jupiter', offset: [19, 0, 0], scale: 0.24, type: 'rock', color: 0xe6f2ff, tex: 'moon' },
  ganymede: { parent: 'jupiter', offset: [25, 0, 0], scale: 0.41, type: 'rock', color: 0xa39d99, tex: 'mercury' },
  callisto: { parent: 'jupiter', offset: [32, 0, 0], scale: 0.37, type: 'rock', color: 0x797571, tex: 'mercury' },
  titan: { parent: 'saturn', offset: [22, 0, 0], scale: 0.4, type: 'cloudy', color: 0xffb84d, tex: 'venus_atmosphere', cloudTex: 'venus_atmosphere' },
  enceladus: { parent: 'saturn', offset: [15, 0, 0], scale: 0.04, type: 'rock', color: 0xffffff, tex: 'moon' },

  sirius: { pos: [3000, 500, -1500], scale: 25, type: 'star', color: 0xffffff, emissive: 0x99ccff },
  alpha_centauri: { pos: [-1500, 200, 1000], scale: 15, type: 'star', color: 0xffffff, emissive: 0xffcc44 },
  betelgeuse: { pos: [8000, -2000, 5000], scale: 200, type: 'star', color: 0xffffff, emissive: 0xff3300 },
  uy_scuti: { pos: [-10000, 4000, -8000], scale: 400, type: 'star', color: 0xffffff, emissive: 0xcc1100 },
  rigel: { pos: [6000, -1000, 4000], scale: 120, type: 'star', color: 0xffffff, emissive: 0x99ccff },
  // Exoplanets (Around their respective stars)
  proxima_b: { parent: 'alpha_centauri', offset: [20, 0, 0], scale: 1.1, type: 'rock', color: 0x883333, tex: 'mercury' },
  trappist_1e: { pos: [800, 1500, 1800], scale: 0.9, type: 'rock', color: 0x4682b4, tex: 'moon' },
  kepler_186f: { pos: [-2500, 800, 3000], scale: 1.1, type: 'rock', color: 0xc2b280, tex: 'mars' },
  cancri_55_e: { pos: [1800, 1200, -600], scale: 1.9, type: 'lava', color: 0xff3300, tex: 'venus_surface' },

  sagittarius_a: { pos: [0, 0, -25000], scale: 250, type: 'black_hole', color: 0x000000 },
  milky_way: { pos: [0, 0, -25000], scale: 1, type: 'galaxy' }
};

for (const obj of Object.values(spaceObjects)) {
  if (obj.au !== undefined) obj.pos = [obj.au * AU_SCALE, 0, 0];
}
for (const obj of Object.values(spaceObjects)) {
  if (obj.parent) {
    const parent = spaceObjects[obj.parent];
    obj.pos = [parent.pos[0] + obj.offset[0], parent.pos[1] + obj.offset[1], parent.pos[2] + obj.offset[2]];
  }
}

export async function createUniverse(canvas, onFailure) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x06080d, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  const scene = new THREE.Scene();
  
  const camera = new THREE.PerspectiveCamera(43, innerWidth / innerHeight, 0.1, 100000);
  const camLight = new THREE.DirectionalLight(0xffffff, 2.0);
  camera.add(camLight);
  scene.add(camera);

  const renderScene = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 1.2, 0.4, 0.85);
  bloomPass.threshold = 0.2;
  bloomPass.strength = 0.8;
  bloomPass.radius = 0.5;
  const composer = new EffectComposer(renderer);
  composer.addPass(renderScene);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const ambLight = new THREE.AmbientLight(0x404040, 0.5);
  scene.add(ambLight);
  const random = seededRandom(2077);
  
  const texLoader = new THREE.TextureLoader();
  const textures = {};
  for (const name of ['earth', 'earth_clouds', 'mars', 'saturn', 'neptune', 'saturn_ring', 'asteroid', 'sun', 'mercury', 'venus_surface', 'venus_atmosphere', 'moon', 'jupiter', 'uranus']) {
    textures[name] = texLoader.load(`./src/textures/${name}.${name === 'saturn_ring' ? 'png' : 'jpg'}`);
    textures[name].colorSpace = THREE.SRGBColorSpace;
    textures[name].anisotropy = renderer.capabilities.getMaxAnisotropy();
  }

  const uniGroup = new THREE.Group();
  scene.add(uniGroup);
  const meshes = {};
  const baseGeo = new THREE.SphereGeometry(1, 64, 32);
  const ringGeo = new THREE.RingGeometry(1.4, 2.8, 128);
  
  const ringUniforms = {uOpacity:{value:1},uHole:{value:1},uTime:{value:0}};
  const blackHoleRingMat = new THREE.ShaderMaterial({vertexShader:ringVertex,fragmentShader:ringFragment,uniforms:ringUniforms,transparent:true,side:THREE.DoubleSide,depthWrite:false});

  const asteroidGeo = new THREE.IcosahedronGeometry(1.0, 1);
  const asteroidMat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.9 });
  
  function spawnObject(key, data) {
    if (meshes[key]) return; // Already exists
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.1 });
    const mesh = new THREE.Mesh(baseGeo, mat);
    
    // Resolve relative position if parent exists
    if (data.parent && spaceObjects[data.parent]) {
      const parentPos = spaceObjects[data.parent].pos;
      data.pos = [parentPos[0] + data.offset[0], parentPos[1] + data.offset[1], parentPos[2] + data.offset[2]];
    }
    
    mesh.position.set(...data.pos);
    mesh.scale.setScalar(data.scale);
    
    if (data.type === 'star') {
      mat.map = textures['sun'];
      mat.emissiveMap = textures['sun'];
      mat.emissive.setHex(data.emissive);
      mat.emissiveIntensity = data.scale > 50 ? 3.5 : 2.5;
      
      const pLight = new THREE.PointLight(data.emissive, 100 * (data.scale / 10), 5000);
      mesh.add(pLight);
    } else if (data.type === 'black_hole') {
      mat.color.setHex(0x000000);
      mat.emissive.setHex(0x000000);
      const bhRing = new THREE.Mesh(ringGeo, blackHoleRingMat);
      bhRing.rotation.set(-1.15, 0.18, -0.25);
      bhRing.scale.setScalar(1.5);
      mesh.add(bhRing);
    } else if (data.type === 'lava') {
      mat.map = textures[data.tex] || textures['earth'];
      mat.color.setHex(data.color);
      mat.emissiveMap = mat.map;
      mat.emissive.setHex(0x990000);
      mat.emissiveIntensity = 2.0;
    } else {
      mat.map = textures[data.tex] || textures['earth'];
      if (data.color) mat.color.setHex(data.color);
      
      if (data.type === 'cloudy') {
        const cloudTexName = data.cloudTex || 'earth_clouds';
        const cloudMat = new THREE.MeshStandardMaterial({ map: textures[cloudTexName] || textures['earth_clouds'], transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
        const clouds = new THREE.Mesh(baseGeo, cloudMat);
        clouds.scale.setScalar(1.015);
        mesh.add(clouds);
        mesh.userData.clouds = clouds;
      }
      if (data.type === 'ringed') {
        const satRingMat = new THREE.MeshStandardMaterial({ map: textures['saturn_ring'], transparent: true, side: THREE.DoubleSide });
        const satRing = new THREE.Mesh(ringGeo, satRingMat);
        satRing.rotation.set(-1.15, 0.18, -0.25);
        mesh.add(satRing);
      }
    }
    
    uniGroup.add(mesh);
    meshes[key] = mesh;
  }

  for (const [key, data] of Object.entries(spaceObjects)) {
    if (key === 'milky_way') continue;
    spawnObject(key, data);
  }

  function pointCloud(count, makePoint, opacity, size) {
    const positions=new Float32Array(count*3),colors=new Float32Array(count*3),sizes=new Float32Array(count);
    const color=new THREE.Color();
    for(let i=0;i<count;i++){
      const point=makePoint(i);
      positions.set(point.position,i*3);
      color.set(point.color);colors.set([color.r,color.g,color.b],i*3);sizes[i]=point.size;
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
    geometry.setAttribute('aColor',new THREE.BufferAttribute(colors,3));
    geometry.setAttribute('aSize',new THREE.BufferAttribute(sizes,1));
    const material=new THREE.ShaderMaterial({vertexShader:pointVertex,fragmentShader:pointFragment,uniforms:{uPixelRatio:{value:1},uOpacity:{value:opacity},uSize:{value:size}},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
    const cloud=new THREE.Points(geometry,material);scene.add(cloud);return cloud;
  }
  
  const stars=pointCloud(5500,()=>{
    const radius=3500+random()*5500,theta=random()*Math.PI*2,z=random()*2-1,s=Math.sqrt(1-z*z);
    return {position:[radius*s*Math.cos(theta),radius*z,radius*s*Math.sin(theta)],color:random()>.8?'#e6c49b':'#b9d4ea',size:3+random()*13};
  },0.8,1);
  const galaxy=pointCloud(18000,(i)=>{
    const radius=250+Math.pow(random(),.6)*13000;
    const arm=i%4,angle=arm*Math.PI/2+radius*.00055+(random()-.5)*.7;
    const spread=(random()-.5)*radius*.17;
    return {position:[Math.cos(angle)*radius+spread,(random()-.5)*Math.max(.15,1-radius/14000)*1000,Math.sin(angle)*radius+spread],color:radius<2000?'#ffe9c3':random()>.55?'#a9cfff':'#a084b7',size:10+random()*55};
  },1.0,1);
  galaxy.position.set(0, 0, -25000);
  galaxy.rotation.set(.4, 0, .25);

  function createBelt(count, minAu, maxAu, heightVariation) {
    const mesh = new THREE.InstancedMesh(asteroidGeo, asteroidMat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const au = minAu + random() * (maxAu - minAu);
      const radius = au * AU_SCALE;
      const theta = random() * Math.PI * 2;
      const y = (random() - 0.5) * heightVariation * AU_SCALE;
      
      const s = 0.05 + random() * 0.15; // Tiny sizes
      dummy.position.set(Math.cos(theta) * radius, y, Math.sin(theta) * radius);
      dummy.rotation.set(random()*Math.PI, random()*Math.PI, random()*Math.PI);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    return mesh;
  }
  
  // Main Belt (2.2 - 3.2 AU)
  const mainBelt = createBelt(2500, 2.2, 3.2, 0.2);
  scene.add(mainBelt);
  
  // Kuiper Belt (30 - 50 AU)
  const kuiperBelt = createBelt(3000, 30, 50, 2.0);
  scene.add(kuiperBelt);

  let motion=true,dead=false,dirty=true,rotation=0,scroll=0,time=0,last=0,raf;
  let targetPlanet = 'earth';
  let currentTargetPos = new THREE.Vector3(55, 0, 0);
  let currentTargetScale = 1;
  const pointer=new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  raycaster.params.Points.threshold = 2500;
  
  let targetInterpolation = 0; // For auto-zoom animation
  
  function setTargetPlanet(name) {
    if (!spaceObjects[name]) name = 'earth';
    targetPlanet = name;
    targetInterpolation = 1.0; // Start auto-zoom animation
    dirty = true;
    
    // Dispatch event to HUD with procedurally generated stats if it's a procedural object
    if (name.startsWith('proc_')) {
      window.dispatchEvent(new CustomEvent('orbital-procedural-select', { detail: { name, data: spaceObjects[name] } }));
    }
  }
  function setScroll(value, pixelY) { scroll = clamp(value); dirty = true; }
  
  function resize() {
    camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
    composer.setSize(innerWidth,innerHeight);
    dirty=true;
  }
  function setQuality(quality) {
    const ratio=Math.min(devicePixelRatio||1,quality==='high'?2:1.5);
    renderer.setPixelRatio(ratio);
    for(const cloud of [stars,galaxy]) cloud.material.uniforms.uPixelRatio.value=ratio;
    stars.geometry.setDrawRange(0,quality==='high'?5500:3500);
    galaxy.geometry.setDrawRange(0,quality==='high'?18000:11000);
    resize();
  }
  function move(event){if(motion){pointer.set((event.clientX/innerWidth-.5)*2,-(event.clientY/innerHeight-.5)*2);dirty=true;}}
  
  function onClick(event) {
    pointer.set((event.clientX/innerWidth-.5)*2, -(event.clientY/innerHeight-.5)*2);
    if (targetPlanet === 'milky_way') {
      raycaster.setFromCamera(pointer, camera);
      const allTargets = [stars, galaxy, ...uniGroup.children];
      const intersects = raycaster.intersectObjects(allTargets, true);
      if (intersects.length > 0) {
        const hit = intersects[0];
        
        if (hit.object === stars || hit.object === galaxy) {
          // Compute world position of the point
          const pos = hit.point;
          // Extract color
          const color = new THREE.Color().fromBufferAttribute(hit.object.geometry.attributes.aColor, hit.index);
          
          const starId = 'proc_star_' + hit.index;
          if (!spaceObjects[starId]) {
            // Register procedurally generated star
            spaceObjects[starId] = { pos: [pos.x, pos.y, pos.z], scale: hit.object === galaxy ? 200 : 25, type: 'star', color: 0xffffff, emissive: color.getHex() };
            spawnObject(starId, spaceObjects[starId]);
          }
          setTargetPlanet(starId);
        } else {
          // Clicked a mesh! Find its key.
          let clickedKey = null;
          for (const [k, m] of Object.entries(meshes)) {
            if (m === hit.object || m === hit.object.parent) {
              clickedKey = k;
              break;
            }
          }
          if (clickedKey) setTargetPlanet(clickedKey);
        }
      }
    }
  }
  
  function loseContext(event){event.preventDefault();dead=true;cancelAnimationFrame(raf);onFailure();}
  canvas.addEventListener('webglcontextlost',loseContext);
  addEventListener('resize',resize);
  addEventListener('pointermove',move,{passive:true});
  addEventListener('pointerdown',onClick);
  setQuality('standard');
  
  let shaderError=false;
  renderer.debug.onShaderError=()=>{shaderError=true;};
  renderer.compile(scene,camera);
  if(shaderError){renderer.dispose();throw new Error('Unable to compile cosmic shaders');}
  
  function frame(now) {
    if(dead)return;
    raf=requestAnimationFrame(frame);
    const delta=Math.min((now-last)/1000||0,.05);last=now;
    if(document.hidden)return;
    
    if(!motion&&!dirty)return;
    if(motion)time+=delta;
    
    if (targetInterpolation > 0) {
      targetInterpolation -= delta * 0.8;
      if (targetInterpolation <= 0) targetInterpolation = 0;
      scroll += (1.0 - scroll) * 0.1;
      dirty = true;
      if (scroll > 0.999) {
        scroll = 1.0;
        targetInterpolation = 0;
      }
      // Inform the UI to update the page scrollbar if needed
      window.dispatchEvent(new CustomEvent('orbital-auto-zoom', { detail: scroll }));
    }
    
    for (const [key, mesh] of Object.entries(meshes)) {
      mesh.rotation.y = time * 0.05 + (key===targetPlanet?rotation:0);
      if (mesh.userData.clouds) mesh.userData.clouds.rotation.y = time * 0.06;
    }
    
    ringUniforms.uTime.value = time;
    galaxy.rotation.y = time*.001;
    stars.rotation.y = time*.0005;

    const targetData = spaceObjects[targetPlanet];
    const targetVec = new THREE.Vector3(...targetData.pos);
    const targetScale = targetData.scale;
    
    currentTargetPos.lerp(targetVec, 0.05);
    currentTargetScale += (targetScale - currentTargetScale) * 0.05;
    
    const zoom = Math.pow(scroll, 0.25); // Fast approach, slow arrival
    
    const startCamPos = new THREE.Vector3(0, 20000, 35000);
    let distance = currentTargetScale * (targetPlanet === 'milky_way' ? 40000 : 3.5);
    
    // Pointer Spherical Free-Look (Only enabled when closely zoomed in)
    const yaw = motion ? pointer.x * Math.PI * scroll : 0;
    const pitch = motion ? -pointer.y * (Math.PI / 3) * scroll : 0;
    
    const camOffset = new THREE.Vector3(0, 0, distance);
    camOffset.applyAxisAngle(new THREE.Vector3(1, 0, 0), pitch);
    camOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    
    const endCamPos = currentTargetPos.clone().add(camOffset);
    
    camera.position.lerpVectors(startCamPos, endCamPos, zoom);
    
    const startLookAt = new THREE.Vector3(0, 0, -25000);
    const endLookAt = currentTargetPos.clone();
    
    // Orbital revolution logic
    mainBelt.rotation.y = time * -0.01;
    kuiperBelt.rotation.y = time * -0.005;
    
    const currentLook = new THREE.Vector3().lerpVectors(startLookAt, endLookAt, Math.pow(scroll, 0.05));
    camera.lookAt(currentLook);
    
    galaxy.material.uniforms.uOpacity.value = 1.0 - Math.pow(scroll, 4.0); // Fades out at surface
    
    try {composer.render();} catch {dead=true;cancelAnimationFrame(raf);onFailure();}
    dirty=false;
  }
  raf=requestAnimationFrame(frame);
  return {
    setTargetPlanet, setQuality,
    setMotion(value){motion=value;dirty=true;},
    setRotation(value){rotation=value;dirty=true;},
    setScroll,
    dispose(){dead=true;cancelAnimationFrame(raf);removeEventListener('resize',resize);removeEventListener('pointermove',move);canvas.removeEventListener('webglcontextlost',loseContext);scene.traverse((object)=>{object.geometry?.dispose();object.material?.dispose();});renderer.dispose();}
  };
}
