"use strict";
/* Texture Lab v2.0 — walkable material test world for Sky Bounty textures.
   Six materials, each on floor / wall / curved / slanted surfaces.
   Procedural 1024px albedo + height -> normal + roughness, anisotropy,
   mipmaps: crisp up close, no blur. Sliders tune depth / roughness /
   reflect / light-in / tile per material; values persist in localStorage. */

// ---------- material parameter defaults (also read by tests) ----------
const MAT_DEFS = {
  grass:{label:"Grass", depth:0.85, rough:0.80, reflect:0.22, lightIn:0.55, tile:1.0, wet:0.25, glint:0.05,
    note:"Delighted albedo + thatch/dirt, waxy blade roughness, backlit translucency (CryEngine vegetation)."},
  mud:{label:"Mud", depth:1.15, rough:0.62, reflect:0.55, lightIn:0.08, tile:1.0, wet:0.85, glint:0.0,
    note:"Three wet states: damp darkening (albedo squared), film, flat puddles roughness 0.06 (RDR2-style wetness)."},
  water:{label:"Water", depth:0.70, rough:0.10, reflect:1.00, lightIn:0.70, tile:1.0, wet:1.0, glint:0.35,
    note:"Dual-scrolling normals + Fresnel: mirror at grazing, see-through looking down. Foam on crests."},
  sand:{label:"Sand", depth:0.80, rough:0.95, reflect:0.22, lightIn:0.25, tile:1.0, wet:0.15, glint:0.85,
    note:"Macro ripples + micro grain glints: sparse near-zero-roughness specks catch low sun (Horizon sand)."},
  rock:{label:"Rock", depth:1.50, rough:0.82, reflect:0.30, lightIn:0.05, tile:1.0, wet:0.20, glint:0.15,
    note:"Macro strata / meso facets / micro grain, cavity AO + moss in hollows, slope-proof detail."},
  snow:{label:"Snow", depth:0.55, rough:0.58, reflect:0.50, lightIn:0.65, tile:1.0, wet:0.10, glint:1.0,
    note:"Blue subsurface shadow, hashed crystal glints twinkling with view+sun, soft drift normals (RDR2 snow)."},
};
const PARAMS = [
  ["depth","3D depth",0,2.5,0.01],
  ["rough","Roughness",0.02,1,0.01],
  ["reflect","Reflect (light bounce)",0,1.5,0.01],
  ["lightIn","Light-in (through/glow)",0,1,0.01],
  ["tile","Tile size",0.35,2.5,0.01],
  ["wet","Wetness",0,1,0.01],
  ["glint","Glint / sparkle",0,1.5,0.01],
];
const STORE_KEY = "textureLabV2";
function loadState(){
  let s = {mats:{}, sun:125, sunH:48, sel:"grass"};
  try{ const raw = localStorage.getItem(STORE_KEY);
    if(raw){ const p = JSON.parse(raw); if(p && typeof p==="object") s = Object.assign(s,p); }
  }catch(e){}
  for(const k in MAT_DEFS){
    s.mats[k] = Object.assign({}, MAT_DEFS[k], s.mats[k]||{});
    for(const [key,,lo,hi] of PARAMS){
      const v = Number(s.mats[k][key]);
      s.mats[k][key] = isFinite(v) ? Math.min(hi,Math.max(lo,v)) : MAT_DEFS[k][key];
    }
  }
  if(!MAT_DEFS[s.sel]) s.sel = "grass";
  return s;
}
const state = (typeof localStorage!=="undefined") ? loadState()
  : {mats:JSON.parse(JSON.stringify(MAT_DEFS)), sun:125, sunH:48, sel:"grass"};
function saveState(){ try{ localStorage.setItem(STORE_KEY, JSON.stringify(state)); }catch(e){} }

// ---------- seeded RNG + tileable value noise ----------
function rng(seed){ let a = seed>>>0; return function(){
  a |= 0; a = a + 0x6D2B79F5 | 0;
  let t = Math.imul(a ^ a>>>15, 1|a);
  t = t + Math.imul(t ^ t>>>7, 61|t) ^ t;
  return ((t ^ t>>>14)>>>0)/4294967296; }; }
function makeNoise(seed, cells){
  const r = rng(seed), g = new Float32Array(cells*cells);
  for(let i=0;i<g.length;i++) g[i]=r();
  return function(x,y){ // x,y in [0,1), wraps -> tileable
    const fx=x*cells, fy=y*cells;
    let ix=Math.floor(fx), iy=Math.floor(fy);
    const tx=fx-ix, ty=fy-iy, sx=tx*tx*(3-2*tx), sy=ty*ty*(3-2*ty);
    ix=((ix%cells)+cells)%cells; iy=((iy%cells)+cells)%cells;
    const jx=(ix+1)%cells, jy=(iy+1)%cells;
    const a=g[iy*cells+ix], b=g[iy*cells+jx], c=g[jy*cells+ix], d=g[jy*cells+jx];
    return a+(b-a)*sx+(c-a)*sy+(a-b-c+d)*sx*sy; };
}
function fbmFactory(seed){
  const layers=[4,8,16,32,64].map((c,i)=>makeNoise(seed+i*101,c));
  return function(x,y){
    let v=0, amp=0.5, tot=0;
    for(const n of layers){ v+=n(x,y)*amp; tot+=amp; amp*=0.55; }
    return v/tot; };
}
const clamp01=v=>v<0?0:v>1?1:v;
const lerp=(a,b,t)=>a+(b-a)*t;
function mixc(c1,c2,t){ return [lerp(c1[0],c2[0],t),lerp(c1[1],c2[1],t),lerp(c1[2],c2[2],t)]; }

// ---------- procedural texture painters ----------
// Each returns {albedo:canvas, height:Float32Array, rough:canvas} at S x S.
const S = 1024;
function canvasOf(){ const c=document.createElement("canvas"); c.width=c.height=S; return c; }
function paintBase(fn){
  const alb=canvasOf(), rgh=canvasOf();
  const aCtx=alb.getContext("2d"), rCtx=rgh.getContext("2d");
  const aImg=aCtx.createImageData(S,S), rImg=rCtx.createImageData(S,S);
  const height=new Float32Array(S*S);
  for(let y=0;y<S;y++) for(let x=0;x<S;x++){
    const i=y*S+x, out=fn(x/S,y/S,x,y);
    aImg.data[i*4]=out[0]; aImg.data[i*4+1]=out[1]; aImg.data[i*4+2]=out[2]; aImg.data[i*4+3]=255;
    const rv=Math.round(clamp01(out[4])*255);
    rImg.data[i*4]=rImg.data[i*4+1]=rImg.data[i*4+2]=rv; rImg.data[i*4+3]=255;
    height[i]=out[3];
  }
  aCtx.putImageData(aImg,0,0); rCtx.putImageData(rImg,0,0);
  return {alb,rgh,height,aCtx,rCtx};
}
function speckle(ctx,seed,n,cols,rMin,rMax,alpha){
  const r=rng(seed);
  for(let i=0;i<n;i++){
    const x=r()*S,y=r()*S,rad=rMin+r()*(rMax-rMin);
    ctx.globalAlpha=alpha*(0.4+r()*0.6);
    ctx.fillStyle=cols[(r()*cols.length)|0];
    for(const dx of [-S,0,S]) for(const dy of [-S,0,S]){
      ctx.beginPath(); ctx.arc(x+dx,y+dy,rad,0,6.2832); ctx.fill(); }
  }
  ctx.globalAlpha=1;
}
const PAINTERS = {
  grass(){
    const f=fbmFactory(11), f2=fbmFactory(77);
    const p=paintBase((u,v)=>{
      const patch=f(u,v), fine=f2(u*3%1,v*3%1);
      let c=mixc([38,92,34],[86,150,52],patch);
      c=mixc(c,[122,96,58],clamp01((0.34-patch)*2.4)*0.75);      // dirt patches
      c=mixc(c,[150,190,80],clamp01((fine-0.62)*2.2)*0.5);        // sunlit tips
      return [c[0],c[1],c[2], 0.35+fine*0.65, lerp(0.68,0.96,clamp01((0.34-patch)*2.4))];
    });
    // thousands of individual blades, wrapped for tiling
    const r=rng(5), ctx=p.aCtx;
    for(let i=0;i<26000;i++){
      const x=r()*S,y=r()*S,len=7+r()*15,lean=(r()-0.5)*7;
      const g=90+r()*110;
      ctx.strokeStyle=`rgb(${(g*0.45)|0},${g|0},${(g*0.38)|0})`;
      ctx.globalAlpha=0.55+r()*0.45; ctx.lineWidth=1+r()*1.4;
      for(const dx of [-S,0,S]) for(const dy of [-S,0,S]){
        ctx.beginPath(); ctx.moveTo(x+dx,y+dy);
        ctx.quadraticCurveTo(x+dx+lean*0.4,y+dy-len*0.6,x+dx+lean,y+dy-len); ctx.stroke(); }
    }
    ctx.globalAlpha=1;
    speckle(ctx,9,500,["#d8e6a0","#ffffff","#e8d878"],0.8,2.0,0.7); // clover dots
    return p;
  },
  mud(){
    const f=fbmFactory(21), f2=fbmFactory(31);
    const p=paintBase((u,v)=>{
      const n=f(u,v), wet=clamp01((f2(u*0.6%1,v*0.6%1)-0.50)*3.4);
      let c=mixc([96,70,46],[62,44,30],n);
      c=mixc(c,[38,30,24],wet*0.8);                                // wet puddle zones
      return [c[0],c[1],c[2], 0.55+n*0.3-wet*0.38, lerp(0.88,0.06,wet*wet)];
    });
    const r=rng(15), ctx=p.aCtx;                                   // cracks
    ctx.strokeStyle="rgba(30,20,14,0.85)";
    for(let i=0;i<240;i++){
      let x=r()*S,y=r()*S; ctx.lineWidth=0.8+r()*1.8; ctx.beginPath(); ctx.moveTo(x,y);
      const steps=4+(r()*7|0);
      for(let k=0;k<steps;k++){ x+=(r()-0.5)*90; y+=(r()-0.5)*90; ctx.lineTo(x,y); }
      ctx.stroke();
    }
    speckle(ctx,17,2600,["#7a5c3e","#54402c","#8a6c4a","#3c2c20"],1,4.5,0.8);
    return p;
  },
  water(){
    const f=fbmFactory(41);
    const p=paintBase((u,v)=>{
      const wave=Math.sin((u*6+v*2.2)*6.2832+f(u,v)*5)*0.5+0.5;
      const n=f(u*2%1,v*2%1);
      let c=mixc([10,58,104],[38,162,186],wave*0.6+n*0.4); c=mixc(c,[86,196,196],clamp01((n-0.68)*2.6)*0.5);
      c=mixc(c,[120,220,230],clamp01((wave-0.86)*5)*0.55);         // crest light
      return [c[0],c[1],c[2], wave*0.8+n*0.2, 0.10];
    });
    speckle(p.aCtx,43,1600,["#dff6ff","#aee6f2"],0.7,2.2,0.55);    // foam flecks
    return p;
  },
  sand(){
    const f=fbmFactory(51);
    const p=paintBase((u,v)=>{
      const ripple=Math.sin((u*3.2+v*9)*6.2832+f(u,v)*4)*0.5+0.5;
      const n=f(u*4%1,v*4%1);
      let c=mixc([196,162,106],[232,204,150],ripple*0.55+n*0.45);
      c=mixc(c,[160,126,80],clamp01((0.5-ripple)*1.6)*0.45);       // ripple troughs
      return [c[0],c[1],c[2], ripple*0.75+n*0.25, 0.96];
    });
    speckle(p.aCtx,53,30000,["#f4e2b8","#c8a468","#ffffff","#a88450"],0.5,1.5,0.85);
    speckle(p.rCtx,54,5200,["#050505","#181818"],0.5,1.3,0.95); // grain glints
    return p;
  },
  rock(){
    const f=fbmFactory(61), f2=fbmFactory(67);
    const p=paintBase((u,v)=>{
      const strata=Math.sin((v*7+f(u,v)*2.4)*6.2832)*0.5+0.5;
      const n=f2(u*3%1,v*3%1);
      let c=mixc([96,94,98],[152,148,146],strata*0.5+n*0.5);
      c=mixc(c,[70,66,66],clamp01((0.36-n)*2.4)*0.7);
      c=mixc(c,[168,140,110],clamp01((strata-0.78)*3)*0.4);        // warm band
      c=mixc(c,[74,96,52],clamp01((0.34-n)*2.6)*clamp01((f(u,v)-0.45)*2.4)*0.55); // moss in hollows
      return [c[0],c[1],c[2], 0.3+strata*0.4+n*0.45, 0.9];
    });
    const r=rng(71), ctx=p.aCtx;
    ctx.strokeStyle="rgba(38,36,38,0.9)";
    for(let i=0;i<170;i++){
      let x=r()*S,y=r()*S; ctx.lineWidth=0.8+r()*2.4; ctx.beginPath(); ctx.moveTo(x,y);
      const steps=3+(r()*6|0);
      for(let k=0;k<steps;k++){ x+=(r()-0.5)*130; y+=(r()-0.3)*90; ctx.lineTo(x,y); }
      ctx.stroke();
    }
    speckle(ctx,73,9000,["#b8b4ae","#6c6868","#8c8884"],0.6,2.6,0.8);
    return p;
  },
  snow(){
    const f=fbmFactory(81), f2=fbmFactory(87);
    const p=paintBase((u,v)=>{
      const drift=f(u,v), n=f2(u*3%1,v*3%1);
      let c=mixc([214,228,246],[250,253,255],drift*0.6+n*0.4);
      c=mixc(c,[176,198,232],clamp01((0.4-drift)*2)*0.55);         // blue shadow
      return [c[0],c[1],c[2], drift*0.8+n*0.2, 0.6];
    });
    speckle(p.aCtx,89,9000,["#ffffff","#eaf4ff"],0.5,1.6,0.95);    // sparkle
    speckle(p.rCtx,90,7000,["#0a0a0a","#222222"],0.5,1.4,0.95); // crystal glints
    return p;
  },
};
// height -> tangent-space normal map (Sobel, wrapped)
function normalCanvas(height,strength){
  const c=canvasOf(), ctx=c.getContext("2d"), img=ctx.createImageData(S,S);
  const h=(x,y)=>height[(((y%S)+S)%S)*S+(((x%S)+S)%S)];
  for(let y=0;y<S;y++) for(let x=0;x<S;x++){
    const dx=(h(x-1,y-1)+2*h(x-1,y)+h(x-1,y+1))-(h(x+1,y-1)+2*h(x+1,y)+h(x+1,y+1));
    const dy=(h(x-1,y-1)+2*h(x,y-1)+h(x+1,y-1))-(h(x-1,y+1)+2*h(x,y+1)+h(x+1,y+1));
    let nx=dx*strength, ny=dy*strength, nz=1;
    const inv=1/Math.hypot(nx,ny,nz); nx*=inv; ny*=inv; nz*=inv;
    const i=(y*S+x)*4;
    img.data[i]=(nx*0.5+0.5)*255; img.data[i+1]=(ny*0.5+0.5)*255;
    img.data[i+2]=(nz*0.5+0.5)*255; img.data[i+3]=255;
  }
  ctx.putImageData(img,0,0); return c;
}
function heightCanvas(height){
  const c=canvasOf(), ctx=c.getContext("2d"), img=ctx.createImageData(S,S);
  for(let i=0;i<S*S;i++){ const v=clamp01(height[i])*255;
    img.data[i*4]=img.data[i*4+1]=img.data[i*4+2]=v; img.data[i*4+3]=255; }
  ctx.putImageData(img,0,0); return c;
}

// cavity AO from height: hollows darker (rock cracks, mud, grass thatch)
function aoCanvas(height){
  const c=canvasOf(), ctx=c.getContext("2d"), img=ctx.createImageData(S,S);
  const h=(x,y)=>height[(((y%S)+S)%S)*S+(((x%S)+S)%S)];
  for(let y=0;y<S;y++) for(let x=0;x<S;x++){
    const avg=(h(x-3,y)+h(x+3,y)+h(x,y-3)+h(x,y+3)+h(x-6,y-6)+h(x+6,y+6))*0.1667;
    const ao=clamp01(0.82+(h(x,y)-avg)*1.9);
    const i=(y*S+x)*4, v=Math.round(ao*255);
    img.data[i]=img.data[i+1]=img.data[i+2]=v; img.data[i+3]=255;
  }
  ctx.putImageData(img,0,0); return c;
}
// multi-scale detail: add micro grain to height before normal bake
function detailHeight(height,amt,seed){
  const out=new Float32Array(height.length);
  for(let y=0;y<S;y++) for(let x=0;x<S;x++){
    let n=(x*374761393+y*668265263+seed*974711)>>>0;
    n=(n^(n>>13))*1274126177>>>0; n=(n^(n>>16))>>>0;
    out[y*S+x]=height[y*S+x]+((n&1023)/1023-0.5)*amt;
  }
  return out;
}

// ---------- renderer / scene ----------
const canvas=document.getElementById("c");
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance"});
renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.12;
renderer.outputColorSpace=THREE.SRGBColorSpace;
const maxAniso=renderer.capabilities.getMaxAnisotropy();
const scene=new THREE.Scene();
scene.background=new THREE.Color(0x87b5d9);
scene.fog=new THREE.Fog(0x9fc4e2,90,240);
const camera=new THREE.PerspectiveCamera(68,1,0.08,400);
const hemi=new THREE.HemisphereLight(0xcfe6ff,0x5a6a4a,0.85); scene.add(hemi);
const sun=new THREE.DirectionalLight(0xfff2dd,2.6);
sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);
sun.shadow.camera.left=-70; sun.shadow.camera.right=70;
sun.shadow.camera.top=70; sun.shadow.camera.bottom=-70;
sun.shadow.camera.far=260; sun.shadow.bias=-0.0004;
scene.add(sun); scene.add(sun.target);
function placeSun(){
  const az=state.sun*Math.PI/180, el=state.sunH*Math.PI/180, d=120;
  sun.position.set(Math.cos(el)*Math.sin(az)*d,Math.sin(el)*d,Math.cos(el)*Math.cos(az)*d);
  if(typeof labUniforms!=="undefined") labUniforms.uSunDir.value.copy(sun.position).normalize();
  document.getElementById("sunOut").textContent=Math.round(state.sun)+"°";
  document.getElementById("sunHOut").textContent=Math.round(state.sunH)+"°";
}
// simple gradient sky dome + environment for reflections
{
  const skyGeo=new THREE.SphereGeometry(320,24,12);
  const skyMat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,
    vertexShader:"varying vec3 vP; void main(){vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
    fragmentShader:"varying vec3 vP; void main(){ float t=clamp(normalize(vP).y*0.5+0.5,0.0,1.0);"+
      " vec3 c=mix(vec3(0.82,0.90,0.97),vec3(0.25,0.52,0.85),pow(t,0.75)); gl_FragColor=vec4(c,1.0);}"});
  scene.add(new THREE.Mesh(skyGeo,skyMat));
  const pm=new THREE.PMREMGenerator(renderer);
  const envScene=new THREE.Scene();
  envScene.background=new THREE.Color(0x9fc8ee);
  const gnd=new THREE.Mesh(new THREE.CircleGeometry(50,16),
    new THREE.MeshBasicMaterial({color:0x5a7a48}));
  gnd.rotation.x=-Math.PI/2; gnd.position.y=-4; envScene.add(gnd);
  const sunBall=new THREE.Mesh(new THREE.SphereGeometry(4,12,8),
    new THREE.MeshBasicMaterial({color:0xffffff}));
  sunBall.position.set(30,42,18); envScene.add(sunBall);
  scene.environment=pm.fromScene(envScene,0.04).texture;
}

// ---------- build physical materials ----------
function tex(cnv,srgb){
  const t=new THREE.CanvasTexture(cnv);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.anisotropy=maxAniso;                 // crisp at grazing angles
  t.generateMipmaps=true; t.minFilter=THREE.LinearMipmapLinearFilter;
  t.magFilter=THREE.LinearFilter;
  if(srgb) t.colorSpace=THREE.SRGBColorSpace;
  return t;
}

// Researched shader layer (see README): macro variation anti-tiling,
// staged wetness (damp darken -> film -> flat puddle), hashed crystal
// glints (snow/sand), backlit translucency (grass/snow), water Fresnel.
const KIND={grass:0,mud:1,water:2,sand:3,rock:4,snow:5};
const labUniforms={uTime:{value:0},uSunDir:{value:new THREE.Vector3(0,1,0)}};
function enhanceMaterial(key,m){
  const uni={uTime:labUniforms.uTime,uSunDir:labUniforms.uSunDir,
    uWet:{value:MAT_DEFS[key].wet},uGlint:{value:MAT_DEFS[key].glint},
    uLightIn:{value:MAT_DEFS[key].lightIn},uKind:{value:KIND[key]}};
  m.userData.uni=uni;
  m.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,uni);
    sh.vertexShader="varying vec3 vLabWP; varying vec3 vLabWN;\n"+sh.vertexShader.replace(
      "#include <displacementmap_vertex>",
      `#include <displacementmap_vertex>
       vLabWP=(modelMatrix*vec4(transformed,1.0)).xyz;
       vLabWN=normalize(mat3(modelMatrix)*objectNormal);`);
    sh.fragmentShader=(`
      varying vec3 vLabWP; varying vec3 vLabWN;
      uniform float uTime,uWet,uGlint,uLightIn,uKind; uniform vec3 uSunDir;
      float gLabWet; float gLabPuddle; vec2 gLabP;
      float labHash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float labNoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(labHash(i),labHash(i+vec2(1,0)),f.x),
                   mix(labHash(i+vec2(0,1)),labHash(i+vec2(1,1)),f.x),f.y); }
      float labFbm(vec2 p){ return labNoise(p)*0.55+labNoise(p*2.13+5.2)*0.30
                                   +labNoise(p*4.41+9.7)*0.15; }
    `)+sh.fragmentShader
    .replace("#include <map_fragment>",`#include <map_fragment>
      { vec3 an=abs(normalize(vLabWN));
        gLabP = an.y>0.55 ? vLabWP.xz : (an.x>an.z ? vLabWP.zy : vLabWP.xy);
        float macro=labFbm(gLabP*0.075);                    // macro variation
        diffuseColor.rgb*=0.86+0.28*macro;
        float wetN=labFbm(gLabP*0.33+3.1);
        float porous=(uKind<0.5||uKind>2.5&&uKind<4.5)?1.0:0.0; // grass/sand/rock
        if(uKind>0.5&&uKind<1.5) porous=1.0;                       // mud
        gLabWet=uWet*smoothstep(0.34,0.78,wetN)*porous;
        gLabPuddle=(uKind>0.5&&uKind<1.5)
          ? uWet*smoothstep(0.60,0.76,labFbm(gLabP*0.20+7.7)) : 0.0;
        // damp porous material: albedo toward its square, richer not black
        diffuseColor.rgb=mix(diffuseColor.rgb,
          pow(max(diffuseColor.rgb,vec3(0.001)),vec3(1.38))*0.72,
          clamp(gLabWet*0.9+gLabPuddle*0.6,0.0,1.0));
      }`)
    .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,0.34,gLabWet*0.65);   // damp film
      roughnessFactor=mix(roughnessFactor,0.06,gLabPuddle);     // standing water`)
    .replace("#include <normal_fragment_maps>",`#include <normal_fragment_maps>
      normal=normalize(mix(normal,nonPerturbedNormal,gLabPuddle*0.88)); // flat puddle`)
    .replace("#include <opaque_fragment>",`
      { vec3 wn=normalize(vLabWN);
        vec3 vd=normalize(cameraPosition-vLabWP);
        float dist=length(cameraPosition-vLabWP);
        // hashed crystal glints, two scales cross-faded by distance
        if(uGlint>0.01){
          float fade=clamp(1.0-dist/70.0,0.0,1.0);
          float g=0.0;
          for(int li=0;li<2;li++){
            float scale=li==0?26.0:8.0;
            vec2 cell=floor(gLabP*scale);
            float h1=labHash(cell+float(li)*17.0);
            vec3 facet=normalize(wn+vec3(labHash(cell+1.7)-0.5,
              labHash(cell+4.3)-0.5,labHash(cell+8.9)-0.5)*0.85);
            vec3 hv=normalize(normalize(uSunDir)+vd);
            float spec=pow(max(dot(facet,hv),0.0),160.0);
            g+=step(0.90,h1)*spec*(li==0?fade:1.0-fade*0.55);
          }
          outgoingLight+=vec3(1.0,0.98,0.94)*g*uGlint*2.4;
        }
        // backlit translucency: grass glow / snow subsurface wrap
        float back=pow(max(dot(vd,-normalize(uSunDir)),0.0),3.0);
        if(uKind<0.5) outgoingLight+=vec3(0.30,0.72,0.16)*back*uLightIn*0.55;
        if(uKind>4.5) outgoingLight+=vec3(0.55,0.68,0.95)*back*uLightIn*0.45;
        // water: extra Fresnel sky mirror at grazing angles
        if(uKind>1.5&&uKind<2.5){
          float fres=pow(1.0-max(dot(vd,wn),0.0),5.0);
          outgoingLight+=vec3(0.45,0.65,0.88)*fres*0.55;
          float caust=pow(labNoise(gLabP*2.6+uTime*0.35),6.0);
          outgoingLight+=vec3(0.5,0.85,0.9)*caust*0.35;      // caustic flecks
        }
      }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey=()=>"lab-"+key;
}
const MATS={};
for(const key in MAT_DEFS){
  const p=PAINTERS[key]();
  const detailAmt={grass:0.16,mud:0.10,water:0.05,sand:0.22,rock:0.20,snow:0.12}[key];
  const map=tex(p.alb,true),
        normal=tex(normalCanvas(detailHeight(p.height,detailAmt,key.length*131),2.2)),
        rough=tex(p.rgh), disp=tex(heightCanvas(p.height)), ao=tex(aoCanvas(p.height));
  const m=new THREE.MeshPhysicalMaterial({
    map, normalMap:normal, roughnessMap:rough, displacementMap:disp, aoMap:ao,
    aoMapIntensity:key==="rock"?1.0:key==="mud"?0.85:0.6,
    displacementScale:0.06, displacementBias:-0.03,
    metalness:0, roughness:1, envMapIntensity:0.5,
    specularIntensity:0.6, ior:1.45,
  });
  if(key==="water"){ m.transparent=true; m.opacity=0.92; m.side=THREE.DoubleSide; }
  MATS[key]={mat:m,maps:[map,normal,rough,disp,ao],map,normal,rough,disp,uniforms:null};
  enhanceMaterial(key,m);
}
function applyMat(key){
  const s=state.mats[key], e=MATS[key], m=e.mat;
  m.normalScale.set(s.depth,s.depth);
  m.displacementScale=0.075*s.depth; m.displacementBias=-0.0375*s.depth;
  m.roughness=s.rough;                       // multiplies roughnessMap
  m.envMapIntensity=0.15+s.reflect*0.95;     // reflected light
  m.specularIntensity=Math.min(1.4,0.25+s.reflect*0.8);
  m.clearcoat=(key==="water"||key==="mud")?Math.min(1,s.reflect):s.reflect*0.22;
  m.clearcoatRoughness=0.22;
  // light-in: true transmission where it reads (water/snow), sheen glow else
  m.transmission=(key==="water")?s.lightIn*0.85:(key==="snow")?s.lightIn*0.35:0;
  m.thickness=key==="water"?1.6:0.6;
  m.sheen=(key==="grass"||key==="snow"||key==="sand")?s.lightIn:0;
  m.sheenColor=new THREE.Color(key==="grass"?0x9fe870:0xffffff);
  m.sheenRoughness=0.55;
  m.emissive=new THREE.Color(key==="water"?0x0a3a55:key==="snow"?0x36455c:0x000000);
  m.emissiveIntensity=s.lightIn*(key==="water"?0.5:key==="snow"?0.35:0);
  for(const t of e.maps) t.repeat.set(3/s.tile,3/s.tile);
  const uni=m.userData.uni;
  if(uni){ uni.uWet.value=s.wet; uni.uGlint.value=s.glint; uni.uLightIn.value=s.lightIn; }
  m.needsUpdate=true;
}
for(const k in MAT_DEFS) applyMat(k);

// ---------- world layout ----------
// Six bays in an arc. Each bay: floor slab, back wall, curved drum,
// slanted ramp — same material on all four, labels above.
function scaleUV(geo,su,sv){
  const uv=geo.attributes.uv;
  for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*su,uv.getY(i)*sv);
  return geo;
}
function labelSprite(text){
  const c=document.createElement("canvas"); c.width=512; c.height=128;
  const x=c.getContext("2d");
  x.fillStyle="rgba(8,16,24,0.88)"; x.beginPath(); x.roundRect(6,14,500,100,22); x.fill();
  x.strokeStyle="rgba(255,255,255,0.6)"; x.lineWidth=4; x.stroke();
  x.fillStyle="#ffffff"; x.font="700 58px -apple-system,system-ui,sans-serif";
  x.textAlign="center"; x.textBaseline="middle"; x.fillText(text,256,66);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=maxAniso;
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthTest:true}));
  sp.scale.set(6.4,1.6,1); return sp;
}
const bayCenters={};
const keys=Object.keys(MAT_DEFS);
keys.forEach((key,i)=>{
  const ang=(i-(keys.length-1)/2)*0.42, R=34;
  const cx=Math.sin(ang)*R, cz=-Math.cos(ang)*R+8;
  bayCenters[key]=new THREE.Vector3(cx,0,cz);
  const g=new THREE.Group(); g.position.set(cx,0,cz); g.rotation.y=-ang;
  const mat=MATS[key].mat;
  const add=(geo,x,y,z,rx=0,ry=0,rz=0)=>{
    const mesh=new THREE.Mesh(geo,mat);
    mesh.position.set(x,y,z); mesh.rotation.set(rx,ry,rz);
    mesh.castShadow=true; mesh.receiveShadow=true; g.add(mesh); return mesh; };
  // floor (high segment count so displacement has real 3D depth)
  add(scaleUV(new THREE.PlaneGeometry(13,13,96,96),1.6,1.6),0,0.02,0,-Math.PI/2);
  // back wall
  add(scaleUV(new THREE.PlaneGeometry(13,6.5,96,48),1.6,0.8),0,3.25,-6.4);
  // curved drum (open cylinder segment you can walk around/inside edge)
  add(scaleUV(new THREE.CylinderGeometry(2.6,2.6,5.2,64,24,true,-0.4,2.4),1.4,0.9),
      -3.9,2.6,-2.2,0,0.5);
  // curved sphere cap
  add(scaleUV(new THREE.SphereGeometry(2.1,56,36,0,Math.PI*2,0,Math.PI*0.62),1.2,0.8),
      4.1,0.1,-2.6);
  // slanted ramp
  add(scaleUV(new THREE.PlaneGeometry(5.4,7.5,48,64),0.8,1.0),3.6,1.55,1.6,-Math.PI/2+0.62);
  // plinth block (sharp edges + top face)
  add(scaleUV(new THREE.BoxGeometry(2.4,1.5,2.4,24,16,24),0.5,0.5),-4.0,0.75,2.4);
  const lab=labelSprite(MAT_DEFS[key].label); lab.position.set(0,7.6,-6.2); g.add(lab);
  scene.add(g);
});
// central ground + walkway
{
  const ground=new THREE.Mesh(scaleUV(new THREE.CircleGeometry(95,72),10,10),MATS.grass.mat);
  ground.rotation.x=-Math.PI/2; ground.position.y=-0.04; ground.receiveShadow=true;
  scene.add(ground);
  const path=new THREE.Mesh(scaleUV(new THREE.PlaneGeometry(7,52,24,96),1,7),MATS.sand.mat);
  path.rotation.x=-Math.PI/2; path.position.set(0,0.0,-6); path.receiveShadow=true;
  scene.add(path);
}

// ---------- tree hill + slope (curvy & slanted ground) ----------
function smooth(a,b,x){ const t=clamp01((x-a)/(b-a)); return t*t*(3-2*t); }
function heightAt(x,z){
  let h=0;
  const dh=(x-28)*(x-28)+(z-21)*(z-21);
  h+=4.6*Math.exp(-dh/170);                                   // curvy hill
  h+=1.1*Math.exp(-(((x-18)*(x-18))+((z-30)*(z-30)))/90);     // shoulder
  const slope=clamp01((-x-17)/16)*5.2;                        // slanted bank
  h+=slope*smooth(0,10,z)*smooth(44,34,z);
  h+=0.25*Math.sin(x*0.22)*Math.cos(z*0.19)*smooth(2,14,z);   // gentle roll
  return h;
}
{
  const geo=new THREE.PlaneGeometry(116,58,190,96);
  geo.rotateX(-Math.PI/2);
  const pos=geo.attributes.position;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i), z=pos.getZ(i)+22;
    pos.setY(i,heightAt(x,z)-0.02); pos.setZ(i,z);
  }
  geo.computeVertexNormals(); scaleUV(geo,12,6);
  const terr=new THREE.Mesh(geo,MATS.grass.mat);
  terr.receiveShadow=true; terr.castShadow=false; scene.add(terr);
  const lab=labelSprite("Trees · Grass"); lab.position.set(0,9.5,34); scene.add(lab);
}
// bark texture (crisp stripes + normal from height)
const barkMat=(()=>{
  const f=fbmFactory(101);
  const p=paintBase((u,v)=>{
    const ridge=Math.abs(Math.sin((u*14+f(u,v)*2.2)*3.14159));
    const n=f(u*3%1,v*3%1);
    let c=mixc([62,44,30],[116,88,60],ridge*0.6+n*0.4);
    return [c[0],c[1],c[2],ridge*0.85+n*0.3,0.95];
  });
  return new THREE.MeshStandardMaterial({map:tex(p.alb,true),
    normalMap:tex(normalCanvas(p.height,2.6)),roughness:0.95});
})();
function makeTree(seed,x,z,scale){
  const r=rng(seed), g=new THREE.Group();
  const baseY=heightAt(x,z);
  const trunkH=(3.4+r()*1.6)*scale, trunkR=(0.30+r()*0.14)*scale;
  // trunk: tapered, slightly bent, base buried below lowest ground point
  let minY=1e9;
  for(let i=0;i<12;i++){ const a=i/12*6.2832;
    minY=Math.min(minY,heightAt(x+Math.cos(a)*trunkR*2.6,z+Math.sin(a)*trunkR*2.6)); }
  const tGeo=new THREE.CylinderGeometry(trunkR*0.55,trunkR*1.25,trunkH+1.2,14,8);
  const tp=tGeo.attributes.position, bend=(r()-0.5)*0.35;
  for(let i=0;i<tp.count;i++){ const y=tp.getY(i);
    const t=(y+trunkH/2)/trunkH; tp.setX(i,tp.getX(i)+bend*t*t); }
  tGeo.computeVertexNormals(); scaleUV(tGeo,2,2);
  const trunk=new THREE.Mesh(tGeo,barkMat);
  trunk.position.set(x,minY-0.55+(trunkH+1.2)/2,z);
  trunk.castShadow=true; trunk.receiveShadow=true; g.add(trunk);
  // root flare skirt: ring vertices sit ON the sampled ground -> flush,
  // no floating, on both the curvy hill and the slanted bank.
  const SEG=20, verts=[], idx=[], uvs=[];
  for(let i=0;i<=SEG;i++){
    const a=i/SEG*6.2832, lobe=1+0.38*Math.sin(a*5+seed)+0.18*Math.sin(a*9+seed*2);
    const rOut=trunkR*3.1*lobe, rIn=trunkR*1.05;
    const ox=x+Math.cos(a)*rOut, oz=z+Math.sin(a)*rOut;
    verts.push(x+Math.cos(a)*rIn, baseY+trunkR*1.5, z+Math.sin(a)*rIn);
    verts.push(ox, heightAt(ox,oz)+0.015, oz);       // outer edge = ground
    uvs.push(i/SEG*3,1, i/SEG*3,0);
    if(i<SEG){ const b=i*2; idx.push(b,b+1,b+2, b+1,b+3,b+2); }
  }
  const sGeo=new THREE.BufferGeometry();
  sGeo.setAttribute("position",new THREE.Float32BufferAttribute(verts,3));
  sGeo.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
  sGeo.setIndex(idx); sGeo.computeVertexNormals();
  const skirt=new THREE.Mesh(sGeo,barkMat);
  skirt.castShadow=true; skirt.receiveShadow=true; g.add(skirt);
  // canopy blobs, varied per tree
  const topY=minY-0.55+trunkH+1.2;
  const blobs=4+(r()*3|0);
  for(let i=0;i<blobs;i++){
    const rad=(1.15+r()*0.95)*scale;
    const hue=0.26+r()*0.07;
    const cm=new THREE.MeshStandardMaterial({
      color:new THREE.Color().setHSL(hue,0.52,0.26+r()*0.13),
      roughness:0.9,flatShading:true});
    const b=new THREE.Mesh(new THREE.IcosahedronGeometry(rad,2),cm);
    const a=r()*6.2832, d=(i===0?0:0.9+r()*0.9)*scale;
    b.position.set(x+bend+Math.cos(a)*d, topY+rad*0.55+(r()-0.3)*0.8, z+Math.sin(a)*d);
    b.scale.y=0.82+r()*0.3; b.castShadow=true; b.receiveShadow=true; g.add(b);
  }
  scene.add(g); return g;
}
{ // trees on hill crest/sides (curvy) + bank (slanted) + a few flat
  const spots=[[28,21,1.15],[23.5,17,0.95],[33,18,1.0],[26,26.5,0.9],[31.5,25,1.05],
    [20,22,0.85],[36,23,0.9],[-24,16,1.0],[-28,22,1.1],[-32,15,0.95],[-26,29,0.9],
    [-35,26,1.05],[-21,26,0.85],[12,30,1.0],[-12,32,0.95],[6,36,0.9]];
  spots.forEach((s,i)=>makeTree(1000+i*37,s[0],s[1],s[2]));
}

// ---------- procedural grass blades (no two alike, no depth texture) ----------
const grassUniforms={uTime:{value:0},uSunDir:labUniforms.uSunDir};
{
  // one tapered, bent blade; per-instance scale/lean/rotation/colour
  // makes every blade different. Flat texture only (vertex gradient),
  // deliberately NO normal/displacement map for phone performance.
  const SEG=3, pos=[],col=[],uvA=[],idx=[];
  for(let i=0;i<=SEG;i++){
    const t=i/SEG, w=0.045*(1-t*0.92), bend=t*t*0.22;
    pos.push(-w,t,bend, w,t,bend);
    const c=mixc([0.10,0.30,0.08],[0.55,0.85,0.30],t);
    col.push(c[0],c[1],c[2], c[0],c[1],c[2]);
    uvA.push(0,t,1,t);
    if(i<SEG){ const b=i*2; idx.push(b,b+1,b+2, b+1,b+3,b+2); }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute("color",new THREE.Float32BufferAttribute(col,3));
  geo.setAttribute("uv",new THREE.Float32BufferAttribute(uvA,2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mat=new THREE.MeshPhysicalMaterial({vertexColors:true,side:THREE.DoubleSide,
    roughness:0.82,metalness:0,sheen:0.7,sheenColor:new THREE.Color(0xaee880),
    sheenRoughness:0.5,emissive:new THREE.Color(0x1a3a10),emissiveIntensity:0.35});
  mat.onBeforeCompile=sh=>{
    sh.uniforms.uTime=grassUniforms.uTime;
    sh.uniforms.uSunDir=grassUniforms.uSunDir;
    sh.vertexShader="uniform float uTime; varying vec3 vGrassWP; varying float vGrassT;\n"+sh.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
         float ph = instanceMatrix[3][0]*1.7 + instanceMatrix[3][2]*2.3;
         float sway = sin(uTime*1.9+ph)*0.06 + sin(uTime*3.7+ph*1.3)*0.02;
         transformed.x += sway*uv.y*uv.y;
         transformed.z += sway*0.6*uv.y*uv.y;
       #endif
       vGrassT=uv.y;
       #ifdef USE_INSTANCING
         vGrassWP=(modelMatrix*instanceMatrix*vec4(transformed,1.0)).xyz;
       #else
         vGrassWP=(modelMatrix*vec4(transformed,1.0)).xyz;
       #endif`);
    sh.fragmentShader="varying vec3 vGrassWP; varying float vGrassT; uniform vec3 uSunDir;\n"+
      sh.fragmentShader.replace("#include <opaque_fragment>",
      `{ vec3 vd=normalize(cameraPosition-vGrassWP);
         float back=pow(max(dot(vd,-normalize(uSunDir)),0.0),3.0);
         outgoingLight+=vec3(0.32,0.75,0.18)*back*vGrassT*0.8; }
       #include <opaque_fragment>`);
  };
  const COUNT=9000;
  const inst=new THREE.InstancedMesh(geo,mat,COUNT);
  const r=rng(4242), m4=new THREE.Matrix4(), q=new THREE.Quaternion(),
        e=new THREE.Euler(), v=new THREE.Vector3(), sc=new THREE.Vector3(),
        colr=new THREE.Color();
  let placed=0, guard=0;
  while(placed<COUNT && guard++<COUNT*8){
    const x=(r()-0.5)*104, z=-2+r()*46;
    if(Math.abs(x)<4.2 && z<18) continue;                    // keep path clear
    const density=0.35+0.65*Math.exp(-(((x-28)**2)+((z-21)**2))/420);
    if(r()>density) continue;
    const y=heightAt(x,z)-0.02;
    e.set((r()-0.5)*0.55,r()*6.2832,(r()-0.5)*0.55); q.setFromEuler(e);
    v.set(x,y,z);
    sc.set(0.8+r()*0.9,0.45+r()*0.85,1);                     // unique size
    m4.compose(v,q,sc); inst.setMatrixAt(placed,m4);
    // per-blade light: hue/lightness variation, some sun-bleached
    colr.setHSL(0.24+r()*0.09,0.55+r()*0.3,0.32+r()*0.34);
    if(r()<0.06) colr.setHSL(0.13,0.55,0.5);
    inst.setColorAt(placed,colr);
    placed++;
  }
  inst.count=placed; inst.instanceMatrix.needsUpdate=true;
  if(inst.instanceColor) inst.instanceColor.needsUpdate=true;
  inst.receiveShadow=true;
  scene.add(inst);
}

// ---------- player controls: touch joystick + drag look, WASD, pad ----------
const player={pos:new THREE.Vector3(0,1.7,16),yaw:0,pitch:-0.04,vel:new THREE.Vector3()};
const keysDown={};
addEventListener("keydown",e=>{ keysDown[e.code]=true;
  if(e.code==="KeyY") togglePanel(); });
addEventListener("keyup",e=>{ keysDown[e.code]=false; });
let joyVec={x:0,y:0};
{
  const joy=document.getElementById("joy"), nub=document.getElementById("nub");
  let id=null;
  const set=e=>{
    const r=joy.getBoundingClientRect();
    let dx=(e.clientX-(r.left+r.width/2))/(r.width/2);
    let dy=(e.clientY-(r.top+r.height/2))/(r.height/2);
    const len=Math.hypot(dx,dy); if(len>1){dx/=len;dy/=len;}
    joyVec={x:dx,y:dy};
    nub.style.transform=`translate(calc(-50% + ${dx*34}px),calc(-50% + ${dy*34}px))`;
  };
  joy.addEventListener("pointerdown",e=>{id=e.pointerId;joy.setPointerCapture(id);set(e);});
  joy.addEventListener("pointermove",e=>{if(e.pointerId===id)set(e);});
  const end=e=>{ if(e.pointerId===id){id=null;joyVec={x:0,y:0};
    nub.style.transform="translate(-50%,-50%)";} };
  joy.addEventListener("pointerup",end); joy.addEventListener("pointercancel",end);
}
{ // drag look anywhere on canvas (right side typical), mouse too
  let id=null,lx=0,ly=0;
  canvas.addEventListener("pointerdown",e=>{id=e.pointerId;lx=e.clientX;ly=e.clientY;
    canvas.setPointerCapture(id);});
  canvas.addEventListener("pointermove",e=>{
    if(e.pointerId!==id) return;
    player.yaw-=(e.clientX-lx)*0.0042;
    player.pitch=Math.max(-1.25,Math.min(1.25,player.pitch-(e.clientY-ly)*0.0042));
    lx=e.clientX; ly=e.clientY;
  });
  const end=e=>{if(e.pointerId===id)id=null;};
  canvas.addEventListener("pointerup",end); canvas.addEventListener("pointercancel",end);
}
function padState(){
  const n=window.__nativePadState;
  if(n && Date.now()-n.t<400) return n;
  const gps=navigator.getGamepads?navigator.getGamepads():[];
  for(const g of gps){ if(g&&g.connected) return {axes:g.axes,
    buttons:g.buttons.map(b=>({pressed:b.pressed,value:b.value}))}; }
  return null;
}
let padYPrev=false;
function stepPlayer(dt){
  let mx=joyVec.x, mz=joyVec.y;
  if(keysDown.KeyW||keysDown.ArrowUp) mz-=1;
  if(keysDown.KeyS||keysDown.ArrowDown) mz+=1;
  if(keysDown.KeyA||keysDown.ArrowLeft) mx-=1;
  if(keysDown.KeyD||keysDown.ArrowRight) mx+=1;
  const pad=padState();
  if(pad){
    const dz=v=>Math.abs(v)<0.14?0:v;
    mx+=dz(pad.axes[0]||0); mz+=dz(pad.axes[1]||0);
    player.yaw-=dz(pad.axes[2]||0)*2.1*dt;
    player.pitch=Math.max(-1.25,Math.min(1.25,player.pitch-dz(pad.axes[3]||0)*1.7*dt));
    const yBtn=!!(pad.buttons[3]&&pad.buttons[3].pressed);
    if(yBtn&&!padYPrev) togglePanel();
    padYPrev=yBtn;
  }
  const len=Math.hypot(mx,mz); if(len>1){mx/=len;mz/=len;}
  const speed=(keysDown.ShiftLeft||keysDown.ShiftRight)?10.5:5.2;
  const sin=Math.sin(player.yaw), cos=Math.cos(player.yaw);
  // camera forward = (-sin,0,-cos), right = (cos,0,-sin); mz<0 = forward
  player.pos.x+=(mx*cos + mz*sin)*speed*dt;
  player.pos.z+=(-mx*sin + mz*cos)*speed*dt;
  player.pos.x=Math.max(-52,Math.min(52,player.pos.x));
  player.pos.z=Math.max(-40,Math.min(46,player.pos.z));
  const groundY=Math.max(0,heightAt(player.pos.x,player.pos.z));
  const targetY=groundY+1.7;
  player.pos.y+=(targetY-player.pos.y)*Math.min(1,dt*9);
  camera.position.copy(player.pos);
  camera.rotation.order="YXZ";
  camera.rotation.set(player.pitch,player.yaw,0);
}

// ---------- tuning UI ----------
const tabsEl=document.getElementById("tabs"), slidersEl=document.getElementById("sliders");
let toastTimer=0;
function toast(msg){
  const t=document.getElementById("toast"); t.textContent=msg; t.style.opacity=1;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.style.opacity=0,1800);
}
function selectMat(key,teleport){
  state.sel=key; saveState();
  document.getElementById("matName").textContent=MAT_DEFS[key].label;
  document.getElementById("matSub").textContent=MAT_DEFS[key].note;
  for(const b of tabsEl.children) b.classList.toggle("on",b.dataset.k===key);
  slidersEl.innerHTML="";
  for(const [pk,label,lo,hi,step] of PARAMS){
    const row=document.createElement("div"); row.className="row";
    const lab=document.createElement("label");
    lab.innerHTML=`<span>${label}</span>`;
    const out=document.createElement("output");
    out.textContent=Number(state.mats[key][pk]).toFixed(2);
    lab.appendChild(out); row.appendChild(lab);
    const inp=document.createElement("input");
    inp.type="range"; inp.min=lo; inp.max=hi; inp.step=step;
    inp.value=state.mats[key][pk];
    inp.addEventListener("input",()=>{
      state.mats[key][pk]=Number(inp.value);
      out.textContent=Number(inp.value).toFixed(2);
      applyMat(key); saveState();
    });
    row.appendChild(inp); slidersEl.appendChild(row);
  }
  if(teleport){
    const c=bayCenters[key];
    player.pos.set(c.x*0.82,1.7,c.z+15.5);
    // face the bay: forward (-sin,-cos) must point at bay centre
    player.yaw=Math.atan2(-(c.x-player.pos.x),-(c.z-player.pos.z));
    player.pitch=-0.03;
    toast(MAT_DEFS[key].label+" bay");
  }
}
for(const key in MAT_DEFS){
  const b=document.createElement("button");
  b.textContent=MAT_DEFS[key].label; b.dataset.k=key;
  b.addEventListener("click",()=>selectMat(key,true));
  tabsEl.appendChild(b);
}
const sunIn=document.getElementById("sun"), sunHIn=document.getElementById("sunH");
sunIn.value=state.sun; sunHIn.value=state.sunH;
sunIn.addEventListener("input",()=>{state.sun=Number(sunIn.value);placeSun();saveState();});
sunHIn.addEventListener("input",()=>{state.sunH=Number(sunHIn.value);placeSun();saveState();});
document.getElementById("resetMat").addEventListener("click",()=>{
  const k=state.sel;
  for(const [pk] of PARAMS) state.mats[k][pk]=MAT_DEFS[k][pk];
  applyMat(k); selectMat(k,false); saveState(); toast(MAT_DEFS[k].label+" reset");
});
document.getElementById("copyVals").addEventListener("click",async()=>{
  const out={};
  for(const k in MAT_DEFS){ out[k]={};
    for(const [pk] of PARAMS) out[k][pk]=Number(state.mats[k][pk].toFixed(3)); }
  const text=JSON.stringify(out,null,1);
  try{ await navigator.clipboard.writeText(text); toast("Values copied"); }
  catch(e){ toast("Copy blocked — values saved on device"); }
  console.log("TextureLab values",text);
});
let panelOn=true;
function togglePanel(){
  panelOn=!panelOn;
  document.getElementById("tune").style.display=panelOn?"":"none";
  document.getElementById("hideBtn").textContent=panelOn?"Hide panel":"Tune textures";
}
document.getElementById("hideBtn").addEventListener("click",togglePanel);
selectMat(state.sel,false);
placeSun();

// ---------- resize + main loop ----------
function resize(){
  const w=innerWidth,h=innerHeight;
  renderer.setSize(w,h,false);
  camera.aspect=w/h; camera.updateProjectionMatrix();
}
addEventListener("resize",resize); resize();
let last=performance.now(), elapsed=0;
function frame(now){
  requestAnimationFrame(frame);
{ const l=document.getElementById("loading"); if(l) l.remove(); }
  const dt=Math.min(0.05,(now-last)/1000); last=now; elapsed+=dt;
  grassUniforms.uTime.value=elapsed; labUniforms.uTime.value=elapsed;
  // water flows: scroll albedo + normal at different rates
  const w=MATS.water;
  w.map.offset.set((elapsed*0.014)%1,(elapsed*0.009)%1);
  w.normal.offset.set((-elapsed*0.011)%1,(elapsed*0.017)%1);
  w.rough.offset.set((elapsed*0.008)%1,(-elapsed*0.006)%1);
  w.disp.offset.set((-elapsed*0.005)%1,(elapsed*0.007)%1);
  stepPlayer(dt);
  renderer.render(scene,camera);
}
requestAnimationFrame(frame);
{ const l=document.getElementById("loading"); if(l) l.remove(); }
