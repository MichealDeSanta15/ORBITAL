import * as THREE from '../vendor/three.module.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/jsm/postprocessing/OutputPass.js';
import { planets, seededRandom, clamp } from './data.mjs';

const ringVertex = `varying vec3 vLocal; void main(){vLocal=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const ringFragment = `uniform float uOpacity;uniform float uHole;uniform float uTime;varying vec3 vLocal;
void main(){float r=length(vLocal.xy);float t=(r-2.8)/2.8;float bands=sin(r*95.)*.15+sin(r*220.)*.1+.6;float edge=smoothstep(0.,.08,t)*(1.-smoothstep(.8,1.,t));float gap=.35+.65*smoothstep(0.,.015,abs(t-.49));vec3 col=mix(vec3(.65,.56,.4),vec3(.91,.83,.66),bands);if(uHole>.5){float angle=atan(vLocal.y,vLocal.x);bands=.7+.3*sin(angle*9.+r*18.-uTime*.7);col=mix(vec3(1.,.23,.045),vec3(1.,.88,.59),exp(-t*4.));gap=1.;}gl_FragColor=vec4(col,edge*bands*gap*uOpacity);}`;
const pointVertex = `attribute vec3 aColor;attribute float aSize;varying vec3 vColor;uniform float uPixelRatio;uniform float uSize;void main(){vColor=aColor;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=clamp(aSize*uSize*uPixelRatio*(130./max(1.,-mv.z)),1.,100.);gl_Position=projectionMatrix*mv;}`;
const pointFragment = `varying vec3 vColor;uniform float uOpacity;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;float glow=pow(1.-d,3.);gl_FragColor=vec4(vColor,glow*uOpacity);}`;

export async function createUniverse(canvas, onFailure) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x06080d, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(43, innerWidth / innerHeight, .1, 200);
  camera.position.z = 12;

  const renderScene = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 1.2, 0.4, 0.85);
  bloomPass.threshold = 0.2;
  bloomPass.strength = 0.8;
  bloomPass.radius = 0.5;
  const composer = new EffectComposer(renderer);
  composer.addPass(renderScene);
  composer.addPass(bloomPass);
  
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const dirLight = new THREE.DirectionalLight(0xffffff, 2.5);
  dirLight.position.set(-4, 3, 5);
  scene.add(dirLight);
  const ambLight = new THREE.AmbientLight(0x404040, 0.5);
  scene.add(ambLight);
  const random = seededRandom(2077);
  const group = new THREE.Group();
  scene.add(group);
  
  const texLoader = new THREE.TextureLoader();
  const textures = {};
  for (const name of ['earth', 'earth_clouds', 'mars', 'saturn', 'neptune', 'saturn_ring', 'asteroid', 'sun', 'mercury', 'venus_surface', 'venus_atmosphere', 'moon', 'jupiter', 'uranus']) {
    textures[name] = texLoader.load(`./src/textures/${name}.${name === 'saturn_ring' ? 'png' : 'jpg'}`);
    textures[name].colorSpace = THREE.SRGBColorSpace;
    textures[name].anisotropy = renderer.capabilities.getMaxAnisotropy();
  }

  const globeMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.1 });
  const globe = new THREE.Mesh(new THREE.SphereGeometry(2.45, 128, 64), globeMat);
  group.add(globe);
  
  const cloudMat = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(2.48, 128, 64), cloudMat);
  globe.add(clouds);

  const saturnRingMat = new THREE.MeshStandardMaterial({ map: textures['saturn_ring'], transparent: true, side: THREE.DoubleSide });
  const saturnRing = new THREE.Mesh(new THREE.RingGeometry(2.8, 5.6, 128), saturnRingMat);
  saturnRing.rotation.set(-1.15,.18,-.25);
  group.add(saturnRing);

  const ringUniforms = {uOpacity:{value:0},uHole:{value:0},uTime:{value:0}};
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.8,5.6,256),new THREE.ShaderMaterial({vertexShader:ringVertex,fragmentShader:ringFragment,uniforms:ringUniforms,transparent:true,side:THREE.DoubleSide,depthWrite:false}));
  ring.rotation.set(-1.15,.18,-.25);
  group.add(ring);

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
    const radius=35+random()*55,theta=random()*Math.PI*2,z=random()*2-1,s=Math.sqrt(1-z*z);
    return {position:[radius*s*Math.cos(theta),radius*z,radius*s*Math.sin(theta)],color:random()>.8?'#e6c49b':'#b9d4ea',size:.3+random()*1.3};
  },.8,1);
  const galaxy=pointCloud(18000,(i)=>{
    const radius=.25+Math.pow(random(),.6)*13;
    const arm=i%4,angle=arm*Math.PI/2+radius*.55+(random()-.5)*.7;
    const spread=(random()-.5)*radius*.17;
    return {position:[Math.cos(angle)*radius+spread,(random()-.5)*Math.max(.15,1-radius/14),Math.sin(angle)*radius+spread],color:radius<2?'#ffe9c3':random()>.55?'#a9cfff':'#a084b7',size:.1+random()*.55};
  },0,1);
  galaxy.position.set(0,0,-8);galaxy.rotation.set(.4,0,.25);
  const nebula=pointCloud(2800,()=>{
    const t=random()*Math.PI*2,r=2+random()*9;
    return {position:[Math.cos(t)*r,Math.sin(t)*r*.5+(random()-.5)*3,-8+(random()-.5)*8],color:random()>.48?'#7f477e':'#387e92',size:5+random()*14};
  },0,1);
  
  const asteroidCount = 400;
  const asteroidGeo = new THREE.IcosahedronGeometry(0.06, 4);
  const posAtt = asteroidGeo.attributes.position;
  const v = new THREE.Vector3();
  for(let i=0; i<posAtt.count; i++) {
    v.fromBufferAttribute(posAtt, i);
    const n = Math.sin(v.x*90)*0.1 + Math.sin(v.y*85)*0.1 + Math.sin(v.z*95)*0.1;
    v.multiplyScalar(1 + n);
    posAtt.setXYZ(i, v.x, v.y, v.z);
  }
  asteroidGeo.computeVertexNormals();
  const asteroidMat = new THREE.MeshStandardMaterial({ map: textures['asteroid'], bumpMap: textures['asteroid'], bumpScale: 0.08, roughness: 0.9, metalness: 0.1, transparent: false });
  const debris = new THREE.InstancedMesh(asteroidGeo, asteroidMat, asteroidCount);
  const dummy = new THREE.Object3D();
  const asteroidData = [];
  for (let i = 0; i < asteroidCount; i++) {
    const r = 2.8 + random() * 4.5;
    const t = random() * Math.PI * 2;
    const y = (random() - 0.5) * 1.5;
    const s = 0.5 + random() * 1.5;
    const sx = 0.7 + random() * 0.6;
    const sy = 0.7 + random() * 0.6;
    const sz = 0.7 + random() * 0.6;
    const basex = random() * Math.PI * 2;
    const basey = random() * Math.PI * 2;
    const basez = random() * Math.PI * 2;
    asteroidData.push({ r, t, y, s, sx, sy, sz, basex, basey, basez, rx: random() * 0.5, ry: random() * 0.5 });
    dummy.position.set(Math.cos(t) * r, y, Math.sin(t) * r);
    dummy.rotation.set(basex, basey, basez);
    dummy.scale.set(s * sx, s * sy, s * sz);
    dummy.updateMatrix();
    debris.setMatrixAt(i, dummy.matrix);
  }
  group.add(debris);

  let motion=true,dead=false,dirty=true,rotation=0,scroll=0,time=0,last=0,raf;
  let targetPixelY=0,currentPixelY=0,scrollVelocity=0,currentFov=43;
  let target={x:2.65,y:0,scale:1.15,ring:0,hole:0,galaxy:0,nebula:.02,debris:0};
  const pointer=new THREE.Vector2();
  const current={...target};
  const states={
    origin:{x:2.65,y:0,scale:1.15,ring:0,hole:0,galaxy:0,nebula:.02,debris:0},
    departure:{x:3.1,y:0,scale:.88,ring:0,hole:0,galaxy:0,nebula:.01,debris:.05},
    worlds:{x:3.05,y:.1,scale:.92,ring:0,hole:0,galaxy:0,nebula:.02,debris:.2},
    nebula:{x:0,y:0,scale:0,ring:0,hole:0,galaxy:.1,nebula:.16,debris:0},
    darkness:{x:3.1,y:0,scale:.82,ring:1,hole:1,galaxy:0,nebula:.015,debris:.4},
    galaxies:{x:0,y:0,scale:0,ring:0,hole:0,galaxy:.9,nebula:.015,debris:0},
    missions:{x:3.8,y:1.7,scale:.5,ring:0,hole:0,galaxy:.1,nebula:.01,debris:.15},
    beyond:{x:0,y:0,scale:.85,ring:0,hole:0,galaxy:.2,nebula:.02,debris:0}
  };
  function setChapter(name,selected='earth') {
    target={...(states[name]||states.origin)};
    if(name==='worlds'&&selected==='saturn'){target.ring=.85;target.scale=.68;}
    ringUniforms.uHole.value=target.hole;
    
    globeMat.color.setHex(0xffffff);
    globeMat.emissive.setHex(0x000000);
    globeMat.emissiveIntensity = 1.0;
    dirLight.intensity = 2.5;
    saturnRingMat.color.setHex(0xffffff);
    clouds.visible = false;
    saturnRing.visible = false;
    
    if (name === 'worlds' || selected === 'milky_way') {
      if (selected === 'milky_way') {
        // Macro view of the galaxy
        target = { ...states.galaxies, galaxy: 1.0, nebula: 0.05 };
        globeMat.map = null;
        clouds.visible = false;
        saturnRing.visible = false;
      } else if (selected === 'sagittarius_a') {
        globeMat.map = null;
        globeMat.color.setHex(0x000000); // Event horizon
        globeMat.emissive.setHex(0x000000);
        target.ring = 1.0;
        target.hole = 1.0; // Triggers the blazing orange shader
        dirLight.intensity = 0;
      } else if (selected === 'sun' || selected === 'sirius' || selected === 'alpha_centauri' || selected === 'betelgeuse' || selected === 'uy_scuti' || selected === 'rigel') {
        globeMat.map = textures['sun'];
        globeMat.emissiveMap = textures['sun'];
        let color = 0xffffff; // sun
        if (selected === 'sirius' || selected === 'rigel') color = 0x99ccff;
        if (selected === 'alpha_centauri') color = 0xffcc44;
        if (selected === 'betelgeuse') color = 0xff3300;
        if (selected === 'uy_scuti') color = 0xcc1100;
        
        globeMat.emissive.setHex(color);
        globeMat.emissiveIntensity = (selected === 'uy_scuti' || selected === 'betelgeuse' || selected === 'rigel') ? 3.5 : 2.5; 
        dirLight.intensity = 0.2;
      } else if (selected === 'cancri_55_e') {
        globeMat.map = textures['venus_surface'];
        globeMat.color.setHex(0xff3300);
        globeMat.emissiveMap = textures['venus_surface'];
        globeMat.emissive.setHex(0x990000);
        globeMat.emissiveIntensity = 2.0; // glowing lava
      } else if (selected === 'trappist_1e') {
        globeMat.map = textures['earth'];
        globeMat.color.setHex(0x4682b4); // deep ocean
      } else if (selected === 'proxima_b') {
        globeMat.map = textures['earth'];
        globeMat.color.setHex(0x556b2f); // dark rocky/plant
      } else if (selected === 'kepler_186f') {
        globeMat.map = textures['mars'];
        globeMat.color.setHex(0xc2b280); // arid earth-like
      } else if (selected === 'venus') {
        globeMat.map = textures['venus_surface'];
        clouds.material.map = textures['venus_atmosphere'];
        clouds.material.blending = THREE.NormalBlending;
        clouds.material.opacity = 0.6; // Blend atmosphere with surface
        clouds.visible = true;
      } else if (selected === 'earth') {
        globeMat.map = textures['earth'];
        clouds.material.map = textures['earth_clouds'];
        clouds.material.blending = THREE.AdditiveBlending;
        clouds.material.opacity = 0.8;
        clouds.visible = true;
      } else if (selected === 'saturn') {
        globeMat.map = textures['saturn'];
        globeMat.color.setHex(0xaaaaaa);
        saturnRingMat.color.setHex(0x888888);
        saturnRing.visible = true;
      } else if (selected === 'pluto') {
        globeMat.map = textures['mercury'];
        globeMat.color.setHex(0xc8a183);
      } else if (selected === 'io') {
        globeMat.map = textures['moon'];
        globeMat.color.setHex(0xffd700);
      } else if (selected === 'europa') {
        globeMat.map = textures['moon'];
        globeMat.color.setHex(0xe6f2ff);
      } else if (selected === 'ganymede') {
        globeMat.map = textures['mercury'];
        globeMat.color.setHex(0xa39d99);
      } else if (selected === 'callisto') {
        globeMat.map = textures['mercury'];
        globeMat.color.setHex(0x797571);
      } else if (selected === 'titan') {
        globeMat.map = textures['venus_atmosphere'];
        globeMat.color.setHex(0xffb84d);
      } else if (selected === 'enceladus') {
        globeMat.map = textures['moon'];
        globeMat.color.setHex(0xffffff);
      } else if (selected === 'ceres') {
        globeMat.map = textures['moon'];
        globeMat.color.setHex(0x888888);
      } else if (selected === 'vesta') {
        globeMat.map = textures['asteroid'];
        globeMat.color.setHex(0xbbbbbb);
      } else if (selected === 'eris') {
        globeMat.map = textures['moon'];
        globeMat.color.setHex(0xdddddd);
      } else if (selected === 'makemake') {
        globeMat.map = textures['mars'];
        globeMat.color.setHex(0xd19a71);
      } else if (selected === 'haumea') {
        globeMat.map = textures['moon'];
        globeMat.color.setHex(0xeeeeee);
      } else {
        // Generic planet handler
        globeMat.map = textures[selected] || textures['earth'];
      }
      
      // If we are showing the macro galaxy view, rotate it slightly differently
      if (selected === 'milky_way') {
        target.x = 0; target.y = 0; target.scale = 0;
      }
    } else if (name === 'darkness') {
      globeMat.map = null;
      globeMat.color.setHex(0x000000);
    } else {
      globeMat.map = textures['earth'];
      clouds.material.map = textures['earth_clouds'];
      clouds.material.blending = THREE.AdditiveBlending;
      clouds.material.opacity = 0.8;
      clouds.visible = true;
    }
    
    globeMat.needsUpdate = true;
    
    dirty=true;
  }
  function resize() {
    camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
    composer.setSize(innerWidth,innerHeight);
    dirty=true;
  }
  function setQuality(quality) {
    const ratio=Math.min(devicePixelRatio||1,quality==='high'?2:1.5);
    renderer.setPixelRatio(ratio);
    for(const cloud of [stars,galaxy,nebula])cloud.material.uniforms.uPixelRatio.value=ratio;
    stars.geometry.setDrawRange(0,quality==='high'?5500:3500);
    galaxy.geometry.setDrawRange(0,quality==='high'?18000:11000);
    nebula.geometry.setDrawRange(0,quality==='high'?2800:1700);
    resize();
  }
  function move(event){if(motion){pointer.set((event.clientX/innerWidth-.5)*2,(event.clientY/innerHeight-.5)*2);dirty=true;}}
  function loseContext(event){event.preventDefault();dead=true;cancelAnimationFrame(raf);onFailure();}
  canvas.addEventListener('webglcontextlost',loseContext);
  addEventListener('resize',resize);
  addEventListener('pointermove',move,{passive:true});
  setChapter('origin');setQuality('standard');
  let shaderError=false;
  renderer.debug.onShaderError=()=>{shaderError=true;};
  renderer.compile(scene,camera);
  if(shaderError){renderer.dispose();throw new Error('Unable to compile cosmic shaders');}
  function frame(now) {
    if(dead)return;
    raf=requestAnimationFrame(frame);
    const delta=Math.min((now-last)/1000||0,.05);last=now;
    if(document.hidden)return;
    
    if (motion) {
      const prevPixelY = currentPixelY;
      currentPixelY += (targetPixelY - currentPixelY) * (1 - Math.exp(-delta * 8));
      scrollVelocity = (currentPixelY - prevPixelY) / delta;
      if (Math.abs(targetPixelY - currentPixelY) > 0.5 || Math.abs(scrollVelocity) > 0.5) {
        dirty = true;
      }
    }

    if(!motion&&!dirty)return;
    if(motion)time+=delta;
    const ease=motion?1-Math.exp(-delta*3):1;
    for(const key of Object.keys(current))current[key]+=(target[key]-current[key])*ease;
    group.position.set(current.x,current.y+Math.sin(time*.15)*.045,0);
    group.scale.setScalar(Math.max(.0001,current.scale));
    group.visible=current.scale>.005;
    globe.rotation.set(.12,rotation+time*.035,0);
    if (clouds.visible) clouds.rotation.set(.12, rotation+time*.045, 0); 
    
    ringUniforms.uOpacity.value=current.ring;
    ringUniforms.uTime.value=time;
    ring.visible=current.ring>.001;
    saturnRing.material.opacity = current.ring;
    
    galaxy.material.uniforms.uOpacity.value=current.galaxy;
    galaxy.rotation.y=time*.018+scroll*.4;
    nebula.material.uniforms.uOpacity.value=current.nebula;
    nebula.rotation.z=time*.009;
    stars.rotation.y=time*.003+scroll*.05;
    
    const astOpacity = current.debris;
    debris.visible = astOpacity > 0.005;
    const scaleMult = Math.min(1, astOpacity * 4);
    if (debris.visible) {
      for (let i = 0; i < asteroidCount; i++) {
        const ad = asteroidData[i];
        dummy.position.set(Math.cos(ad.t + time * 0.05) * ad.r, ad.y, Math.sin(ad.t + time * 0.05) * ad.r);
        dummy.rotation.set(ad.basex + time * ad.rx, ad.basey + time * ad.ry, ad.basez);
        dummy.scale.set(ad.s * ad.sx * scaleMult, ad.s * ad.sy * scaleMult, ad.s * ad.sz * scaleMult);
        dummy.updateMatrix();
        debris.setMatrixAt(i, dummy.matrix);
      }
      debris.instanceMatrix.needsUpdate = true;
    }
    
    const stretch = 1 + Math.min(20, Math.abs(scrollVelocity) * 0.002);
    stars.scale.z += (stretch - stars.scale.z) * ease;
    
    camera.position.x+=( (motion?pointer.x*.2:0)-camera.position.x)*ease;
    camera.position.y+=( (motion?-pointer.y*.15:0)-camera.position.y)*ease;
    camera.lookAt(0,0,0);
    try {composer.render();} catch {dead=true;cancelAnimationFrame(raf);onFailure();}
    dirty=false;
  }
  raf=requestAnimationFrame(frame);
  return {
    setChapter,setQuality,
    setMotion(value){motion=value;dirty=true;},
    setRotation(value){rotation=value;dirty=true;},
    setScroll(value, pixelY){scroll=clamp(value);targetPixelY=pixelY||0;dirty=true;},
    dispose(){dead=true;cancelAnimationFrame(raf);removeEventListener('resize',resize);removeEventListener('pointermove',move);canvas.removeEventListener('webglcontextlost',loseContext);scene.traverse((object)=>{object.geometry?.dispose();object.material?.dispose();});renderer.dispose();}
  };
}
