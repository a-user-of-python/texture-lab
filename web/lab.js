"use strict";
/* Texture Lab v2.2 — walkable material test world for Sky Bounty textures.
   v2.2: higher-quality water (1024px wave maps, third detail-normal layer,
   sun glitter path, sky-gradient Fresnel reflection, layered foam) with
   the transmission pass still removed for speed; tree roots are real
   tapered 3D geometry conforming to the ground, not a flat skirt.
   v2.1: shootable materials, soil-simulation grass colour.
   Six materials, each on floor / wall / curved / slanted surfaces.
   Procedural 1024px albedo + height -> normal + roughness, anisotropy,
   mipmaps: crisp up close, no blur. Sliders tune depth / roughness /
   reflect / light-in / tile per material; values persist in localStorage. */

// ---------- material parameter defaults (also read by tests) ----------
const MAT_DEFS = {
  grass:{label:"Grass", depth:0.85, rough:0.80, reflect:0.22, lightIn:0.55, tile:1.0, wet:0.25, glint:0.05,
    note:"Soil simulation drives colour: moist rich soil = deep green, dry = straw, trampled = brown. Shoot/walk to trample."},
  mud:{label:"Mud", depth:1.15, rough:0.62, reflect:0.55, lightIn:0.08, tile:1.0, wet:0.85, glint:0.0,
    note:"Three wet states: damp darkening (albedo squared), film, flat puddles roughness 0.06 (RDR2-style wetness)."},
  water:{label:"Water", depth:0.85, rough:0.07, reflect:1.10, lightIn:0.70, tile:1.0, wet:1.0, glint:0.45,
    note:"1024px swell+chop+detail normals, layered foam, sun glitter, sky Fresnel. No transmission pass, stays fast."},
  sand:{label:"Sand", depth:0.80, rough:0.95, reflect:0.22, lightIn:0.25, tile:1.0, wet:0.15, glint:0.85,
    note:"Macro ripples + micro grain glints: sparse near-zero-roughness specks catch low sun (Horizon sand)."},
  rock:{label:"Rock", depth:1.50, rough:0.82, reflect:0.30, lightIn:0.05, tile:1.0, wet:0.20, glint:0.15,
    note:"Clean strata/facets, no baked cracks — shoot it and cracks appear at the impact point."},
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
      // soil-driven palette, desaturated: moist deep green, dry straw,
      // bare soil — variation at three scales so it never reads flat/plastic
      let c=mixc([44,84,36],[78,122,48],patch);
      c=mixc(c,[140,124,70],clamp01((0.42-patch)*2.0)*0.55);       // dry straw zones
      c=mixc(c,[104,82,54],clamp01((0.30-patch)*2.6)*0.8);         // bare soil
      c=mixc(c,[28,58,30],clamp01((patch-0.66)*2.4)*0.55);        // moist shade
      c=mixc(c,[128,156,74],clamp01((fine-0.68)*2.6)*0.35);       // sunlit tips
      const rough=lerp(0.86,0.98,clamp01((0.42-patch)*2.0));       // matte, not waxy
      return [c[0],c[1],c[2], 0.25+fine*0.85, rough];
    });
    // thousands of individual blades, wrapped for tiling
    const r=rng(5), ctx=p.aCtx;
    for(let i=0;i<26000;i++){
      const x=r()*S,y=r()*S,len=7+r()*15,lean=(r()-0.5)*7;
      const g=70+r()*95, dry=r()<0.18;
      ctx.strokeStyle=dry?`rgb(${(g*1.35)|0},${(g*1.15)|0},${(g*0.5)|0})`
                         :`rgb(${(g*0.42)|0},${g|0},${(g*0.36)|0})`;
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
    // Base albedo is just deep-water colour variation; the actual waves
    // come from three procedural maps in the shader (swell normal, chop
    // normal, foam mask — see makeWaveMaps), all scrolling differently.
    const f=fbmFactory(41), f2=fbmFactory(47);
    const p=paintBase((u,v)=>{
      const depth=f(u,v), n=f2(u*2%1,v*2%1);
      let c=mixc([6,42,82],[16,96,138],depth);
      c=mixc(c,[30,140,160],clamp01((n-0.6)*2.2)*0.45);           // shallow patches
      c=mixc(c,[8,60,96],clamp01((0.36-depth)*2.2)*0.6);          // deep pools
      return [c[0],c[1],c[2], 0.5, 0.08];
    });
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
    // v2.1: NO baked cracks in the base texture — cracks are impact
    // decals spawned where shots land. Facet shading only here.
    const r=rng(71), ctx=p.aCtx;
    for(let i=0;i<420;i++){                                        // facet chips
      const x=r()*S,y=r()*S,w=8+r()*36,h=5+r()*18;
      ctx.globalAlpha=0.10+r()*0.16;
      ctx.fillStyle=r()<0.5?"#c2beb6":"#5e5a5a";
      ctx.beginPath();
      ctx.moveTo(x,y); ctx.lineTo(x+w,y+(r()-0.5)*8);
      ctx.lineTo(x+w*0.7,y+h); ctx.lineTo(x+w*0.2,y+h*0.8);
      ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha=1;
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

// ---------- procedural wave maps (water) ----------
// Tileable maps determine the waves together (v2.2: normals at 1024px
// for crisp close-up detail; sampling cost is the same as 512px, only
// memory/generation grow, and generation uses two noise octaves instead
// of five-octave fbm to pay for it):
//  1. swell normal  — large slow directional waves
//  2. chop normal   — small fast cross waves, different direction
//     (also re-sampled rotated/tiny in shader as a third detail layer)
//  3. foam mask     — crest foam + sparkle, thresholded in shader (512px)
// Integer wave frequencies => perfectly tileable.
function waveHeightField(size,waves,noiseSeed,noiseAmt){
  const h=new Float32Array(size*size);
  const n1=makeNoise(noiseSeed,32), n2=makeNoise(noiseSeed+7,96);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    const u=x/size, v=y/size; let val=0, tot=0;
    for(const [fx,fy,amp,ph] of waves){
      val+=Math.sin((u*fx+v*fy)*6.28318+ph)*amp; tot+=amp; }
    const nz=n1(u,v)*0.65+n2(u,v)*0.35;
    h[y*size+x]=0.5+0.5*(val/tot)+(nz-0.5)*noiseAmt;
  }
  return h;
}
function normalCanvasSized(height,size,strength){
  const c=document.createElement("canvas"); c.width=c.height=size;
  const ctx=c.getContext("2d"), img=ctx.createImageData(size,size);
  const h=(x,y)=>height[(((y%size)+size)%size)*size+(((x%size)+size)%size)];
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    const dx=(h(x-1,y-1)+2*h(x-1,y)+h(x-1,y+1))-(h(x+1,y-1)+2*h(x+1,y)+h(x+1,y+1));
    const dy=(h(x-1,y-1)+2*h(x,y-1)+h(x+1,y-1))-(h(x-1,y+1)+2*h(x,y+1)+h(x+1,y+1));
    let nx=dx*strength, ny=dy*strength, nz=1;
    const inv=1/Math.hypot(nx,ny,nz); nx*=inv; ny*=inv; nz*=inv;
    const i=(y*size+x)*4;
    img.data[i]=(nx*0.5+0.5)*255; img.data[i+1]=(ny*0.5+0.5)*255;
    img.data[i+2]=(nz*0.5+0.5)*255; img.data[i+3]=255;
  }
  ctx.putImageData(img,0,0); return c;
}
function makeWaveMaps(){
  const WS=1024, FS=512;
  const swellH=waveHeightField(WS,[[3,1,1,0],[5,-2,0.6,1.7],[2,4,0.45,3.9],
    [7,3,0.3,0.6],[9,-5,0.18,2.8],[13,8,0.10,5.1]],401,0.20);
  const chopH=waveHeightField(WS,[[11,-6,1,2.1],[17,9,0.55,0.4],[-8,14,0.5,4.4],
    [23,-13,0.3,1.2],[31,19,0.18,3.3],[-27,-21,0.14,0.9]],409,0.28);
  // foam mask at 512px: high where swell crests, broken up by chop+noise.
  // G/B channels carry swell/chop height for shader foam animation.
  const foam=document.createElement("canvas"); foam.width=foam.height=FS;
  const fx=foam.getContext("2d"), img=fx.createImageData(FS,FS);
  const nf=makeNoise(419,48), nf2=makeNoise(421,144);
  for(let y=0;y<FS;y++) for(let x=0;x<FS;x++){
    const i=y*FS+x, si=(y*2)*WS+(x*2);
    const crest=clamp01((swellH[si]-0.70)*4.4);
    const lace=nf(x/FS*3%1,y/FS*3%1)*0.6+nf2(x/FS*3%1,y/FS*3%1)*0.4;
    const broken=clamp01(crest*(0.30+chopH[si]*0.95)*(0.25+lace*1.25));
    const sparkle=clamp01((chopH[si]-0.85)*6)*0.5;
    const v=Math.round(clamp01(broken+sparkle)*255);
    img.data[i*4]=v; img.data[i*4+1]=Math.round(clamp01(swellH[si])*255);
    img.data[i*4+2]=Math.round(clamp01(chopH[si])*255); img.data[i*4+3]=255;
  }
  fx.putImageData(img,0,0);
  return {swell:normalCanvasSized(swellH,WS,1.7),
          chop:normalCanvasSized(chopH,WS,2.5), foam};
}

// ---------- renderer / scene ----------
const canvas=document.getElementById("c");
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance"});
// v2.1 perf: pixel ratio capped at 1.75 (was 2) — big fragment saving
// on phone GPUs with minimal visible difference at arm's length.
renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.75));
renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.12;
renderer.outputColorSpace=THREE.SRGBColorSpace;
const maxAniso=Math.min(8,renderer.capabilities.getMaxAnisotropy());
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
const _wave=makeWaveMaps();
const WAVE_TEX={swell:tex(_wave.swell),chop:tex(_wave.chop),foam:tex(_wave.foam)};
const labUniforms={uTime:{value:0},uSunDir:{value:new THREE.Vector3(0,1,0)}};
function enhanceMaterial(key,m){
  const uni={uTime:labUniforms.uTime,uSunDir:labUniforms.uSunDir,
    uWet:{value:MAT_DEFS[key].wet},uGlint:{value:MAT_DEFS[key].glint},
    uLightIn:{value:MAT_DEFS[key].lightIn},uKind:{value:KIND[key]},
    uWaveSwell:{value:WAVE_TEX.swell},uWaveChop:{value:WAVE_TEX.chop},
    uWaveFoam:{value:WAVE_TEX.foam}};
  m.userData.uni=uni;
  m.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,uni);
    sh.vertexShader="varying vec3 vLabWP; varying vec3 vLabWN;\n"+
      "uniform float uTime; uniform float uKind;\n"+sh.vertexShader.replace(
      "#include <displacementmap_vertex>",
      `#include <displacementmap_vertex>
       if(uKind>1.5&&uKind<2.5){ // water surface actually undulates
         vec4 wp0=modelMatrix*vec4(transformed,1.0);
         float wv=sin(wp0.x*0.55+uTime*1.35)*0.5
                 +sin(wp0.z*0.42-uTime*1.05)*0.35
                 +sin((wp0.x+wp0.z)*0.23+uTime*0.7)*0.4
                 +sin(wp0.x*1.35-wp0.z*0.9+uTime*2.1)*0.16
                 +sin(wp0.z*1.9+wp0.x*0.6-uTime*2.6)*0.10;
         transformed+=objectNormal*wv*0.034;
       }
       vLabWP=(modelMatrix*vec4(transformed,1.0)).xyz;
       vLabWN=normalize(mat3(modelMatrix)*objectNormal);`);
    sh.fragmentShader=(`
      varying vec3 vLabWP; varying vec3 vLabWN;
      uniform float uTime,uWet,uGlint,uLightIn,uKind; uniform vec3 uSunDir;
      uniform sampler2D uWaveSwell,uWaveChop,uWaveFoam;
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
        if(uKind<0.5){ // grass: soil patches break the flat plastic read
          float soil=labFbm(gLabP*0.16+11.3);
          float dry=labFbm(gLabP*0.45+4.9);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.42,0.36,0.16),
            smoothstep(0.58,0.80,soil)*0.45);                 // dry straw soil
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.10,0.24,0.10),
            smoothstep(0.60,0.82,labFbm(gLabP*0.22+23.7))*0.40); // moist rich
          diffuseColor.rgb*=0.88+0.24*dry;                    // blade-scale grain
        }
        if(uKind>1.5&&uKind<2.5){ // layered foam: crest lace + fine flecks
          vec2 fuv=gLabP*0.055+vec2(uTime*0.006,uTime*0.004);
          vec3 fm=texture2D(uWaveFoam,fuv).rgb;
          float crest=smoothstep(0.40,0.85,fm.r
            +0.28*sin(uTime*0.9+fm.g*12.56));
          vec3 fm2=texture2D(uWaveFoam,
            gLabP*0.19+vec2(-uTime*0.013,uTime*0.009)).rgb;
          float flecks=smoothstep(0.55,0.92,fm2.r
            +0.20*sin(uTime*1.7+fm2.b*12.56));
          float foam=clamp(crest*0.85+flecks*0.45,0.0,1.0);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.94,0.985,1.0),foam*0.80);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.08,0.42,0.52),
            fm.b*0.28);                                       // chop tint
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.02,0.16,0.30),
            smoothstep(0.55,0.15,fm.g)*0.35);                 // deep troughs
        }
      }`)
    .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,0.34,gLabWet*0.65);   // damp film
      roughnessFactor=mix(roughnessFactor,0.06,gLabPuddle);     // standing water
      if(uKind>1.5&&uKind<2.5) roughnessFactor*=0.55;          // crisp sun path`)
    .replace("#include <normal_fragment_maps>",`#include <normal_fragment_maps>
      normal=normalize(mix(normal,nonPerturbedNormal,gLabPuddle*0.88)); // flat puddle
      if(uKind>1.5&&uKind<2.5){
        // three normal layers, different scale/direction/speed: swell
        // (large, slow) + chop (small, fast, cross-current) + micro
        // detail (chop map re-sampled tiny + rotated). Fine layers fade
        // with distance so they sparkle up close, never shimmer far away.
        float wdist=length(cameraPosition-vLabWP);
        float fineFade=clamp(1.0-wdist/55.0,0.12,1.0);
        vec2 uv1=gLabP*0.045+vec2(uTime*0.0085,uTime*0.0052);
        vec2 uv2=gLabP*0.16+vec2(-uTime*0.021,uTime*0.016);
        vec2 uv3=vec2(gLabP.x*0.62-gLabP.y*0.38,
                      gLabP.x*0.38+gLabP.y*0.62)
                 +vec2(uTime*0.045,-uTime*0.033);
        vec3 n1=texture2D(uWaveSwell,uv1).xyz*2.0-1.0;
        vec3 n2=texture2D(uWaveChop,uv2).xyz*2.0-1.0;
        vec3 n3=texture2D(uWaveChop,uv3).xyz*2.0-1.0;
        vec3 wp=vec3(n1.x*0.80+n2.x*0.50*fineFade+n3.x*0.30*fineFade,0.0,
                     n1.y*0.80+n2.y*0.50*fineFade+n3.y*0.30*fineFade);
        normal=normalize(normal+mat3(viewMatrix)*wp*0.58);
      }`)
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
        if(uKind<0.5) outgoingLight+=vec3(0.26,0.58,0.14)*back*uLightIn*0.34;
        if(uKind>4.5) outgoingLight+=vec3(0.55,0.68,0.95)*back*uLightIn*0.45;
        // water: Schlick Fresnel against the *perturbed* normal, sky
        // gradient reflection, sun glitter path, deep-water absorption.
        // All analytic — no reflection/transmission render pass.
        if(uKind>1.5&&uKind<2.5){
          vec3 wN=normalize(inverseTransformDirection(normal,viewMatrix));
          float ndv=max(dot(vd,wN),0.0);
          float fres=0.02+0.98*pow(1.0-ndv,5.0);             // F0 water ~0.02
          vec3 refl=reflect(-vd,wN);
          vec3 sky=mix(vec3(0.78,0.88,0.97),vec3(0.20,0.46,0.82),
                       pow(clamp(refl.y,0.0,1.0),0.65));
          sky=mix(vec3(0.42,0.55,0.62),sky,smoothstep(-0.08,0.12,refl.y));
          vec3 hv=normalize(normalize(uSunDir)+vd);
          float spec=pow(max(dot(wN,hv),0.0),340.0)*2.6      // glitter path
                    +pow(max(dot(wN,hv),0.0),48.0)*0.28;      // broad sheen
          vec3 deep=vec3(0.012,0.14,0.24)*(0.55+0.45*uLightIn);
          outgoingLight=mix(outgoingLight,deep,(1.0-fres)*0.34);
          outgoingLight+=sky*fres*0.85;
          outgoingLight+=vec3(1.0,0.97,0.90)*spec*(0.35+0.65*fres);
          float caust=pow(labNoise(gLabP*2.6+uTime*0.35),6.0)
                     +pow(labNoise(gLabP*4.7-uTime*0.5),8.0);
          outgoingLight+=vec3(0.5,0.85,0.9)*caust*0.28*(1.0-fres);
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
  m.clearcoat=(key==="water")?Math.min(0.7,s.reflect*0.7)
             :(key==="mud")?Math.min(1,s.reflect):0; // clearcoat = plastic on grass/rock
  m.clearcoatRoughness=0.22;
  // v2.1 perf: NO transmission anywhere. transmission>0 forces Three.js
  // to re-render the whole opaque scene into a transmission target every
  // frame — that was the water lag. Light-in is faked cheaper: opacity +
  // Fresnel shader (water), sheen + backlit wrap (snow/grass/sand).
  m.transmission=0;
  if(key==="water") m.opacity=0.80+s.lightIn*0.18;
  m.sheen=(key==="snow")?s.lightIn:(key==="grass"||key==="sand")?s.lightIn*0.45:0;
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
const shootables=[]; // meshes shots can hit, userData.matKey says what they are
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
    mesh.castShadow=true; mesh.receiveShadow=true; g.add(mesh);
    mesh.userData.matKey=key; shootables.push(mesh); return mesh; };
  // floor (segments so displacement has real 3D depth; v2.1 trimmed
  // counts — 64x64 still displaces smoothly, far fewer vertices)
  add(scaleUV(new THREE.PlaneGeometry(13,13,64,64),1.6,1.6),0,0.02,0,-Math.PI/2);
  // back wall
  add(scaleUV(new THREE.PlaneGeometry(13,6.5,64,32),1.6,0.8),0,3.25,-6.4);
  // curved drum (open cylinder segment you can walk around/inside edge)
  add(scaleUV(new THREE.CylinderGeometry(2.6,2.6,5.2,48,16,true,-0.4,2.4),1.4,0.9),
      -3.9,2.6,-2.2,0,0.5);
  // curved sphere cap
  add(scaleUV(new THREE.SphereGeometry(2.1,40,24,0,Math.PI*2,0,Math.PI*0.62),1.2,0.8),
      4.1,0.1,-2.6);
  // slanted ramp
  add(scaleUV(new THREE.PlaneGeometry(5.4,7.5,32,40),0.8,1.0),3.6,1.55,1.6,-Math.PI/2+0.62);
  // plinth block (sharp edges + top face)
  add(scaleUV(new THREE.BoxGeometry(2.4,1.5,2.4,16,12,16),0.5,0.5),-4.0,0.75,2.4);
  const lab=labelSprite(MAT_DEFS[key].label); lab.position.set(0,7.6,-6.2); g.add(lab);
  scene.add(g);
});
// central ground + walkway
{
  const ground=new THREE.Mesh(scaleUV(new THREE.CircleGeometry(95,72),10,10),MATS.grass.mat);
  ground.rotation.x=-Math.PI/2; ground.position.y=-0.04; ground.receiveShadow=true;
  ground.userData.matKey="grass"; shootables.push(ground);
  scene.add(ground);
  const path=new THREE.Mesh(scaleUV(new THREE.PlaneGeometry(7,52,24,64),1,7),MATS.sand.mat);
  path.rotation.x=-Math.PI/2; path.position.set(0,0.0,-6); path.receiveShadow=true;
  path.userData.matKey="sand"; shootables.push(path);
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
  terr.receiveShadow=true; terr.castShadow=false;
  terr.userData.matKey="grass"; shootables.push(terr);
  scene.add(terr);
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

// Tapered root tubes merged into one geometry per tree.
// Path per root: starts inside the trunk high up (buttress flare),
// arcs outward/down, then runs along the sampled ground surface with
// its belly buried, tip diving under. Cross-section is a flattened
// ellipse (wide, low ridge) tapering to a point.
function buildRoots(seed,x,z,baseY,trunkR,scale,r){
  const verts=[],uvs=[],idx=[];
  const RINGS=10, SIDES=8;
  function addRoot(angle,lenMul,r0,phase){
    const dx=Math.cos(angle), dz=Math.sin(angle);
    const px=-dz, pz=dx;                       // horizontal perpendicular
    // ground drop along this direction decides length (downhill longer)
    const probe=heightAt(x+dx*trunkR*6,z+dz*trunkR*6);
    const drop=baseY-probe;
    const len=trunkR*(6.2+lenMul*2.4)+Math.max(0,drop)*1.5
              -Math.max(0,-drop)*0.9;
    const wiggle=(r()-0.5)*0.55;               // roots snake, not spokes
    const ringStart=[];
    for(let i=0;i<=RINGS;i++){
      const t=i/RINGS;
      const dist=trunkR*0.45+len*Math.pow(t,0.92);
      const sway=Math.sin(t*3.4+phase)*wiggle*trunkR*t;
      const cx=x+dx*dist+px*sway, cz=z+dz*dist+pz*sway;
      const gy=heightAt(cx,cz);
      const rad=r0*Math.pow(1-t,0.72)+0.012;   // taper to a point
      // centre height: high on trunk at t=0 (buttress), easing down to
      // ground+rad*0.30 (belly buried, ridge proud), tip under soil.
      const trunkY=baseY+trunkR*2.5;
      const groundC=gy+rad*0.30;
      let cy;
      if(t<0.30){ const k=t/0.30, e=k*k*(3-2*k);
        cy=lerp(trunkY,Math.max(groundC,baseY+rad*0.2),e); }
      else cy=groundC;
      if(t>0.88) cy=lerp(cy,gy-rad*1.4,(t-0.88)/0.12);  // dive under
      ringStart.push(verts.length/3);
      for(let j=0;j<=SIDES;j++){
        const a=j/SIDES*6.2832;
        // flattened ellipse cross-section, ridge on top
        const ox=px*Math.cos(a)*rad*1.18;
        const oz=pz*Math.cos(a)*rad*1.18;
        const oy=Math.sin(a)*rad*0.78;
        verts.push(cx+ox,cy+oy,cz+oz);
        uvs.push(j/SIDES*2,t*3);
      }
    }
    for(let i=0;i<RINGS;i++) for(let j=0;j<SIDES;j++){
      const a=ringStart[i]+j, b=ringStart[i+1]+j;
      idx.push(a,b,a+1, b,b+1,a+1);
    }
    // tip cap fan
    const last=ringStart[RINGS];
    const tipDist=trunkR*0.45+len*1.06;
    const tx=x+dx*tipDist, tz=z+dz*tipDist;
    const tipI=verts.length/3;
    verts.push(tx,heightAt(tx,tz)-r0*0.9,tz); uvs.push(0.5,3.2);
    for(let j=0;j<SIDES;j++) idx.push(last+j,tipI,last+j+1);
  }
  const nRoots=6+(r()*3|0);                    // 6-8 main roots
  const a0=r()*6.2832;
  for(let i=0;i<nRoots;i++){
    const a=a0+i/nRoots*6.2832+(r()-0.5)*0.5;
    addRoot(a,r(),trunkR*(0.62+r()*0.30),r()*6.2832);
    // secondary rootlet branching off between mains, thinner/shorter
    if(r()<0.65) addRoot(a+0.32+r()*0.25,r()*0.55,
                         trunkR*(0.26+r()*0.14),r()*6.2832);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.Float32BufferAttribute(verts,3));
  geo.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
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
  // REAL 3D ROOTS (v2.2): each root is a tapered tube of geometry
  // arcing out of the trunk and diving into the ground — modelled
  // volume with bark shading, not a flat angled skirt/image. Every
  // ring centre is sampled from heightAt() so roots hug the curvy
  // hill and the slanted bank: top ridge proud of the soil, belly
  // buried, tip underground. Downhill roots grow longer, uphill
  // roots shorter, like a real tree bracing on a slope.
  const rootGeo=buildRoots(seed,x,z,baseY,trunkR,scale,r);
  const roots=new THREE.Mesh(rootGeo,barkMat);
  roots.castShadow=true; roots.receiveShadow=true; g.add(roots);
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
const TREE_SPOTS=[[28,21,1.15],[23.5,17,0.95],[33,18,1.0],[26,26.5,0.9],[31.5,25,1.05],
  [20,22,0.85],[36,23,0.9],[-24,16,1.0],[-28,22,1.1],[-32,15,0.95],[-26,29,0.9],
  [-35,26,1.05],[-21,26,0.85],[12,30,1.0],[-12,32,0.95],[6,36,0.9]];
{ // trees on hill crest/sides (curvy) + bank (slanted) + a few flat
  TREE_SPOTS.forEach((s,i)=>makeTree(1000+i*37,s[0],s[1],s[2]));
}

// ---------- soil simulation (drives grass colour / height / density) ----------
// Grid over the grass field. Each cell: moisture, richness (soil quality),
// health (1 = lush, 0 = trampled/bare), shade (tree canopy).
//  - init: moist in low ground, dry on hill crest + near path, rich in
//    patches, shaded under trees
//  - tick: moisture + health diffuse to neighbours (what grass is next
//    to matters), health recovers where moist/rich, dries where not
//  - interaction: walking + shooting trample health down locally, and
//    diffusion spreads the damage/recovery through neighbouring cells
const SOIL={w:88,h:56,x0:-52,z0:-8,dx:104/88,dz:54/56};
SOIL.moist=new Float32Array(SOIL.w*SOIL.h);
SOIL.rich=new Float32Array(SOIL.w*SOIL.h);
SOIL.health=new Float32Array(SOIL.w*SOIL.h);
SOIL.shade=new Float32Array(SOIL.w*SOIL.h);
{
  const nf=fbmFactory(777), nf2=fbmFactory(778);
  for(let j=0;j<SOIL.h;j++) for(let i=0;i<SOIL.w;i++){
    const x=SOIL.x0+(i+0.5)*SOIL.dx, z=SOIL.z0+(j+0.5)*SOIL.dz, k=j*SOIL.w+i;
    const hgt=heightAt(x,z);
    let shade=0;
    for(const [tx,tz,ts] of TREE_SPOTS){
      const d2=(x-tx)*(x-tx)+(z-tz)*(z-tz);
      shade=Math.max(shade,Math.exp(-d2/(7*ts*ts)));
    }
    SOIL.shade[k]=shade;
    SOIL.moist[k]=clamp01(0.72-hgt*0.11+(nf(x*0.02+0.5,z*0.02+0.5)-0.5)*0.55
      +shade*0.18-(Math.abs(x)<5&&z<18?0.30:0));       // dry near path
    SOIL.rich[k]=clamp01(0.35+nf2(x*0.015+0.5,z*0.015+0.5)*0.8+shade*0.15);
    SOIL.health[k]=clamp01(0.55+SOIL.moist[k]*0.4+SOIL.rich[k]*0.25-shade*0.18);
  }
}
function soilAt(x,z){
  const i=Math.max(0,Math.min(SOIL.w-1,Math.floor((x-SOIL.x0)/SOIL.dx)));
  const j=Math.max(0,Math.min(SOIL.h-1,Math.floor((z-SOIL.z0)/SOIL.dz)));
  const k=j*SOIL.w+i;
  return {moist:SOIL.moist[k],rich:SOIL.rich[k],health:SOIL.health[k],shade:SOIL.shade[k]};
}
function soilTrample(x,z,radius,amount){
  const ci=(x-SOIL.x0)/SOIL.dx, cj=(z-SOIL.z0)/SOIL.dz;
  const ri=Math.ceil(radius/SOIL.dx), rj=Math.ceil(radius/SOIL.dz);
  for(let j=Math.max(0,cj-rj|0);j<Math.min(SOIL.h,cj+rj+1);j++)
    for(let i=Math.max(0,ci-ri|0);i<Math.min(SOIL.w,ci+ri+1);i++){
      const wx=SOIL.x0+(i+0.5)*SOIL.dx, wz=SOIL.z0+(j+0.5)*SOIL.dz;
      const d=Math.hypot(wx-x,wz-z);
      if(d>radius) continue;
      const k=j*SOIL.w+i, fall=1-d/radius;
      SOIL.health[k]=clamp01(SOIL.health[k]-amount*fall);
      SOIL.moist[k]=clamp01(SOIL.moist[k]-amount*0.35*fall); // kicked-up dust dries it
    }
}
const _soilTmp=new Float32Array(SOIL.w*SOIL.h);
function soilTick(){
  const {w,h,moist,rich,health,shade}=SOIL;
  // diffuse moisture to neighbours
  _soilTmp.set(moist);
  for(let j=1;j<h-1;j++) for(let i=1;i<w-1;i++){
    const k=j*w+i;
    const avg=(moist[k-1]+moist[k+1]+moist[k-w]+moist[k+w])*0.25;
    _soilTmp[k]=clamp01(moist[k]+(avg-moist[k])*0.18
      +(0.55-moist[k])*0.012);                            // slow return to normal
  }
  moist.set(_soilTmp);
  // health: recovers where moist+rich, declines where dry; spreads
  _soilTmp.set(health);
  for(let j=1;j<h-1;j++) for(let i=1;i<w-1;i++){
    const k=j*w+i;
    const target=clamp01(0.30+moist[k]*0.55+rich[k]*0.35-shade[k]*0.22);
    const avg=(health[k-1]+health[k+1]+health[k-w]+health[k+w])*0.25;
    _soilTmp[k]=clamp01(health[k]+(target-health[k])*0.03+(avg-health[k])*0.10);
  }
  health.set(_soilTmp);
}
// soil -> blade colour: the heart of the anti-plastic fix
function soilBladeColor(s,r, out){
  // lush moist rich = deep green; dry = straw; trampled = brown;
  // shade = darker blue-green; per-blade jitter on top
  let c=mixc([0.36,0.42,0.16],[0.13,0.42,0.14],s.moist);          // straw->green
  c=mixc(c,[0.08,0.34,0.12],s.rich*0.45);
  c=mixc(c,[0.42,0.32,0.18],(1-s.health)*0.75);                    // trampled brown
  c=mixc(c,[0.10,0.28,0.20],s.shade*0.45);                         // canopy shade
  const j=0.82+r()*0.36;
  out.setRGB(Math.min(1,c[0]*j*1.5),Math.min(1,c[1]*j*1.5),Math.min(1,c[2]*j*1.5));
  return out;
}

// ---------- procedural grass blades (no two alike, no depth texture) ----------
const grassUniforms={uTime:{value:0},uSunDir:labUniforms.uSunDir};
{
  // one tapered, bent blade; per-instance scale/lean/rotation/colour
  // makes every blade different. Flat texture only (vertex gradient),
  // deliberately NO normal/displacement map for phone performance.
  // crossed pair of tapered quads (X from above) — a single flat quad
  // vanishes edge-on and reads flat/plastic; the cross keeps volume
  // from every angle for 2x a tiny vertex count. Still no depth texture.
  const SEG=3, pos=[],col=[],uvA=[],idx=[];
  for(const rot of [0,Math.PI/2]){
    const base=pos.length/3, cs=Math.cos(rot), sn=Math.sin(rot);
    for(let i=0;i<=SEG;i++){
      const t=i/SEG, w=0.05*(1-t*0.92), bend=t*t*0.22;
      for(const sx of [-w,w]){
        pos.push(sx*cs+bend*sn, t, -sx*sn+bend*cs);
        const c=mixc([0.16,0.34,0.12],[0.62,0.82,0.36],t);
        col.push(c[0],c[1],c[2]);
        uvA.push(sx<0?0:1,t);
      }
      if(i<SEG){ const b=base+i*2; idx.push(b,b+1,b+2, b+1,b+3,b+2); }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute("color",new THREE.Float32BufferAttribute(col,3));
  geo.setAttribute("uv",new THREE.Float32BufferAttribute(uvA,2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mat=new THREE.MeshPhysicalMaterial({vertexColors:true,side:THREE.DoubleSide,
    roughness:0.94,metalness:0,sheen:0.25,sheenColor:new THREE.Color(0xaee880),
    sheenRoughness:0.7,emissive:new THREE.Color(0x10260c),emissiveIntensity:0.18});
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
         outgoingLight+=vec3(0.28,0.62,0.15)*back*vGrassT*0.5; }
       #include <opaque_fragment>`);
  };
  const COUNT=9000;
  const inst=new THREE.InstancedMesh(geo,mat,COUNT);
  const r=rng(4242), m4=new THREE.Matrix4(), q=new THREE.Quaternion(),
        e=new THREE.Euler(), v=new THREE.Vector3(), sc=new THREE.Vector3(),
        colr=new THREE.Color();
  // per-blade records so the soil sim can recolour/resize them live
  const blades=[]; // {x,z,y,rot,leanX,leanZ,w,h,jitter}
  let placed=0, guard=0;
  while(placed<COUNT && guard++<COUNT*10){
    const x=(r()-0.5)*104, z=-2+r()*46;
    if(Math.abs(x)<4.2 && z<18) continue;                    // keep path clear
    const soil=soilAt(x,z);
    // density follows the soil: lush moist ground is thick, dry/bare thin
    const density=0.12+0.88*soil.health*(0.35+0.65*soil.moist);
    if(r()>density) continue;
    const y=heightAt(x,z)-0.02;
    const b={x,z,y,rot:r()*6.2832,leanX:(r()-0.5)*0.55,leanZ:(r()-0.5)*0.55,
             w:0.8+r()*0.9,h:0.4+r()*0.9,jitter:r()};
    blades.push(b);
    e.set(b.leanX,b.rot,b.leanZ); q.setFromEuler(e);
    v.set(x,y,z);
    // height from soil: tall where moist/rich/healthy, stunted where dry
    const hScale=b.h*(0.45+0.75*soil.health*(0.5+0.5*soil.moist));
    sc.set(b.w,hScale,b.w);
    m4.compose(v,q,sc); inst.setMatrixAt(placed,m4);
    soilBladeColor(soil,()=>b.jitter,colr);
    inst.setColorAt(placed,colr);
    placed++;
  }
  inst.count=placed; inst.instanceMatrix.needsUpdate=true;
  if(inst.instanceColor) inst.instanceColor.needsUpdate=true;
  inst.receiveShadow=true;
  scene.add(inst);
  // live refresh from soil sim, a rotating slice per tick (cheap)
  let refreshCursor=0;
  window.__refreshGrass=function(slice){
    const n=Math.min(slice||1800,blades.length);
    for(let s=0;s<n;s++){
      const i=(refreshCursor+s)%blades.length, b=blades[i];
      const soil=soilAt(b.x,b.z);
      soilBladeColor(soil,()=>b.jitter,colr);
      inst.setColorAt(i,colr);
      e.set(b.leanX+(1-soil.health)*0.5,b.rot,b.leanZ); q.setFromEuler(e);
      v.set(b.x,b.y,b.z);
      const hScale=b.h*(0.45+0.75*soil.health*(0.5+0.5*soil.moist));
      sc.set(b.w,hScale,b.w);
      m4.compose(v,q,sc); inst.setMatrixAt(i,m4);
    }
    refreshCursor=(refreshCursor+n)%Math.max(1,blades.length);
    inst.instanceMatrix.needsUpdate=true;
    if(inst.instanceColor) inst.instanceColor.needsUpdate=true;
  };
}

// ---------- dynamic particles (snow/sand bursts, splashes, chips) ----------
// One pooled THREE.Points system, CPU simulated: gravity, drag, ground
// bounce/settle, fade. Shooting snow or sand explodes it everywhere;
// mud/water splash, rock chips, grass clippings.
const PMAX=2600;
const pGeo=new THREE.BufferGeometry();
const pPos=new Float32Array(PMAX*3), pCol=new Float32Array(PMAX*3),
      pSize=new Float32Array(PMAX), pAlpha=new Float32Array(PMAX);
pGeo.setAttribute("position",new THREE.BufferAttribute(pPos,3));
pGeo.setAttribute("color",new THREE.BufferAttribute(pCol,3));
pGeo.setAttribute("aSize",new THREE.BufferAttribute(pSize,1));
pGeo.setAttribute("aAlpha",new THREE.BufferAttribute(pAlpha,1));
const pMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,
  vertexColors:true,
  vertexShader:`attribute float aSize; attribute float aAlpha;
    varying vec3 vC; varying float vA;
    void main(){ vC=color; vA=aAlpha;
      vec4 mv=modelViewMatrix*vec4(position,1.0);
      gl_PointSize=aSize*240.0/max(1.0,-mv.z);
      gl_Position=projectionMatrix*mv; }`,
  fragmentShader:`varying vec3 vC; varying float vA;
    void main(){ vec2 d=gl_PointCoord-0.5;
      float a=smoothstep(0.5,0.12,length(d))*vA;
      if(a<0.01) discard;
      gl_FragColor=vec4(vC,a); }`});
const points=new THREE.Points(pGeo,pMat);
points.frustumCulled=false; scene.add(points);
const particles=[]; // {x,y,z,vx,vy,vz,life,maxLife,grav,drag,bounce,groundY,size}
let pCursor=0;
const _pc=new THREE.Color();
function burst(pos,normal,palette,count,speed,spread,opts={}){
  const r=Math.random;
  for(let n=0;n<count;n++){
    const i=pCursor; pCursor=(pCursor+1)%PMAX;
    // direction: mostly along surface normal, cone spread, some radial
    const th=r()*6.2832, ph=Math.acos(1-r()*spread);
    const dx=Math.sin(ph)*Math.cos(th), dy=Math.cos(ph), dz=Math.sin(ph)*Math.sin(th);
    // build basis around normal
    const up=Math.abs(normal.y)<0.9?{x:0,y:1,z:0}:{x:1,y:0,z:0};
    let tx=up.y*normal.z-up.z*normal.y, ty=up.z*normal.x-up.x*normal.z,
        tz=up.x*normal.y-up.y*normal.x;
    const tl=Math.hypot(tx,ty,tz)||1; tx/=tl; ty/=tl; tz/=tl;
    const bx=normal.y*tz-normal.z*ty, by=normal.z*tx-normal.x*tz,
          bz=normal.x*ty-normal.y*tx;
    const sp=speed*(0.35+r()*0.95);
    const vx=(normal.x*dy+tx*dx+bx*dz)*sp,
          vy=(normal.y*dy+ty*dx+by*dz)*sp+(opts.up||0),
          vz=(normal.z*dy+tz*dx+bz*dz)*sp;
    particles[i]={x:pos.x,y:pos.y,z:pos.z,vx,vy,vz,
      life:0,maxLife:(opts.life||1.1)*(0.55+r()*0.8),
      grav:opts.grav!==undefined?opts.grav:9.8,
      drag:opts.drag!==undefined?opts.drag:0.6,
      bounce:opts.bounce!==undefined?opts.bounce:0.25,
      groundY:opts.groundY!==undefined?opts.groundY:pos.y-0.05,
      size:(opts.size||0.09)*(0.6+r()*0.9)};
    _pc.set(palette[(r()*palette.length)|0]);
    const j=0.85+r()*0.3;
    pCol[i*3]=Math.min(1,_pc.r*j); pCol[i*3+1]=Math.min(1,_pc.g*j);
    pCol[i*3+2]=Math.min(1,_pc.b*j);
    pPos[i*3]=pos.x; pPos[i*3+1]=pos.y; pPos[i*3+2]=pos.z;
    pSize[i]=particles[i].size; pAlpha[i]=1;
  }
  pGeo.attributes.color.needsUpdate=true;
}
function stepParticles(dt){
  let any=false;
  for(let i=0;i<PMAX;i++){
    const p=particles[i]; if(!p) continue;
    any=true; p.life+=dt;
    if(p.life>=p.maxLife){ particles[i]=null; pAlpha[i]=0; pPos[i*3+1]=-100; continue; }
    p.vy-=p.grav*dt;
    const dr=Math.max(0,1-p.drag*dt);
    p.vx*=dr; p.vy*=Math.max(0,1-p.drag*0.35*dt); p.vz*=dr;
    p.x+=p.vx*dt; p.y+=p.vy*dt; p.z+=p.vz*dt;
    if(p.y<p.groundY){ // hit ground: bounce small or settle
      p.y=p.groundY;
      if(Math.abs(p.vy)>0.9){ p.vy=-p.vy*p.bounce; p.vx*=0.7; p.vz*=0.7; }
      else { p.vy=0; p.vx*=0.82; p.vz*=0.82; }
    }
    pPos[i*3]=p.x; pPos[i*3+1]=p.y; pPos[i*3+2]=p.z;
    const t=p.life/p.maxLife;
    pAlpha[i]=t<0.7?1:1-(t-0.7)/0.3;
  }
  if(any){ pGeo.attributes.position.needsUpdate=true;
           pGeo.attributes.aAlpha.needsUpdate=true;
           pGeo.attributes.aSize.needsUpdate=true; }
}

// ---------- impact decals (rock cracks, scorch/trample, wet, ripple) ----------
function crackTexture(){
  const c=document.createElement("canvas"); c.width=c.height=256;
  const x=c.getContext("2d"), r=rng(31337);
  x.clearRect(0,0,256,256);
  // radial jagged cracks from centre + concentric fracture arcs
  for(let i=0;i<11;i++){
    let a=i/11*6.2832+(r()-0.5)*0.5, px=128, py=128;
    x.strokeStyle="rgba(24,22,22,0.92)"; x.lineWidth=2.6;
    x.beginPath(); x.moveTo(px,py);
    const segs=5+(r()*4|0);
    for(let s=0;s<segs;s++){
      const len=14+r()*22; a+=(r()-0.5)*0.55;
      px+=Math.cos(a)*len; py+=Math.sin(a)*len;
      x.lineTo(px,py); x.lineWidth=Math.max(0.7,2.6-s*0.45);
    }
    x.stroke();
    // branch crack
    if(r()<0.7){ x.lineWidth=1.1; x.beginPath(); x.moveTo(px,py);
      x.lineTo(px+(r()-0.5)*56,py+(r()-0.5)*56); x.stroke(); }
  }
  for(const rad of [26,48,76]){
    x.strokeStyle="rgba(30,28,28,0.55)"; x.lineWidth=1.4;
    x.beginPath();
    for(let a=0;a<=6.2832;a+=0.35){
      const rr=rad+(r()-0.5)*12;
      const px=128+Math.cos(a)*rr, py=128+Math.sin(a)*rr;
      a===0?x.moveTo(px,py):x.lineTo(px,py);
    }
    x.stroke();
  }
  const g=x.createRadialGradient(128,128,2,128,128,44);
  g.addColorStop(0,"rgba(18,16,16,0.85)"); g.addColorStop(1,"rgba(18,16,16,0)");
  x.fillStyle=g; x.beginPath(); x.arc(128,128,44,0,6.2832); x.fill();
  const t=new THREE.CanvasTexture(c); t.anisotropy=maxAniso; return t;
}
function blobTexture(inner,outer){
  const c=document.createElement("canvas"); c.width=c.height=128;
  const x=c.getContext("2d");
  const g=x.createRadialGradient(64,64,4,64,64,62);
  g.addColorStop(0,inner); g.addColorStop(0.65,outer); g.addColorStop(1,"rgba(0,0,0,0)");
  x.fillStyle=g; x.fillRect(0,0,128,128);
  return new THREE.CanvasTexture(c);
}
const DECAL_TEX={
  crack:crackTexture(),
  trample:blobTexture("rgba(84,62,34,0.85)","rgba(96,78,40,0.45)"),
  wet:blobTexture("rgba(26,20,16,0.80)","rgba(40,32,24,0.40)"),
  crater:blobTexture("rgba(70,58,44,0.55)","rgba(90,76,58,0.30)"),
  snowCrater:blobTexture("rgba(168,192,224,0.65)","rgba(200,218,240,0.35)"),
};
const decals=[]; // {mesh,age,ttl}
const _dq=new THREE.Quaternion(), _dz=new THREE.Vector3(0,0,1);
function addDecal(tex,pos,normal,size,ttl,opacity){
  const m=new THREE.Mesh(new THREE.PlaneGeometry(size,size),
    new THREE.MeshBasicMaterial({map:tex,transparent:true,opacity,
      depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}));
  m.position.copy(pos).addScaledVector(normal,0.025);
  _dq.setFromUnitVectors(_dz,normal); m.quaternion.copy(_dq);
  m.rotateZ(Math.random()*6.2832);
  m.renderOrder=3; scene.add(m);
  decals.push({mesh:m,age:0,ttl,baseOpacity:opacity});
  if(decals.length>90){ const old=decals.shift();
    scene.remove(old.mesh); old.mesh.geometry.dispose(); old.mesh.material.dispose(); }
}
const ripples=[]; // water rings {mesh,age}
function addRipple(pos,normal){
  const m=new THREE.Mesh(new THREE.RingGeometry(0.32,0.42,40),
    new THREE.MeshBasicMaterial({color:0xdff4ff,transparent:true,opacity:0.85,
      depthWrite:false,side:THREE.DoubleSide}));
  m.position.copy(pos).addScaledVector(normal,0.03);
  _dq.setFromUnitVectors(_dz,normal); m.quaternion.copy(_dq);
  m.renderOrder=3; scene.add(m); ripples.push({mesh:m,age:0});
}
function stepDecals(dt){
  for(let i=decals.length-1;i>=0;i--){
    const d=decals[i]; d.age+=dt;
    if(d.age>d.ttl){ scene.remove(d.mesh);
      d.mesh.geometry.dispose(); d.mesh.material.dispose();
      decals.splice(i,1); continue; }
    const fade=d.ttl-d.age<2?(d.ttl-d.age)/2:1;
    d.mesh.material.opacity=d.baseOpacity*fade;
  }
  for(let i=ripples.length-1;i>=0;i--){
    const r=ripples[i]; r.age+=dt;
    const s=1+r.age*5.5; r.mesh.scale.set(s,s,s);
    r.mesh.material.opacity=Math.max(0,0.85-r.age*0.85);
    if(r.age>1.1){ scene.remove(r.mesh);
      r.mesh.geometry.dispose(); r.mesh.material.dispose();
      ripples.splice(i,1); }
  }
}

// ---------- shooting ----------
const raycaster=new THREE.Raycaster();
raycaster.far=160;
let tracer=null, tracerAge=1;
function showTracer(from,to){
  if(tracer){ scene.remove(tracer); tracer.geometry.dispose(); }
  const g=new THREE.BufferGeometry().setFromPoints([from,to]);
  tracer=new THREE.Line(g,new THREE.LineBasicMaterial({
    color:0xffe9a8,transparent:true,opacity:0.9}));
  scene.add(tracer); tracerAge=0;
}
const IMPACT={
  snow:{pal:[0xffffff,0xeaf4ff,0xd6e6f8,0xc4d8f0],count:190,speed:4.6,spread:1.5,
    opts:{life:1.5,grav:6.5,drag:1.1,bounce:0.12,size:0.11,up:1.6}},
  sand:{pal:[0xe8cc96,0xd4ae72,0xf4e2b8,0xb89058],count:210,speed:5.2,spread:1.4,
    opts:{life:1.25,grav:9.8,drag:0.5,bounce:0.3,size:0.085,up:1.9}},
  mud:{pal:[0x5a4230,0x3c2c20,0x70543a],count:130,speed:4.2,spread:1.2,
    opts:{life:1.0,grav:9.8,drag:0.4,bounce:0.08,size:0.10,up:1.4}},
  water:{pal:[0xbfeaff,0x7fd0e8,0xffffff,0x4aa8cc],count:150,speed:4.8,spread:1.1,
    opts:{life:0.95,grav:9.8,drag:0.55,bounce:0.05,size:0.09,up:2.2}},
  rock:{pal:[0xb8b4ae,0x8c8884,0x6c6868,0xd8d4cc],count:90,speed:5.6,spread:1.3,
    opts:{life:1.1,grav:9.8,drag:0.35,bounce:0.45,size:0.07,up:1.2}},
  grass:{pal:[0x5a9a3a,0x7ab84a,0x9a8a4a,0x6a5232],count:120,speed:4.4,spread:1.4,
    opts:{life:1.2,grav:8.5,drag:0.9,bounce:0.15,size:0.09,up:1.7}},
};
function shoot(ndcX=0,ndcY=0){
  raycaster.setFromCamera({x:ndcX,y:ndcY},camera);
  const hits=raycaster.intersectObjects(shootables,false);
  const from=camera.position.clone();
  from.y-=0.14; from.x+=Math.cos(player.yaw)*0.22; from.z-=Math.sin(player.yaw)*0.22;
  if(!hits.length){
    showTracer(from,raycaster.ray.at(60,new THREE.Vector3()));
    return;
  }
  const hit=hits[0], key=hit.object.userData.matKey||"rock";
  const normal=hit.face?hit.face.normal.clone()
    .transformDirection(hit.object.matrixWorld):new THREE.Vector3(0,1,0);
  showTracer(from,hit.point);
  const cfg=IMPACT[key]||IMPACT.rock;
  const groundY=Math.max(0,heightAt(hit.point.x,hit.point.z));
  burst(hit.point,normal,cfg.pal,cfg.count,cfg.speed,cfg.spread,
    Object.assign({},cfg.opts,{groundY:Math.min(groundY,hit.point.y)}));
  if(key==="rock"){
    // cracks appear where shot — bigger each hit near same spot reads
    // as accumulating damage
    addDecal(DECAL_TEX.crack,hit.point,normal,1.5+Math.random()*0.9,26,0.96);
  }else if(key==="snow"){
    addDecal(DECAL_TEX.snowCrater,hit.point,normal,1.7,14,0.9);
  }else if(key==="sand"){
    addDecal(DECAL_TEX.crater,hit.point,normal,1.6,14,0.85);
  }else if(key==="mud"){
    addDecal(DECAL_TEX.wet,hit.point,normal,1.8,16,0.9);
  }else if(key==="water"){
    addRipple(hit.point,normal);
    setTimeout(()=>addRipple(hit.point,normal),140);
  }else if(key==="grass"){
    addDecal(DECAL_TEX.trample,hit.point,normal,2.0,18,0.85);
    soilTrample(hit.point.x,hit.point.z,2.6,0.55);   // sim: damage spreads
    if(window.__refreshGrass) window.__refreshGrass(3600);
  }
  if(navigator.vibrate) navigator.vibrate(12);
}

// ---------- player controls: touch joystick + drag look, WASD, pad ----------
const player={pos:new THREE.Vector3(0,1.7,16),yaw:0,pitch:-0.04,vel:new THREE.Vector3()};
const keysDown={};
addEventListener("keydown",e=>{ keysDown[e.code]=true;
  if(e.code==="KeyY") togglePanel();
  if((e.code==="Space"||e.code==="KeyF")&&!e.repeat){ e.preventDefault(); shoot(); } });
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
{ // drag look anywhere on canvas; a quick tap (no drag) shoots there
  let id=null,lx=0,ly=0,sx=0,sy=0,st=0;
  canvas.addEventListener("pointerdown",e=>{id=e.pointerId;lx=sx=e.clientX;ly=sy=e.clientY;
    st=performance.now(); canvas.setPointerCapture(id);});
  canvas.addEventListener("pointermove",e=>{
    if(e.pointerId!==id) return;
    player.yaw-=(e.clientX-lx)*0.0042;
    player.pitch=Math.max(-1.25,Math.min(1.25,player.pitch-(e.clientY-ly)*0.0042));
    lx=e.clientX; ly=e.clientY;
  });
  const end=e=>{
    if(e.pointerId!==id) return; id=null;
    if(performance.now()-st<260&&Math.hypot(e.clientX-sx,e.clientY-sy)<9){
      shoot((e.clientX/innerWidth)*2-1,-(e.clientY/innerHeight)*2+1);
    }
  };
  canvas.addEventListener("pointerup",end);
  canvas.addEventListener("pointercancel",e=>{if(e.pointerId===id)id=null;});
  const fireBtn=document.getElementById("fireBtn");
  if(fireBtn) fireBtn.addEventListener("pointerdown",e=>{
    e.preventDefault(); shoot(); });
}
function padState(){
  const n=window.__nativePadState;
  if(n && Date.now()-n.t<400) return n;
  const gps=navigator.getGamepads?navigator.getGamepads():[];
  for(const g of gps){ if(g&&g.connected) return {axes:g.axes,
    buttons:g.buttons.map(b=>({pressed:b.pressed,value:b.value}))}; }
  return null;
}
let padYPrev=false, padFirePrev=false, trampleAcc=0;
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
    const fire=!!((pad.buttons[7]&&pad.buttons[7].pressed)||
                  (pad.buttons[5]&&pad.buttons[5].pressed));
    if(fire&&!padFirePrev) shoot();
    padFirePrev=fire;
  }
  const len=Math.hypot(mx,mz); if(len>1){mx/=len;mz/=len;}
  const speed=(keysDown.ShiftLeft||keysDown.ShiftRight)?10.5:5.2;
  const sin=Math.sin(player.yaw), cos=Math.cos(player.yaw);
  // camera forward = (-sin,0,-cos), right = (cos,0,-sin); mz<0 = forward
  player.pos.x+=(mx*cos + mz*sin)*speed*dt;
  player.pos.z+=(-mx*sin + mz*cos)*speed*dt;
  player.pos.x=Math.max(-52,Math.min(52,player.pos.x));
  player.pos.z=Math.max(-40,Math.min(46,player.pos.z));
  // walking tramples the soil sim underfoot (grass browns along your path,
  // then recovers over time through diffusion + regrowth)
  trampleAcc+=dt;
  if(len>0.25&&player.pos.z>-4&&trampleAcc>0.22){
    trampleAcc=0;
    soilTrample(player.pos.x,player.pos.z,1.15,0.10);
  }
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
let last=performance.now(), elapsed=0, soilAcc=0;
function frame(now){
  requestAnimationFrame(frame);
{ const l=document.getElementById("loading"); if(l) l.remove(); }
  const dt=Math.min(0.05,(now-last)/1000); last=now; elapsed+=dt;
  grassUniforms.uTime.value=elapsed; labUniforms.uTime.value=elapsed;
  // water waves live in the shader (swell+chop+foam maps); only a slow
  // albedo drift here — fewer texture matrix updates per frame
  const w=MATS.water;
  w.map.offset.set((elapsed*0.006)%1,(elapsed*0.004)%1);
  stepPlayer(dt);
  stepParticles(dt);
  stepDecals(dt);
  if(tracer&&tracerAge<1){ tracerAge+=dt*7;
    tracer.material.opacity=Math.max(0,0.9*(1-tracerAge));
    if(tracerAge>=1){ scene.remove(tracer); tracer.geometry.dispose();
      tracer.material.dispose(); tracer=null; } }
  // soil simulation tick ~2x/sec + rotating grass refresh slice
  soilAcc+=dt;
  if(soilAcc>0.5){ soilAcc=0; soilTick();
    if(window.__refreshGrass) window.__refreshGrass(1800); }
  renderer.render(scene,camera);
}
requestAnimationFrame(frame);
{ const l=document.getElementById("loading"); if(l) l.remove(); }
