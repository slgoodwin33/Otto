#!/usr/bin/env node
// Builds next/models/body-male.glb (Body › Overview) from the Z-Anatomy adult male, as published on npm in
// @authorod/svitylo-3d-anatomy-data 1.2.0 (CC BY-SA 4.0; credits in next/models/body-male.LICENSE.md).
//   mkdir /tmp/body && cd /tmp/body && npm i --ignore-scripts @authorod/svitylo-3d-anatomy-data@1.2.0 meshoptimizer@0.22
//   node tools/build-body-model.mjs /tmp/body/node_modules next/models/body-male.glb
// What it does: puts every muscle in one of Otto's 13 muscle groups (exercises.primary_muscle) or in "other", adds tendons
// and the bones that show, drops every triangle that can't be seen from outside, simplifies, and writes one mesh and one
// material per group, named after it, so the app can colour and tap a group. Metres, up +Y, front +Z.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [mods, outFile] = process.argv.slice(2);
if (!outFile) { console.error('usage: build-body-model.mjs <node_modules> <out.glb>'); process.exit(1); }
const lib = f => import(pathToFileURL(path.resolve(mods, 'meshoptimizer', f)));
const { MeshoptDecoder } = await lib('meshopt_decoder.module.js');
const { MeshoptSimplifier } = await lib('meshopt_simplifier.module.js');
await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const REL = path.join(mods, '@authorod/svitylo-3d-anatomy-data/releases/1.2.0');
const man = JSON.parse(fs.readFileSync(path.join(REL, 'manifest.json')));

// ───────────── which structure goes where (first match wins; ids without the system and the side) ─────────────
const GROUPS = [
  ['chest', /pectoralis_(major|minor)/],
  ['traps', /part_of_trapezius/],
  ['shoulders', /part_of_deltoid|^supraspinatus/],
  ['back', /^(latissimus_dorsi|rhomboid_|teres_|infraspinatus)/],
  ['lower_back', /^(iliocostalis_(lumborum|thoracis)|longissimus_thoracis|spinalis_thoracis|multifidus_lumborum|quadratus_lumborum)/],
  ['core', /^(rectus_abdominis|external_abdominal_oblique|internal_abdominal_oblique|transversus_abdominis|pyramidalis)/],
  ['triceps', /triceps_brachii|^anconeus/],
  ['biceps', /head_of_biceps_brachii|^brachialis|^coracobrachialis/],
  ['glutes', /^gluteus_|^tensor_fasciae_latae/],
  ['quads', /^(rectus_femoris|vastus_)/],
  ['hamstrings', /biceps_femoris|^semi(membranosus|tendinosus)_muscle/],
  ['calves', /gastrocnemius|^soleus|^plantaris/],
  ['forearms', /flexor_carpi|extensor_carpi|flexor_digitorum_(profundus|superficialis)|^extensor_digitorum_[lr]$|^extensor_digiti_minimi|_indicis|pollicis_long|extensor_pollicis|pronator|^supinator|^brachioradialis|^palmaris_longus/]
];
const SKIP = /bursa|platysma|fascia_|_fascia|septum|tendon_sheath|synovial|fibrous_sheath|laryng|arytenoid|thyro_|pharyng|genioglossus|hyoglossus|palato|^diaphragm|iliopectineal|retinaculum|aponeurosis_of|superficial_transverse|innermost|investing|clavipectoral|transversalis|tarsus|trochlea|tendinous_ring/;
const TENDON = /tendon|linea_alba|aponeurosis|iliotibial|inguinal_ligament|patellar_retinaculum/;
const BONE_SKIP = /incus|malleus|stapes|sinus|cells_of|ethmoid|vomer|palatine|nasal_concha|arytenoid|corniculate/;
function groupOf(sys, id) {
  if (sys === 'skeletal') return BONE_SKIP.test(id) ? null : 'bone';
  if (sys === 'visceral' || sys === 'nervous') return /^(sclera|cornea)/.test(id) ? 'bone' : null;
  if (sys === 'joints') return /patellar_ligament|^articular_capsule_of_knee/.test(id) ? 'tendon' : null;
  if (sys !== 'muscular') return null;
  if (SKIP.test(id) && !/patellar_retinaculum|tensor_fasciae/.test(id)) return null;
  for (const [g, re] of GROUPS) if (re.test(id) && !/_(hand|foot)_|hallucis|capitis|colli/.test(id)) return g;
  return TENDON.test(id) ? 'tendon' : 'other';
}
const meshGroup = new Map(), meshName = new Map();
for (const s of man.structures) for (const m of s.meshes || []) {
  const id = s.id.slice(s.system.length + 1), g = groupOf(s.system, id);
  if (g) { meshGroup.set(m, g); meshName.set(m, id); }
}

// ───────────── read the chunks (meshopt-compressed, quantised) ─────────────
const READ = { 5120: ['getInt8', 1, 127], 5121: ['getUint8', 1, 255], 5122: ['getInt16', 2, 32767], 5123: ['getUint16', 2, 65535], 5125: ['getUint32', 4], 5126: ['getFloat32', 4] };
function readChunk(c) {
  const d = fs.readFileSync(path.join(REL, c.files.standard.path)), jl = d.readUInt32LE(12);
  const g = JSON.parse(d.subarray(20, 20 + jl)), bin = d.subarray(28 + jl);
  const views = g.bufferViews.map(v => {
    const e = v.extensions.EXT_meshopt_compression, out = new Uint8Array(e.count * e.byteStride), o = e.byteOffset || 0;
    MeshoptDecoder.decodeGltfBuffer(out, e.count, e.byteStride, new Uint8Array(bin.subarray(o, o + e.byteLength)), e.mode, e.filter);
    return new DataView(out.buffer);
  });
  const acc = i => {
    const a = g.accessors[i], n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type], [fn, size, max] = READ[a.componentType];
    const stride = g.bufferViews[a.bufferView].byteStride || size * n, out = new Float64Array(a.count * n);
    for (let k = 0; k < a.count; k++) for (let j = 0; j < n; j++) {
      const v = views[a.bufferView][fn]((a.byteOffset || 0) + k * stride + j * size, true);
      out[k * n + j] = a.normalized ? v / max : v;
    }
    return out;
  };
  const node = g.nodes.find(n => n.mesh != null), p = g.meshes[node.mesh].primitives[0], pos = acc(p.attributes.POSITION);
  const t = node.translation || [0, 0, 0], s = node.scale || [1, 1, 1];
  for (let i = 0; i < pos.length; i++) pos[i] = pos[i] * s[i % 3] + t[i % 3];
  return { pos, id: acc(p.attributes._ID), idx: acc(p.indices) };
}

// one welded mesh per structure: { mesh, group, pos: Float32Array, idx: Uint32Array }
const parts = [];
for (const c of man.chunks) {
  if (![...Array(c.meshCount).keys()].some(i => meshGroup.has(c.meshStart + i))) continue;
  const { pos, id, idx } = readChunk(c), tris = new Map();
  for (let i = 0; i < idx.length; i += 3) {
    const m = id[idx[i] * 2];
    if (meshGroup.has(m)) (tris.get(m) || tris.set(m, []).get(m)).push(idx[i], idx[i + 1], idx[i + 2]);
  }
  for (const [m, list] of tris) {
    const key = new Map(), p = [], out = [];
    for (let i = 0; i < list.length; i += 3) {
      const t = [0, 1, 2].map(k => {
        const v = list[i + k] * 3, q = [pos[v], pos[v + 1], pos[v + 2]], s = q.map(x => Math.round(x * 1e5)).join();
        if (!key.has(s)) { key.set(s, p.length / 3); p.push(...q); }
        return key.get(s);
      });
      if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) out.push(...t);
    }
    parts.push({ mesh: m, name: meshName.get(m), group: meshGroup.get(m), pos: new Float32Array(p), idx: new Uint32Array(out) });
  }
}
// Two groups need part of a structure: the lower lats are a flat tendon sheet over the spinal erectors, so there it counts as
// lower back; and the front thigh muscles run on below the kneecap as the patellar ligament, a tendon.
// split(part, f, group): cuts the triangles along f = 0 and moves the side where f > 0 to the group.
const box = re => { const y = parts.filter(p => re.test(p.name)).flatMap(p => [...p.pos.filter((_, i) => i % 3 === 1)]); return [y.reduce((a, b) => Math.min(a, b)), y.reduce((a, b) => Math.max(a, b))]; };
function split(p, f, group) {
  const pos = [...p.pos], val = []; for (let i = 0; i < pos.length; i += 3) val.push(f(pos[i], pos[i + 1], pos[i + 2]));
  const cut = new Map(), stay = [], move = [];
  const mid = (a, b) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    if (!cut.has(k)) { const t = val[a] / (val[a] - val[b]); cut.set(k, pos.length / 3); for (let j = 0; j < 3; j++) pos.push(pos[a * 3 + j] + t * (pos[b * 3 + j] - pos[a * 3 + j])); }
    return cut.get(k);
  };
  for (let i = 0; i < p.idx.length; i += 3) {
    const t = [p.idx[i], p.idx[i + 1], p.idx[i + 2]], up = t.filter(v => val[v] > 0).length;
    if (up === 0 || up === 3) { (up ? move : stay).push(...t); continue; }
    const lone = t.findIndex(v => (val[v] > 0) === (up === 1)), [a, b, c] = [t[lone], t[(lone + 1) % 3], t[(lone + 2) % 3]], ab = mid(a, b), ac = mid(a, c);
    (up === 1 ? move : stay).push(a, ab, ac); (up === 1 ? stay : move).push(ab, b, c, ab, c, ac);
  }
  p.pos = new Float32Array(pos); p.idx = new Uint32Array(stay);
  if (move.length) parts.push({ ...p, group, idx: new Uint32Array(move) });
}
const [, loinTop] = box(/^vertebra_t11$/), [, hipTop] = box(/^sacrum$/), [kneecap] = box(/^patella/);
const loin = (x, y) => 0.058 * Math.sqrt(Math.min(1, Math.max(0, (loinTop - y) / 0.09))) * Math.min(1, Math.max(0.35, 1 - (hipTop - y) / 0.12)) - Math.abs(x) - 0.0005;
for (const p of [...parts]) {
  if (/^latissimus/.test(p.name)) split(p, loin, 'lower_back');
  else if (p.group === 'quads') split(p, (x, y) => kneecap + 0.012 - y, 'tendon');
}
const count = list => list.reduce((s, p) => s + p.idx.length / 3, 0);
console.log(`${parts.length} structures, ${count(parts)} triangles`);

// ───────────── what can be seen from outside: draw everything from many directions into an id buffer ─────────────
const VIEWS = 90, SIZE = 1200, SPAN = 1.95, MID = [0, 0.88, 0];
const start = []; { let n = 0; for (const p of parts) { start.push(n); n += p.idx.length / 3; } }
const seen = new Uint8Array(count(parts));
for (let v = 0; v < VIEWS; v++) {
  const y = 1 - (2 * (v + 0.5)) / VIEWS, r = Math.sqrt(1 - y * y), a = v * Math.PI * (3 - Math.sqrt(5));
  const f = [r * Math.cos(a), y, r * Math.sin(a)];
  const len = Math.hypot(f[0], f[2]) || 1, R = [f[2] / len, 0, -f[0] / len];
  const U = [f[1] * R[2] - f[2] * R[1], f[2] * R[0] - f[0] * R[2], f[0] * R[1] - f[1] * R[0]];
  const depth = new Float32Array(SIZE * SIZE).fill(-1e9), who = new Int32Array(SIZE * SIZE).fill(-1);
  parts.forEach((p, pi) => {
    const n = p.pos.length / 3, sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const q = [p.pos[i * 3] - MID[0], p.pos[i * 3 + 1] - MID[1], p.pos[i * 3 + 2] - MID[2]];
      sx[i] = ((q[0] * R[0] + q[1] * R[1] + q[2] * R[2]) / SPAN + 0.5) * SIZE;
      sy[i] = ((q[0] * U[0] + q[1] * U[1] + q[2] * U[2]) / SPAN + 0.5) * SIZE;
      sz[i] = q[0] * f[0] + q[1] * f[1] + q[2] * f[2];
    }
    for (let t = 0; t < p.idx.length; t += 3) {
      const [A, B, C] = [p.idx[t], p.idx[t + 1], p.idx[t + 2]];
      const area = (sx[B] - sx[A]) * (sy[C] - sy[A]) - (sx[C] - sx[A]) * (sy[B] - sy[A]);
      if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(sx[A], sx[B], sx[C]) - 0.5)), x1 = Math.min(SIZE - 1, Math.floor(Math.max(sx[A], sx[B], sx[C]) - 0.5));
      const y0 = Math.max(0, Math.ceil(Math.min(sy[A], sy[B], sy[C]) - 0.5)), y1 = Math.min(SIZE - 1, Math.floor(Math.max(sy[A], sy[B], sy[C]) - 0.5));
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const X = px + 0.5, Y = py + 0.5;
        const b = ((X - sx[A]) * (sy[C] - sy[A]) - (sx[C] - sx[A]) * (Y - sy[A])) / area;
        const c = ((sx[B] - sx[A]) * (Y - sy[A]) - (X - sx[A]) * (sy[B] - sy[A])) / area;
        if (b < 0 || c < 0 || b + c > 1) continue;
        const z = sz[A] + b * (sz[B] - sz[A]) + c * (sz[C] - sz[A]), k = py * SIZE + px;
        if (z > depth[k]) { depth[k] = z; who[k] = start[pi] + t / 3; }
      }
    }
  });
  for (const w of who) if (w >= 0) seen[w] = 1;
}
// keep what was seen plus two rings around it, so no pinholes open at the edges
parts.forEach((p, pi) => {
  const n = p.idx.length / 3; let keep = seen.slice(start[pi], start[pi] + n);
  for (let ring = 0; ring < 2; ring++) {
    const v = new Uint8Array(p.pos.length / 3);
    for (let t = 0; t < n; t++) if (keep[t]) for (let k = 0; k < 3; k++) v[p.idx[t * 3 + k]] = 1;
    keep = keep.map((x, t) => x || v[p.idx[t * 3]] || v[p.idx[t * 3 + 1]] || v[p.idx[t * 3 + 2]] ? 1 : 0);
  }
  const visible = seen.subarray(start[pi], start[pi] + n).reduce((s, x) => s + x, 0);
  p.idx = visible < 12 ? new Uint32Array(0) : p.idx.filter((_, i) => keep[Math.floor(i / 3)]);
});
console.log(`${count(parts)} triangles can be seen`);

// ───────────── simplify (at most ~1 mm off), then one mesh per group ─────────────
const ERROR = { bone: 0.0012, tendon: 0.0009, other: 0.001 };
const order = [...GROUPS.map(g => g[0]), 'other', 'tendon', 'bone'], meshes = [];
for (const g of order) {
  const P = [], N = [], I = [], names = new Set();
  for (const p of parts) {
    if (p.group !== g || !p.idx.length) continue;
    names.add(p.name.replace(/_[lr]$/, ''));
    const [idx] = MeshoptSimplifier.simplify(p.idx, p.pos, 3, 0, ERROR[g] || 0.0007, ['ErrorAbsolute', 'LockBorder']);
    const nor = new Float64Array(p.pos.length);
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3], q = p.pos;
      const u = [q[b] - q[a], q[b + 1] - q[a + 1], q[b + 2] - q[a + 2]], w = [q[c] - q[a], q[c + 1] - q[a + 1], q[c + 2] - q[a + 2]];
      const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      for (const k of [a, b, c]) for (let j = 0; j < 3; j++) nor[k + j] += x[j];
    }
    const map = new Map();
    for (const i of idx) {
      if (!map.has(i)) {
        map.set(i, P.length / 3);
        const l = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) || 1;
        for (let j = 0; j < 3; j++) { P.push(p.pos[i * 3 + j]); N.push(nor[i * 3 + j] / l); }
      }
      I.push(map.get(i));
    }
  }
  if (!I.length) throw new Error(`nothing visible for ${g}`);
  meshes.push({ g, P, N, I });
  console.log(`${g.padEnd(11)} ${String(I.length / 3).padStart(6)} triangles  ${[...names].join(', ').slice(0, 150)}`);
}

// ───────────── write the GLB (KHR_mesh_quantization: 16-bit positions, 8-bit normals; no decoder needed) ─────────────
const lo = [0, 1, 2].map(j => Math.min(...meshes.map(m => m.P.reduce((s, x, i) => (i % 3 === j && x < s ? x : s), 1e9))));
const hi = [0, 1, 2].map(j => Math.max(...meshes.map(m => m.P.reduce((s, x, i) => (i % 3 === j && x > s ? x : s), -1e9))));
const scale = Math.max(...hi.map((x, j) => x - lo[j])) / 65535, mid = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
const off = [lo[0] - mid[0], 0, lo[2] - mid[2]];   // feet on the floor, centred
const gl = { asset: { version: '2.0', generator: 'otto tools/build-body-model.mjs',
  copyright: 'Adapted from Z-Anatomy (CC BY-SA 4.0), based on BodyParts3D © The Database Center for Life Science. This file: CC BY-SA 4.0.' },
extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
const bufs = []; let at = 0;
const view = (buf, target, stride) => { bufs.push(buf); gl.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: buf.length, target, ...(stride ? { byteStride: stride } : {}) }); at += buf.length; const pad = (4 - (at % 4)) % 4; if (pad) { bufs.push(Buffer.alloc(pad)); at += pad; } return gl.bufferViews.length - 1; };
const BASE = { bone: [0.78, 0.72, 0.6], tendon: [0.72, 0.66, 0.54], other: [0.5, 0.4, 0.36] };   // the app sets its own colours (design tokens)
for (const { g, P, N, I } of meshes) {
  const n = P.length / 3, vb = Buffer.alloc(n * 12), min = [65535, 65535, 65535], max = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
    const q = Math.min(65535, Math.max(0, Math.round((P[i * 3 + j] - lo[j]) / scale)));
    vb.writeUInt16LE(q, i * 12 + j * 2); min[j] = Math.min(min[j], q); max[j] = Math.max(max[j], q);
    vb.writeInt8(Math.round(N[i * 3 + j] * 127), i * 12 + 8 + j);
  }
  const big = n > 65535, ib = Buffer.alloc(I.length * (big ? 4 : 2));
  I.forEach((x, i) => (big ? ib.writeUInt32LE(x, i * 4) : ib.writeUInt16LE(x, i * 2)));
  const v = view(vb, 34962, 12), ix = view(ib, 34963), a = gl.accessors.length;
  gl.accessors.push({ bufferView: v, componentType: 5123, count: n, type: 'VEC3', min, max }, { bufferView: v, byteOffset: 8, componentType: 5120, normalized: true, count: n, type: 'VEC3' },
    { bufferView: ix, componentType: big ? 5125 : 5123, count: I.length, type: 'SCALAR' });
  gl.materials.push({ name: g, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...(BASE[g] || [0.6, 0.5, 0.46]), 1], metallicFactor: 0, roughnessFactor: 0.6 } });
  gl.meshes.push({ name: g, primitives: [{ attributes: { POSITION: a, NORMAL: a + 1 }, indices: a + 2, material: gl.materials.length - 1 }] });
  gl.scenes[0].nodes.push(gl.nodes.length);
  gl.nodes.push({ name: g, mesh: gl.meshes.length - 1, translation: off, scale: [scale, scale, scale] });
}
gl.buffers.push({ byteLength: at });
let js = Buffer.from(JSON.stringify(gl)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
const head = Buffer.alloc(20); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + at, 8); head.writeUInt32LE(js.length, 12); head.write('JSON', 16);
const bh = Buffer.alloc(8); bh.writeUInt32LE(at, 0); bh.write('BIN\0', 4);
fs.writeFileSync(outFile, Buffer.concat([head, js, bh, ...bufs]));
console.log(`${outFile}: ${(fs.statSync(outFile).size / 1e6).toFixed(2)} MB, ${meshes.reduce((s, m) => s + m.I.length / 3, 0)} triangles`);
