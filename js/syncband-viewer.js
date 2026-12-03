/* SyncBand 3D viewer — ISDN 1001 Group 5.
 *
 * Loads the real CAD export (assets/syncband.glb) plus its parts list (assets/parts.json)
 * and dimension data (assets/dimensions.json, written by tools/site_dimensions.py).
 *
 * Coordinates: the CAD model uses X across the wrist, Y along the arm, Z up (mm).
 * The file's root node "syncband" is rotated so that the web's "up" (Y) is the model's +Z.
 * Everything placed inside that root node (exploded offsets, dimension lines) therefore
 * uses the CAD model's own coordinates.
 *
 * The match-event simulation (next stage) drives the LEDs and motor through
 * window.SyncBandModel, created at the end of this file.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const INK = 0x1b1b1a;
const ACCENT = 0xC8102E;

const NAMES = {
  strap_hole_end: 'Main strap (hole end)',
  strap_peg_end: 'Peg strap end',
  keeper_loop: 'Keeper loop',
  pod_overmould: 'Pod overmould',
  led_window: 'LED diffuser window',
  led: 'RGB LED, 2020 package',
  flex_circuit: 'Flexible circuit',
  logo_emboss: 'Logo emboss',
  seat_code_print: 'Seat-zone code print',
  shell_bottom: 'Housing shell, bottom',
  shell_top: 'Housing shell, top',
  motor_lra: 'Vibration motor (LRA)',
  battery: 'Battery, LiPo pouch',
  pcb: 'Circuit board',
  radio_chip: 'Radio microcontroller',
  chip_antenna: 'Chip antenna',
  charging_contact: 'Charging contact',
};
// Parts that become see-through in X-ray (band, window, markings and housing shells)
const OUTER = new Set(['strap_hole_end', 'strap_peg_end', 'keeper_loop', 'pod_overmould',
  'led_window', 'logo_emboss', 'seat_code_print', 'shell_top', 'shell_bottom']);
const SILICONE = new Set(['strap_hole_end', 'strap_peg_end', 'keeper_loop', 'pod_overmould', 'logo_emboss']);
const METAL = new Set(['motor_lra', 'battery', 'charging_contact']);
const LED_IDLE = { colour: 0xfff4e2, intensity: 0.9 };   // soft neutral glow until match events drive them

// Camera directions in web coordinates (model -Y = web +Z, model +Z = web +Y)
const VIEWS = {
  iso: new THREE.Vector3(0.9, 0.75, 1.1),     // angled, from the clasp side, front and above
  front: new THREE.Vector3(0, 0, 1),          // looking along the arm
  top: new THREE.Vector3(0, 1, 0.002),        // looking down on the LED window
  side: new THREE.Vector3(1, 0, 0),           // looking at the clasp side
  under: new THREE.Vector3(0, -1, 0.002),     // looking up at the pod
};

const $ = (id) => document.getElementById(id);
const viewport = $('viewport');
const loadingEl = $('loading');
const hoverTag = $('hover-tag');
const dimLayer = $('dim-labels');

/* ---------- renderer, scene, camera ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x000000, 0);
renderer.localClippingEnabled = true;
viewport.prepend(renderer.domElement);

const scene = new THREE.Scene();
// 3D view uses perspective; the flat views (front, top, side, underside) use an
// orthographic camera, like an engineering drawing (no perspective distortion).
const perspCam = new THREE.PerspectiveCamera(20, 1, 1, 5000);
const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 5000);
let camera = perspCam;
scene.add(perspCam, orthoCam);
scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d3c5, 1.5));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.7);
keyLight.position.set(60, 110, 100);        // moves with the camera, so every view is lit
camera.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xffffff, 0.5);
rimLight.position.set(-120, -40, -90);
scene.add(rimLight);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.screenSpacePanning = true;
controls.minDistance = 45;
controls.maxDistance = 700;

// Section plane: keeps the part of the model behind the cut (model Y >= cut), so looking
// from the front you see inside. "Off" = plane moved far away.
const cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e5);

/* ---------- state ---------- */
const state = { xray: false, section: false, dims: false, cut: 0, explodeTarget: 0, explode: 0,
  hovered: null, selected: null };
const parts = [];            // one entry per mesh: { mesh, group, instance, mat, edges, cap, ... }
const groups = new Map();    // group name -> { info, number, offset, nodes: [], rows }
const pickables = [];
let root = null;
let centre = new THREE.Vector3();
let fitRadius = 50;
let dims = null;

/* ---------- materials ---------- */
function hatchCap(colour) {
  const m = new THREE.MeshBasicMaterial({ color: colour, side: THREE.BackSide, clippingPlanes: [cutPlane] });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>',
      `#include <dithering_fragment>
       float hatch = step(0.8, fract((gl_FragCoord.x - gl_FragCoord.y) / 7.0));
       gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.106, 0.106, 0.102), hatch * 0.6);`);
  };
  return m;
}

function surfaceMaterial(group, hex) {
  const base = { clippingPlanes: [cutPlane] };
  if (group === 'led') {
    return new THREE.MeshStandardMaterial({ ...base, color: LED_IDLE.colour, emissive: LED_IDLE.colour,
      emissiveIntensity: LED_IDLE.intensity, roughness: 0.4 });
  }
  if (SILICONE.has(group)) {
    return new THREE.MeshStandardMaterial({ ...base, color: 0xf1f3f2, roughness: 0.85,
      transparent: true, opacity: 0.8, depthWrite: false });
  }
  if (group === 'led_window') {
    return new THREE.MeshStandardMaterial({ ...base, color: 0xfbfbf7, roughness: 0.95,
      transparent: true, opacity: 0.5, depthWrite: false });
  }
  if (group === 'shell_top' || group === 'shell_bottom') {
    return new THREE.MeshStandardMaterial({ ...base, color: 0xf6f5f1, roughness: 0.45 });
  }
  if (METAL.has(group)) {
    return new THREE.MeshStandardMaterial({ ...base, color: hex, roughness: 0.35, metalness: 0.55 });
  }
  return new THREE.MeshStandardMaterial({ ...base, color: hex, roughness: 0.55 });
}

/* ---------- loading ---------- */
async function load() {
  if (location.protocol === 'file:') {
    throw new Error('This page must be opened through a web server (see README), not as a file.');
  }
  const [info, dimData, gltf] = await Promise.all([
    fetch('assets/parts.json').then((r) => { if (!r.ok) throw new Error('parts.json missing'); return r.json(); }),
    fetch('assets/dimensions.json').then((r) => { if (!r.ok) throw new Error('dimensions.json missing'); return r.json(); }),
    new GLTFLoader().loadAsync('assets/syncband.glb'),
  ]);

  // part groups from parts.json, numbered SB-01, SB-02 ... in the order of the parts list
  const instanceToGroup = new Map();
  info.parts.forEach((p, i) => {
    groups.set(p.name, { info: p, number: `SB-${String(i + 1).padStart(2, '0')}`,
      offset: new THREE.Vector3(...p.exploded_offset_mm), nodes: [], rows: [] });
    p.instances.forEach((inst) => instanceToGroup.set(inst, p.name));
  });

  root = gltf.scene.getObjectByName('syncband');
  if (!root) throw new Error('syncband.glb has no "syncband" node');
  scene.add(gltf.scene);

  for (const node of [...root.children]) {
    const group = instanceToGroup.get(node.name);
    if (!group) continue;
    const g = groups.get(group);
    g.nodes.push(node);
    node.userData.home = node.position.clone();
    const meshes = [];
    node.traverse((obj) => { if (obj.isMesh) meshes.push(obj); });
    for (const obj of meshes) {
      const hex = new THREE.Color(g.info.colour);
      const mat = surfaceMaterial(group, hex);
      obj.material = mat;
      obj.renderOrder = group === 'led_window' ? 3 : SILICONE.has(group) ? 2 : 0;

      const edgeMat = new THREE.LineBasicMaterial({ color: INK, transparent: true,
        opacity: OUTER.has(group) ? 0.5 : 0.85, clippingPlanes: [cutPlane] });
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(obj.geometry, 32), edgeMat);
      edges.raycast = () => {};
      obj.add(edges);

      const capColour = SILICONE.has(group) || group === 'led_window' ? new THREE.Color(0xd5d8d4)
        : hex.clone().multiplyScalar(0.82);
      const cap = new THREE.Mesh(obj.geometry, hatchCap(capColour));
      cap.visible = false;
      cap.raycast = () => {};
      obj.add(cap);

      const entry = { mesh: obj, group, instance: node.name, mat, edges, edgeMat, cap,
        baseOpacity: mat.opacity, baseEdge: edgeMat.opacity };
      parts.push(entry);
      obj.userData.part = entry;
      pickables.push(obj);
    }
  }

  // frame the assembled band
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  box.getCenter(centre);
  fitRadius = box.getSize(new THREE.Vector3()).length() / 2;
  controls.target.copy(centre);
  goTo('iso', true);

  buildDimensions(dimData);
  buildPartsList(info);
  applyDisplay();
  paint();
  exposeApi();
}

/* ---------- dimensions overlay ---------- */
function buildDimensions(data) {
  const group = new THREE.Group();
  group.name = 'dimensions';
  const lineMat = new THREE.LineBasicMaterial({ color: INK, depthTest: false, transparent: true, opacity: 0.9 });
  const triMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.DoubleSide, depthTest: false });
  const items = [];
  for (const d of data.dimensions) {
    const linePts = [];
    for (const [a, b] of d.lines) linePts.push(...a, ...b);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(d.tris.flat(), 3));
    const lines = new THREE.LineSegments(lg, lineMat);
    const tris = new THREE.Mesh(tg, triMat);
    lines.renderOrder = tris.renderOrder = 10;
    lines.raycast = tris.raycast = () => {};
    const obj = new THREE.Group();
    obj.add(lines, tris);
    group.add(obj);
    const div = document.createElement('div');
    div.className = 'dim-label';
    div.textContent = d.label;
    dimLayer.appendChild(div);
    items.push({ obj, div, at: new THREE.Vector3(...d.text),
      readable: d.readable_from.map((n) => new THREE.Vector3(...n)) });
  }
  group.visible = false;
  root.add(group);
  dims = { group, items };
}

const tmp = new THREE.Vector3();
const viewDir = new THREE.Vector3();
const rootQuat = new THREE.Quaternion();
function placeDimLabels() {
  if (!dims || !state.dims) return;
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  // camera direction in the CAD model's own coordinates
  camera.getWorldDirection(viewDir);
  root.getWorldQuaternion(rootQuat);
  viewDir.applyQuaternion(rootQuat.invert());
  for (const d of dims.items) {
    const facing = d.readable.some((n) => n.dot(viewDir) < -0.3);   // hide when edge-on or from behind
    d.obj.visible = facing;
    tmp.copy(d.at);
    root.localToWorld(tmp);
    tmp.project(camera);
    const visible = facing && tmp.z < 1 && Math.abs(tmp.x) < 1.2 && Math.abs(tmp.y) < 1.2;
    d.div.style.display = visible ? '' : 'none';
    if (visible) {
      d.div.style.left = `${(tmp.x * 0.5 + 0.5) * w}px`;
      d.div.style.top = `${(-tmp.y * 0.5 + 0.5) * h}px`;
    }
  }
}

/* ---------- display modes ---------- */
function applyDisplay() {
  for (const p of parts) {
    const outer = OUTER.has(p.group);
    let opacity = p.baseOpacity;
    if (state.xray && outer) opacity = p.group === 'led_window' ? 0.06 : 0.1;
    else if (state.section && outer) opacity = 1;
    const transparent = opacity < 1;
    if (p.mat.transparent !== transparent) { p.mat.transparent = transparent; p.mat.needsUpdate = true; }
    p.mat.opacity = opacity;
    p.mat.depthWrite = !transparent;
    p.cap.visible = state.section && !(state.xray && outer);
    p.baseEdgeNow = state.xray && outer ? 0.28 : p.baseEdge;
  }
  cutPlane.constant = state.section ? -state.cut : 1e5;
  if (dims) {
    dims.group.visible = state.dims;
    dimLayer.style.display = state.dims ? '' : 'none';
  }
  const mode = [state.xray && 'X-ray', state.section && 'Section', state.dims && 'Dimensions']
    .filter(Boolean).join(' · ');
  $('vp-mode').textContent = mode;
  $('cut-row').hidden = !state.section;
  paint();
}
const fmtCut = () => `${state.cut >= 0 ? '+' : '−'}${Math.abs(state.cut).toFixed(1)}`;

function paint() {
  for (const p of parts) {
    const sel = p.group === state.selected;
    const hov = p.group === state.hovered;
    p.edgeMat.color.setHex(sel || hov ? ACCENT : INK);
    p.edgeMat.opacity = sel ? 1 : hov ? 0.9 : p.baseEdgeNow ?? p.baseEdge;
    if (p.group !== 'led') {
      p.mat.emissive.setHex(sel || hov ? ACCENT : 0x000000);
      p.mat.emissiveIntensity = sel ? 0.3 : hov ? 0.18 : 0;
    }
  }
  for (const [name, g] of groups) {
    for (const row of g.rows) row.classList.toggle('selected', name === state.selected);
  }
}

/* ---------- parts list and spec card ---------- */
function buildPartsList(info) {
  const tbody = document.querySelector('#parts tbody');
  for (const p of info.parts) {
    const g = groups.get(p.name);
    const tr = document.createElement('tr');
    tr.tabIndex = 0;
    tr.innerHTML = `<td class="n">${g.number}</td><td>${NAMES[p.name] || p.name}</td><td class="q">${p.quantity}</td>`;
    tr.addEventListener('click', () => select(p.name));
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(p.name); } });
    tr.addEventListener('mouseenter', () => { state.hovered = p.name; paint(); });
    tr.addEventListener('mouseleave', () => { state.hovered = null; paint(); });
    g.rows.push(tr);
    tbody.appendChild(tr);
  }
}
const shortMaterial = (m) => m.replace(/\s*\(.*?\)\s*/g, ' ').split(',')[0].trim();
const shortSize = (t) => t.replace(/\s*\(.*?\)/g, '').split(';')[0].trim();
const firstSentence = (t) => t.split(/[.:;]\s/)[0].replace(/\.$/, '');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function select(name) {
  state.selected = name;
  paint();
  const spec = $('spec');
  if (!name) {
    spec.innerHTML = '<p class="empty">Click a part to see its details.</p>';
    return;
  }
  const g = groups.get(name);
  const p = g.info;
  spec.innerHTML = `
    <div class="pn">${g.number}${p.quantity > 1 ? ` · ×${p.quantity}` : ''}</div>
    <h2>${esc(NAMES[name] || name)}</h2>
    <dl>
      <dt>Material</dt><dd>${esc(shortMaterial(p.material))}</dd>
      <dt>Size, mm</dt><dd>${esc(shortSize(p.nominal_size_mm))}</dd>
      <dt>Purpose</dt><dd>${esc(firstSentence(p.purpose))}</dd>
    </dl>`;
  const row = g.rows[0];
  const wrap = row && row.closest('.parts-wrap');
  if (wrap && wrap.scrollHeight > wrap.clientHeight) {      // scroll only the list, never the page
    const rr = row.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const head = 30;
    if (rr.top < wr.top + head) wrap.scrollTop -= wr.top + head - rr.top;
    else if (rr.bottom > wr.bottom) wrap.scrollTop += rr.bottom - wr.bottom;
  }
}

/* ---------- picking ---------- */
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerInside = false;
let pointerPx = { x: 0, y: 0 };
let downAt = null;

function pick() {
  raycaster.setFromCamera(pointer, camera);
  for (const hit of raycaster.intersectObjects(pickables, false)) {
    const p = hit.object.userData.part;
    if (!p) continue;
    if (state.section && cutPlane.distanceToPoint(hit.point) < 0) continue;   // cut away
    if (state.xray && OUTER.has(p.group)) continue;                          // ghosted
    return p.group;
  }
  return null;
}

function setPointer(e) {
  const r = renderer.domElement.getBoundingClientRect();
  pointerPx = { x: e.clientX - r.left, y: e.clientY - r.top };
  pointer.set((pointerPx.x / r.width) * 2 - 1, -(pointerPx.y / r.height) * 2 + 1);
}
renderer.domElement.addEventListener('pointermove', (e) => { setPointer(e); pointerInside = e.pointerType === 'mouse'; });
renderer.domElement.addEventListener('pointerleave', () => {
  pointerInside = false;
  if (state.hovered) { state.hovered = null; paint(); }
  hoverTag.style.display = 'none';
});
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || !root) return;
  const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
  downAt = null;
  if (moved > 6) return;
  setPointer(e);
  select(pick());
});

function updateHover() {
  if (!pointerInside || !root || downAt) { hoverTag.style.display = 'none'; return; }
  const g = pick();
  if (g !== state.hovered) { state.hovered = g; paint(); }
  if (g) {
    hoverTag.innerHTML = `<b>${groups.get(g).number}</b>${esc(NAMES[g] || g)}`;
    hoverTag.style.left = `${pointerPx.x}px`;
    hoverTag.style.top = `${pointerPx.y}px`;
    hoverTag.style.display = 'block';
    renderer.domElement.style.cursor = 'pointer';
  } else {
    hoverTag.style.display = 'none';
    renderer.domElement.style.cursor = '';
  }
}

/* ---------- camera views ---------- */
let tween = null;
function fitDistance() {
  const v = THREE.MathUtils.degToRad(perspCam.fov);
  const h = 2 * Math.atan(Math.tan(v / 2) * perspCam.aspect);
  return fitRadius / Math.sin(Math.min(v, h) / 2) * 1.05;
}
const viewButtons = document.querySelectorAll('[data-view]');
function markView(name) {
  viewButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === name)));
}
function sizeOrtho() {
  const aspect = perspCam.aspect || 1;
  let halfH = fitRadius * 1.08;
  if (aspect < 1) halfH /= aspect;
  orthoCam.top = halfH; orthoCam.bottom = -halfH;
  orthoCam.left = -halfH * aspect; orthoCam.right = halfH * aspect;
  orthoCam.updateProjectionMatrix();
}
function useCamera(next) {
  if (next === camera) return;
  next.position.copy(camera.position);
  next.quaternion.copy(camera.quaternion);
  if (next.isOrthographicCamera) { next.zoom = 1; sizeOrtho(); }
  next.add(keyLight);
  camera = next;
  controls.object = next;
  applyDisplay();
}
function goTo(name, instant = false) {
  useCamera(name === 'iso' ? perspCam : orthoCam);
  const dir1 = VIEWS[name].clone().normalize();
  const offset0 = camera.position.clone().sub(controls.target);
  const dir0 = offset0.lengthSq() > 0 ? offset0.clone().normalize() : dir1.clone();
  tween = { start: performance.now(), dur: instant ? 0 : 0.8, dir0, dist0: offset0.length() || fitDistance(),
    q: new THREE.Quaternion().setFromUnitVectors(dir0, dir1), dist1: fitDistance(),
    target0: controls.target.clone(), target1: centre.clone() };
  markView(name);
}
viewButtons.forEach((b) => b.addEventListener('click', () => goTo(b.dataset.view)));
controls.addEventListener('start', () => { tween = null; markView(null); });

const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const qIdentity = new THREE.Quaternion();
function stepTween() {
  if (!tween) return;
  const k = tween.dur ? Math.min(1, (performance.now() - tween.start) / 1000 / tween.dur) : 1;
  const e = ease(k);
  const q = qIdentity.clone().slerp(tween.q, e);
  const dir = tween.dir0.clone().applyQuaternion(q);
  const dist = THREE.MathUtils.lerp(tween.dist0, tween.dist1, e);
  controls.target.lerpVectors(tween.target0, tween.target1, e);
  camera.position.copy(controls.target).addScaledVector(dir, dist);
  camera.lookAt(controls.target);
  if (k >= 1) tween = null;
}

/* ---------- controls ---------- */
const explodeInput = $('explode');
explodeInput.addEventListener('input', () => {
  state.explodeTarget = explodeInput.value / 100;
  $('explode-val').textContent = `${explodeInput.value}%`;
  applyDisplay();
});
$('xray').addEventListener('change', (e) => { state.xray = e.target.checked; applyDisplay(); });
$('dims').addEventListener('change', (e) => { state.dims = e.target.checked; applyDisplay(); });
$('section').addEventListener('change', (e) => {
  state.section = e.target.checked;
  $('cut').disabled = !state.section;
  applyDisplay();
});
$('cut').addEventListener('input', (e) => {
  state.cut = Number(e.target.value);
  $('cut-val').textContent = `Y ${fmtCut()}`;
  applyDisplay();
});

function stepExplode(dt) {
  const before = state.explode;
  state.explode += (state.explodeTarget - state.explode) * (1 - Math.exp(-dt * 7));
  if (Math.abs(state.explodeTarget - state.explode) < 0.0005) state.explode = state.explodeTarget;
  if (state.explode === before) return;
  for (const g of groups.values()) {
    for (const node of g.nodes) node.position.copy(node.userData.home).addScaledVector(g.offset, state.explode);
  }
}

/* ---------- resize and render loop ---------- */
function resize() {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  perspCam.aspect = w / h;
  perspCam.updateProjectionMatrix();
  sizeOrtho();
}
new ResizeObserver(resize).observe(viewport);
resize();

const timer = new THREE.Timer();
function frame(time) {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.1);
  if (root) {
    stepTween();
    stepExplode(dt);
    if (!tween) controls.update();
    updateHover();
    placeDimLabels();
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

/* ---------- hooks for the match-event simulation (next stage) ---------- */
function exposeApi() {
  const leds = new Map();
  const ledColour = new THREE.Color();
  for (const p of parts) {
    const m = p.group === 'led' && p.instance.match(/^led_r(\d+)_c(\d+)$/);
    if (m) leds.set(`${m[1]},${m[2]}`, p);
  }
  const motor = groups.get('motor_lra')?.nodes[0] || null;
  const api = {
    rows: 5,
    columns: 8,
    /** Light one LED: row 1-5 (across the band), column 1-8 (along it). */
    setLed(row, column, colour, intensity = 1) {
      const p = leds.get(`${row},${column}`);
      if (!p) return;
      ledColour.set(colour);
      p.mat.color.copy(ledColour);
      p.mat.emissive.copy(ledColour);
      p.mat.emissiveIntensity = intensity;
    },
    setAllLeds(colour, intensity = 1) {
      for (let r = 1; r <= 5; r++) for (let c = 1; c <= 8; c++) api.setLed(r, c, colour, intensity);
    },
    resetLeds() { api.setAllLeds(LED_IDLE.colour, LED_IDLE.intensity); },
    motor,
  };
  window.SyncBandModel = api;
  window.dispatchEvent(new CustomEvent('syncband:ready', { detail: api }));
}

load()
  .then(() => { loadingEl.remove(); })
  .catch((err) => {
    loadingEl.classList.add('error');
    loadingEl.textContent = `Could not load the 3D model. ${err.message}`;
    console.error(err);
  });
frame();
