// =====================================================================================
//  Overlap probe for 3D scenes (three.js): finds solid objects that pass THROUGH each other.
//
//  Why: small AI models write their own tests from their own layout numbers ("distance between
//  gears = r1 + r2") and then call real problems "by design". This probe looks at what is
//  actually drawn: every visible mesh, at its real place in the world after all rotations, and
//  reports the pairs whose solids cut into each other. Touching (a shop standing on a gear, two
//  gear teeth just meeting) is NOT reported; cutting through is. Unnamed meshes under the same
//  small parent count as parts of one object and are not compared. Give meshes names
//  (mesh.name = "gear_a1") so the report can say which ones collide.
//
//  Use it in two ways:
//   - page_check with `overlaps: true` (the page must expose its scene: window.__scene = scene).
//     It checks twice, about 1.5 s apart, so moving parts that collide are caught too.
//   - In a Node test:  import { findOverlaps } from "<Memory System>/system/tools/overlap-probe.mjs"
//     then build the scene with three.js, set the moving parts to a few moments in time and call
//     findOverlaps(scene) at each one.
//
//  No imports and no three.js needed: it reads matrixWorld and geometry arrays directly, so the
//  same text can be sent into a web page.
// =====================================================================================

export function findOverlaps(root, opts) {
  opts = opts || {}
  const SAMPLES = opts.samples || 1000         // surface points tried per mesh
  const MIN_HITS = opts.minHits || 3           // fewer points inside than this = just touching / noise
  const ignore = opts.ignore || []             // names (or parts of names) to leave out, e.g. ["ground", "sky"]
  const maxMeshes = opts.maxMeshes || 400
  if (!root || typeof root.traverse !== "function") return { error: "no scene given (expose it: window.__scene = scene)" }
  if (typeof root.updateMatrixWorld === "function") root.updateMatrixWorld(true)

  function shown(o) { for (let p = o; p; p = p.parent) if (p.visible === false) return false; return true }
  function label(o) {
    for (let p = o; p; p = p.parent) if (p.name) return p === o ? p.name : p.name + (o.name ? "/" + o.name : "")
    return (o.type || "Mesh") + "#" + o.id
  }

  const meshes = [], skipped = []
  function mul(a, b) {                       // 4x4 column-major: a * b
    const r = new Array(16)
    for (let c = 0; c < 4; c++) for (let rI = 0; rI < 4; rI++) {
      r[c * 4 + rI] = a[rI] * b[c * 4] + a[4 + rI] * b[c * 4 + 1] + a[8 + rI] * b[c * 4 + 2] + a[12 + rI] * b[c * 4 + 3]
    }
    return r
  }
  function add(o, name, e, part) {
    const g = o.geometry, pos = g && g.attributes && g.attributes.position
    if (!pos || !pos.array) return
    if (meshes.length >= maxMeshes) { skipped.push(name + " (too many meshes)"); return }
    const a = pos.array, st = pos.data ? pos.data.stride : pos.itemSize, off = pos.offset || 0
    const nv = pos.count, w = new Float64Array(nv * 3)
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    for (let i = 0; i < nv; i++) {
      const x = a[i * st + off], y = a[i * st + off + 1], z = a[i * st + off + 2]
      const X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14]
      w[i * 3] = X; w[i * 3 + 1] = Y; w[i * 3 + 2] = Z
      if (X < box[0]) box[0] = X; if (Y < box[1]) box[1] = Y; if (Z < box[2]) box[2] = Z
      if (X > box[3]) box[3] = X; if (Y > box[4]) box[4] = Y; if (Z > box[5]) box[5] = Z
    }
    const idx = g.index ? g.index.array : null
    const nt = idx ? Math.floor(idx.length / 3) : Math.floor(nv / 3)
    const tri = new Float64Array(nt * 9)
    for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
      const v = idx ? idx[t * 3 + k] : t * 3 + k
      tri[t * 9 + k * 3] = w[v * 3]; tri[t * 9 + k * 3 + 1] = w[v * 3 + 1]; tri[t * 9 + k * 3 + 2] = w[v * 3 + 2]
    }
    const ext = [box[3] - box[0], box[4] - box[1], box[5] - box[2]]
    if (!(ext[0] + ext[1] + ext[2] > 0) || nt < 4) return          // flat sprite / line-like: not a solid
    meshes.push({ name, part, tri, nt, box, thin: Math.min(ext[0], ext[1], ext[2]), diag: Math.hypot(ext[0], ext[1], ext[2]) })
  }

  // ---- collect meshes (world-space triangles + box)
  root.traverse((o) => {
    if (!o.isMesh) return
    const name = label(o)
    if (o.isSkinnedMesh) { skipped.push(name + " (animated skin)"); return }
    if (!shown(o)) return
    if (ignore.some((s) => name.toLowerCase().includes(String(s).toLowerCase()))) return
    // Unnamed meshes that share a small parent are parts of ONE object (a car body and its wheels,
    // a shop's walls and roof): they may overlap on purpose and are not compared with each other.
    const par = o.parent, sibs = par ? par.children.filter((c) => c.isMesh).length : 0
    const part = !o.name && par && sibs <= 12 ? par : null
    if (o.isInstancedMesh) {                  // each copy (a walker, a tree) is checked on its own
      const n = Math.min(o.count, 64), im = o.instanceMatrix && o.instanceMatrix.array
      if (!im) return
      if (o.count > 64) skipped.push(name + ` (only the first 64 of ${o.count} copies checked)`)
      for (let i = 0; i < n; i++) add(o, name + "#" + i, mul(o.matrixWorld.elements, Array.from(im.slice(i * 16, i * 16 + 16))), null)
      return
    }
    add(o, name, o.matrixWorld.elements, part)
  })

  // ---- surface samples (area-weighted, fixed random seed so results repeat)
  let seed = 12345
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  for (const m of meshes) {
    const T = m.tri, areas = new Float64Array(m.nt)
    let sum = 0
    for (let t = 0; t < m.nt; t++) {
      const o = t * 9
      const ux = T[o + 3] - T[o], uy = T[o + 4] - T[o + 1], uz = T[o + 5] - T[o + 2]
      const vx = T[o + 6] - T[o], vy = T[o + 7] - T[o + 1], vz = T[o + 8] - T[o + 2]
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx
      sum += Math.hypot(cx, cy, cz) / 2; areas[t] = sum
    }
    m.samples = []
    if (!(sum > 0)) continue
    for (let s = 0; s < SAMPLES; s++) {
      const r = rnd() * sum
      let lo = 0, hi = m.nt - 1
      while (lo < hi) { const mid = (lo + hi) >> 1; if (areas[mid] < r) lo = mid + 1; else hi = mid }
      const o = lo * 9
      let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v }
      const ux = T[o + 3] - T[o], uy = T[o + 4] - T[o + 1], uz = T[o + 5] - T[o + 2]
      const vx = T[o + 6] - T[o], vy = T[o + 7] - T[o + 1], vz = T[o + 8] - T[o + 2]
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl
      m.samples.push([T[o] + u * ux + v * vx, T[o + 1] + u * uy + v * vy, T[o + 2] + u * uz + v * vz, nx, ny, nz])
    }
  }

  // ---- inside test: odd number of crossings along two different rays
  const DIRS = [[0.5773, 0.5774, 0.5775], [-0.2673, 0.5345, -0.8018]]
  function crossings(m, px, py, pz, d) {
    const T = m.tri; let n = 0
    for (let t = 0; t < m.nt; t++) {
      const o = t * 9
      const e1x = T[o + 3] - T[o], e1y = T[o + 4] - T[o + 1], e1z = T[o + 5] - T[o + 2]
      const e2x = T[o + 6] - T[o], e2y = T[o + 7] - T[o + 1], e2z = T[o + 8] - T[o + 2]
      const hx = d[1] * e2z - d[2] * e2y, hy = d[2] * e2x - d[0] * e2z, hz = d[0] * e2y - d[1] * e2x
      const det = e1x * hx + e1y * hy + e1z * hz
      if (det > -1e-12 && det < 1e-12) continue
      const f = 1 / det, sx = px - T[o], sy = py - T[o + 1], sz = pz - T[o + 2]
      const u = f * (sx * hx + sy * hy + sz * hz); if (u < 0 || u > 1) continue
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x
      const v = f * (d[0] * qx + d[1] * qy + d[2] * qz); if (v < 0 || u + v > 1) continue
      if (f * (e2x * qx + e2y * qy + e2z * qz) > 1e-9) n++
    }
    return n
  }
  function inBox(m, x, y, z) { const b = m.box; return x > b[0] && x < b[3] && y > b[1] && y < b[4] && z > b[2] && z < b[5] }
  function inside(m, x, y, z) {
    if (!inBox(m, x, y, z)) return false
    return (crossings(m, x, y, z, DIRS[0]) & 1) === 1 && (crossings(m, x, y, z, DIRS[1]) & 1) === 1
  }
  // A point on A's surface counts as "in B" only if it is inside B on BOTH sides of A's surface
  // (a little in and a little out). A part resting on B only touches B with one side: not counted.
  function hitsInto(A, B) {
    const eps = Math.max(1e-6, Math.min(0.02 * Math.min(A.diag, B.diag), 0.3 * Math.min(A.thin || Infinity, B.thin || Infinity) || 1e-3))
    let n = 0
    for (const s of A.samples) {
      if (!inBox(B, s[0], s[1], s[2])) continue
      if (inside(B, s[0] + s[3] * eps, s[1] + s[4] * eps, s[2] + s[5] * eps) &&
          inside(B, s[0] - s[3] * eps, s[1] - s[4] * eps, s[2] - s[5] * eps)) n++
    }
    return n
  }

  const pairs = []
  for (let i = 0; i < meshes.length; i++) for (let j = i + 1; j < meshes.length; j++) {
    const A = meshes[i], B = meshes[j], a = A.box, b = B.box
    if (A.part && A.part === B.part) continue
    if (a[3] <= b[0] || b[3] <= a[0] || a[4] <= b[1] || b[4] <= a[1] || a[5] <= b[2] || b[5] <= a[2]) continue
    const n = hitsInto(A, B) + hitsInto(B, A)
    if (n >= MIN_HITS) pairs.push({ a: A.name, b: B.name, hits: n, share: +(n / (A.samples.length + B.samples.length)).toFixed(3) })
  }
  pairs.sort((p, q) => q.hits - p.hits)
  return { meshes: meshes.length, pairs, skipped }
}

// One-line-per-pair text for reports.
export function describeOverlaps(r) {
  if (!r || r.error) return "overlap check: " + ((r && r.error) || "no result")
  const lines = [`overlap check: ${r.meshes} solid meshes, ${r.pairs.length} pair(s) passing through each other`]
  for (const p of r.pairs.slice(0, 25)) lines.push(`  - ${p.a} <-> ${p.b}: ${p.hits} test points inside (${Math.round(p.share * 100)}% of the surface)`)
  if (r.pairs.length > 25) lines.push(`  ... and ${r.pairs.length - 25} more`)
  if (r.skipped && r.skipped.length) lines.push(`  not checked: ${r.skipped.slice(0, 8).join(", ")}${r.skipped.length > 8 ? " ..." : ""}`)
  return lines.join("\n")
}
