/* SyncBand 3D viewer settings — ISDN 1001 Group 5.
 *
 * The viewer itself is shared with the VR Headset page (cad-viewer.js). This file says which
 * model to load and how its parts look, and gives the match-event simulation (match-sim.js)
 * its hooks: window.SyncBandModel drives the 40 LEDs and the motor.
 *
 * Coordinates: the CAD model uses X across the wrist, Y along the arm, Z up (mm).
 */
import * as THREE from 'three';
import { createViewer } from './cad-viewer.js';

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

function material(group, hex, base) {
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

/* hooks for the match-event simulation */
function onReady({ parts, groups }) {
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

createViewer({
  rootName: 'syncband',
  assets: { parts: 'assets/parts.json', dims: 'assets/dimensions.json', glb: 'assets/syncband.glb' },
  prefix: 'SB',
  names: NAMES,
  outer: OUTER,
  material,
  glowing: new Set(['led']),
  renderOrder: (g) => (g === 'led_window' ? 3 : SILICONE.has(g) ? 2 : 0),
  capColour: (g, hex) => (SILICONE.has(g) || g === 'led_window' ? new THREE.Color(0xd5d8d4)
    : hex.clone().multiplyScalar(0.82)),
  xrayOpacity: (g) => (g === 'led_window' ? 0.06 : 0.1),
  // Camera directions in web coordinates (model -Y = web +Z, model +Z = web +Y)
  views: {
    iso: new THREE.Vector3(0.9, 0.75, 1.1),     // angled, from the clasp side, front and above
    front: new THREE.Vector3(0, 0, 1),          // looking along the arm
    top: new THREE.Vector3(0, 1, 0.002),        // looking down on the LED window
    side: new THREE.Vector3(1, 0, 0),           // looking at the clasp side
    under: new THREE.Vector3(0, -1, 0.002),     // looking up at the pod
  },
  // keeps the part of the band behind the cut (model Y >= cut), so from the front you see inside
  section: { normal: new THREE.Vector3(0, 0, -1), sign: -1, label: 'Y' },
  distance: { min: 45, max: 700 },
  onReady,
});
