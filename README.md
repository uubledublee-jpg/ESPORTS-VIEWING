# Immersive Esports Viewing — ISDN 1001 Group 5

The project website: an index page, the interactive SyncBand and VR headset 3D models and a stadium view.
Plain HTML, CSS and JavaScript, with no build step. Everything it needs (the 3D library, fonts and
the CAD model) is stored in this folder, so it works offline.

## Open it on a laptop (also offline, e.g. at the roadshow)

Browsers will not load the 3D model from a file opened by double-clicking, so start a small web
server in this folder:

```
python3 -m http.server 8000
```

then open http://localhost:8000 in a browser.

## What is in here

| Path | What it is |
|---|---|
| `index.html` | Start page: interactive SyncBand 3D model and match events |
| `stadium.html` | Simulated arena: one band per seat |
| `headset.html` | Interactive VR headset 3D model |
| `css/site.css` | All styling; the accent colour is `--accent` |
| `js/cad-viewer.js` | The 3D viewer, shared by both product pages |
| `js/syncband-viewer.js` | SyncBand viewer settings; LED and motor hooks for the match events |
| `js/headset-viewer.js` | Headset viewer settings; light-line hooks for the match events |
| `js/match-core.js` | Match events, light and vibration patterns, Match panel (shared) |
| `js/match-sim.js` | Drives the band's LEDs and motor on the SyncBand page |
| `js/stadium.js` | The arena, crowd, light shows, cameras and big screen |
| `assets/syncband.glb` | The SyncBand CAD model (millimetres) |
| `assets/parts.json` | Parts list: material, size, purpose, exploded offsets |
| `assets/dimensions.json` | Dimension lines drawn by the viewer |
| `assets/headset/` | The VR headset CAD model, parts list and dimension lines |
| `assets/paper/` | Paper grain and printed grid textures (made by `tools/make_paper.py`) |
| `assets/footage/` | Optional match clip for the big screen, and its event list (see the README there) |
| `vendor/three/` | three.js r187 (MIT licence) |
| `vendor/fonts/` | Roboto Condensed and Source Sans 3 (SIL Open Font Licence) |
