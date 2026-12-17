---
name: 3d-scenes
description: Know-how for building and checking 3D scenes and machines in three.js (gears, lifts, vehicles, people riding moving parts). Load before briefing, building or checking any 3D scene.
---
# 3D scenes that are really right

Small models get 3D scenes "right on paper": the numbers in their own layout pass their own tests,
but on screen things pass through each other, drift, or never reach where they should. These rules
come from real runs (Gear City, twice).

## Rules for every 3D scene
1. Expose the scene for checks: `window.__scene = scene` (and the main objects, e.g. `window.__city`).
   Give every important mesh a name (`mesh.name = "gear_a1"`, `"lift_1"`): reports then say which part is wrong.
2. Check what is DRAWN, not the plan: use page_check with `overlaps: true`. It measures every visible
   mesh at its real world position, three times about 1 s apart. Every pair it lists is a real problem
   unless the two meshes are truly one solid piece (then merge or name them as one part).
3. Moving parts: test at several moments (t = 0, 0.4, 1.1, 2.3, 4.7 s), never only at the start.
4. Never write "by design", "intended" or "documented" for something that passes through, floats,
   or does not reach. Fix it, or report it as unfinished.
5. A test that skips the hard case proves nothing: no `continue` for "same axis", "bevel", "decorative",
   no tolerance so wide anything passes. If a case is excluded, say so in the report.

## Gears that really mesh
- Same tooth size (module) for every gear that meshes. Pitch radius r = module x teeth / 2.
  Parallel gears: centre distance = rA + rB exactly. Speed: speedB = -speedA x teethA / teethB.
- Tooth phase: B must put a GAP where A has a tooth. For gears lying flat (mesh rotated
  `rotation.x = -PI/2`, spinning with `rotation.y`), the shape's angle is the NEGATIVE of
  `atan2(dz, dx)`: use `theta = Math.atan2(-(B.z - A.z), B.x - A.x)`, then
  `phaseB = theta + PI + PI/teethB - (phaseA - theta) x teethA/teethB`. A sign slip here makes
  teeth grind on diagonal pairs only, so test pairs that are not on the x or z axis.
- Spin each part about its OWN axis. If a mesh was pre-rotated (an "orient" group), put the spin on
  an outer group and rotate that group about the world axis (flat gear: `rotation.y`).
- Vertical motion between layers, pick one that is real:
  a. Stacked gears on one vertical shaft (same speed) - simplest, always correct.
  b. Bevel pair: two CONE-shaped gears whose axes cross at one point; each gear's face sits one pitch
     radius of the OTHER gear away from that point, so they touch only along one line. Never two flat
     discs through the same centre - that is two discs passing through each other.
  c. Rack and pinion or a chain for a lift.
- Shafts and axles must not pass through other gears: keep axles out of other gears' discs.

## Lifts, elevators, things that travel
- Write down the travel range from the layout: lowest y = ground level top, highest y = the top
  level's surface. Check both ends with numbers (e.g. `lift.minY <= 0.5 && lift.maxY >= LAYER_Y.top`).
- The lift is moved by its driver (rack/pinion/cable speed), not its own made-up timer.

## Riders (people, cars, shops on moving platforms)
- Add them as children of the moving part's spin group so they move with it.
- Keep them on the surface: their base y = platform top. Keep them clear of other gears' paths:
  a big upright gear or ring crossing a platform will cut through riders on it.
- People and cars on one platform: give each its own lane radius, so they do not walk through each other.

## Checking (checker)
- ONE page_check run with: `overlaps: true`, a screenshot you look at, and `checks` for the numbers
  (centre distances, speeds, travel range). For a Node-safe layout file, a probe script can also call
  `findOverlaps(scene)` from the Memory System's `system/tools/overlap-probe.mjs` at several moments.
- Any overlap pair, floating part, or travel range that falls short = FAIL, whatever the notes say.
