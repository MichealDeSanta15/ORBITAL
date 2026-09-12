import * as THREE from '../vendor/three.module.js';
import { planets, seededRandom, clamp } from './data.mjs';

const noiseGLSL = `
float hash(vec3 p) { p = fract(p * .3183099 + vec3(.1,.2,.3)); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float fbm(vec3 p) { float v=0., a=.5; for(int i=0;i<5;i++){v+=a*noise(p); p=p*2.03+vec3(3.1,1.7,2.4); a*=.5;} return v; }
`;
const worldVertex = `varying vec3 vLocal; varying vec3 vNormal; varying vec3 vWorld;
void main(){vLocal=position; vNormal=normalize(mat3(modelMatrix)*normal); vWorld=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`;
const worldFragment = `
uniform vec3 uDeep; uniform vec3 uLand; uniform vec3 uLight; uniform float uKind; uniform float uTime;
varying vec3 vLocal; varying vec3 vNormal; varying vec3 vWorld;
${noiseGLSL}
void main(){
 vec3 p=normalize(vLocal); float n=fbm(p*4.2); vec3 color;
 if(uKind<.5){
   float land=smoothstep(.47,.52,n); color=mix(uDeep,mix(uLand,uLight,smoothstep(.53,.72,n)),land);
   float ice=smoothstep(.85,.96,abs(p.y)+noise(p*22.)*.08); color=mix(color,vec3(.8,.88,.88),ice);
   float cloud=smoothstep(.58,.74,fbm(p*8.+vec3(uTime*.007,0.,0.))); color=mix(color,vec3(.87,.9,.89),cloud*.85);
 } else if(uKind<1.5){ color=mix(uDeep,uLand,n); color=mix(color,uLight,smoothstep(.54,.74,fbm(p*18.))*.5); }
 else if(uKind<3.5){ float bands=sin(p.y*65.+fbm(p*7.)*9.)*.5+.5; color=mix(uDeep,uLand,n*.6+bands*.4); color=mix(color,uLight,pow(bands,5.)*.3); }
 else { color=vec3(.001,.001,.002); }
 vec3 normal=normalize(vNormal); vec3 viewDir=normalize(cameraPosition-vWorld); vec3 lightDir=normalize(vec3(-4.,3.,5.));
 float diffuse=max(dot(normal,lightDir),0.); float rim=pow(1.-max(dot(normal,viewDir),0.),3.);
 color=color*(.035+diffuse*1.35);
 if(uKind<.5){float water=1.-smoothstep(.47,.52,n);color+=vec3(.6,.8,1.)*pow(max(dot(reflect(-lightDir,normal),viewDir),0.),50.)*water*.5;}
 if(uKind<3.5) color+=mix(uDeep,vec3(.3,.58,.8),.45)*rim*.45*max(dot(normal,lightDir)+.25,0.);
 gl_FragColor=vec4(color,1.);
}`;
const ringVertex = `varying vec3 vLocal; void main(){vLocal=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const ringFragment = `uniform float uOpacity;uniform float uHole;uniform float uTime;varying vec3 vLocal;
void main(){float r=length(vLocal.xy);float t=(r-2.8)/2.8;float bands=sin(r*95.)*.15+sin(r*220.)*.1+.6;float edge=smoothstep(0.,.08,t)*(1.-smoothstep(.8,1.,t));float gap=.35+.65*smoothstep(0.,.015,abs(t-.49));vec3 col=mix(vec3(.65,.56,.4),vec3(.91,.83,.66),bands);if(uHole>.5){float angle=atan(vLocal.y,vLocal.x);bands=.7+.3*sin(angle*9.+r*18.-uTime*.7);col=mix(vec3(1.,.23,.045),vec3(1.,.88,.59),exp(-t*4.));gap=1.;}gl_FragColor=vec4(col,edge*bands*gap*uOpacity);}`;
const pointVertex = `attribute vec3 aColor;attribute float aSize;varying vec3 vColor;uniform float uPixelRatio;uniform float uSize;void main(){vColor=aColor;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=clamp(aSize*uSize*uPixelRatio*(130./max(1.,-mv.z)),1.,100.);gl_Position=projectionMatrix*mv;}`;
const pointFragment = `varying vec3 vColor;uniform float uOpacity;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;float glow=pow(1.-d,3.);gl_FragColor=vec4(vColor,glow*uOpacity);}`;

export async function createUniverse(canvas, onFailure) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x06080d, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(43, innerWidth / innerHeight, .1, 200);
  camera.position.z = 12;
  const random = seededRandom(2077);
  const group = new THREE.Group();
  scene.add(group);
  const uniforms = {uDeep:{value:new THREE.Color()},uLand:{value:new THREE.Color()},uLight:{value:new THREE.Color()},uKind:{value:0},uTime:{value:0}};
  const globe = new THREE.Mesh(new THREE.SphereGeometry(2.45, 96, 64), new THREE.ShaderMaterial({ vertexShader: worldVertex, fragmentShader: worldFragment, uniforms }));
  group.add(globe);
  const ringUniforms = {uOpacity:{value:0},uHole:{value:0},uTime:{value:0}};
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.8,5.6,180),new THREE.ShaderMaterial({vertexShader:ringVertex,fragmentShader:ringFragment,uniforms:ringUniforms,transparent:true,side:THREE.DoubleSide,depthWrite:false}));
  ring.rotation.set(-1.15,.18,-.25);
  group.add(ring);
  const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(2.53,64,48),new THREE.ShaderMaterial({vertexShader:worldVertex,fragmentShader:`varying vec3 vNormal;varying vec3 vWorld;void main(){vec3 eye=normalize(cameraPosition-vWorld);float rim=pow(1.-abs(dot(normalize(vNormal),eye)),3.);float sun=max(dot(normalize(vNormal),normalize(vec3(-4.,3.,5.))),0.);gl_FragColor=vec4(.22,.53,.8,rim*sun*.35);}`,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
  group.add(atmosphere);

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
  let motion=true,dead=false,dirty=true,rotation=0,scroll=0,time=0,last=0,raf;
  let target={x:2.65,y:0,scale:1.15,ring:0,hole:0,galaxy:0,nebula:.02};
  const pointer=new THREE.Vector2();
  const current={...target};
  const states={
    origin:{x:2.65,y:0,scale:1.15,ring:0,hole:0,galaxy:0,nebula:.02},
    departure:{x:3.1,y:0,scale:.88,ring:0,hole:0,galaxy:0,nebula:.01},
    worlds:{x:3.05,y:.1,scale:.92,ring:0,hole:0,galaxy:0,nebula:.02},
    nebula:{x:0,y:0,scale:0,ring:0,hole:0,galaxy:.1,nebula:.16},
    darkness:{x:3.1,y:0,scale:.82,ring:1,hole:1,galaxy:0,nebula:.015},
    galaxies:{x:0,y:0,scale:0,ring:0,hole:0,galaxy:.9,nebula:.015},
    missions:{x:3.8,y:1.7,scale:.5,ring:0,hole:0,galaxy:.1,nebula:.01},
    beyond:{x:0,y:0,scale:.85,ring:0,hole:0,galaxy:.2,nebula:.02}
  };
  function setChapter(name,selected='earth') {
    target={...(states[name]||states.origin)};
    const planet=planets[name==='worlds'?selected:'earth']||planets.earth;
    if(name==='worlds'&&selected==='saturn'){target.ring=.85;target.scale=.68;}
    uniforms.uKind.value=target.hole?5:planet.kind;
    uniforms.uDeep.value.set(planet.colors[0]);uniforms.uLand.value.set(planet.colors[1]);uniforms.uLight.value.set(planet.colors[2]);
    atmosphere.visible=!target.hole&&planet.kind!==1;
    ringUniforms.uHole.value=target.hole;
    dirty=true;
  }
  function resize() {
    camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);dirty=true;
  }
  function setQuality(quality) {
    const ratio=Math.min(devicePixelRatio||1,quality==='high'?2:1.25);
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
    if(document.hidden||(!motion&&!dirty))return;
    if(motion)time+=delta;
    const ease=motion?1-Math.exp(-delta*3):1;
    for(const key of Object.keys(current))current[key]+=(target[key]-current[key])*ease;
    group.position.set(current.x,current.y+Math.sin(time*.15)*.045,0);
    group.scale.setScalar(Math.max(.0001,current.scale));
    group.visible=current.scale>.005;
    globe.rotation.set(.12,rotation+time*.035,0);
    ringUniforms.uOpacity.value=current.ring;
    ringUniforms.uTime.value=time;
    ring.visible=current.ring>.001;
    uniforms.uTime.value=time;
    galaxy.material.uniforms.uOpacity.value=current.galaxy;
    galaxy.rotation.y=time*.018+scroll*.4;
    nebula.material.uniforms.uOpacity.value=current.nebula;
    nebula.rotation.z=time*.009;
    stars.rotation.y=time*.003+scroll*.05;
    camera.position.x+=( (motion?pointer.x*.2:0)-camera.position.x)*ease;
    camera.position.y+=( (motion?-pointer.y*.15:0)-camera.position.y)*ease;
    camera.lookAt(0,0,0);
    try {renderer.render(scene,camera);} catch {dead=true;cancelAnimationFrame(raf);onFailure();}
    dirty=false;
  }
  raf=requestAnimationFrame(frame);
  return {
    setChapter,setQuality,
    setMotion(value){motion=value;dirty=true;},
    setRotation(value){rotation=value;dirty=true;},
    setScroll(value){scroll=clamp(value);dirty=true;},
    dispose(){dead=true;cancelAnimationFrame(raf);removeEventListener('resize',resize);removeEventListener('pointermove',move);canvas.removeEventListener('webglcontextlost',loseContext);scene.traverse((object)=>{object.geometry?.dispose();object.material?.dispose();});renderer.dispose();}
  };
}
