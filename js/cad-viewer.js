/* Shared 3D CAD viewer — ISDN 1001 Group 5.
 *
 * Used by the SyncBand page (syncband-viewer.js) and the VR Headset page (headset-viewer.js).
 * Each page passes a settings object: which files to load, part names, which parts turn
 * see-through in X-ray, materials, camera views and the section direction.
 *
 * Loads the real CAD export (a .glb file) plus its parts list (parts.json) and dimension data
 * (dimensions.json). The CAD models use Z as "up"; each file's root node is rotated so that the
 * web's "up" (Y) is the model's +Z. Everything placed inside that root node (exploded offsets,
 * dimension lines) therefore uses the CAD model's own coordinates (mm).
 *
 * Page settings (all required unless marked optional):
 *   rootName      name of the root node in the .glb
 *   assets        { parts, dims, glb } file paths
 *   prefix        part-number prefix, e.g. 'SB' -> SB-01
 *   names         { group: 'Readable name' }
 *   outer         Set of groups that become see-through in X-ray
 *   material(group, colour, base)  -> three.js material (base holds the clipping plane)
 *   views         { name: THREE.Vector3 camera direction (web coordinates) }
 *   section       { normal: THREE.Vector3 (web), sign: +1|-1, label: 'Y' }
 *   glowing       optional Set of groups that glow on their own (not tinted on hover)
 *   renderOrder   optional (group) -> number
 *   capColour     optional (group, colour) -> THREE.Color for the hatched section faces
 *   xrayOpacity   optional (group) -> opacity of outer parts in X-ray (default 0.1)
 *   distance      optional { min, max } zoom limits
 *   onReady       optional (model) -> called once loaded, with { parts, groups, root, info }
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const INK = 0x1b1b1a;
const ACCENT = 0xC8102E;

export function createViewer(cfg) {
  const glowing = cfg.glowing || new Set();
  const renderOrder = cfg.renderOrder || (() => 0);
  const capColour = cfg.capColour || ((g, hex) => hex.clone().multiplyScalar(0.82));
  const xrayOpacity = cfg.xrayOpacity || (() => 0.1);
  const nameOf = (g) => cfg.names[g] || g;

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
  // 3D view uses perspective; the flat views use an orthographic camera, like an
  // engineering drawing (no perspective distortion).
  const perspCam = new THREE.PerspectiveCamera(20, 1, 1, 20000);
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 20000);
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
  controls.minDistance = cfg.distance?.min ?? 45;
  controls.maxDistance = cfg.distance?.max ?? 700;

  // Section plane: keeps one side of the cut so you see inside. "Off" = plane moved far away.
  const cutPlane = new THREE.Plane(cfg.section.normal.clone(), 1e5);

  /* ---------- state ---------- */
  const state = { xray: false, section: false, dims: false, cut: 0, explodeTarget: 0, explode: 0,
    hovered: null, selected: null };
  const parts = [];            // one entry per mesh: { mesh, group, instance, mat, edges, cap, ... }
  const groups = new Map();    // group name -> { info, number, offset, nodes: [], rows }
  const pickables = [];
  let root = null;
  const centre = new THREE.Vector3();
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

  /* ---------- loading ---------- */
  async function load() {
    if (location.protocol === 'file:') {
      throw new Error('This page must be opened through a web server (see README), not as a file.');
    }
    const json = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url} missing`); return r.json(); });
    const [info, dimData, gltf] = await Promise.all([
      json(cfg.assets.parts), json(cfg.assets.dims), new GLTFLoader().loadAsync(cfg.assets.glb),
    ]);

    // part groups from parts.json, numbered XX-01, XX-02 ... in the order of the parts list
    const instanceToGroup = new Map();
    info.parts.forEach((p, i) => {
      const offsets = p.instance_offsets_mm || null;
      groups.set(p.name, { info: p, number: `${cfg.prefix}-${String(i + 1).padStart(2, '0')}`,
        offset: Array.isArray(p.exploded_offset_mm) ? new THREE.Vector3(...p.exploded_offset_mm) : new THREE.Vector3(),
        instanceOffsets: offsets, nodes: [], rows: [] });
      p.instances.forEach((inst) => instanceToGroup.set(inst, p.name));
    });

    root = gltf.scene.getObjectByName(cfg.rootName);
    if (!root) throw new Error(`model file has no "${cfg.rootName}" node`);
    scene.add(gltf.scene);

    for (const node of [...root.children]) {
      const group = instanceToGroup.get(node.name);
      if (!group) continue;
      const g = groups.get(group);
      g.nodes.push(node);
      node.userData.home = node.position.clone();
      node.userData.offset = g.instanceOffsets?.[node.name]
        ? new THREE.Vector3(...g.instanceOffsets[node.name]) : g.offset;
      const meshes = [];
      node.traverse((obj) => { if (obj.isMesh) meshes.push(obj); });
      for (const obj of meshes) {
        const hex = new THREE.Color(g.info.colour);
        const mat = cfg.material(group, hex, { clippingPlanes: [cutPlane] });
        obj.material = mat;
        obj.renderOrder = renderOrder(group);

        const edgeMat = new THREE.LineBasicMaterial({ color: INK, transparent: true,
          opacity: cfg.outer.has(group) ? 0.5 : 0.85, clippingPlanes: [cutPlane] });
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(obj.geometry, 32), edgeMat);
        edges.raycast = () => {};
        obj.add(edges);

        const cap = new THREE.Mesh(obj.geometry, hatchCap(capColour(group, hex)));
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

    // frame the assembled model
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
    if (cfg.onReady) cfg.onReady({ parts, groups, root, info });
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
      const outer = cfg.outer.has(p.group);
      let opacity = p.baseOpacity;
      if (state.xray && outer) opacity = xrayOpacity(p.group);
      else if (state.section && outer) opacity = 1;
      const transparent = opacity < 1;
      if (p.mat.transparent !== transparent) { p.mat.transparent = transparent; p.mat.needsUpdate = true; }
      p.mat.opacity = opacity;
      p.mat.depthWrite = !transparent;
      p.cap.visible = state.section && !(state.xray && outer);
      p.baseEdgeNow = state.xray && outer ? 0.28 : p.baseEdge;
    }
    cutPlane.constant = state.section ? cfg.section.sign * state.cut : 1e5;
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
      if (!glowing.has(p.group)) {
        p.mat.emissive.setHex(sel || hov ? ACCENT : 0x000000);
        p.mat.emissiveIntensity = sel ? 0.3 : hov ? 0.18 : 0;
      }
    }
    for (const [name, g] of groups) {
      for (const row of g.rows) row.classList.toggle('selected', name === state.selected);
    }
  }

  /* ---------- parts list ---------- */
  function buildPartsList(info) {
    const tbody = document.querySelector('#parts tbody');
    for (const p of info.parts) {
      const g = groups.get(p.name);
      const tr = document.createElement('tr');
      tr.tabIndex = 0;
      tr.innerHTML = `<td class="n">${g.number}</td><td>${esc(nameOf(p.name))}</td><td class="q">${p.quantity}</td>`;
      tr.addEventListener('click', () => select(p.name));
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(p.name); } });
      tr.addEventListener('mouseenter', () => { state.hovered = p.name; paint(); });
      tr.addEventListener('mouseleave', () => { state.hovered = null; paint(); });
      g.rows.push(tr);
      tbody.appendChild(tr);
    }
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function select(name) {
    state.selected = name;
    paint();
    if (!name) return;
    const row = groups.get(name).rows[0];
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
      if (state.xray && cfg.outer.has(p.group)) continue;                      // ghosted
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
      hoverTag.innerHTML = `<b>${groups.get(g).number}</b>${esc(nameOf(g))}`;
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
    const dir1 = cfg.views[name].clone().normalize();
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
    $('cut-val').textContent = `${cfg.section.label} ${fmtCut()}`;
    applyDisplay();
  });

  function stepExplode(dt) {
    const before = state.explode;
    state.explode += (state.explodeTarget - state.explode) * (1 - Math.exp(-dt * 7));
    if (Math.abs(state.explodeTarget - state.explode) < 0.0005) state.explode = state.explodeTarget;
    if (state.explode === before) return;
    for (const g of groups.values()) {
      for (const node of g.nodes) node.position.copy(node.userData.home).addScaledVector(node.userData.offset, state.explode);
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

  load()
    .then(() => { loadingEl.remove(); })
    .catch((err) => {
      loadingEl.classList.add('error');
      loadingEl.textContent = `Could not load the 3D model. ${err.message}`;
      console.error(err);
    });
  frame();
}
