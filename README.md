# Texture Lab

Walkable Three.js material test world: grass, mud, water, sand, rock and
snow, each shown on a floor, a wall, curved surfaces and a slanted ramp.
Procedural 1024px albedo + height -> normal + roughness + cavity AO maps
with anisotropy and mipmaps, so textures stay crisp up close and at
grazing angles. Per-material sliders tune 3D depth, roughness, reflect
(light bounce), light-in (transmission/sheen glow), tile size, wetness
and glint; values save on device and can be copied as JSON for Sky Bounty.

Trees sit flush on a curvy hill and a slanted bank — roots are real
tapered 3D tubes arcing out of the trunk and diving into sampled
ground, longer downhill, shorter uphill. Procedural grass blades are all different
(size/lean/colour/light) with a flat texture only — no depth map, for
performance — plus backlit translucency so sun through blades glows.

Packaged like Sky Bounty: WKWebView shell IPA (`com.user.texturelab`),
native controller bridge. Touch joystick + drag look, WASD, gamepad.

Build: `node web/tests.js && python3 web/build.py`, IPA via GitHub Actions.
Apache-2.0.

## v2.0 — researched techniques, copied within phone budget

Researched how shipped games/engines do each material, then implemented
the cheap core of each in one shared shader layer (`enhanceMaterial`)
plus richer baked maps. No extra render passes.

- **All / terrain (Unreal landscape, Horizon terrain):** macro variation
  noise multiplied over albedo to break tiling repetition; multi-scale
  detail (macro shape, meso facets, micro grain baked into the normal);
  cavity AO from height so hollows/cracks darken.
  https://forums.unrealengine.com/t/how-i-made-a-landscape-material/43518
  https://tomjacobs101.artstation.com/projects/PeBY5Z
- **Mud / wet ground (RDR2 wetness, PBR wet-surface model):** three
  staged states, not one slider look — damp porous darkening (albedo
  toward its square, richer not black), a smoother film (roughness
  drops), then flat puddles (roughness 0.06, normal flattened to the
  surface, clearcoat). Wetness mask from world noise so it pools in
  patches.
  https://craftpbr.com/guides/wet-surface-materials
  https://www.shaderic.com/projects/realistic_material_wetness/
- **Water (Horizon Forbidden West, standard game water):** dual
  counter-scrolling normal layers at different rates/scales, Fresnel
  (mirror at grazing angles, see-through looking down), transmission,
  foam flecks on crests, caustic sparkle. No planar reflection pass —
  environment map + Fresnel stands in, phone-cheap.
  https://www.gamesradar.com/horizon-forbidden-west-dev-explains-why-its-water-looks-so-unbelievably-good/
  https://normalmap.ai/learn/water-normal-map-flow-shader-guide/
- **Snow (RDR2 / Crysis lineage):** soft drift normals, blue subsurface
  shadow + backlit wrap glow, and hashed crystal glints — per-cell
  facet normals that twinkle as view/sun move, two scales cross-faded
  by distance so sparkle neither shimmers nor dies a few metres out.
  https://www.digitalfoundry.net/features/the-evolution-of-snow-rendering-in-decades-of-pc-games
- **Sand (Horizon sand/snow terrain work, granular research):** macro
  wind ripples in normal/displacement plus micro grain glints — sparse
  near-zero-roughness specks in the roughness map and hashed glints,
  so grains catch low sun instead of reading as clay. Wet sand darkens
  and smooths via the same wetness model as mud.
  https://cosindra.ai/guides/ue5-materials/sand
  https://la.disneyresearch.com/publication/multi-scale-modeling-and-rendering-of-granular-materials/
- **Rock (cliff PBR / triplanar practice):** macro strata, meso crack
  facets, micro grain detail normal; cavity AO + moss only in hollows;
  world-axis projection choice in the shader layer so detail/wetness
  do not stretch on walls and slopes.
  https://normalmap.ai/learn/rock-texture-seamless-pbr-guide/
  https://fragmentshack.com/posts/triplanar-mapping/
- **Grass (CryEngine vegetation shader):** delighted (shadow-free)
  albedo with thatch/dirt patches, waxy lower roughness on blades vs
  matte dirt, sheen, and transmittance — light through blades when
  looking toward the sun, on both the ground texture and the instanced
  procedural blades.
  https://www.cryengine.com/docs/static/engines/cryengine-5/categories/23756816/pages/29449329

## v2.1 — shootable materials, soil-sim grass, faster water

Device feedback on v2.0, addressed:

- **Dynamic particles:** pooled CPU particle system (2,600 particles,
  gravity/drag/ground bounce/settle/fade). Shoot snow or sand and it
  explodes everywhere; mud/water splash, rock chips, grass clippings.
  Shoot with tap, FIRE button, Space/F, or gamepad RT/RB. Crosshair
  added. Water also gets expanding ripple rings.
- **Grass anti-plastic:** a soil simulation grid (moisture / richness /
  health / tree shade) drives blade colour, height and density — moist
  rich soil is deep green and tall, dry ground is straw and stunted,
  shade is darker blue-green. Moisture and health diffuse to
  neighbouring cells each tick, so what grass is next to matters.
  Walking and shooting trample health down (brown patch, kicked dust
  dries the soil), then it recovers through diffusion + regrowth.
  Blades are crossed quads now (volume from every angle, still no
  depth texture), ground texture gets soil-patch tinting in shader,
  clearcoat/sheen cut so it stops reading as plastic.
- **Rock:** cracks removed from the base texture (facet shading only).
  Shooting rock spawns a radial crack decal at the exact impact point
  plus stone chips; repeated hits accumulate visible damage.
- **Water lag fix:** root cause was `transmission > 0`, which makes
  Three.js re-render the whole opaque scene into a transmission target
  every frame (snow had it too). Transmission is now 0 everywhere;
  light-in is faked with opacity + Fresnel. Also pixel-ratio cap
  2 -> 1.75, anisotropy cap 8, trimmed bay geometry segment counts.
- **Water look:** three procedural tileable 512px maps determine the
  waves together — swell normal (large, slow), chop normal (small,
  fast, cross-current), foam mask (crest foam + sparkle) — sampled in
  the shader at different scales/directions/speeds, plus vertex
  undulation so the surface itself moves.

## v2.2 — higher-quality water, real 3D tree roots

- **Water:** wave normal maps up from 512px to 1024px (crisper close
  up; sampling cost unchanged, generation kept fast with two-octave
  noise). Third micro-detail normal layer (chop map re-sampled tiny
  and rotated, distance-faded against shimmer). Layered foam: crest
  lace + fine flecks + deep-trough tinting. Analytic sky-gradient
  reflection with Schlick Fresnel (F0 0.02) against the perturbed
  normal, sun glitter path (tight 340-power specular + broad sheen),
  deep-water absorption looking down, dual caustic flecks, lower
  roughness for a crisp sun path. Still NO transmission/reflection
  render pass — the v2.1 FPS fix stands.
- **Tree roots:** the flat root-flare skirt is gone. Each tree grows
  6-8 main roots plus thinner secondary rootlets, each a tapered
  tube of real geometry (flattened-ellipse cross-section, ridge on
  top) arcing out of the trunk as a buttress, running along ground
  sampled from `heightAt()` with its belly buried, tip diving under
  the soil. Roots snake instead of spoking, grow longer downhill
  and shorter uphill on the slanted bank, and shade/cast shadows
  with the bark material like the trunk.
