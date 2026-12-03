/* SyncBand match-event simulation — ISDN 1001 Group 5.
 *
 * Drives the real LED and motor parts of the CAD model through window.SyncBandModel
 * (created by syncband-viewer.js). Nothing is redrawn: the 40 LED parts change colour and
 * brightness, and the motor part shakes slightly while it vibrates. The events, patterns
 * and Match panel are shared with the stadium page (match-core.js).
 *
 * Events are triggered by hand here. In use they would come from the venue's live match feed.
 */
import { Color } from 'three';
import { createMatch, ROWS, COLS, now, clamp01 } from './match-core.js';

const $ = (id) => document.getElementById(id);

const match = createMatch({
  panel: $('match-panel'),
  note: 'Events are triggered by hand in this prototype. In use, they come from the venue\'s live match feed.',
  link: { href: 'stadium.html', text: 'Stadium view →' },
});

/* ---------- Match / Parts tabs ---------- */
function showTab(name) {
  for (const t of ['match', 'parts']) {
    $(`tab-btn-${t}`).setAttribute('aria-selected', String(t === name));
    $(`tab-${t}`).hidden = t !== name;
  }
}
$('tab-btn-match').addEventListener('click', () => showTab('match'));
$('tab-btn-parts').addEventListener('click', () => showTab('parts'));
// clicking a part on the model opens the Parts tab so its highlighted row is visible
const partsBody = document.querySelector('#parts tbody');
let lastSelected = null;
new MutationObserver(() => {
  const row = partsBody.querySelector('tr.selected');
  if (row && row !== lastSelected) showTab('parts');
  lastSelected = row;
}).observe(partsBody, { attributes: true, attributeFilter: ['class'], subtree: true });

/* ---------- vibration trace (chart-recorder strip) ---------- */
const TRACE_SECONDS = 6;
const traceCanvas = $('trace');
const tctx = traceCanvas.getContext('2d');
function drawTrace(t) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = traceCanvas.clientWidth;
  const h = traceCanvas.clientHeight;
  if (!w || !h) return;
  if (traceCanvas.width !== Math.round(w * dpr) || traceCanvas.height !== Math.round(h * dpr)) {
    traceCanvas.width = Math.round(w * dpr);
    traceCanvas.height = Math.round(h * dpr);
  }
  tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  tctx.clearRect(0, 0, w, h);
  const mid = h / 2 + 6;
  const amp = h / 2 - 10;
  const penX = w - 14;
  const wave = (ts) => mid - match.strengthAt(ts) * amp * Math.sin(ts * 2 * Math.PI * 14);
  tctx.beginPath();
  for (let x = 0; x <= penX; x += 1) {
    const ts = t - ((penX - x) / penX) * TRACE_SECONDS;
    if (x === 0) tctx.moveTo(x, wave(ts)); else tctx.lineTo(x, wave(ts));
  }
  tctx.strokeStyle = '#1b1b1a';
  tctx.lineWidth = 1.25;
  tctx.stroke();
  // pen
  tctx.fillStyle = '#C8102E';
  tctx.fillRect(penX - 2.5, wave(t) - 2.5, 5, 5);
  tctx.fillRect(penX, 0, 1, h);
}

/* ---------- main loop ---------- */
let api = null;
let motorParts = [];
let flip = 1;
const OFF = new Color(0xcfcfca);   // an unlit LED
const tmp = new Color();

function light(r, c, colour, k) {
  k = clamp01(k);
  tmp.copy(OFF).lerp(colour, Math.min(1, k * 5));
  api.setLed(r, c, tmp, k * 1.6);
}

function frame() {
  const t = now();
  match.tick(t);
  const team = match.state.team;
  // between events: a slow, dim glow in your team colour
  const idle = match.colour(match.teams()[team].colour);
  const idleK = 0.16 + 0.08 * Math.sin((2 * Math.PI * t) / 4);
  for (let r = 1; r <= ROWS; r++) {
    for (let c = 1; c <= COLS; c++) {
      const o = match.light(t, team, r, c);
      if (o) light(r, c, o.colour, o.k); else light(r, c, idle, idleK);
    }
  }

  // motor: shakes up and down by up to 0.35 mm while vibrating
  const s = match.strengthAt(t);
  flip = -flip;
  for (const m of motorParts) m.position.z = m.userData.simHomeZ + (s > 0.01 ? flip * s * 0.35 : 0);

  drawTrace(t);
  requestAnimationFrame(frame);
}

function start(model) {
  api = model;
  if (api.motor) {
    motorParts = [...api.motor.children];
    for (const m of motorParts) m.userData.simHomeZ = m.position.z;
  }
  frame();
}
if (window.SyncBandModel) start(window.SyncBandModel);
else window.addEventListener('syncband:ready', (e) => start(e.detail), { once: true });
