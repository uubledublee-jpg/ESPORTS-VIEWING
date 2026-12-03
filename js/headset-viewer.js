/* VR headset 3D viewer settings — ISDN 1001 Group 5.
 *
 * The viewer itself is shared with the SyncBand page (cad-viewer.js). This file says which
 * model to load and how its parts look, and gives the match events of Stage 3 their hooks:
 * window.HeadsetModel drives the six light lines (like the SyncBand's LEDs).
 *
 * Coordinates: the CAD model has its origin between the eyes, +X the wearer's right,
 * +Y forward through the visor, +Z up (mm). In the web scene, model +Z is up and model +Y
 * points toward web -Z.
 */
import * as THREE from 'three';
import { createViewer } from './cad-viewer.js';

const NAMES = {
  visor_cover: 'Visor cover',
  light_visor_top: 'Light line, visor top',
  light_visor_rim: 'Light line, visor rim',
  front_shell: 'Front shell',
  rear_shell: 'Rear shell',
  face_gasket: 'Face gasket',
  lens_module: 'Pancake lens module',
  display: 'Micro-OLED display',
  eye_tracking_ring: 'Eye-tracking ring',
  eye_ir_led: 'Infrared LED',
  eye_camera: 'Eye-tracking camera',
  ipd_rod: 'Eye-distance rod and screw',
  ipd_motor: 'Eye-distance motor',
  main_board: 'Main board',
  processor: 'Processor',
  heat_spreader: 'Heat spreader',
  fan: 'Fan',
  tracking_camera: 'Tracking camera',
  passthrough_camera: 'Colour camera',
  pivot_hub: 'Pivot hub',
  side_arm: 'Side arm',
  light_arm: 'Light line, arm',
  hinge_pin: 'Hinge pin',
  speaker_driver: 'Speaker',
  halo: 'Halo',
  forehead_pad: 'Forehead pad',
  rear_pad: 'Rear pad',
  top_strap: 'Top strap',
  rear_pod: 'Rear pod',
  battery: 'Battery',
  dial: 'Size dial',
  cable: 'Cable',
};
// Parts that become see-through in X-ray: everything that hides the inside
const OUTER = new Set(['visor_cover', 'front_shell', 'rear_shell', 'face_gasket', 'pivot_hub',
  'side_arm', 'halo', 'forehead_pad', 'rear_pad', 'top_strap', 'rear_pod', 'dial']);
const LIGHTS = new Set(['light_visor_top', 'light_visor_rim', 'light_arm']);
const SOFT = new Set(['face_gasket', 'forehead_pad', 'rear_pad', 'top_strap']);
const METAL = new Set(['ipd_rod', 'ipd_motor', 'hinge_pin', 'heat_spreader', 'battery']);
const LIGHT_IDLE = 1.4;   // resting glow of the light lines (D52 colours)

function material(group, hex, base) {
  if (LIGHTS.has(group)) {
    return new THREE.MeshStandardMaterial({ ...base, color: hex, emissive: hex,
      emissiveIntensity: LIGHT_IDLE, roughness: 0.4 });
  }
  if (group === 'visor_cover') {
    return new THREE.MeshPhysicalMaterial({ ...base, color: hex, roughness: 0.12, metalness: 0.1,
      clearcoat: 1, clearcoatRoughness: 0.05 });
  }
  if (group === 'lens_module') {
    return new THREE.MeshPhysicalMaterial({ ...base, color: hex, roughness: 0.15, metalness: 0.05,
      clearcoat: 1 });
  }
  if (SOFT.has(group)) {
    return new THREE.MeshStandardMaterial({ ...base, color: hex, roughness: 0.95 });
  }
  if (METAL.has(group)) {
    return new THREE.MeshStandardMaterial({ ...base, color: hex, roughness: 0.35, metalness: 0.6 });
  }
  return new THREE.MeshStandardMaterial({ ...base, color: hex, roughness: 0.6 });
}

/* hooks for the match events (Stage 3) */
function onReady({ parts, info }) {
  const total = document.getElementById('mass-total');
  if (total && info.total_mass_g) total.textContent = `${Math.round(info.total_mass_g)} g · target 400 g`;

  const LINE_NAMES = {
    visor_top: 'light_visor_top', visor_left: 'light_visor_rim_left',
    visor_right: 'light_visor_rim_right', visor_bottom: 'light_visor_rim_bottom',
    arm_left: 'light_arm_left', arm_right: 'light_arm_right',
  };
  const byInstance = new Map(parts.filter((p) => LIGHTS.has(p.group)).map((p) => [p.instance, p]));
  const rest = new Map([...byInstance].map(([k, p]) => [k, p.mat.color.getHex()]));
  const c = new THREE.Color();
  const api = {
    lines: Object.keys(LINE_NAMES),
    /** Light one line: 'visor_top', 'visor_left', 'visor_right', 'visor_bottom', 'arm_left', 'arm_right'. */
    setLine(name, colour, intensity = 1) {
      const p = byInstance.get(LINE_NAMES[name]);
      if (!p) return;
      c.set(colour);
      p.mat.color.copy(c);
      p.mat.emissive.copy(c);
      p.mat.emissiveIntensity = intensity;
    },
    setAllLines(colour, intensity = 1) { for (const n of api.lines) api.setLine(n, colour, intensity); },
    /** Back to the resting colours: cyan top and arms, red rim. */
    resetLines() {
      for (const n of api.lines) api.setLine(n, rest.get(LINE_NAMES[n]), LIGHT_IDLE);
    },
  };
  window.HeadsetModel = api;
  window.dispatchEvent(new CustomEvent('headset:ready', { detail: api }));
}

createViewer({
  rootName: 'headset',
  assets: { parts: 'assets/headset/parts.json', dims: 'assets/headset/dimensions.json',
    glb: 'assets/headset/headset.glb' },
  prefix: 'VR',
  names: NAMES,
  outer: OUTER,
  material,
  glowing: LIGHTS,
  renderOrder: (g) => (OUTER.has(g) ? 2 : 0),
  capColour: (g, hex) => (SOFT.has(g) ? new THREE.Color(0x8d9096) : hex.clone().lerp(new THREE.Color(0xffffff), 0.35)),
  xrayOpacity: (g) => (g === 'halo' || g === 'side_arm' ? 0.16 : 0.08),
  // Camera directions in web coordinates (model +X = web +X, model +Y = web -Z, model +Z = web +Y)
  views: {
    iso: new THREE.Vector3(1, 0.7, -1.15),      // angled: front, wearer's right, above
    front: new THREE.Vector3(0, 0, -1),         // looking at the visor
    side: new THREE.Vector3(1, 0, 0),           // wearer's right side
    top: new THREE.Vector3(0, 1, 0.002),        // looking down, front at the top
    rear: new THREE.Vector3(0, 0.05, 1),        // from behind: rear pod and dial
  },
  // keeps the wearer's left half (model X <= cut), so from the right you see inside
  section: { normal: new THREE.Vector3(-1, 0, 0), sign: 1, label: 'X' },
  distance: { min: 80, max: 2500 },
  onReady,
});
