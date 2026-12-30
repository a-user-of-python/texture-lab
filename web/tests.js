// Logic/invariant tests: node web/tests.js
const fs = require("fs"), assert = require("assert");
const src = fs.readFileSync(__dirname + "/lab.js", "utf8");
new Function(src.replace('"use strict";', "")); // syntax check (not run)
// extract MAT_DEFS + PARAMS and evaluate them alone
const head = src.slice(src.indexOf("const MAT_DEFS"), src.indexOf("const STORE_KEY"));
const { MAT_DEFS, PARAMS } = new Function(head + ";return {MAT_DEFS,PARAMS};")();
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("ok -", m); };
ok(Object.keys(MAT_DEFS).join() === "grass,mud,water,sand,rock,snow", "six materials");
for (const k in MAT_DEFS) for (const [pk,,lo,hi] of PARAMS)
  ok(MAT_DEFS[k][pk] >= lo && MAT_DEFS[k][pk] <= hi, `${k}.${pk} in range`);
ok(MAT_DEFS.water.reflect > MAT_DEFS.rock.reflect, "water reflects most");
ok(MAT_DEFS.water.lightIn > MAT_DEFS.mud.lightIn, "water lets light through");
ok(MAT_DEFS.rock.depth >= MAT_DEFS.snow.depth, "rock deepest");
for (const needle of ["normalCanvas","displacementMap","anisotropy","LinearMipmapLinearFilter",
  "transmission","clearcoat","sheen","heightAt(cx,cz)","InstancedMesh","setColorAt",
  "localStorage","__nativePadState","roundRect","labelSprite","aoMap","aoCanvas",
  "detailHeight","enhanceMaterial","gLabPuddle","labFbm","uGlint","uWet",
  "nonPerturbedNormal","customProgramCacheKey","vGrassT"])
  ok(src.includes(needle), "has " + needle);
ok(!/grass[\s\S]{0,200}normalMap/.test(src.split("procedural grass blades")[1].split("COUNT")[0]),
   "grass blades: no normal/depth texture");
ok((src.match(/add\(scaleUV/g) || []).length >= 6, "floor/wall/curved/slanted per bay");
const html = fs.readFileSync(__dirname + "/index.html", "utf8");
ok(html.includes("Texture Lab v2.2") && html.includes('id="tune"'), "UI present");
ok(html.includes('id="fireBtn"') && html.includes('id="cross"'), "shoot UI present");
// v2.1 features
for (const needle of ["makeWaveMaps","uWaveSwell","uWaveChop","uWaveFoam",
  "waveHeightField","soilTick","soilTrample","soilBladeColor","soilAt",
  "__refreshGrass","burst(","stepParticles","addDecal","crackTexture",
  "addRipple","function shoot","shootables","IMPACT","m.transmission=0"])
  ok(src.includes(needle), "v2.1 has " + needle);
ok(!src.includes("m.transmission=(key"), "no transmission pass (water lag fix)");
ok(!src.includes("cracks\n    ctx.strokeStyle=\"rgba(38,36,38"), "rock base texture: no baked cracks");
ok(src.includes("NO baked cracks"), "rock cracks only on impact");
ok(src.includes("crossed pair"), "grass blades crossed, not flat");
ok(src.includes("soil.health"), "grass density/height from soil sim");
ok((src.match(/soilTrample\(/g)||[]).length>=3, "trample from shots + walking");
ok(MAT_DEFS.snow.glint > MAT_DEFS.mud.glint, "snow glints, mud does not");
ok(MAT_DEFS.mud.wet > MAT_DEFS.sand.wet, "mud wettest ground");
ok(PARAMS.some(p=>p[0]==="wet") && PARAMS.some(p=>p[0]==="glint"), "wet+glint sliders");
console.log(n + " tests passed");

// v2.2: higher-quality water, real 3D roots
for (const needle of ["buildRoots","addRoot","taper to a point",
  "downhill longer","belly buried","tip cap fan","secondary rootlet",
  "const WS=1024","fineFade","uv3","Schlick Fresnel","glitter path",
  "inverseTransformDirection","sky=mix","layered foam","deep troughs",
  "crisp sun path"])
  ok(src.includes(needle), "v2.2 has " + needle);
ok(!src.includes("root flare skirt"), "flat root skirt removed");
ok(!src.includes("const skirt="), "no skirt mesh");
ok((src.match(/addRoot\(/g)||[]).length>=3, "main roots + rootlets");
ok(src.includes("m.transmission=0"), "water quality without transmission pass");
console.log("v2.2 checks passed");
