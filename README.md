# Texture Lab

Walkable Three.js material test world: grass, mud, water, sand, rock and
snow, each shown on a floor, a wall, curved surfaces and a slanted ramp.
Procedural 1024px albedo + height -> normal + roughness maps with
anisotropy and mipmaps, so textures stay crisp up close and at grazing
angles. Per-material sliders tune 3D depth, roughness, reflect
(light bounce), light-in (transmission/sheen glow) and tile size; values
save on device and can be copied as JSON for use in Sky Bounty.

Trees sit flush on a curvy hill and a slanted bank (root-flare skirts
sample the ground). Procedural grass blades are all different
(size/lean/colour/light) with a flat texture only — no depth map, for
performance.

Packaged like Sky Bounty: WKWebView shell IPA (`com.user.texturelab`),
native controller bridge. Touch joystick + drag look, WASD, gamepad.

Build: `node web/tests.js && python3 web/build.py`, IPA via GitHub Actions.
Apache-2.0.
