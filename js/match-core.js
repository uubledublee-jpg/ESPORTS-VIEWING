/* Match events shared by the SyncBand page and the stadium page — ISDN 1001 Group 5.
 *
 * Holds the games, teams, colours and event patterns, the Match panel, the bomb countdown,
 * and the vibration pulses of "your" band (with the optional thump sound). Each page then
 * draws the result its own way: the SyncBand page lights the 40 LEDs of one band, the
 * stadium page lights one dot per seat.
 *
 * LED grid: row 1-5 runs across the band, column 1-8 along it.
 */
import { Color } from 'three';

export const ROWS = 5;
export const COLS = 8;
export const now = () => performance.now() / 1000;
export const clamp01 = (x) => Math.max(0, Math.min(1, x));

/* ---------- games, teams and colours (decisions D33, D34) ---------- */
export const GAMES = {
  lol: {
    teams: [{ name: 'Blue', colour: '#2a6fdb' }, { name: 'Red', colour: '#d8332a' }],
    events: [
      { id: 'dragon', name: 'Dragon secured' },
      { id: 'fight', name: 'Team fight won' },
      { id: 'baron', name: 'Baron secured' },
      { id: 'nexus', name: 'Nexus destroyed' },
    ],
  },
  cs2: {
    teams: [{ name: 'CT', colour: '#4a78c2' }, { name: 'T', colour: '#e09a2c' }],
    events: [
      { id: 'plant', name: 'Bomb planted', only: 1 },   // only T can plant
      { id: 'round', name: 'Round won' },
      { id: 'clutch', name: 'Clutch' },
    ],
  },
};
// Dragons take turns in a fixed order (decision D33)
export const DRAGONS = [
  { name: 'Infernal', colour: '#ff5a1a' },
  { name: 'Ocean', colour: '#19c2b8' },
  { name: 'Mountain', colour: '#c8952c' },
  { name: 'Cloud', colour: '#cfe4ff' },
];
const BARON = '#8b3dff';
export const BOMB_RED = '#ff1f1f';
export const BOMB_SECONDS = 40;

const centreDist = (r, c) => Math.hypot(r - 3, (c - 4.5) * 0.9);
const pingPong = (x) => 1 - Math.abs(1 - 2 * (x - Math.floor(x)));

/* ---------- light and vibration patterns ----------
 * light(t, r, c) returns brightness 0-1 for one LED, t seconds after the event.
 * pulses: [start, duration, strength, endStrength?] in seconds from the event.
 */
export const PATTERNS = {
  // two sweeps along the band in the dragon's colour, then a full glow that fades
  dragon: {
    dur: 2.6,
    light(t, r, c) {
      if (t < 1.6) {
        const pos = ((t / 0.8) % 1) * (COLS + 3) - 1;
        return clamp01(1 - Math.abs(c - pos) / 1.6);
      }
      return clamp01(1 - (t - 1.6));
    },
    pulses: [[0, 0.12, 0.6], [0.8, 0.12, 0.6], [1.6, 0.35, 0.85]],
  },
  // three hard flashes, then a ripple outwards from the centre
  fight: {
    dur: 2.4,
    light(t, r, c) {
      if (t < 0.9) return Math.floor(t / 0.15) % 2 === 0 ? 1 : 0.08;
      const front = (t - 0.9) * 5;
      return clamp01(1 - Math.abs(centreDist(r, c) - front) / 1.2) * clamp01((2.4 - t) / 0.6 + 0.3);
    },
    pulses: [[0, 0.09, 1], [0.3, 0.09, 1], [0.6, 0.09, 1], [1.0, 0.25, 0.5]],
  },
  // purple fills across the band, then breathes; a rising rumble then one hit
  baron: {
    dur: 3.0,
    light(t, r) {
      if (t < 1.2) return r <= (t / 1.2) * ROWS + 0.5 ? 0.9 : 0.08;
      const breathe = 0.55 + 0.45 * Math.cos((2 * Math.PI * (t - 1.2)) / 0.6);
      return breathe * clamp01((3.0 - t) / 0.8);
    },
    pulses: [[0, 1.2, 0.25, 1], [1.25, 0.3, 1]],
  },
  // victory: a chase back and forth, then a full sparkle; heartbeat vibration then a long one
  nexus: {
    dur: 5.0,
    light(t, r, c) {
      if (t < 2) {
        const pos = 1 + pingPong(t / 1) * (COLS - 1);
        return clamp01(1 - Math.abs(c - pos) / 1.5);
      }
      const sparkle = Math.sin(t * 11 + r * 7.3 + c * 3.1) > 0.55 ? 1 : 0.6;
      return sparkle * clamp01((5.0 - t) / 0.8);
    },
    pulses: [[0, 0.1, 0.8], [0.18, 0.1, 0.8], [0.8, 0.1, 0.8], [0.98, 0.1, 0.8],
      [1.6, 0.1, 0.8], [1.78, 0.1, 0.8], [2.0, 0.7, 1]],
  },
  // a bar fills along the band, two flashes, fade
  round: {
    dur: 2.4,
    light(t, r, c) {
      if (t < 0.8) return c <= (t / 0.8) * COLS + 0.5 ? 1 : 0.06;
      if (t < 1.6) return Math.floor((t - 0.8) / 0.2) % 2 === 0 ? 1 : 0.15;
      return clamp01((2.4 - t) / 0.8);
    },
    pulses: [[0, 0.15, 0.9], [0.8, 0.15, 0.9], [1.2, 0.15, 0.9]],
  },
  // one LED in the centre grows outwards; three pulses getting stronger, then a long one
  clutch: {
    dur: 3.2,
    light(t, r, c) {
      if (t < 1.4) {
        const d = centreDist(r, c);
        const radius = (t / 1.4) * 4.2;
        return d <= radius ? (radius - d < 0.8 ? 1 : 0.55) : 0.04;
      }
      if (t < 2.2) return Math.floor((t - 1.4) / 0.2) % 2 === 0 ? 1 : 0.2;
      return clamp01((3.2 - t) / 1.0);
    },
    pulses: [[0, 0.1, 0.4], [0.45, 0.1, 0.65], [0.9, 0.1, 0.85], [1.4, 0.5, 1]],
  },
  // the bomb goes off: red flicker that fades, one long strong vibration
  explode: {
    dur: 1.6,
    light(t) {
      const flicker = Math.floor(t / 0.06) % 3 === 0 ? 0.7 : 1;
      return flicker * clamp01((1.6 - t) / 1.2);
    },
    pulses: [[0, 1.0, 1, 0.4]],
  },
  // the other team's event: a short, dull flicker and one weak buzz
  other: {
    dur: 0.6,
    light(t) {
      return (t < 0.1 || (t > 0.2 && t < 0.3) || (t > 0.42 && t < 0.5)) ? 0.32 : 0.05;
    },
    pulses: [[0, 0.15, 0.25]],
  },
};
const EXPLODE_DUR = PATTERNS.explode.dur;

// time between bomb beeps: 1 s at the start, shrinking to about 0.15 s near the end
const beepInterval = (remaining) => 0.15 + 0.85 * Math.pow(clamp01(remaining / BOMB_SECONDS), 1.2);

/* ---------- the match ----------
 * options: panel (element to build the Match panel in), note (the small line of text),
 * link ({ href, text } shown under the note), onEvent(info) for every event shown.
 */
export function createMatch({ panel, note, link, onEvent = () => {} }) {
  const state = {
    game: 'lol',
    team: 0,            // index of the team you support
    dragon: 0,          // next dragon in the cycle
    show: null,         // { t0, steps: [{ start, resolve(bandTeam) -> { pid, colour } }] }
    bomb: null,         // { end, nextBeep, lastBeep, interval }
    pulses: [],         // vibration of your band: { start, end, s, s1, osc }
    sound: false,
  };
  const colours = new Map();
  const colour = (hex) => {
    if (!colours.has(hex)) colours.set(hex, new Color(hex));
    return colours.get(hex);
  };
  const BOMB_COLOUR = colour(BOMB_RED);
  const out = { colour: null, k: 0 };
  let audio = null;

  /* ----- vibration and sound ----- */
  function addPulse(start, dur, s, s1 = s) {
    const p = { start, end: start + dur, s, s1, osc: null };
    state.pulses.push(p);
    if (state.sound) thump(p);
  }
  function strengthAt(t) {
    let a = 0;
    for (const p of state.pulses) {
      if (t < p.start || t >= p.end) continue;
      const u = (t - p.start) / (p.end - p.start);
      const edge = Math.min(1, (t - p.start) / 0.012, (p.end - t) / 0.03);
      a = Math.max(a, (p.s + (p.s1 - p.s) * u) * edge);
    }
    return a;
  }
  function cancelFuturePulses(t) {
    state.pulses = state.pulses.filter((p) => {
      if (p.start <= t) return true;
      if (p.osc) try { p.osc.stop(); } catch { /* already stopped */ }
      return false;
    });
  }
  function thump(p) {
    if (!audio) return;
    const t0 = audio.currentTime + Math.max(0, p.start - now());
    const len = p.end - p.start;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(85, t0);
    osc.frequency.exponentialRampToValueAtTime(48, t0 + Math.min(len, 0.2) + 0.01);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.5 * p.s, t0 + 0.008);
    gain.gain.linearRampToValueAtTime(0.5 * p.s1, t0 + len);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + len + 0.08);
    osc.connect(gain).connect(audio.destination);
    osc.start(t0);
    osc.stop(t0 + len + 0.1);
    p.osc = osc;
  }

  /* ----- shows: what each band does after an event ----- */
  function startShow(steps) {
    const t = now();
    cancelFuturePulses(t);
    state.show = { t0: t, steps };
    // schedule your own band's vibration
    for (const step of steps) {
      const { pid } = step.resolve(state.team);
      for (const [at, dur, s, s1] of PATTERNS[pid].pulses) addPulse(t + step.start + at, dur, s, s1 ?? s);
    }
  }
  // the usual case: the scoring team's bands play the full pattern, the others flicker
  const teamStep = (start, teamIndex, pid, hex) => ({
    start,
    resolve: (bandTeam) => bandTeam === teamIndex
      ? { pid, colour: colour(hex) }
      : { pid: 'other', colour: colour(GAMES[state.game].teams[teamIndex].colour) },
  });

  /**
   * What one band shows at time t. Returns null between events (the page then draws its
   * idle glow or light-show preset). delay shifts only the full pattern, so the stadium can
   * send it round the sections as a wave; delayOther does the same for the dull flicker.
   */
  function light(t, bandTeam, r, c, delay = 0, delayOther = 0) {
    if (state.bomb) {
      out.colour = BOMB_COLOUR;
      out.k = bombLight(t);
      return out;
    }
    const show = state.show;
    if (!show) return null;
    const u = t - show.t0;
    let step = null;
    for (const s of show.steps) if (u >= s.start) step = s;
    if (!step) return null;
    const { pid, colour: col } = step.resolve(bandTeam);
    const lu = u - step.start - (pid === 'other' ? delayOther : delay);
    const pattern = PATTERNS[pid];
    if (lu < 0 || lu >= pattern.dur) return null;
    out.colour = col;
    out.k = pattern.light(lu, r, c);
    return out;
  }

  /* ----- events ----- */
  function trigger(eventId, teamIndex) {
    const game = GAMES[state.game];
    const event = game.events.find((e) => e.id === eventId);
    const team = game.teams[teamIndex];
    if (!event || !team) return;
    if (eventId === 'plant') { startBomb(); return; }
    if (state.bomb) return;
    let detail = '';
    let hex = team.colour;
    if (eventId === 'dragon') {
      const dragon = DRAGONS[state.dragon];
      state.dragon = (state.dragon + 1) % DRAGONS.length;
      detail = dragon.name;
      hex = dragon.colour;
    } else if (eventId === 'baron') {
      hex = BARON;
    }
    startShow([teamStep(0, teamIndex, eventId, hex)]);
    announce(event.name, detail, teamIndex);
  }
  function announce(name, detail, teamIndex) {
    const team = GAMES[state.game].teams[teamIndex];
    const ours = teamIndex === state.team;
    const whose = ours ? 'your team' : 'other team';
    // "round to CT" already names the team, so only add whose team it is
    const teamPart = detail.startsWith('round to') ? ` (${whose})` : team ? ` · ${team.name} (${whose})` : '';
    const text = `${name}${detail ? ` · ${detail}` : ''}${teamPart}`;
    setStatus(text);
    onEvent({ name, detail, team: team?.name, teamIndex, ours });
  }

  /* ----- bomb countdown ----- */
  function startBomb() {
    if (GAMES[state.game] !== GAMES.cs2) return;
    const t = now();
    cancelFuturePulses(t);
    state.show = null;
    state.bomb = { end: t + BOMB_SECONDS, nextBeep: t, lastBeep: -1, interval: 1 };
    $('bomb').hidden = false;
    setEventsEnabled(false);
    announce('Bomb planted', '', 1);
  }
  function stopBomb() {
    state.bomb = null;
    $('bomb').hidden = true;
    setEventsEnabled(true);
  }
  function bombLight(t) {
    const b = state.bomb;
    return t - b.lastBeep < Math.max(0.06, b.interval * 0.4) ? 1 : 0.08;
  }
  function defuse() {
    if (!state.bomb) return;
    stopBomb();
    startShow([teamStep(0, 0, 'round', GAMES.cs2.teams[0].colour)]);
    announce('Bomb defused', 'round to CT', 0);
  }
  function explode() {
    if (!state.bomb) return;
    stopBomb();
    startShow([
      { start: 0, resolve: () => ({ pid: 'explode', colour: BOMB_COLOUR }) },
      teamStep(EXPLODE_DUR, 1, 'round', GAMES.cs2.teams[1].colour),
    ]);
    announce('Bomb exploded', 'round to T', 1);
  }
  function skipBomb() {
    if (state.bomb) state.bomb.end = Math.min(state.bomb.end, now() + 10);
  }
  const bombRemaining = (t) => (state.bomb ? Math.max(0, state.bomb.end - t) : null);

  /** Call once per frame: runs the bomb timer and its beeps, and tidies old pulses. */
  function tick(t) {
    state.pulses = state.pulses.filter((p) => p.end > t - 8);
    const b = state.bomb;
    if (!b) return;
    const remaining = b.end - t;
    if (remaining <= 0) { explode(); return; }
    $('bomb-time').textContent = remaining.toFixed(1);
    if (t >= b.nextBeep) {
      b.interval = beepInterval(remaining);
      b.lastBeep = t;
      b.nextBeep = t + b.interval;
      addPulse(t, Math.min(0.08, b.interval * 0.4), 0.3 + 0.65 * (1 - remaining / BOMB_SECONDS));
    }
  }

  /* ----- the Match panel ----- */
  const $ = (id) => panel.querySelector(`#${id}`);
  panel.innerHTML = `
    <div class="panel-title"><span>Match</span><span class="muted">Simulated</span></div>
    <div class="sim">
      <div class="sim-row">
        <span class="label">Game</span>
        <div class="seg" role="group" aria-label="Game">
          <button class="seg-btn" data-game="lol" aria-pressed="true">League of Legends</button>
          <button class="seg-btn" data-game="cs2" aria-pressed="false">Counter-Strike 2</button>
        </div>
      </div>
      <div class="sim-row">
        <span class="label">You support</span>
        <div class="seg" role="group" aria-label="You support" id="team-seg"></div>
      </div>
      <table class="ev" id="events">
        <thead><tr><th>Event</th><th id="ev-h0"></th><th id="ev-h1"></th></tr></thead>
        <tbody></tbody>
      </table>
      <div class="bomb" id="bomb" hidden>
        <div class="bomb-time"><span class="label">Bomb</span><b id="bomb-time">40.0</b><span class="label">s</span></div>
        <div class="bomb-actions">
          <button class="seg-btn" id="bomb-defuse">Defuse</button>
          <button class="seg-btn" id="bomb-explode">Let it explode</button>
          <button class="seg-btn" id="bomb-skip">Skip to 10 s</button>
        </div>
      </div>
      <div id="sim-extra"></div>
      <p class="sim-status" id="sim-status" aria-live="polite">Waiting for an event.</p>
      <label class="switch"><input type="checkbox" id="sound"><span class="box"></span>Sound</label>
      <p class="sim-note"></p>
    </div>`;
  panel.querySelector('.sim-note').textContent = note;
  if (link) {
    const p = document.createElement('p');
    p.className = 'sim-link';
    p.innerHTML = `<a href="${link.href}"></a>`;
    p.firstChild.textContent = link.text;
    panel.querySelector('.sim').append(p);
  }

  function setStatus(text) { $('sim-status').textContent = text; }
  function setEventsEnabled(on) {
    for (const b of panel.querySelectorAll('#events .ev-btn')) b.disabled = !on;
  }
  function buildPanel() {
    const game = GAMES[state.game];
    for (const b of panel.querySelectorAll('[data-game]')) {
      b.setAttribute('aria-pressed', String(b.dataset.game === state.game));
    }
    const seg = $('team-seg');
    seg.textContent = '';
    game.teams.forEach((team, i) => {
      const b = document.createElement('button');
      b.className = 'seg-btn';
      b.setAttribute('aria-pressed', String(i === state.team));
      b.style.setProperty('--c', team.colour);
      b.innerHTML = '<span class="swatch"></span>';
      b.append(team.name);
      b.addEventListener('click', () => { state.team = i; buildPanel(); });
      seg.append(b);
    });
    game.teams.forEach((team, i) => {
      const th = $(`ev-h${i}`);
      th.textContent = i === state.team ? `${team.name} · you` : team.name;
      th.classList.toggle('you', i === state.team);
    });
    const tbody = panel.querySelector('#events tbody');
    tbody.textContent = '';
    for (const event of game.events) {
      const tr = document.createElement('tr');
      const name = document.createElement('td');
      name.textContent = event.name;
      tr.append(name);
      game.teams.forEach((team, i) => {
        const td = document.createElement('td');
        if (event.only !== undefined && event.only !== i) {
          td.className = 'none';
          td.textContent = '—';
        } else {
          const b = document.createElement('button');
          b.className = 'ev-btn';
          b.style.setProperty('--c', team.colour);
          b.textContent = team.name;
          b.setAttribute('aria-label', `${event.name}, ${team.name}`);
          b.disabled = !!state.bomb;
          b.addEventListener('click', () => trigger(event.id, i));
          td.append(b);
        }
        tr.append(td);
      });
      tbody.append(tr);
    }
  }
  function setGame(id) {
    if (!GAMES[id] || id === state.game) return;
    if (state.bomb) stopBomb();
    cancelFuturePulses(now());
    state.show = null;
    state.game = id;
    state.team = 0;
    setStatus('Waiting for an event.');
    buildPanel();
  }

  for (const b of panel.querySelectorAll('[data-game]')) {
    b.addEventListener('click', () => setGame(b.dataset.game));
  }
  $('bomb-defuse').addEventListener('click', defuse);
  $('bomb-explode').addEventListener('click', explode);
  $('bomb-skip').addEventListener('click', skipBomb);
  $('sound').addEventListener('change', (e) => {
    state.sound = e.target.checked;
    if (state.sound && !audio) audio = new AudioContext();
    if (audio && state.sound) audio.resume();
  });
  buildPanel();

  return {
    state,
    colour,
    light,
    strengthAt,
    tick,
    trigger,
    defuse,
    explode,
    skipBomb,
    bombRemaining,
    setGame,
    teams: () => GAMES[state.game].teams,
    extraSlot: $('sim-extra'),
  };
}
