// 3D model viewer and the "3D model" block on asset and place records (Samuel, Dec 17).
// Tap a feature on the map → its record → View 3D model. One viewer for every model (the car, the
// farmhouse…). Google <model-viewer> (Three.js inside) is loaded the first time a model opens.
// Models live in the private `models` bucket as one self-contained file: .glb, or a .gltf with its
// buffers and images embedded.
import { h, clear, toast, icon } from '../util.js';
import { select, insert, update, uploadFile, downloadBlob, removeFile, currentUser } from '../api.js';
import { MODEL_VIEWER_URL } from '../config.js';

const MAX_BYTES = 50 * 1024 * 1024;   // the bucket's per-file limit
let libReady = null;
export const loadLib = () => (libReady ||= import(MODEL_VIEWER_URL).then(() => customElements.whenDefined('model-viewer')));

const mb = n => n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

// Check a file before uploading. Returns an error message or null.
export async function checkModelFile(file) {
  if (!/\.(glb|gltf)$/i.test(file.name)) return 'Use a .glb file (or a .gltf with everything embedded).';
  if (file.size > MAX_BYTES) return `This file is ${mb(file.size)}; the limit is 50 MB. Export it with Draco or texture compression.`;
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (/\.glb$/i.test(file.name) && String.fromCharCode(...head) !== 'glTF') return 'This is not a binary glTF (.glb) file.';
  if (/\.gltf$/i.test(file.name)) {
    try {
      const g = JSON.parse(await file.text());
      const external = [...(g.buffers || []), ...(g.images || [])].some(x => x.uri && !x.uri.startsWith('data:'));
      if (external) return 'This .gltf points at separate files (.bin, textures). Export it as one .glb instead.';
    } catch { return 'This .gltf file could not be read.'; }
  }
  return null;
}

// A model's file as an object URL, downloaded once per session (the Vehicle page and the map show the same model).
const urls = new Map();
export function modelUrl(model) {
  if (!urls.has(model.file_path)) {
    const p = downloadBlob('models', model.file_path).then(b => URL.createObjectURL(b.type ? b : new Blob([b], { type: 'model/gltf-binary' })));
    p.catch(() => urls.delete(model.file_path));   // try again next time
    urls.set(model.file_path, p);
  }
  return urls.get(model.file_path);
}

// ───────────── Viewer ─────────────
// onLoad(modelViewer): the caller's own finishing touches once the model shows (Body colours its muscles)
export async function openViewer(model, { onLoad } = {}) {
  const dlg = h('dialog.viewer3d', { 'aria-labelledby': 'v3dTitle' });
  const status = h('p.v3d-status', { role: 'status' }, 'Loading 3D viewer…');
  const close = () => dlg.close();
  const head = h('div.v3d-head',
    h('div', h('h2#v3dTitle', model.name), h('p.muted', [model.code, mb(model.file_bytes)].filter(Boolean).join(' · '))),
    h('span.spacer'),
    h('button.btn.ghost.sm', { type: 'button', id: 'v3dReset', disabled: true }, 'Reset view'),
    h('button.icon-btn', { type: 'button', 'aria-label': 'Close 3D model', onClick: close }, icon('close', 18)));
  const stage = h('div.v3d-stage', status);
  dlg.append(head, stage, h('p.v3d-hint.muted', 'Drag to turn · pinch or scroll to zoom · two fingers or right-drag to move'));
  document.body.append(dlg);
  let url = null;
  const ctl = new AbortController();
  dlg.addEventListener('close', () => { ctl.abort(); if (url) URL.revokeObjectURL(url); dlg.remove(); });
  dlg.showModal();

  try {
    const [blob] = await Promise.all([downloadBlob('models', model.file_path, { signal: ctl.signal }), loadLib()]);
    url = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: 'model/gltf-binary' }));
    status.textContent = 'Loading model…';
    const mv = document.createElement('model-viewer');
    Object.entries({ src: url, alt: `3D model of ${model.name}`, 'camera-controls': '', 'touch-action': 'none',
      'shadow-intensity': '1', exposure: '1', 'environment-image': 'neutral', 'interaction-prompt': 'none',
      ar: '', 'ar-modes': 'webxr quick-look' }).forEach(([k, v]) => mv.setAttribute(k, v));
    mv.append(h('button.btn.primary.sm.v3d-ar', { slot: 'ar-button', type: 'button' }, 'View in your space'));
    mv.addEventListener('load', () => {
      status.remove();
      onLoad?.(mv);
      const reset = dlg.querySelector('#v3dReset');
      reset.disabled = false;
      reset.onclick = () => { mv.cameraOrbit = 'auto auto auto'; mv.cameraTarget = 'auto auto auto'; mv.fieldOfView = 'auto'; mv.jumpCameraToGoal(); };
      dlg.dataset.loaded = 'true';
    });
    mv.addEventListener('error', () => { status.textContent = 'This model could not be shown. Check that it is a valid glTF/GLB file.'; status.classList.add('error'); });
    mv.addEventListener('progress', e => { if (e.detail?.totalProgress < 1) status.textContent = `Loading model… ${Math.round(e.detail.totalProgress * 100)}%`; });
    stage.prepend(mv);
  } catch (e) {
    if (e.name === 'AbortError') return;
    status.textContent = `Could not open the model: ${e.message}`;
    status.classList.add('error');
  }
}

// ───────────── Record block (assets and places) ─────────────
// owner = { kind: 'asset', id, name }; slot = a spot by "Show on map" for a quick 3D button; onSaved(model) after an upload
export function modelBlock(owner, slot, onSaved) {
  const box = h('section.block.model-block', h('h3', '3D model'), h('p.muted', 'Loading…'));
  const draw = model => {
    const inputId = `mdl-${owner.kind}-${owner.id}`;
    const input = h('input.sr-only', { type: 'file', id: inputId, accept: '.glb,.gltf,model/gltf-binary,model/gltf+json',
      onChange: e => upload(e.target.files?.[0], model) });
    if (slot) clear(slot, model ? h('button.btn.ghost.sm', { type: 'button', onClick: () => openViewer(model) }, '3D model') : null);
    clear(box, h('h3', '3D model'),
      model ? h('p', `${model.name} `, h('span.muted', `· ${mb(model.file_bytes)}`)) : h('p.muted', 'No 3D model yet. Add a .glb file (up to 50 MB).'),
      h('div.row-actions',
        model ? h('button.btn.primary.sm', { type: 'button', onClick: () => openViewer(model) }, 'View 3D model') : null,
        h('label.sr-only', { for: inputId }, model ? 'Replace 3D model file' : '3D model file'), input,
        h('button.btn.ghost.sm', { type: 'button', onClick: () => input.click() }, model ? 'Replace model' : 'Add 3D model')));
  };
  async function upload(file, existing) {
    if (!file) return;
    const err = await checkModelFile(file);
    if (err) { toast(err, { error: true }); return; }
    const uid = currentUser()?.id;
    const safe = file.name.replace(/[^\w.-]+/g, '-');
    const path = `${uid}/${owner.kind}-${owner.id}/${Date.now()}-${safe}`;
    const type = /\.glb$/i.test(file.name) ? 'model/gltf-binary' : 'model/gltf+json';
    clear(box, h('h3', '3D model'), h('p.muted', { role: 'status' }, `Uploading ${file.name}…`));
    try {
      await uploadFile('models', path, file, type);
      const row = { name: existing?.name || owner.name || file.name.replace(/\.[^.]+$/, ''), file_path: path, file_bytes: file.size };
      const saved = existing ? await update('models', existing.id, row)
        : await insert('models', { ...row, [`${owner.kind}_id`]: owner.id, file_type: /\.gltf$/i.test(file.name) ? 'gltf' : 'glb' });
      if (existing) removeFile('models', existing.file_path).catch(() => {});
      toast(existing ? 'Model replaced.' : '3D model added.');
      draw(saved);
      onSaved?.(saved);
    } catch (e) { toast(`Upload failed: ${e.message}`, { error: true }); draw(existing); }
  }
  select('models', { select: 'id,code,name,file_path,file_bytes', [`${owner.kind}_id`]: `eq.${owner.id}`, limit: 1 })
    .then(({ data }) => draw(data?.[0] || null))
    .catch(() => clear(box, h('h3', '3D model'), h('p.muted', '3D models unavailable.')));
  return box;
}
