/* Stadium view — ISDN 1001 Group 5.
 *
 * A simple horseshoe arena where every seat has one SyncBand, drawn as one dot. All the
 * dots are a single point cloud, so thousands of bands cost one draw call. The match
 * events, patterns and Match panel are shared with the SyncBand page (match-core.js).
 *
 * Coordinates in metres: Y up, the stage at -Z, the seating centred on the origin.
 * Seat angle theta is measured from +Z towards +X; sections A-H run from theta -125 deg
 * (left of the stage, seen from the back of the arena) to +125 deg.
 *
 * Big screen: if a video clip is in assets/footage/, it plays on the screen and the events
 * listed in assets/footage/events.json fire at their times as it plays. Otherwise the
 * screen shows a "footage plays here" frame.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createMatch, ROWS as LED_ROWS, COLS as LED_COLS, GAMES, now, clamp01 } from './match-core.js';

const $ = (id) => document.getElementById(id);

/* ---------- arena layout ---------- */
const SECTIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const THETA_MIN = THREE.MathUtils.degToRad(-125);
const THETA_MAX = THREE.MathUtils.degToRad(125);
const AISLE = THREE.MathUtils.degToRad(1.6);         // half-gap either side of a section
const TIERS = 20;                                    // rows of seats
const R0 = 16;                                       // front row radius
const ROW_DEPTH = 0.85;
const ROW_RISE = 0.42;
const SEAT_PITCH = 0.55;                             // seat width along the row
const BAND_HEIGHT = 0.95;                            // wrist height above the seat step
const SEAT_SECTION = { 0: 'B', 1: 'G' };             // "From a seat": seat 214 on your team's side
const SEAT_NUMBER = 214;

const span = (THETA_MAX - THETA_MIN) / SECTIONS.length;
const rowRadius = (row) => R0 + row * ROW_DEPTH;
const rowHeight = (row) => 0.6 + row * ROW_RISE;
const polar = (r, theta, y) => new THREE.Vector3(r * Math.sin(theta), y, r * Math.cos(theta));
// sections A-D support the first team, E-H the second (left half / right half)
const sectionTeam = (s) => (s < SECTIONS.length / 2 ? 0 : 1);

/* ---------- renderer, scene, camera ---------- */
const viewport = $('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x000000);
renderer.outputColorSpace = THREE.SRGBColorSpace;
viewport.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.1;
controls.maxPolarAngle = Math.PI * 0.495;

/* ---------- seating ---------- */
function buildSeating() {
  const tops = [];
  const risers = [];
  const edges = [];
  const steps = 10;
  for (let s = 0; s < SECTIONS.length; s++) {
    const a0 = THETA_MIN + s * span + AISLE;
    const a1 = THETA_MIN + (s + 1) * span - AISLE;
    for (let row = 0; row < TIERS; row++) {
      const rIn = rowRadius(row) - ROW_DEPTH / 2;
      const rOut = rIn + ROW_DEPTH;
      const y = rowHeight(row);
      for (let i = 0; i < steps; i++) {
        const t0 = a0 + ((a1 - a0) * i) / steps;
        const t1 = a0 + ((a1 - a0) * (i + 1)) / steps;
        const p = [polar(rIn, t0, y), polar(rIn, t1, y), polar(rOut, t1, y), polar(rOut, t0, y)];
        tops.push(p[0], p[1], p[2], p[0], p[2], p[3]);
        const q = [polar(rIn, t0, y - ROW_RISE), polar(rIn, t1, y - ROW_RISE), p[1], p[0]];
        risers.push(q[0], q[1], q[2], q[0], q[2], q[3]);
        edges.push(p[0], p[1]);
      }
    }
  }
  const mesh = (pts, hex) => new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide }));
  scene.add(mesh(tops, 0x101010), mesh(risers, 0x080808));
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edges),
    new THREE.LineBasicMaterial({ color: 0x2a2a2a })));
}

/* ---------- bands: one dot per seat ---------- */
const seats = [];   // { section, team, row, number, theta, u, rowNorm, r, c, delay, delayOther, phase }
let bandPoints = null;
let bandColours = null;
function buildBands() {
  const positions = [];
  for (let s = 0; s < SECTIONS.length; s++) {
    const team = sectionTeam(s);
    const a0 = THETA_MIN + s * span + AISLE;
    const a1 = THETA_MIN + (s + 1) * span - AISLE;
    let number = 0;
    for (let row = 0; row < TIERS; row++) {
      const r = rowRadius(row);
      const count = Math.floor(((a1 - a0) * r) / SEAT_PITCH);
      for (let i = 0; i < count; i++) {
        number += 1;
        const theta = a0 + ((i + 0.5) / count) * (a1 - a0);
        const pos = polar(r + 0.15, theta, rowHeight(row) + BAND_HEIGHT);
        positions.push(pos.x, pos.y, pos.z);
        const u = (theta - THETA_MIN) / (THETA_MAX - THETA_MIN);
        // the event wave starts at the stage end of each team's half and travels round
        const halfPos = team === 0 ? u * 2 : (1 - u) * 2;
        const hash = Math.abs(Math.sin(number * 12.9898 + s * 78.233) * 43758.5453) % 1;
        seats.push({
          section: SECTIONS[s], team, row, number, theta, u, pos,
          rowNorm: row / (TIERS - 1),
          r: (row % LED_ROWS) + 1,
          c: (i % LED_COLS) + 1,
          delay: halfPos * 1.1,
          delayOther: hash * 0.2,
          phase: hash * Math.PI * 2,
        });
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  bandColours = new Float32Array(positions.length);
  geo.setAttribute('color', new THREE.BufferAttribute(bandColours, 3).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.PointsMaterial({
    size: 0.5, sizeAttenuation: true, vertexColors: true, map: dotTexture(),
    transparent: true, alphaTest: 0.05, depthWrite: false, toneMapped: false,
  });
  bandPoints = new THREE.Points(geo, mat);
  scene.add(bandPoints);
}
function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ---------- stage, team desks and big screen ---------- */
const SCREEN = { w: 12, h: 6.75, y: 7.6, z: -19.6 };
const screenCanvas = document.createElement('canvas');
screenCanvas.width = 1024;
screenCanvas.height = 576;
const sctx = screenCanvas.getContext('2d');
const screenTexture = new THREE.CanvasTexture(screenCanvas);
screenTexture.colorSpace = THREE.SRGBColorSpace;
const deskStrips = [];

function buildStage() {
  const dark = (hex) => new THREE.MeshBasicMaterial({ color: hex });
  const withEdges = (mesh, hex = 0x3a3a3a) => {
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry),
      new THREE.LineBasicMaterial({ color: hex })));
    return mesh;
  };
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R0 - 0.5, 64), dark(0x050505));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const stage = withEdges(new THREE.Mesh(new THREE.BoxGeometry(20, 1.2, 8), dark(0x141414)));
  stage.position.set(0, 0.6, -16.5);
  scene.add(stage);
  // two team desks facing each other across the stage, players looking out at the crowd
  for (const side of [-1, 1]) {
    const desk = withEdges(new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.85, 1.1), dark(0x1c1c1c)));
    desk.position.set(side * 4.2, 1.2 + 0.425, -15.2);
    scene.add(desk);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 0.16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    strip.position.set(side * 4.2, 1.2 + 0.7, -15.2 + 0.56);
    scene.add(strip);
    deskStrips.push(strip);
  }
  const frame = withEdges(new THREE.Mesh(new THREE.BoxGeometry(SCREEN.w + 0.5, SCREEN.h + 0.5, 0.4), dark(0x111111)));
  frame.position.set(0, SCREEN.y, SCREEN.z - 0.25);
  scene.add(frame);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h),
    new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false }));
  screen.position.set(0, SCREEN.y, SCREEN.z);
  scene.add(screen);
}

/* ---------- section labels (A-H) ---------- */
const labelEls = [];
function buildLabels() {
  const layer = $('section-labels');
  SECTIONS.forEach((name, s) => {
    const theta = THETA_MIN + (s + 0.5) * span;
    const el = document.createElement('div');
    el.className = 'section-label';
    el.textContent = name;
    layer.append(el);
    labelEls.push({ el, pos: polar(rowRadius(TIERS - 1) + 1.2, theta, rowHeight(TIERS - 1) + 2.6) });
  });
}
const projected = new THREE.Vector3();
function placeLabels() {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  for (const { el, pos } of labelEls) {
    projected.copy(pos).project(camera);
    const visible = projected.z < 1 && Math.abs(projected.x) < 1.1 && Math.abs(projected.y) < 1.1;
    el.style.display = visible ? '' : 'none';
    if (visible) el.style.transform = `translate(${(projected.x + 1) * 0.5 * w}px, ${(1 - projected.y) * 0.5 * h}px) translate(-50%, -50%)`;
  }
}

/* ---------- match panel and light-show presets ---------- */
const screenInfo = { text: '', sub: '', colour: '#ffffff', t: -10 };
const match = createMatch({
  panel: $('match-panel'),
  note: 'Simulated crowd. Each dot is one SyncBand, controlled by section.',
  onEvent(info) {
    screenInfo.text = info.name;
    screenInfo.sub = [info.detail, info.team].filter(Boolean).join(' · ');
    screenInfo.colour = info.teamIndex !== undefined && match ? match.teams()[info.teamIndex]?.colour || '#ffffff' : '#ffffff';
    screenInfo.t = now();
  },
});

const PRESETS = [
  { id: 'team', name: 'Team colours' },
  { id: 'wave', name: 'Crowd wave' },
  { id: 'gg', name: 'GG' },
];
let preset = null;
match.extraSlot.innerHTML = `
  <div class="sim-row">
    <span class="label">Light show</span>
    <div class="seg" role="group" aria-label="Light show" id="preset-seg"></div>
  </div>
  <div class="sim-row" id="footage-row" hidden>
    <span class="label">Footage</span>
    <div class="seg">
      <button class="seg-btn" id="footage-play">Play</button>
      <span class="foot-time" id="footage-time">0:00</span>
    </div>
  </div>`;
for (const p of PRESETS) {
  const b = document.createElement('button');
  b.className = 'seg-btn';
  b.textContent = p.name;
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => {
    preset = preset === p.id ? null : p.id;
    for (const other of $('preset-seg').children) {
      other.setAttribute('aria-pressed', String(other === b && preset === p.id));
    }
  });
  $('preset-seg').append(b);
}

// "GG" mask: each team's half spells one G in its colour, readable from the stage
const GG_W = 256;
const GG_H = 64;
let ggMask = null;
function buildGG() {
  const c = document.createElement('canvas');
  c.width = GG_W;
  c.height = GG_H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.font = `700 ${GG_H * 1.02}px "Roboto Condensed", "Arial Narrow", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // one G on each team's back sections (C-D and E-F), which face the stage
  for (const x of [0.405, 0.595]) {
    g.save();
    g.translate(GG_W * x, GG_H * 0.54);
    g.scale(0.42, 1);
    g.fillText('G', 0, 0);
    g.restore();
  }
  ggMask = g.getImageData(0, 0, GG_W, GG_H).data;
}
function inGG(seat) {
  // seen from the stage, theta +125 deg is on the left, so the mask is read right to left
  const x = Math.min(GG_W - 1, Math.floor((1 - seat.u) * GG_W));
  const y = Math.min(GG_H - 1, Math.floor((1 - seat.rowNorm) * GG_H));
  return ggMask[(y * GG_W + x) * 4 + 3] > 128;
}

// what a band shows when no event is playing
function baseLevel(seat, t) {
  switch (preset) {
    case 'team': return 0.72 + 0.08 * Math.sin(t * 1.5 + seat.phase);
    case 'wave': {
      const front = ((t / 6) % 1.3) - 0.15;
      const d = seat.u - front;
      return 0.08 + 0.92 * Math.exp(-(d * d) / (2 * 0.035 * 0.035));
    }
    case 'gg': return inGG(seat) ? 0.95 : 0.05;
    default: return 0.2 + 0.08 * Math.sin((2 * Math.PI * t) / 4 + seat.phase * 0.3);
  }
}

/* ---------- big screen drawing ---------- */
let footage = null;    // { video, events, game, last }
function drawScreen(t) {
  const W = screenCanvas.width;
  const H = screenCanvas.height;
  sctx.fillStyle = '#000';
  sctx.fillRect(0, 0, W, H);
  const playing = footage && footage.video.readyState >= 2;
  if (playing) {
    sctx.drawImage(footage.video, 0, 0, W, H);
  } else {
    sctx.strokeStyle = '#5a5a5a';
    sctx.lineWidth = 3;
    sctx.setLineDash([18, 12]);
    sctx.strokeRect(40, 40, W - 80, H - 80);
    sctx.setLineDash([]);
  }
  const remaining = match.bombRemaining(t);
  const recent = t - screenInfo.t < 4;
  sctx.textAlign = 'center';
  sctx.textBaseline = 'middle';
  if (remaining !== null) {
    if (playing) { sctx.fillStyle = 'rgba(0,0,0,.7)'; sctx.fillRect(0, H - 150, W, 150); }
    sctx.fillStyle = '#ff2a2a';
    sctx.font = `700 ${playing ? 52 : 84}px "Roboto Condensed", sans-serif`;
    sctx.fillText(`BOMB  ${remaining.toFixed(1)}`, W / 2, playing ? H - 75 : H / 2);
  } else if (recent) {
    if (playing) { sctx.fillStyle = 'rgba(0,0,0,.7)'; sctx.fillRect(0, H - 150, W, 150); }
    sctx.fillStyle = '#ffffff';
    sctx.font = `700 ${playing ? 56 : 92}px "Roboto Condensed", sans-serif`;
    sctx.fillText(screenInfo.text.toUpperCase(), W / 2, playing ? H - 95 : H / 2 - 30);
    sctx.fillStyle = screenInfo.colour;
    sctx.font = `500 ${playing ? 30 : 40}px "Roboto Condensed", sans-serif`;
    sctx.fillText(screenInfo.sub.toUpperCase(), W / 2, playing ? H - 45 : H / 2 + 50);
  } else if (!playing) {
    sctx.fillStyle = '#8a8a8a';
    sctx.font = '500 40px "Roboto Condensed", sans-serif';
    sctx.fillText('FOOTAGE PLAYS HERE', W / 2, H / 2);
  }
  screenTexture.needsUpdate = true;
}

/* ---------- footage: assets/footage/events.json + the clip it names ---------- */
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const CLIP_TYPES = /\.(mp4|webm|m4v|mov)$/i;
// Finds the clip: the file named in events.json, or else the first video file in the folder
// (the local server lists the folder). The published site carries no footage, so it skips this.
async function findClip(info) {
  if (info.video) return info.video;
  if (location.hostname.endsWith('github.io')) return null;
  try {
    const res = await fetch('assets/footage/', { cache: 'no-store' });
    if (!res.ok) return null;
    const html = await res.text();
    const names = [...html.matchAll(/href="([^"?#]+)"/g)].map((m) => decodeURIComponent(m[1]));
    return names.find((n) => CLIP_TYPES.test(n) && !n.includes('/')) || null;
  } catch { return null; }
}
async function loadFootage() {
  let info = {};
  try {
    const res = await fetch('assets/footage/events.json', { cache: 'no-store' });
    if (res.ok) info = await res.json();
  } catch { /* no event list: clip still plays, no events */ }
  const clip = await findClip(info);
  if (!clip) return;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.addEventListener('loadeddata', () => {
    footage = { video, events: [...(info.events || [])].sort((a, b) => a.t - b.t), game: info.game, last: 0 };
    $('footage-row').hidden = false;
    updateFootageTime();
  }, { once: true });
  video.addEventListener('error', () => { footage = null; }, { once: true });
  video.addEventListener('ended', () => { $('footage-play').textContent = 'Play'; });
  video.src = `assets/footage/${encodeURIComponent(clip)}`;
}
function updateFootageTime() {
  const v = footage.video;
  $('footage-time').textContent = `${fmtTime(v.currentTime)} / ${fmtTime(v.duration || 0)}`;
}
$('footage-play').addEventListener('click', () => {
  if (!footage) return;
  const v = footage.video;
  if (v.paused) {
    if (footage.game) match.setGame(footage.game);
    if (v.ended || v.currentTime === 0) footage.last = -1;
    v.muted = false;
    v.play();
    $('footage-play').textContent = 'Pause';
  } else {
    v.pause();
    $('footage-play').textContent = 'Play';
  }
});
function teamIndexOf(team) {
  if (typeof team === 'number') return team;
  return GAMES[match.state.game].teams.findIndex((x) => x.name.toLowerCase() === String(team).toLowerCase());
}
function stepFootage() {
  if (!footage) return;
  const v = footage.video;
  const cur = v.currentTime;
  if (cur < footage.last) footage.last = cur - 0.001;     // jumped back: allow events to fire again
  for (const e of footage.events) {
    if (e.t > footage.last && e.t <= cur) {
      if (e.event === 'defuse') match.defuse();
      else if (e.event === 'explode') match.explode();
      else if (e.event === 'skip') match.skipBomb();
      else match.trigger(e.event, teamIndexOf(e.team ?? 1));
    }
  }
  footage.last = cur;
  updateFootageTime();
}

/* ---------- cameras ---------- */
const SCREEN_CENTRE = new THREE.Vector3(0, SCREEN.y, SCREEN.z);
function seatFor(team) {
  const name = SEAT_SECTION[team];
  return seats.find((s) => s.section === name && s.number === SEAT_NUMBER)
    || seats.find((s) => s.section === name);
}
function cameraPose(id) {
  if (id === 'stage') {
    const pos = new THREE.Vector3(0, 3.0, -13.6);
    const look = new THREE.Vector3(0, 6, 20);
    return { pos, look, free: false, fov: 70, dot: 0.45, note: 'From the stage' };
  }
  if (id === 'seat') {
    const seat = seatFor(match.state.team);
    const back = polar(rowRadius(seat.row) + 0.25, seat.theta, rowHeight(seat.row) + 1.2);
    return { pos: back, look: SCREEN_CENTRE.clone().setY(SCREEN.y - 1.5), free: false, fov: 60, dot: 0.16,
      note: `From seat ${seat.section}-${seat.number}` };
  }
  // a narrow (phone) view needs the camera further back to fit the whole horseshoe
  const look = new THREE.Vector3(0, 0, -3);
  const back = Math.max(1, 1.35 / camera.aspect);
  const pos = new THREE.Vector3(0, 52, 61).multiplyScalar(back).add(look);
  return { pos, look, free: true, fov: 45, dot: 0.5 * Math.min(back, 1.6),
    note: `Overview · ${seats.length.toLocaleString('en')} bands` };
}
let camId = 'overview';
let tween = null;
function setCamera(id, instant = false) {
  camId = id;
  const pose = cameraPose(id);
  for (const b of document.querySelectorAll('[data-cam]')) b.setAttribute('aria-pressed', String(b.dataset.cam === id));
  $('cam-note').textContent = pose.note;
  // in the stage and seat views, dragging turns the head instead of flying round the arena
  const target = pose.free ? pose.look : pose.pos.clone().add(pose.look.clone().sub(pose.pos).setLength(0.6));
  camera.fov = pose.fov;
  camera.updateProjectionMatrix();
  bandPoints.material.size = pose.dot;
  controls.enableZoom = pose.free;
  controls.enablePan = pose.free;
  controls.maxPolarAngle = pose.free ? Math.PI * 0.495 : Math.PI;
  if (instant) {
    camera.position.copy(pose.pos);
    controls.target.copy(target);
    controls.update();
    return;
  }
  tween = { t0: now(), dur: 0.9, fromPos: camera.position.clone(), fromTarget: controls.target.clone(),
    toPos: pose.pos, toTarget: target, toLook: pose.look };
}
function stepTween(t) {
  if (!tween) return;
  const u = clamp01((t - tween.t0) / tween.dur);
  const e = u * u * (3 - 2 * u);
  // move the look point along the line to the final target so the view swings smoothly
  const look = tween.fromTarget.clone().lerp(tween.toLook, e);
  camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
  camera.lookAt(look);
  if (u >= 1) {
    controls.target.copy(tween.toTarget);
    camera.lookAt(tween.toLook);
    tween = null;
    controls.update();
  }
}
for (const b of document.querySelectorAll('[data-cam]')) b.addEventListener('click', () => setCamera(b.dataset.cam));
// "You support" changes which seat the fan view uses
let lastTeam = 0;

/* ---------- main loop ---------- */
function resize() {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewport);

const col = new THREE.Color();
let lastScreen = 0;
function frame() {
  const t = now();
  match.tick(t);
  stepFootage();
  if (match.state.team !== lastTeam) {
    lastTeam = match.state.team;
    if (camId === 'seat') setCamera('seat');
  }

  const teams = match.teams();
  const teamColours = [match.colour(teams[0].colour), match.colour(teams[1].colour)];
  for (let i = 0; i < seats.length; i++) {
    const seat = seats[i];
    const o = match.light(t, seat.team, seat.r, seat.c, seat.delay, seat.delayOther);
    let k;
    if (o) { col.copy(o.colour); k = o.k; } else { col.copy(teamColours[seat.team]); k = baseLevel(seat, t); }
    k = 0.05 + 0.95 * Math.pow(clamp01(k), 0.7);
    bandColours[i * 3] = col.r * k;
    bandColours[i * 3 + 1] = col.g * k;
    bandColours[i * 3 + 2] = col.b * k;
  }
  bandPoints.geometry.attributes.color.needsUpdate = true;
  deskStrips.forEach((s, i) => s.material.color.copy(teamColours[i]).multiplyScalar(0.7));

  if (t - lastScreen > 1 / 30) { drawScreen(t); lastScreen = t; }
  stepTween(t);
  if (!tween) controls.update();
  renderer.render(scene, camera);
  placeLabels();
  requestAnimationFrame(frame);
}

/* ---------- start ---------- */
buildSeating();
buildBands();
buildStage();
buildLabels();
document.fonts.ready.then(buildGG);
buildGG();
resize();
setCamera('overview', true);
$('loading').remove();
loadFootage();
frame();
