/* =========================================================================
   DREAMSCAPES — M+ L2, Open Gallery 212
   A browser-based 3D exhibition prototype.
   Three.js r160. All geometry generated from data/exhibition.json.
   ========================================================================= */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ------------------------------------------------------------------ utils */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const DEG = Math.PI / 180;
const IS_TOUCH = matchMedia('(pointer:coarse)').matches;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EYE = 1.62;

const state = {
  started: false,
  mode: 'walk',           // walk | overview
  panelOpen: false,
  activeArt: null,
  tour: false,
  tourIndex: 0,
  yaw: -Math.PI / 2,
  pitch: 0,
  dragging: false,
  dragMoved: 0,
  lastPointer: { x: 0, y: 0 },
  keys: new Set(),
  mobileMove: new Set(),
  hover: null,
  sleepTimer: null,
  lightPreset: 'white',
  lightTargets: {},
  dreams: [],
  micLevel: 0,
  micStream: null,
  soundOn: false,
  roomAudioOn: false,
  viewSaved: null,
  clock: new THREE.Clock(),
  ready: false,
};

let D, scene, camera, renderer, controls, raycaster, pointerNDC;
let wallGroup, ceilingGroup, artGroup, furnitureGroup, lightGroup, particleGroup;
let artTextures = {};
let hotspots = [];
let blockers = [];
let minimapBase;
let planCanvas;
let dreamCanvas, dreamTexture;
let introTexture;
let lijnLights = [];
let lijnVideoTexture;
let violaScreens = [];
let caustic;
let tourAnim = null;
let spotlightFixtures = [];
let micAnalyser = null;

/* ------------------------------------------------------------- canvas text */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function texFromCanvas(c, { repeat = null, srgb = true, data = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer ? renderer.capabilities.getMaxAnisotropy() : 4);
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.needsUpdate = true;
  return t;
}

function wrapLines(g, text, maxWidth, chinese = false) {
  const lines = [];
  let line = '';
  if (chinese) {
    for (const ch of text) {
      if (ch === '\n') { lines.push(line); line = ''; continue; }
      const test = line + ch;
      if (g.measureText(test).width > maxWidth && line) { lines.push(line); line = ch; }
      else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }
  for (const word of text.split(' ')) {
    const test = line ? line + ' ' + word : word;
    if (g.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}
function drawParagraph(g, text, x, y, maxWidth, lineHeight, chinese = false) {
  const lines = wrapLines(g, text, maxWidth, chinese);
  for (const l of lines) {
    g.fillText(l, x, y);
    y += lineHeight;
  }
  return y;
}
function letterSpaced(g, text, x, y, spacing) {
  let cx = x;
  for (const ch of text) {
    g.fillText(ch, cx, y);
    cx += g.measureText(ch).width + spacing;
  }
  return cx;
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/* --------------------------------------------------------------- textures */
function floorTexture() {
  const c = makeCanvas(1024, 1024), g = c.getContext('2d');
  g.fillStyle = '#b08a5d'; g.fillRect(0, 0, 1024, 1024);
  const plankH = 1024 / 7;
  for (let i = 0; i < 7; i++) {
    const y = i * plankH;
    const tone = 154 + Math.random() * 22;
    g.fillStyle = `rgb(${tone + 18},${tone - 4},${tone - 38})`;
    g.fillRect(0, y + 1, 1024, plankH - 2);
    // grain
    for (let k = 0; k < 26; k++) {
      g.strokeStyle = `rgba(96,70,42,${0.03 + Math.random() * 0.05})`;
      g.lineWidth = 0.7 + Math.random() * 1.3;
      g.beginPath();
      const yy = y + Math.random() * plankH;
      g.moveTo(0, yy);
      for (let x = 0; x < 1024; x += 40) g.lineTo(x, yy + Math.sin(x * 0.012 + k) * 3 + (Math.random() - 0.5) * 3);
      g.stroke();
    }
    // seams
    g.fillStyle = 'rgba(92,68,44,.28)';
    g.fillRect(0, y, 1024, 1.4);
    for (let k = 0; k < 2; k++) g.fillRect((i * 337 + k * 511) % 1024, y, 1.2, plankH);
  }
  return texFromCanvas(c, { repeat: [0.5, 0.5] });
}
function noiseTexture(base, variance, size = 512) {
  const c = makeCanvas(size, size), g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const [r, gg, b] = base;
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * variance;
    img.data[i] = clamp(r + n, 0, 255);
    img.data[i + 1] = clamp(gg + n, 0, 255);
    img.data[i + 2] = clamp(b + n, 0, 255);
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return texFromCanvas(c, { repeat: [4, 4] });
}
function shadowTexture() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  grd.addColorStop(0, 'rgba(0,0,0,.52)');
  grd.addColorStop(0.55, 'rgba(0,0,0,.22)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  return texFromCanvas(c, { srgb: false });
}
function glowTexture(color = '255,235,220') {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, `rgba(${color},.95)`);
  grd.addColorStop(0.25, `rgba(${color},.4)`);
  grd.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  return texFromCanvas(c, { srgb: false });
}

/* --------------------------------------------------------------- 3D helpers */
const materials = {};
function makeMaterials() {
  materials.wall = new THREE.MeshStandardMaterial({ color: 0xf0ebe1, roughness: 0.93, metalness: 0 });
  materials.wallShade = new THREE.MeshStandardMaterial({ color: 0xe6dfd2, roughness: 0.95 });
  materials.ceiling = new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.94 });
  materials.ceilBeam = new THREE.MeshStandardMaterial({ color: 0xb08c61, roughness: 0.72, metalness: 0.02 });
  materials.wood = new THREE.MeshStandardMaterial({ color: 0x97754f, roughness: 0.65, metalness: 0.02 });
  materials.darkWood = new THREE.MeshStandardMaterial({ color: 0x39271c, roughness: 0.55, metalness: 0.05 });
  materials.black = new THREE.MeshStandardMaterial({ color: 0x141312, roughness: 0.9 });
  materials.blackGloss = new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.35, metalness: 0.2 });
  materials.concrete = new THREE.MeshStandardMaterial({ color: 0xa9a196, roughness: 0.92 });
  materials.steel = new THREE.MeshStandardMaterial({ color: 0x9a9a94, roughness: 0.38, metalness: 0.85 });
  materials.bronze = new THREE.MeshStandardMaterial({ color: 0x7a5c3c, roughness: 0.38, metalness: 0.7 });
  materials.fabric = new THREE.MeshStandardMaterial({ color: 0x59524a, roughness: 1 });
  materials.fabricLight = new THREE.MeshStandardMaterial({ color: 0xc3b7a3, roughness: 1 });
  materials.carpet = new THREE.MeshStandardMaterial({ color: 0x4d4943, roughness: 1 });
  materials.white = new THREE.MeshStandardMaterial({ color: 0xf3eee4, roughness: 0.9 });
  materials.emissive = new THREE.MeshBasicMaterial({ color: 0xfff2dc });
  materials.frame = new THREE.MeshStandardMaterial({ color: 0x2a241d, roughness: 0.55, metalness: 0.15 });
  materials.frameOak = new THREE.MeshStandardMaterial({ color: 0x6b4d31, roughness: 0.6, metalness: 0.02 });
  materials.frameBlack = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 });
  materials.glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.15, side: THREE.DoubleSide });
  materials.gold = new THREE.MeshStandardMaterial({ color: 0xc99b57, roughness: 0.35, metalness: 0.8 });
}

function box(w, h, d, mat, x, y, z, rotY = 0, parent = scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  parent.add(m);
  return m;
}

function contactShadow(x, z, w, d, opacity = 0.5) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({ map: contactShadow.tex, transparent: true, opacity, depthWrite: false, color: 0x000000 }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.012, z);
  m.renderOrder = 1;
  furnitureGroup.add(m);
  return m;
}
contactShadow.tex = null;

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    const hit = ((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}
function polyCenter(poly) {
  let x = 0, z = 0;
  for (const p of poly) { x += p[0]; z += p[1]; }
  return [x / poly.length, z / poly.length];
}

/* ------------------------------------------------------------------ build */
function buildRoom() {
  const H = D.room.height;
  const poly = D.room.polygon;
  const shape = new THREE.Shape();
  poly.forEach(([x, z], i) => {
    const X = x, Y = -z;
    if (i === 0) shape.moveTo(X, Y); else shape.lineTo(X, Y);
  });
  shape.closePath();

  const floorGeo = new THREE.ShapeGeometry(shape);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTexture(), color: 0xffffff, roughness: 0.78, metalness: 0.02 });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true;
  scene.add(floor);

  const ceilGeo = new THREE.ShapeGeometry(shape);
  // same orientation as the floor so the L-shape is not mirrored
  ceilGeo.rotateX(-Math.PI / 2);
  ceilingGroup = new THREE.Group();
  // A flat, luminous acoustic ceiling. Basic material keeps it from going
  // black when the gallery's area lights are aimed at the floor.
  const ceil = new THREE.Mesh(ceilGeo, new THREE.MeshBasicMaterial({ color: 0xdcd5c8, side: THREE.DoubleSide }));
  ceil.position.y = H;
  ceilingGroup.add(ceil);
  scene.add(ceilingGroup);

  // floor under the entry recess
  const entryFloor = box(2.7, 0.01, 4.3, materials.concrete, -1.35, 0.005, 3.57);
  entryFloor.receiveShadow = true;

  // walls
  wallGroup = new THREE.Group(); scene.add(wallGroup);
  const t = 0.25;
  const centroid = polyCenter(poly);
  for (const w of D.room.walls) {
    const a = new THREE.Vector2(w.a[0], w.a[1]);
    const b = new THREE.Vector2(w.b[0], w.b[1]);
    const len = a.distanceTo(b);
    const dir = b.clone().sub(a).normalize();
    // WALLS are ordered so that the right-hand normal (dz, -dx) points
    // outward for every segment, including the concave entry recess.
    // (Verified against the clockwise ROOM polygon; a centroid test is
    // unreliable in a concave room.)
    const normal = new THREE.Vector2(dir.y, -dir.x);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const offset = normal.clone().multiplyScalar(t / 2);
    const rot = -Math.atan2(dir.y, dir.x);
    const addPiece = (s0, s1, y0, y1) => {
      const l = s1 - s0;
      if (l < 0.002 || y1 - y0 < 0.002) return;
      const c = a.clone().add(dir.clone().multiplyScalar((s0 + s1) / 2)).add(offset);
      const m = new THREE.Mesh(new THREE.BoxGeometry(l, y1 - y0, t), materials.wall);
      m.position.set(c.x, (y0 + y1) / 2, c.y);
      m.rotation.y = rot;
      m.receiveShadow = true;
      wallGroup.add(m);
      // skirting
      if (y0 < 0.01) {
        const sk = new THREE.Mesh(new THREE.BoxGeometry(l, 0.09, t + 0.012), new THREE.MeshStandardMaterial({ color: 0xcfc7b9, roughness: 1 }));
        sk.position.set(c.x, 0.045, c.y); sk.rotation.y = rot; wallGroup.add(sk);
      }
    };
    const openings = (w.openings || []).slice().sort((p, q) => p.from - q.from);
    let cursor = 0;
    for (const o of openings) {
      addPiece(cursor, o.from, 0, H);
      addPiece(o.from, o.to, o.head, H); // lintel
      cursor = o.to;
    }
    addPiece(cursor, len, 0, H);
  }

  // entry portal: header + timber frame + open double doors
  box(0.26, H - 3.6, 4.28, materials.wall, 0, (H + 3.6) / 2, 3.57);
  box(0.2, 3.6, 0.24, materials.darkWood, 0.08, 1.8, 1.43);
  box(0.2, 3.6, 0.24, materials.darkWood, 0.08, 1.8, 5.71);
  box(0.2, 0.24, 4.28, materials.darkWood, 0.08, 3.58, 3.57);
  // door leaves, opened into the room
  for (const side of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(0.14, 1.7, side < 0 ? 1.55 : 5.59);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.9, 3.35, 0.07), materials.darkWood);
    leaf.position.set(0, 0, side < 0 ? 0.95 : -0.95);
    hinge.add(leaf);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 8), materials.gold);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(0.05, 0.0, side < 0 ? 1.7 : -1.7);
    hinge.add(handle);
    hinge.rotation.y = side < 0 ? Math.PI * 0.52 : -Math.PI * 0.52;
    wallGroup.add(hinge);
  }
  // threshold
  box(0.28, 0.02, 4.3, materials.concrete, 0.02, 0.01, 3.57);

  // ceiling wood beams in the north bar
  for (let x = 2.6; x < 29.4; x += 1.75) {
    box(0.14, 0.2, 6.85, materials.ceilBeam, x, H - 0.1, 3.57);
  }
  // linear light strips
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xfff5e3 });
  for (const z of [1.15, 3.55, 5.95]) {
    for (let x = 3.0; x < 28.8; x += 4.6) {
      box(3.0, 0.035, 0.09, stripMat, x + 1.5, H - 0.25, z);
    }
  }
  for (const x of [14.4, 18.5, 22.6, 26.7]) {
    for (let z = 8.4; z < 31.0; z += 4.4) {
      box(0.09, 0.035, 2.9, stripMat, x, H - 0.25, z + 1.45);
    }
  }
  // white-painted structural beams across the east arm (M+ gallery language)
  const beamMat = new THREE.MeshStandardMaterial({ color: 0xe2dcd1, roughness: 0.92 });
  for (let z = 8.6; z < 31.0; z += 3.3) {
    box(17.05, 0.3, 0.4, beamMat, 21.4, H - 0.16, z);
    box(16.6, 0.035, 0.055, new THREE.MeshBasicMaterial({ color: 0x171512 }), 21.4, H - 0.33, z + 1.65);
  }

  // zone rugs / floor fields
  const rugLab = new THREE.Mesh(new THREE.PlaneGeometry(16.7, 18.4),
    new THREE.MeshStandardMaterial({ color: 0x3a3731, roughness: 1, transparent: true, opacity: 0.9 }));
  rugLab.rotation.x = -Math.PI / 2; rugLab.position.set(21.4, 0.007, 22.2); scene.add(rugLab);
  // dark threshold strip where the painting gallery becomes the large-work hall
  box(17.0, 0.012, 0.12, materials.darkWood, 21.4, 0.008, 12.5);
  const rugThreshold = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.0),
    new THREE.MeshStandardMaterial({ color: 0xb9ad9b, roughness: 1, transparent: true, opacity: 0.55 }));
  rugThreshold.rotation.x = -Math.PI / 2; rugThreshold.position.set(3.0, 0.008, 4.4); scene.add(rugThreshold);

  // entry corridor (outside 212, towards the atrium)
  box(0.16, 4.3, 4.3, materials.concrete, -2.72, 2.15, 3.57);
  box(2.72, 0.12, 0.16, materials.concrete, -1.36, 4.25, 1.42);
  box(2.72, 0.12, 0.16, materials.concrete, -1.36, 4.25, 5.72);
  const corridorCeil = box(2.72, 0.12, 4.3, materials.ceiling, -1.36, 4.25, 3.57);
  const atriumGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.6), new THREE.MeshBasicMaterial({ color: 0xfff7e8 }));
  atriumGlow.position.set(-2.74, 2.0, 3.57); atriumGlow.rotation.y = Math.PI / 2; scene.add(atriumGlow);
  const atriumLight = new THREE.PointLight(0xfff1d8, 0.8, 8, 1.2);
  atriumLight.position.set(-2.2, 2.4, 3.57); scene.add(atriumLight);
  // sign
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3),
    new THREE.MeshBasicMaterial({ map: signTexture('M+  /  200 ATRIUM', 900, 220), transparent: true }));
  signMesh.position.set(-1.55, 3.0, 5.58); signMesh.rotation.y = Math.PI; scene.add(signMesh);
  // room number above the portal inside
  const roomSign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.26),
    new THREE.MeshBasicMaterial({ map: signTexture('212  ·  OPEN GALLERY', 1100, 190), transparent: true }));
  roomSign.position.set(0.145, 4.15, 3.57); roomSign.rotation.y = Math.PI / 2; scene.add(roomSign);

  // exit door in the south bay
  const exitFrame = new THREE.Group();
  box(0.16, 2.5, 0.16, materials.black, 13.52, 1.25, 32.76, 0, exitFrame);
  box(0.16, 2.5, 0.16, materials.black, 15.18, 1.25, 32.76, 0, exitFrame);
  box(1.8, 0.14, 0.16, materials.black, 14.35, 2.47, 32.76, 0, exitFrame);
  const exitDoor = box(1.55, 2.35, 0.08, new THREE.MeshStandardMaterial({ color: 0x3f4140, roughness: 0.6, metalness: 0.4 }), 14.35, 1.175, 32.79, 0, exitFrame);
  const glowStrip = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 2.2), new THREE.MeshBasicMaterial({ color: 0xffe6b8 }));
  glowStrip.position.set(13.56, 1.2, 32.74); glowStrip.rotation.y = -Math.PI / 2; exitFrame.add(glowStrip);
  scene.add(exitFrame);
  const exitSign = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.18),
    new THREE.MeshBasicMaterial({ map: signTexture('EXIT  出口', 620, 150, '#1c6b46'), transparent: true }));
  exitSign.position.set(14.35, 2.72, 32.72); exitSign.rotation.y = Math.PI; scene.add(exitSign);
  const exitLight = new THREE.PointLight(0xffe6b0, 0.45, 3, 1.5);
  exitLight.position.set(14.35, 1.7, 32.4); scene.add(exitLight);
}

function signTexture(text, w, h, color = '#f3eadc') {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.clearRect(0, 0, w, h);
  g.fillStyle = color;
  g.font = `600 ${Math.round(h * 0.42)}px "Helvetica Neue",Arial,"Microsoft JhengHei",sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  return texFromCanvas(c);
}

/* ------------------------------------------------------------ wall graphics */
function introWallTexture() {
  const W = 1400, H = 1600;
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  // colour bar
  const bar = g.createLinearGradient(0, 0, 0, H);
  bar.addColorStop(0, '#8ca6c8'); bar.addColorStop(0.5, '#d9a58b'); bar.addColorStop(1, '#f0dcc2');
  g.fillStyle = bar; g.fillRect(86, 90, 10, H - 240);

  const x = 150;
  g.fillStyle = '#a29a8c';
  g.font = '500 25px "Helvetica Neue",Arial,sans-serif';
  g.fillText('M+ · LEVEL 2 · OPEN GALLERY 212', x, 120);

  g.fillStyle = '#171512';
  g.font = '400 152px "Iowan Old Style",Georgia,"Times New Roman",serif';
  g.fillText('DREAMSCAPES', x - 6, 292);

  g.fillStyle = '#4b463f';
  g.font = '400 58px "Microsoft JhengHei","PingFang HK",sans-serif';
  letterSpaced(g, '夢境景觀', x, 378, 18);

  g.strokeStyle = 'rgba(30,28,24,.35)'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(x, 432); g.lineTo(x + 1120, 432); g.stroke();

  g.fillStyle = '#55504a';
  g.font = '400 33px "Iowan Old Style",Georgia,serif';
  g.fillText('Memories and Stories after Sleep  ·  睡眠後的記憶和故事', x, 492);

  g.fillStyle = '#171512';
  g.font = '400 53px "Iowan Old Style",Georgia,serif';
  g.fillText('Sleep is more than an absence of time.', x, 632);
  g.fillText('It also enters another place.', x, 700);

  g.fillStyle = '#2a2723';
  g.font = '400 29px "Microsoft JhengHei","PingFang HK",sans-serif';
  g.fillText('睡眠不止於時間的空白，也會進入另一個地方。', x, 770);

  g.fillStyle = '#3b3833';
  g.font = '400 31px "Helvetica Neue",Arial,"Microsoft JhengHei",sans-serif';
  let y = 860;
  y = drawParagraph(g, 'This exhibition imagines the gallery as a house between waking and sleep. In the first rooms, paintings keep dream-images the way memory keeps a room. Beyond the threshold, light, sound and your own body are invited to make a dream that can be shared.', x, y, 1120, 45);
  y += 18;
  g.fillStyle = '#4c4740';
  g.font = '400 27px "Microsoft JhengHei","PingFang HK",sans-serif';
  y = drawParagraph(g, '本展把展廳設想為一座介於清醒與睡眠之間的房子。前半部，繪畫像記憶一樣替我們保存夢的圖像；穿過門檻之後，光、聲音與你的身體將被邀請，共同製造一場可以被分享的夢。', x, y, 1120, 43, true);

  g.fillStyle = '#8a8175';
  g.font = '400 24px "Helvetica Neue",Arial,sans-serif';
  g.fillText('Please walk slowly.  請慢行。', x, 1410);
  g.fillStyle = '#6c6459';
  g.font = '500 21px "Helvetica Neue",Arial,sans-serif';
  g.fillText('1 JUL 2027 — 31 AUG 2027', x, 1480);
  g.font = '400 20px "Helvetica Neue",Arial,sans-serif';
  g.fillText('CURATED BY IDDA 4002AEF GROUP · 2026', x, 1520);

  return texFromCanvas(c);
}

function chapterTexture(which) {
  const isOne = which === 'one';
  const W = 2048, H = isOne ? 760 : 860;
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#a39b8d';
  g.font = '500 30px "Helvetica Neue",Arial,sans-serif';
  g.fillText(isOne ? 'I' : 'II', 100, 120);
  g.fillStyle = '#171512';
  g.font = '400 116px "Iowan Old Style",Georgia,serif';
  g.fillText(isOne ? 'THE DREAM ARCHIVE' : 'THE FEELING OF DREAMS', 100, 245);
  g.fillStyle = '#4b463f';
  g.font = '400 48px "Microsoft JhengHei","PingFang HK",sans-serif';
  letterSpaced(g, isOne ? '夢的檔案' : '夢的感覺', 100, 316, 12);
  g.strokeStyle = 'rgba(30,28,24,.3)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(100, 352); g.lineTo(W - 100, 352); g.stroke();
  g.fillStyle = '#3b3833';
  g.font = '400 34px "Helvetica Neue",Arial,"Microsoft JhengHei",sans-serif';
  let y = 430;
  y = drawParagraph(g, isOne
    ? 'Painting is an archaeology of dreams. The images in this room do not hurry to explain dreams; they preserve the impressions of dreams—fear, desire, repetition, lightness and weight.'
    : 'If a dream can be lit, recorded, measured or shared, is it still private? In this darker room, the works need your body: rest here, listen, speak, sleep for a while.', 100, y, W - 210, 47);
  y += 12;
  g.fillStyle = '#5a544b';
  g.font = '400 27px "Microsoft JhengHei","PingFang HK",sans-serif';
  drawParagraph(g, isOne
    ? '繪畫是夢境的考古學，這個空間裏的圖像不急於解釋夢，而是保存夢的印象——恐懼、慾望、重複、輕與重。'
    : '如果夢可以被照亮、錄音、測量或分享，它還是私人的嗎？在較暗的展廳裡，作品需要你的身體：休息、聆聽、說話，或睡一會。', 100, y, W - 210, 42, true);
  return texFromCanvas(c);
}

function exitWallTexture() {
  const W = 1500, H = 700;
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#9a9184';
  g.font = '500 28px "Helvetica Neue",Arial,sans-serif';
  g.fillText('EPILOGUE', 90, 100);
  g.fillStyle = '#171512';
  g.font = '400 110px "Iowan Old Style",Georgia,serif';
  g.fillText('WAKING UP', 90, 220);
  g.fillStyle = '#4b463f';
  g.font = '400 44px "Microsoft JhengHei","PingFang HK",sans-serif';
  letterSpaced(g, '醒來', 92, 286, 12);
  g.strokeStyle = 'rgba(30,28,24,.3)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(90, 320); g.lineTo(W - 90, 320); g.stroke();
  g.fillStyle = '#3b3833';
  g.font = '400 32px "Helvetica Neue",Arial,"Microsoft JhengHei",sans-serif';
  drawParagraph(g, 'What you have just experienced — was it someone else’s dream, or your own?', 90, 400, W - 200, 44);
  g.fillStyle = '#5a544b';
  g.font = '400 26px "Microsoft JhengHei","PingFang HK",sans-serif';
  drawParagraph(g, '你剛剛經歷過的，是別人的夢，還是自己的？', 90, 480, W - 200, 40, true);
  return texFromCanvas(c);
}

function wallPlane(texture, w, h, x, y, z, rotY = 0, opts = {}) {
  const mat = new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false, opacity: opts.opacity ?? 1, depthWrite: false, side: THREE.DoubleSide });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  m.renderOrder = 2;
  scene.add(m);
  return m;
}

function buildWallGraphics() {
  introTexture = introWallTexture();
  wallPlane(introTexture, 3.92, 4.46, 4.168, 2.56, 2.60, -Math.PI / 2);
  // The Dream Archive title is on the south wall of the north gallery,
  // directly opposite paintings 01/02.
  wallPlane(chapterTexture('one'), 4.8, 1.78, 9.7, 2.72, 7.0, Math.PI);
  wallPlane(exitWallTexture(), 4.1, 1.91, 19.7, 2.05, 31.268, Math.PI);

  // Lower-part wall text above bench B, on the north face of the partition.
  const wc = makeCanvas(1400, 420), wg = wc.getContext('2d');
  wg.clearRect(0, 0, 1400, 420);
  wg.fillStyle = '#3b3833'; wg.font = '400 58px "Iowan Old Style",Georgia,serif';
  wg.fillText('THE FEELING OF DREAMS', 40, 100);
  wg.fillStyle = '#6d655a'; wg.font = '500 23px "Helvetica Neue",Arial,sans-serif';
  wg.fillText('夢的感覺', 42, 142);
  wg.fillStyle = '#5c5448'; wg.font = '400 25px "Georgia",serif';
  wg.fillText('Beyond this wall, the dream becomes light, sound and rest.', 42, 210);
  wg.fillStyle = '#7d7467'; wg.font = '400 21px "Microsoft JhengHei",sans-serif';
  wg.fillText('牆的另一邊，夢變成光、聲音與休息。', 42, 250);
  wallPlane(texFromCanvas(wc), 3.2, 0.96, 14.7, 2.65, 12.32, Math.PI);

  // huge "I" / "II" ghost numerals? subtle vertical marks at threshold
  const markMat = new THREE.MeshBasicMaterial({ color: 0x171512, transparent: true, opacity: 0.05 });
  const markGeo = new THREE.PlaneGeometry(0.5, 3.2);

  // Sweet Solar Dreams caption on east wall in the lab
  const c = makeCanvas(1200, 420), g = c.getContext('2d');
  g.clearRect(0, 0, 1200, 420);
  g.fillStyle = '#3b3833'; g.font = '400 84px "Iowan Old Style",Georgia,serif';
  g.fillText('Sweet Solar Dreams', 40, 130);
  g.fillStyle = '#6d655a'; g.font = '500 28px "Helvetica Neue",Arial,sans-serif';
  g.fillText('LILIANE LIJN · 2002 / 2022–23', 42, 190);
  g.fillStyle = '#7d7467'; g.font = '400 26px "Microsoft JhengHei",sans-serif';
  g.fillText('光、聲音與睡眠的三聯自畫像', 42, 245);
  const tx = texFromCanvas(c);
  wallPlane(tx, 4.6, 1.61, 29.80, 3.45, 16.2, -Math.PI / 2, { opacity: 0.92 });

  // The Dreamers title outside black box
  const c2 = makeCanvas(900, 320), g2 = c2.getContext('2d');
  g2.clearRect(0, 0, 900, 320);
  g2.fillStyle = '#e8ddcb'; g2.font = '400 74px "Iowan Old Style",Georgia,serif';
  g2.fillText('The Dreamers', 30, 105);
  g2.fillStyle = '#b9ab95'; g2.font = '500 25px "Helvetica Neue",Arial,sans-serif';
  g2.fillText('BILL VIOLA · 2013 · 7-CHANNEL VIDEO', 32, 160);
  g2.fillStyle = '#9f927f'; g2.font = '400 24px "Microsoft JhengHei",sans-serif';
  g2.fillText('七頻道錄像 · 6.5 × 6.5 × 3.5 m', 32, 212);

  // 13 — caption on the west wall
  const c13 = makeCanvas(1200, 420), g13 = c13.getContext('2d');
  g13.clearRect(0, 0, 1200, 420);
  g13.fillStyle = '#3b3833'; g13.font = '400 84px "Iowan Old Style",Georgia,serif';
  g13.fillText('Communal Dreams', 40, 120);
  g13.fillStyle = '#6d655a'; g13.font = '500 28px "Helvetica Neue",Arial,sans-serif';
  g13.fillText('CARSTEN HÖLLER, ADAM HAAR & SETH RISKIN · 2025', 42, 178);
  g13.fillStyle = '#7d7467'; g13.font = '400 24px "Microsoft JhengHei",sans-serif';
  g13.fillText('Participatory sleeping environment · 380 × 260 × 340 cm', 42, 224);
  g13.fillStyle = '#7d7467'; g13.font = '400 26px "Microsoft JhengHei",sans-serif';
  g13.fillText('三張床，一個共享的夢境。', 42, 278);
  wallPlane(texFromCanvas(c13), 4.6, 1.61, 12.86, 3.0, 18.5, Math.PI / 2, { opacity: 0.95 });

  // 14 — caption on the east wall
  const c14 = makeCanvas(1200, 420), g14 = c14.getContext('2d');
  g14.clearRect(0, 0, 1200, 420);
  g14.fillStyle = '#3b3833'; g14.font = '400 84px "Iowan Old Style",Georgia,serif';
  g14.fillText('Rehearsal Room', 40, 120);
  g14.fillStyle = '#6d655a'; g14.font = '500 28px "Helvetica Neue",Arial,sans-serif';
  g14.fillText("NICOLE L'HUILLIER · 2025–26", 42, 178);
  g14.fillStyle = '#7d7467'; g14.font = '400 24px "Microsoft JhengHei",sans-serif';
  g14.fillText('Sound installation · 480 × 300 × 480 cm', 42, 224);
  g14.fillStyle = '#7d7467'; g14.font = '400 26px "Microsoft JhengHei",sans-serif';
  g14.fillText('一圈聲音，邀請你留下自己的夢。', 42, 278);
  wallPlane(texFromCanvas(c14), 4.6, 1.61, 29.80, 3.45, 21.5, -Math.PI / 2, { opacity: 0.95 });

  // 15 — white caption on the black box, left of the entrance
  const c15 = makeCanvas(900, 450), g15 = c15.getContext('2d');
  g15.clearRect(0, 0, 900, 450);
  g15.fillStyle = '#f3eadc'; g15.font = '400 58px "Iowan Old Style",Georgia,serif';
  g15.fillText('The Dreamers', 28, 90);
  g15.fillStyle = '#d8cbb8'; g15.font = '500 22px "Helvetica Neue",Arial,sans-serif';
  g15.fillText('BILL VIOLA · 2013', 30, 140);
  g15.fillStyle = '#c0b29f'; g15.font = '400 20px "Microsoft JhengHei",sans-serif';
  g15.fillText('7-channel video · 6.5 × 6.5 × 3.5 m', 30, 184);
  g15.fillStyle = '#c0b29f'; g15.font = '400 20px "Microsoft JhengHei",sans-serif';
  g15.fillText('七頻道錄像：水中的夢與醒來。', 30, 228);
  wallPlane(texFromCanvas(c15), 1.9, 0.95, 23.17, 2.0, 25.90, -Math.PI / 2, { opacity: 0.95 });


}

/* ------------------------------------------------------------------ frames */
function labelTexture(art) {
  const W = 720, H = 420;
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#f4efe4'; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(30,26,20,.22)'; g.lineWidth = 2; g.strokeRect(1, 1, W - 2, H - 2);
  g.fillStyle = '#8c8376';
  g.font = '500 23px "Helvetica Neue",Arial,sans-serif';
  g.fillText(art.num, 34, 52);
  g.fillStyle = '#171512';
  g.font = '600 30px "Helvetica Neue",Arial,"Microsoft JhengHei",sans-serif';
  let y = 96;
  for (const line of wrapLines(g, art.title, W - 70, false).slice(0, 2)) {
    g.fillText(line, 34, y); y += 35;
  }
  g.fillStyle = '#3f3a33';
  g.font = '400 25px "Helvetica Neue",Arial,"Microsoft JhengHei",sans-serif';
  g.fillText(art.artist, 34, y + 6); y += 36;
  g.fillStyle = '#6d655a';
  g.font = '400 21px "Helvetica Neue",Arial,sans-serif';
  g.fillText(`${art.year} · ${art.medium}`, 34, y + 4); y += 30;
  g.fillText(`${art.dims[0]} × ${art.dims[1]} cm${art.dims[2] > 5 ? ' × ' + art.dims[2] + ' cm' : ''}`, 34, y + 2);
  g.fillStyle = '#9b917f';
  g.font = '400 18px "Helvetica Neue",Arial,sans-serif';
  g.fillText(art.collection, 34, H - 34);
  return texFromCanvas(c);
}

function frameForArt(art, texture) {
  const w = art.dims[1] / 100;
  const h = art.dims[0] / 100;
  const depth = clamp(art.dims[2] / 100, 0.045, 0.18);
  const group = new THREE.Group();
  const frameMat = art.id === 'ernst_nightingale' ? materials.frameOak : materials.frame;
  const f = 0.035;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + f * 2, h + f * 2, depth), frameMat);
  frame.position.z = -depth / 2;
  group.add(frame);
  // backing shadow
  const back = new THREE.Mesh(new THREE.BoxGeometry(w + f * 2 + 0.02, h + f * 2 + 0.02, 0.012), materials.black);
  back.position.z = -depth - 0.008; group.add(back);

  const imgMat = new THREE.MeshStandardMaterial({
    map: texture, roughness: 0.62, metalness: 0.02,
    emissive: new THREE.Color(0xffffff), emissiveMap: texture, emissiveIntensity: 0.34,
  });
  const img = new THREE.Mesh(new THREE.PlaneGeometry(w, h), imgMat);
  img.position.z = 0.002;
  group.add(img);

  if (art.id === 'ernst_nightingale') {
    // the real work has a projecting wooden gate / knob: add a small sculptural note
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), materials.gold);
    knob.position.set(w / 2 - 0.03, 0.12, 0.1); group.add(knob);
    const gate = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, 0.02), materials.wood);
    gate.position.set(-w / 2 + 0.12, -h / 4, 0.07); gate.rotation.z = 0.15; group.add(gate);
  }

  // label
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.187),
    new THREE.MeshBasicMaterial({ map: labelTexture(art), toneMapped: false }));
  label.position.set(w / 2 + 0.24, -0.04, 0.03);
  group.add(label);

  // hotspot
  const hs = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.55, h + 0.55),
    new THREE.MeshBasicMaterial({ visible: false }));
  hs.position.z = 0.14;
  hs.userData = { artworkId: art.id };
  group.add(hs);
  hotspots.push(hs);
  group.userData.art = art;
  return group;
}

function buildArtworks() {
  artGroup = new THREE.Group(); scene.add(artGroup);
  const H = D.room.height;
  const eastX = 29.965 - 0.125;
  for (const art of D.artworks) {
    if (art.wall === 'object') continue;
    const tex = artTextures[art.id];
    if (!tex) continue;
    const group = frameForArt(art, tex);
    if (art.wall === 'north') {
      group.position.set(art.u, art.center_y, 0.135);
      group.rotation.y = 0;
    } else if (art.wall === 'east') {
      group.position.set(eastX - 0.01, art.center_y, art.u);
      group.rotation.y = -Math.PI / 2;
    }
    artGroup.add(group);
    art._group = group;
    addArtSpot(art, group);
  }
  // chapter I sign at the north wall (right of paintings)
  // wall plane is built separately
}

function addArtSpot(art, group) {
  const H = D.room.height;
  const target = new THREE.Vector3();
  group.getWorldPosition(target);
  target.y = art.center_y;
  let pos;
  if (art.wall === 'north') {
    pos = new THREE.Vector3(art.u, H - 0.35, 1.35);
    target.z += 0.05;
  } else {
    pos = new THREE.Vector3(eastXSpot(), H - 0.35, art.u);
    target.x -= 0.05;
  }
  addSpot(pos, target, 1.55, 0xfff2df, 0.3, true);
}
function eastXSpot() { return 29.965 - 1.35; }

/* ------------------------------------------------------------------- lights */
function addSpot(pos, target, intensity, color, angle, fixture = false) {
  const sp = new THREE.SpotLight(color, intensity, 11, angle, 0.62, 1.2);
  sp.position.copy(pos);
  sp.target.position.copy(target);
  scene.add(sp); scene.add(sp.target);
  sp.userData.base = intensity;
  lightGroup.add(sp);
  if (fixture) {
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.2, 12), materials.black);
    head.position.copy(pos);
    head.lookAt(target);
    head.rotateX(Math.PI / 2);
    lightGroup.add(head);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.045, 12), new THREE.MeshBasicMaterial({ color: 0xfff6e5 }));
    lens.position.copy(pos);
    lens.lookAt(target);
    lens.translateZ(0.101);
    lightGroup.add(lens);
  }
  return sp;
}
function addRect(pos, w, h, intensity, color = 0xfff4e4) {
  const r = new THREE.RectAreaLight(color, intensity, w, h);
  r.position.copy(pos);
  r.lookAt(pos.x, 0, pos.z + 0.001);
  r.userData.base = intensity;
  scene.add(r);
  return r;
}
function buildLights() {
  lightGroup = new THREE.Group(); scene.add(lightGroup);
  RectAreaLightUniformsLib.init();
  const H = D.room.height;
  const hemi = new THREE.HemisphereLight(0xfff8ee, 0x8a7f71, 0.5);
  scene.add(hemi); lightGroup.add(hemi); hemi.userData.base = 0.5;
  const amb = new THREE.AmbientLight(0xfffbf3, 0.14);
  scene.add(amb); lightGroup.add(amb); amb.userData.base = 0.14;
  const dir = new THREE.DirectionalLight(0xfff8ef, 0.22);
  dir.position.set(12, 24, 8); scene.add(dir); lightGroup.add(dir); dir.userData.base = 0.22;

  addRect(new THREE.Vector3(9, H - 0.12, 3.5), 12, 5.5, 1.0);
  addRect(new THREE.Vector3(23, H - 0.12, 3.5), 12, 5.5, 0.85);
  addRect(new THREE.Vector3(21, H - 0.12, 12.5), 14, 9.0, 0.75);
  addRect(new THREE.Vector3(21.4, H - 0.12, 22.2), 16.5, 18.4, 0.30);
  addRect(new THREE.Vector3(2.7, H - 0.12, 3.6), 5, 5, 0.7);

  // intro wall / threshold wash
  addSpot(new THREE.Vector3(2.1, H - 0.3, 3.6), new THREE.Vector3(4.15, 2.2, 2.6), 3.0, 0xfff3e0, 0.42, true);
  // Dream Archive title on the south wall of the north gallery
  addSpot(new THREE.Vector3(9.7, H - 0.3, 5.8), new THREE.Vector3(9.7, 2.2, 7.0), 2.2, 0xfff1da, 0.46, true);
  // lower-part wall text above bench B
  addSpot(new THREE.Vector3(14.7, H - 0.3, 10.4), new THREE.Vector3(14.7, 2.2, 12.30), 2.0, 0xfff1da, 0.4, true);
  // visitor Dream Archive board on the west wall
  addSpot(new THREE.Vector3(14.4, H - 0.3, 27.2), new THREE.Vector3(12.9, 2.0, 27.2), 1.6, 0xffefd6, 0.5, true);
  // epilogue
  addSpot(new THREE.Vector3(19.7, H - 0.3, 30.2), new THREE.Vector3(19.7, 2.0, 31.2), 1.8, 0xfff1da, 0.5, true);

  // installation accents
  const pl = new THREE.PointLight(0xffb27a, 1.2, 7, 1.2); pl.position.set(27.2, 2.6, 21.2); lightGroup.add(pl); pl.userData.base = 1.2;
  const pl2 = new THREE.PointLight(0x8fb4d9, 0.7, 6, 1.3); pl2.position.set(16, 2.4, 21); lightGroup.add(pl2); pl2.userData.base = 0.7;
  const pl3 = new THREE.PointLight(0xff8a6a, 0.5, 5, 1.4); pl3.position.set(20.2, 2.8, 22.6); lightGroup.add(pl3); pl3.userData.base = 0.5;
  const pl4 = new THREE.PointLight(0x7fa6c8, 0.8, 8, 1.3); pl4.position.set(26.5, 1.8, 28.3); lightGroup.add(pl4); pl4.userData.base = 0.8;

  // entrance darker threshold
  const thumb = new THREE.PointLight(0xffd9a8, 0.35, 4, 1.5); thumb.position.set(0.4, 2.3, 3.57); lightGroup.add(thumb); thumb.userData.base = 0.35;
}

/* ------------------------------------------------------------------ objects */
function boundingBoxFor(x, z, w, d, rot = 0) {
  if (Math.abs(rot) % 180 === 90) [w, d] = [d, w];
  return { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
}

function buildBench(x, z, w, rot = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = rot * DEG;
  const seat = new THREE.Mesh(new RoundedBoxGeometry(w, 0.12, 0.5, 3, 0.04), materials.wood);
  seat.position.y = 0.44; g.add(seat);
  const cushion = new THREE.Mesh(new RoundedBoxGeometry(w - 0.06, 0.05, 0.44, 3, 0.03), materials.fabricLight);
  cushion.position.y = 0.515; g.add(cushion);
  for (const sx of [-w / 2 + 0.16, w / 2 - 0.16]) {
    for (const sz of [-0.18, 0.18]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.38, 0.06), materials.darkWood);
      leg.position.set(sx, 0.19, sz); g.add(leg);
    }
  }
  furnitureGroup.add(g);
  contactShadow(x, z, w + 0.5, 0.9, 0.46);
  const b = boundingBoxFor(x, z, w, 0.62, rot);
  blockers.push(b);
  return g;
}

function buildPouf(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.34, 0.42, 24), materials.fabricLight);
  p.position.y = 0.21; g.add(p);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.36, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), materials.fabricLight);
  cap.position.y = 0.42; cap.scale.y = 0.28; g.add(cap);
  furnitureGroup.add(g);
  contactShadow(x, z, 1.0, 1.0, 0.36);
  blockers.push({ x0: x - 0.4, x1: x + 0.4, z0: z - 0.4, z1: z + 0.4 });
}

function buildTable() {
  const x = D.objects.reading_table.pos[0], z = D.objects.reading_table.pos[1];
  const w = 2.1, d = 0.9;
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const top = new THREE.Mesh(new RoundedBoxGeometry(w, 0.08, d, 3, 0.02), materials.wood);
  top.position.y = 0.76; g.add(top);
  for (const sx of [-w / 2 + 0.12, w / 2 - 0.12]) for (const sz of [-d / 2 + 0.1, d / 2 - 0.1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), materials.darkWood);
    leg.position.set(sx, 0.36, sz); g.add(leg);
  }
  const bookCols = [0x8f4b3c, 0x38505f, 0xd9c7a8, 0x2f2b26];
  for (let i = 0; i < 4; i++) {
    const bk = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, 0.24), new THREE.MeshStandardMaterial({ color: bookCols[i], roughness: 0.8 }));
    bk.position.set(-0.55 + i * 0.34, 0.82 + (i % 2) * 0.05, (i % 2 ? -0.12 : 0.1));
    bk.rotation.y = (i - 1.5) * 0.15; g.add(bk);
  }
  // small reading lamp
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 8), materials.black);
  stem.position.set(0.75, 1.0, -0.28); g.add(stem);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.12, 20, 1, true), materials.black);
  shade.position.set(0.75, 1.2, -0.28); shade.rotation.x = Math.PI; g.add(shade);
  const bulb = new THREE.PointLight(0xffe2b5, 0.45, 3, 1.5); bulb.position.set(0.75, 1.16, -0.28); g.add(bulb);
  furnitureGroup.add(g);
  contactShadow(x, z, w + 0.6, d + 0.6, 0.4);
  blockers.push({ x0: x - w / 2 - 0.05, x1: x + w / 2 + 0.05, z0: z - d / 2 - 0.05, z1: z + d / 2 + 0.05 });
  for (const s of D.objects.reading_stools) buildStool(s[0], s[1]);
}
function buildStool(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 18), materials.wood);
  seat.position.y = 0.45; g.add(seat);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.43, 12), materials.darkWood);
  leg.position.y = 0.22; g.add(leg);
  furnitureGroup.add(g);
  contactShadow(x, z, 0.55, 0.55, 0.3);
}

/* ============================================================ FLOOR PLAN DRAWING
   One source for the tactile plan at the entrance and the interface floor plan.
   Rev10 layout: straight wall at z=12.5, single opening 16.5–18.3,
   title on the south wall of the north gallery, 12/13/14 final positions,
   three benches, no Large Works text. */
function drawFinalPlan(g, W, H, opts) {
  opts = opts || {};
  const detailed = !!opts.detailed;
  const bg = opts.bg || '#efece4';
  const ink = '#1b1814';
  const soft = '#6d675e';
  g.clearRect(0, 0, W, H);
  g.fillStyle = bg; g.fillRect(0, 0, W, H);

  const pad = detailed ? Math.max(26, W * 0.035) : 30;
  const top = detailed ? Math.max(22, H * 0.02) : 38;
  const sc = Math.min((W - pad * 2) / 29.97, (H - pad * 2 - top) / 32.83);
  const ox = pad + (W - pad * 2 - 29.97 * sc) / 2;
  const oy = top + (H - pad * 2 - top - 32.83 * sc) / 2;
  const X = x => ox + x * sc;
  const Z = z => oy + z * sc;

  if (!detailed) {
    g.fillStyle = '#6c6559';
    g.font = '600 13px Arial'; g.textAlign = 'left';
    g.fillText('TACTILE PLAN · ROOM 212', 22, 22);
  }

  // room floor + zones
  g.beginPath();
  D.room.polygon.forEach(([x, z], i) => i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)));
  g.closePath();
  g.fillStyle = '#f7f2e8'; g.fill();
  g.save(); g.clip();
  g.fillStyle = '#e5e3dd';
  g.fillRect(X(12.84), Z(12.5), 17.13 * sc, 20.33 * sc);
  g.fillStyle = '#eae6dd';
  g.fillRect(X(0), Z(0), 7.3 * sc, 7.14 * sc);
  // light grid
  g.strokeStyle = 'rgba(27,24,20,.085)'; g.lineWidth = 1;
  for (let i = 0; i <= 30; i++) {
    g.beginPath(); g.moveTo(X(i), Z(0)); g.lineTo(X(i), Z(32.83)); g.stroke();
  }
  for (let j = 0; j <= 33; j++) {
    g.beginPath(); g.moveTo(X(0), Z(j)); g.lineTo(X(29.97), Z(j)); g.stroke();
  }
  g.restore();

  // envelope
  g.strokeStyle = ink; g.lineWidth = detailed ? 6 : 5; g.lineJoin = 'round';
  g.beginPath();
  D.room.polygon.forEach(([x, z], i) => i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)));
  g.closePath(); g.stroke();

  // intro wall
  g.lineWidth = detailed ? 7 : 6;
  g.beginPath(); g.moveTo(X(4.3), Z(0.5)); g.lineTo(X(4.3), Z(4.7)); g.stroke();

  // straight partition with one opening
  const part = D.objects.partition;
  g.lineWidth = detailed ? 8 : 6;
  g.beginPath(); g.moveTo(X(part.x0), Z(part.z)); g.lineTo(X(part.opening[0]), Z(part.z)); g.stroke();
  g.beginPath(); g.moveTo(X(part.opening[1]), Z(part.z)); g.lineTo(X(part.x1), Z(part.z)); g.stroke();
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(X(part.opening[0]), Z(part.z) - 6); g.lineTo(X(part.opening[0]), Z(part.z) + 6); g.stroke();
  g.beginPath(); g.moveTo(X(part.opening[1]), Z(part.z) - 6); g.lineTo(X(part.opening[1]), Z(part.z) + 6); g.stroke();

  // entry
  g.strokeStyle = '#4f7fa8'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(X(-1.6), Z(3.57)); g.lineTo(X(-0.2), Z(3.57)); g.stroke();
  const ax = X(-0.2), ay = Z(3.57);
  g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax - 9, ay - 5); g.lineTo(ax - 9, ay + 5); g.closePath(); g.fillStyle = '#4f7fa8'; g.fill();
  g.fillStyle = soft; g.font = '600 10px Arial'; g.textAlign = 'left';
  g.fillText('ENTRY', X(0.35), Z(4.75));
  if (detailed) g.fillText('THRESHOLD', X(0.55), Z(2.55));

  // THE DREAM ARCHIVE title on the south wall of the north gallery
  g.strokeStyle = '#b5652f'; g.lineWidth = detailed ? 6 : 5;
  g.beginPath(); g.moveTo(X(7.30), Z(7.14)); g.lineTo(X(12.10), Z(7.14)); g.stroke();
  g.fillStyle = ink; g.font = detailed ? '400 18px Georgia' : '500 10px Arial';
  g.textAlign = 'left';
  g.fillText('THE DREAM ARCHIVE', X(7.30), Z(6.55));

  // artworks
  const artR = detailed ? 12 : 8;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const a of D.artworks) {
    let x, z;
    if (a.wall === 'north') { x = X(a.u); z = Z(0.55); }
    else if (a.wall === 'east') { x = X(29.32); z = Z(a.u); }
    else continue;
    g.beginPath(); g.arc(x, z, artR, 0, Math.PI * 2);
    g.fillStyle = '#fbf7ee'; g.fill(); g.strokeStyle = ink; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = ink; g.font = '600 ' + (detailed ? 10 : 7) + 'px Arial';
    g.fillText(a.num, x, z + 0.5);
  }

  // large works — final Rev10 positions
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // 12 platform (touches the partition)
  g.fillStyle = '#26241f'; g.strokeStyle = '#26241f'; g.lineWidth = 2;
  g.fillRect(X(24.35), Z(13.50), 5.3 * sc, 3.4 * sc);
  g.fillStyle = '#f7f2e8'; g.font = '600 ' + (detailed ? 14 : 9) + 'px Arial';
  g.fillText('12', X(27.0), Z(15.2));
  // 12 screen on the east wall, facing west
  g.strokeStyle = '#b5652f'; g.lineWidth = detailed ? 5 : 4;
  g.beginPath(); g.moveTo(X(29.84), Z(14.6)); g.lineTo(X(29.84), Z(16.0)); g.stroke();
  if (detailed) {
    g.fillStyle = '#b5652f'; g.font = '500 9px Arial'; g.textAlign = 'right';
    g.fillText('screen', X(29.55), Z(14.32));
  }
  // 13 communal
  g.beginPath(); g.arc(X(15.5), Z(18.5), 2.6 * sc, 0, Math.PI * 2);
  g.fillStyle = '#dbd7ce'; g.strokeStyle = ink; g.lineWidth = 2; g.fill(); g.stroke();
  g.fillStyle = ink; g.font = '600 ' + (detailed ? 14 : 9) + 'px Arial';
  g.fillText('13', X(15.5), Z(18.5));
  // 14 rehearsal, close to east wall
  g.beginPath(); g.arc(X(27.85), Z(21.5), 1.9 * sc, 0, Math.PI * 2);
  g.fillStyle = '#dbd7ce'; g.fill(); g.strokeStyle = ink; g.stroke();
  g.fillStyle = ink; g.font = '600 ' + (detailed ? 14 : 9) + 'px Arial';
  g.fillText('14', X(27.85), Z(21.5));
  // 15 black box
  g.fillStyle = '#2d2b26';
  g.fillRect(X(23.2), Z(24.8), 6.5 * sc, 6.5 * sc);
  g.fillStyle = '#f7f2e8'; g.font = '600 ' + (detailed ? 14 : 9) + 'px Arial';
  g.fillText('15', X(26.45), Z(28.05));
  if (detailed) {
    g.fillStyle = soft; g.font = '500 8px Arial'; g.textAlign = 'left';
    g.fillText('THE DREAMERS', X(24.0), Z(31.8));
  }

  // benches (three long benches)
  for (const b of D.objects.benches) {
    const w = b.rot ? b.size[1] : b.size[0];
    const d = b.rot ? b.size[0] : b.size[1];
    g.fillStyle = '#bb8f64'; g.strokeStyle = ink; g.lineWidth = 1.5;
    g.fillRect(X(b.pos[0] - w / 2), Z(b.pos[1] - d / 2), w * sc, d * sc);
    g.strokeRect(X(b.pos[0] - w / 2), Z(b.pos[1] - d / 2), w * sc, d * sc);
  }

  // Dream Wall / kiosk (west wall)
  g.strokeStyle = '#b5652f'; g.lineWidth = detailed ? 6 : 4;
  g.beginPath(); g.moveTo(X(12.86), Z(25.2)); g.lineTo(X(12.86), Z(29.2)); g.stroke();
  g.fillStyle = '#b5652f'; g.fillRect(X(13.25), Z(28.55), 0.52 * sc, 0.5 * sc);
  if (detailed) {
    g.fillStyle = soft; g.font = '500 9px Arial'; g.textAlign = 'left';
    g.fillText('DREAM WALL', X(13.1), Z(30.0));
  }

  // wall text above bench B (north face of partition)
  g.strokeStyle = '#b5652f'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(X(13.2), Z(12.43)); g.lineTo(X(16.2), Z(12.43)); g.stroke();
  if (detailed) {
    g.fillStyle = soft; g.font = '500 8px Arial'; g.textAlign = 'left';
    g.fillText('text', X(13.25), Z(12.22));
  }

  // short intro-text ticks: 12 east wall, 13 west wall, 14 east wall
  g.strokeStyle = ink; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(X(29.8), Z(15.7)); g.lineTo(X(29.8), Z(16.7)); g.stroke();
  g.beginPath(); g.moveTo(X(13.0), Z(18.1)); g.lineTo(X(13.0), Z(18.9)); g.stroke();
  g.beginPath(); g.moveTo(X(29.8), Z(21.1)); g.lineTo(X(29.8), Z(21.9)); g.stroke();
  g.beginPath(); g.moveTo(X(23.25), Z(25.2)); g.lineTo(X(23.25), Z(26.7)); g.stroke();

  // you are here (modal only)
  if (detailed) {
    let hx = camera.position.x, hz = camera.position.z;
    if (!state.started || hx < 0.2 || hx > 29.7 || hz < 0.2 || hz > 32.6) { hx = 1.15; hz = 3.57; }
    g.beginPath(); g.arc(X(hx), Z(hz), 4.5, 0, Math.PI * 2); g.fillStyle = ink; g.fill();
    g.beginPath(); g.arc(X(hx), Z(hz), 8, 0, Math.PI * 2); g.strokeStyle = ink; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = ink; g.font = '600 8px Arial'; g.textAlign = 'left';
    g.fillText('YOU ARE HERE', X(hx) + 12, Z(hz) + 3);
  }

  // north arrow
  g.save(); g.translate(W - 42, 40);
  g.fillStyle = ink; g.beginPath(); g.moveTo(0, -12); g.lineTo(-4, 6); g.lineTo(0, 2); g.lineTo(4, 6); g.closePath(); g.fill();
  g.fillStyle = soft; g.font = '500 8px Arial'; g.textAlign = 'center'; g.fillText('N', 0, 17);
  g.restore();
}

function buildTactileConsole() {
  const x = 2.55, z = 6.86;
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const body = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.9, 0.42, 3, 0.03), materials.white);
  body.position.y = 0.45; g.add(body);
  // tactile plan face inclined — same drawing as the interface floor plan
  const c = makeCanvas(1000, 620), ct = c.getContext('2d');
  drawFinalPlan(ct, 1000, 620, { detailed: false, bg: '#e9e1d2' });
  const tex = texFromCanvas(c);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.68), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  face.position.set(0, 0.93, -0.20); face.rotation.set(0.42, Math.PI, 0); g.add(face);
  // braille strip
  const braille = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.05), new THREE.MeshStandardMaterial({ color: 0xc9bfae, roughness: 1 }));
  braille.position.set(0, 0.82, -0.19); braille.rotation.y = Math.PI; g.add(braille);
  furnitureGroup.add(g);
  contactShadow(x, z, 1.6, 0.8, 0.35);
  blockers.push({ x0: x - 0.7, x1: x + 0.7, z0: z - 0.26, z1: z + 0.26 });
}

/* --------------------------------------------------------------- installation */
function buildLijn() {
  const cx = 27.0, cz = 15.2;
  const platform = new THREE.Mesh(new RoundedBoxGeometry(5.3, 0.13, 3.4, 3, 0.04), materials.blackGloss);
  platform.position.set(cx, 0.065, cz); furnitureGroup.add(platform);
  const glow = new THREE.PointLight(0xff9b72, 1.4, 6, 1.3); glow.position.set(cx, 1.6, cz); lightGroup.add(glow); glow.userData.base = 1.4;
  lijnLights = [glow];

  const configs = [
    { x: 25.55, z: 15.35, color: 0x2a2a2e, light: 0x7fb3e6, pillow: 0x1a1a1f },
    { x: 27.05, z: 14.75, color: 0x5c2c4e, light: 0xff5f9b, pillow: 0x51213f },
    { x: 28.55, z: 15.35, color: 0xf0e7db, light: 0xffb27a, pillow: 0xdfcbb4 },
  ];
  const plinthGeo = new THREE.CylinderGeometry(0.47, 0.5, 0.72, 28);
  for (let i = 0; i < 3; i++) {
    const c = configs[i];
    const plinth = new THREE.Mesh(plinthGeo, materials.white);
    plinth.position.set(c.x, 0.36, c.z); furnitureGroup.add(plinth);
    contactShadow(c.x, c.z, 1.25, 1.25, 0.5);
    const pillow = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.24, 0.92, 5, 0.1),
      new THREE.MeshStandardMaterial({ color: c.pillow, roughness: 0.3, metalness: 0.05, emissive: new THREE.Color(c.light), emissiveIntensity: 0.55 }));
    pillow.position.set(c.x, 0.84, c.z); pillow.rotation.y = i * 0.7; pillow.rotation.z = 0.03; furnitureGroup.add(pillow);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 28, 20), materials.bronze);
    head.scale.set(0.9, 1.15, 1.05);
    head.position.set(c.x, 1.05, c.z); head.rotation.y = -0.4; furnitureGroup.add(head);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(i === 1 ? '255,120,180' : i === 2 ? '255,190,140' : '140,180,230'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 }));
    sp.position.set(c.x, 1.0, c.z); sp.scale.set(2.6, 2.6, 1); furnitureGroup.add(sp);
    const pl = new THREE.PointLight(c.light, 0.85, 3.2, 1.4); pl.position.set(c.x, 1.15, c.z); lightGroup.add(pl); pl.userData.base = 0.85; lijnLights.push(pl);
    blockers.push({ x0: c.x - 0.58, x1: c.x + 0.58, z0: c.z - 0.58, z1: c.z + 0.58 });
    // eye feathers for #3
    if (i === 2) {
      for (let k = 0; k < 18; k++) {
        const a = k / 18 * Math.PI * 2;
        const feather = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.34, 5), new THREE.MeshStandardMaterial({ color: 0xf2e6d6, roughness: 1 }));
        feather.position.set(c.x + Math.cos(a) * 0.58, 0.83, c.z + Math.sin(a) * 0.58);
        feather.rotation.z = Math.cos(a) * 0.9; feather.rotation.x = Math.sin(a) * 0.9;
        furnitureGroup.add(feather);
      }
    }
  }
  // video projection (abstract sleeping brain)
  const vc = makeCanvas(640, 360), vg = vc.getContext('2d');
  lijnVideoTexture = texFromCanvas(vc);
  // screen mounted on the east wall, facing west into the gallery
  const screenGroup = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.15, 1.85), materials.black);
  frame.position.set(29.84, 2.0, 15.2); screenGroup.add(frame);
  const proj = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.93), new THREE.MeshBasicMaterial({ map: lijnVideoTexture, toneMapped: false }));
  proj.position.set(29.78, 2.0, 15.2); proj.rotation.y = -Math.PI / 2; screenGroup.add(proj);
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.12), materials.steel);
  bracket.position.set(29.86, 1.55, 15.2); screenGroup.add(bracket);
  scene.add(screenGroup);
  const screenLight = new THREE.PointLight(0xffd7b0, 0.25, 3.5, 1.6);
  screenLight.position.set(28.9, 2.1, 15.2); scene.add(screenLight); lightGroup.add(screenLight); screenLight.userData.base = 0.25;
  lijnVideoTexture.userData.ctx = vg;
  // hotspot
  const hs = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.5, 3.6), new THREE.MeshBasicMaterial({ visible: false }));
  hs.position.set(cx, 1.2, cz); hs.userData = { artworkId: 'lijn_solar' }; scene.add(hs); hotspots.push(hs);
  blockers.push({ x0: 24.9, x1: 29.3, z0: 13.5, z1: 16.9 });
}

function buildCommunal() {
  const cx = 15.5, cz = 18.5;
  const group = new THREE.Group(); group.position.set(cx, 0, cz); furnitureGroup.add(group);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.65, 0.1, 64), materials.blackGloss);
  base.position.y = 0.05; group.add(base);
  // central glowing dome and a ring at its base
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.58, 28, 18, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xfff0d6, emissive: 0xffcf9b, emissiveIntensity: 0.65, roughness: 0.5 }));
  dome.position.y = 1.05; group.add(dome);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.018, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffe0b4 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 1.04; group.add(ring);
  const domeLight = new THREE.PointLight(0xffcf9b, 0.8, 4.5, 1.3); domeLight.position.set(0, 1.3, 0); group.add(domeLight);

  // Three sleeping cylinders point radially outward; their heads meet at the dome.
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3 - Math.PI / 2;
    const pod = new THREE.Group();
    pod.rotation.y = Math.PI / 2 - a;          // local +Z = radial outward
    pod.position.set(Math.cos(a) * 1.58, 0, Math.sin(a) * 1.58);
    // mattress and pillow (pillow towards the centre)
    const mattress = new THREE.Mesh(new RoundedBoxGeometry(0.98, 0.2, 2.3, 4, 0.06), materials.fabricLight);
    mattress.position.set(0, 0.48, 0); pod.add(mattress);
    const pillow = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.13, 0.36, 4, 0.05), materials.white);
    pillow.position.set(0, 0.62, -0.82); pod.add(pillow);
    // metal rib cage (no slats: cleaner silhouette)
    for (let z = -1.02; z <= 1.02; z += 0.68) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.018, 5, 22, Math.PI), materials.steel);
      rib.rotation.y = Math.PI / 2; rib.position.set(0, 0.58, z); pod.add(rib);
    }
    // red pendulum light above the pillow
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.7, 6), materials.steel);
    rod.position.set(0, 2.05, 0); pod.add(rod);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2a1a }));
    tip.position.set(0, 1.22, 0); pod.add(tip);
    const rl = new THREE.PointLight(0xff3b22, 0.42, 2.4, 1.6); rl.position.set(0, 1.3, 0); pod.add(rl);
    group.add(pod);
  }
  contactShadow(cx, cz, 6.0, 6.0, 0.55);
  blockers.push({ x0: cx - 2.7, x1: cx + 2.7, z0: cz - 2.7, z1: cz + 2.7 });
  const hs = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.6, 5.4), new THREE.MeshBasicMaterial({ visible: false }));
  hs.position.set(cx, 1.2, cz); hs.userData = { artworkId: 'communal_dreams' }; scene.add(hs); hotspots.push(hs);
}

function buildRehearsal() {
  const c = D.objects.rehearsal.center, r = D.objects.rehearsal.radius;
  const group = new THREE.Group(); group.position.set(c[0], 0, c[1]); furnitureGroup.add(group);
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.1, 48), new THREE.MeshStandardMaterial({ color: 0x4a443c, roughness: 1 }));
  platform.position.y = 0.05; group.add(platform);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r - 0.25, 0.02, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffd9a9 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.11; group.add(ring);
  // eight speakers facing centre
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.42, 0.2), materials.black);
    sp.position.set(Math.cos(a) * (r - 0.4), 0.55, Math.sin(a) * (r - 0.4));
    sp.rotation.y = -a + Math.PI / 2; group.add(sp);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.4, 8), materials.steel);
    stand.position.set(sp.position.x, 0.2, sp.position.z); group.add(stand);
  }
  // central low speaker / drum + cushions
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.55, 0.3, 32), new THREE.MeshStandardMaterial({ color: 0xd8c9b5, roughness: 0.65 }));
  drum.position.y = 0.25; group.add(drum);
  const cushions = [[-1.15, -0.6, 0.4], [0.95, -0.9, -0.3], [1.15, 0.7, 0.5], [-0.8, 1.1, -0.4], [0.2, 1.25, 0.2]];
  for (const [x, z, rot] of cushions) {
    const cu = new THREE.Mesh(new RoundedBoxGeometry(0.75, 0.18, 0.62, 4, 0.08), materials.fabricLight);
    cu.position.set(x, 0.16, z); cu.rotation.y = rot; group.add(cu);
  }
  // suspended ring light
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.035, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffd9a9 }));
  halo.rotation.x = Math.PI / 2; halo.position.y = 2.9; group.add(halo);
  const hl = new THREE.PointLight(0xffcf9b, 0.6, 6, 1.3); hl.position.set(0, 2.5, 0); group.add(hl); hl.userData.base = 0.6;
  contactShadow(c[0], c[1], r * 2.4, r * 2.4, 0.5);
  const hs = new THREE.Mesh(new THREE.BoxGeometry(r * 2.2, 2.4, r * 2.2), new THREE.MeshBasicMaterial({ visible: false }));
  hs.position.set(c[0], 1.2, c[1]); hs.userData = { artworkId: 'rehearsal_room' }; scene.add(hs); hotspots.push(hs);
}

function buildViolaRoom() {
  const { min, max, height } = D.objects.vid_box;
  const w = max[0] - min[0], d = max[1] - min[1];
  const cx = (min[0] + max[0]) / 2, cz = (min[1] + max[1]) / 2;
  const group = new THREE.Group(); group.position.set(cx, 0, cz); furnitureGroup.add(group);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x151413, roughness: 0.97 });
  // south, east, north walls; opening on the west side
  const wallT = 0.14;
  box(w, height, wallT, wallMat, 0, height / 2, d / 2 - wallT / 2, 0, group);
  box(wallT, height, d, wallMat, w / 2 - wallT / 2, height / 2, 0, 0, group);
  box(w, height, wallT, wallMat, 0, height / 2, -d / 2 + wallT / 2, 0, group);
  // west wall with 2.2m opening
  box(wallT, height, (d - 2.2) / 2, wallMat, -w / 2 + wallT / 2, height / 2, -(d + 2.2) / 4, 0, group);
  box(wallT, height, (d - 2.2) / 2, wallMat, -w / 2 + wallT / 2, height / 2, (d + 2.2) / 4, 0, group);
  box(wallT, height - 2.4, 2.2, wallMat, -w / 2 + wallT / 2, (height + 2.4) / 2, 0, 0, group);
  // dark ceiling
  box(w, 0.12, d, wallMat, 0, height - 0.06, 0, 0, group);
  // floor
  box(w, 0.04, d, new THREE.MeshStandardMaterial({ color: 0x1b1a18, roughness: 1 }), 0, 0.02, 0, 0, group);
  // blue ambient
  const bl = new THREE.PointLight(0x6d94b8, 0.55, 6, 1.4); bl.position.set(0, 2.3, 0); group.add(bl); bl.userData.base = 0.55;
  // seven vertical screens: 3 on east, 2 north, 2 south
  const sw = 0.925, sh = 1.555;
  const screenMatBase = new THREE.MeshBasicMaterial({ map: artTextures.viola_dreamers, toneMapped: false });
  const screens = [];
  const addScreen = (x, z, rotY) => {
    const tex = artTextures.viola_dreamers.clone();
    tex.needsUpdate = true;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(0.68, 0.68);
    tex.offset.set(0.1 + Math.random() * 0.2, 0.05 + Math.random() * 0.2);
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.07, sh + 0.07, 0.06), materials.black);
    const g = new THREE.Group(); g.position.set(x, 1.72, z); g.rotation.y = rotY;
    frame.position.z = -0.03; g.add(frame);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), mat); scr.position.z = 0.01; g.add(scr);
    group.add(g); screens.push(scr);
    const gl = new THREE.PointLight(0x89b6d8, 0.1, 2.2, 2); gl.position.set(x, 1.7, z + 0.4); group.add(gl);
  };
  for (let i = 0; i < 3; i++) addScreen(w / 2 - 0.2, -1.55 + i * 1.55, -Math.PI / 2);
  for (let i = 0; i < 2; i++) addScreen(-1.2 + i * 1.55, d / 2 - 0.2, Math.PI);
  for (let i = 0; i < 2; i++) addScreen(-1.2 + i * 1.55, -d / 2 + 0.2, 0);
  violaScreens = screens;
  // bench
  const bench = new THREE.Mesh(new RoundedBoxGeometry(2.6, 0.12, 0.55, 3, 0.03), materials.black);
  bench.position.set(0, 0.45, 0.4); group.add(bench);
  for (const sx of [-1.1, 1.1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 0.06), materials.steel);
    leg.position.set(sx, 0.2, 0.4); group.add(leg);
  }
  // water caustic light
  caustic = new THREE.PointLight(0x9cc8e6, 0.3, 3.5, 1.6); caustic.position.set(0, 2.2, 0); group.add(caustic);
  // collision walls
  blockers.push({ x0: min[0], x1: max[0], z0: min[1], z1: min[1] + 0.16 });
  blockers.push({ x0: min[0], x1: max[0], z0: max[1] - 0.16, z1: max[1] });
  blockers.push({ x0: max[0] - 0.16, x1: max[0], z0: min[1], z1: max[1] });
  blockers.push({ x0: min[0], x1: min[0] + 0.16, z0: min[1], z1: (min[1] + max[1]) / 2 - 1.1 });
  blockers.push({ x0: min[0], x1: min[0] + 0.16, z0: (min[1] + max[1]) / 2 + 1.1, z1: max[1] });
  const hs = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.6, 2.4), new THREE.MeshBasicMaterial({ visible: false }));
  hs.position.set(cx, 1.5, cz + 1.2); hs.userData = { artworkId: 'viola_dreamers' }; scene.add(hs); hotspots.push(hs);
}

function buildDreamWall() {
  const dw = D.objects.dream_wall;
  dreamCanvas = makeCanvas(2048, 640);
  dreamTexture = texFromCanvas(dreamCanvas);
  const mat = new THREE.MeshBasicMaterial({ map: dreamTexture, toneMapped: false });
  const w = dw.z1 - dw.z0;
  const h = dw.y1 - dw.y0;
  const cz = (dw.z0 + dw.z1) / 2;
  const cy = (dw.y0 + dw.y1) / 2;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  // restored: west wall, facing east into the large-work hall
  plane.position.set(dw.x + 0.006, cy, cz);
  plane.rotation.y = Math.PI / 2;
  scene.add(plane);
  // thin black border bars
  const fw = 0.05, fh = 0.06;
  const top = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, w + 0.16), materials.black);
  top.position.set(dw.x + 0.02, dw.y1 + 0.045, cz); scene.add(top);
  const bot = top.clone(); bot.position.y = dw.y0 - 0.045; scene.add(bot);
  const left = new THREE.Mesh(new THREE.BoxGeometry(fw, h + 0.16, fh), materials.black);
  left.position.set(dw.x + 0.02, cy, dw.z0 - 0.045); scene.add(left);
  const right = left.clone(); right.position.z = dw.z1 + 0.045; scene.add(right);
  // kiosk: original position, now rotated to face east with the wall
  const k = D.objects.kiosk;
  const g = new THREE.Group(); g.position.set(k.pos[0], 0, k.pos[1]);
  g.rotation.y = Math.PI / 2;
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 1.0, 12), materials.black);
  stand.position.y = 0.5; g.add(stand);
  const body = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.1, 0.42, 3, 0.03), materials.black);
  body.position.y = 1.06; body.rotation.x = -0.25; g.add(body);
  const sc = makeCanvas(720, 420), sg = sc.getContext('2d');
  sg.fillStyle = '#151412'; sg.fillRect(0, 0, 720, 420);
  sg.fillStyle = '#e8b99e'; sg.font = '500 24px "Helvetica Neue",Arial,sans-serif'; sg.fillText('DREAM RECORDER  ·  夢的錄音機', 40, 64);
  sg.fillStyle = '#f3eadc'; sg.font = '400 40px "Iowan Old Style",Georgia,serif'; sg.fillText('Leave a dream', 40, 150);
  sg.fillText('on the wall.', 40, 196);
  sg.fillStyle = '#a99e8f'; sg.font = '400 22px "Microsoft JhengHei",sans-serif'; sg.fillText('留下一場夢，讓它出現在牆上。', 40, 250);
  sg.fillStyle = '#e7a37e'; sg.font = '500 20px "Helvetica Neue",Arial,sans-serif'; sg.fillText('TOUCH TO BEGIN  →', 40, 340);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.4), new THREE.MeshBasicMaterial({ map: texFromCanvas(sc), toneMapped: false }));
  scr.position.set(0, 1.12, 0.06); scr.rotation.x = -0.18; g.add(scr);
  const kb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.18), materials.blackGloss);
  kb.position.set(0, 1.0, 0.16); g.add(kb);
  furnitureGroup.add(g);
  contactShadow(k.pos[0], k.pos[1], 1.0, 0.8, 0.35);
  blockers.push({ x0: k.pos[0] - 0.4, x1: k.pos[0] + 0.4, z0: k.pos[1] - 0.35, z1: k.pos[1] + 0.35 });
  const hs = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.5, 0.8), new THREE.MeshBasicMaterial({ visible: false }));
  hs.position.set(k.pos[0], 0.8, k.pos[1]); hs.userData = { dreamKiosk: true }; scene.add(hs); hotspots.push(hs);
  const pl = new THREE.PointLight(0xffe3c2, 0.4, 4, 1.5);
  pl.position.set(dw.x + 1.6, 2.4, cz); scene.add(pl); pl.userData.base = 0.4; lightGroup.add(pl);
}

function drawDreamWall() {
  const g = dreamCanvas.getContext('2d');
  const W = dreamCanvas.width, H = dreamCanvas.height;
  g.fillStyle = '#151310'; g.fillRect(0, 0, W, H);
  // faint stars
  for (let i = 0; i < 100; i++) {
    g.fillStyle = `rgba(255,236,210,${0.04 + Math.random() * 0.12})`;
    g.fillRect(Math.random() * W, Math.random() * H, 1.4, 1.4);
  }
  g.fillStyle = '#e8b99e'; g.font = '500 27px "Helvetica Neue",Arial,sans-serif';
  g.fillText('DREAM ARCHIVE  ·  夢的檔案', 54, 64);
  g.fillStyle = '#f4ecdf'; g.font = '400 72px "Iowan Old Style",Georgia,serif';
  g.fillText('dreams left by visitors', 54, 145);
  g.fillStyle = '#867b6b'; g.font = '400 25px "Microsoft JhengHei",sans-serif';
  g.fillText('觀眾留下的夢', 56, 190);
  const dreams = state.dreams.length ? state.dreams : ['I was walking through a house made of rain.', 'Someone called my name from under the water.', 'The museum had a room that only existed at night.'];
  g.font = '400 31px "Iowan Old Style",Georgia,"Microsoft JhengHei",serif';
  let y = 262;
  const colW = (W - 120) / 2;
  for (let i = 0; i < Math.min(dreams.length, 10); i++) {
    const col = i % 2, row = Math.floor(i / 2);
    const x = 56 + col * (colW + 30);
    const yy = 262 + row * 66;
    g.fillStyle = i % 3 === 0 ? '#f0dfca' : i % 3 === 1 ? '#c9d6e0' : '#e6c9bb';
    const txt = dreams[i].length > 54 ? dreams[i].slice(0, 52) + '…' : dreams[i];
    const lines = wrapLines(g, txt, colW - 30, false).slice(0, 2);
    g.fillStyle = 'rgba(255,255,255,.82)';
    lines.forEach((l, k) => g.fillText(l, x, yy + k * 34));
    g.fillStyle = 'rgba(231,163,126,.55)';
    g.fillRect(x, yy + 46, 34, 1);
  }
  dreamTexture.needsUpdate = true;
}

/* ---------------------------------------------------------------- particles */
function buildParticles() {
  const n = 240;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = 0.5 + Math.random() * 29;
    pos[i * 3 + 1] = 0.2 + Math.random() * 5.1;
    pos[i * 3 + 2] = 0.5 + Math.random() * 32;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xfff0d8, size: 0.018, transparent: true, opacity: 0.35, depthWrite: false, sizeAttenuation: true });
  particleGroup = new THREE.Points(geo, mat);
  scene.add(particleGroup);
}

/* ------------------------------------------------------------------ lights  */
function setLightPreset(name) {
  state.lightPreset = name;
  const H = D.room.height;
  let factor = 1;
  if (name === 'dusk') factor = 0.55;
  if (name === 'night') factor = 0.25;
  if (name === 'sleep') factor = 0.12;
  lightGroup.traverse(o => {
    if (o.isLight && typeof o.userData.base === 'number') {
      if (o.isSpotLight) o.intensity = o.userData.base * (name === 'white' ? 1 : (name === 'sleep' ? 0.08 : 0.7));
      else o.intensity = o.userData.base * factor;
    }
  });
  // keep the artworks' self-lit accents alive
  lijnLights.forEach(l => { if (l.isPointLight) l.intensity = name === 'white' ? l.userData.base : l.userData.base * 1.15; });
  scene.background = new THREE.Color(name === 'white' ? 0x0d0c0b : 0x070606);
}
function sleepMode(seconds = 30) {
  setLightPreset('sleep');
  toast('Sleep mode · 30 seconds. Lie back and listen.');
  clearTimeout(state.sleepTimer);
  state.sleepTimer = setTimeout(() => {
    setLightPreset('white');
    toast('Waking. 醒來。');
  }, seconds * 1000);
}

/* -------------------------------------------------------------------- build */
async function buildScene() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0c0b);
  camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.05, 220);
  renderer = new THREE.WebGLRenderer({ canvas: $('scene'), antialias: !IS_TOUCH, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.useLegacyLights = true;
  renderer.shadowMap.enabled = false;
  makeMaterials();
  contactShadow.tex = shadowTexture();
  furnitureGroup = new THREE.Group(); scene.add(furnitureGroup);

  buildRoom();
  buildIntroWall();
  buildLights();
  buildWallGraphics();

  // artworks need the group + wall spots
  buildArtworks();

  // furniture
  for (const b of D.objects.benches) buildBench(b.pos[0], b.pos[1], b.size[0], b.rot);
  for (const p of D.objects.poufs) buildPouf(p[0], p[1]);
  if (D.objects.reading_table) buildTable();
  buildTactileConsole();

  // large works
  buildLijn();
  buildCommunal();
  buildRehearsal();
  buildViolaRoom();
  buildDreamWall();
  buildParticles();
  drawDreamWall();

  // intro wall + partition already in objects? build them here
  buildPartition();

  // entry corridor blockers
  blockers.push({ x0: -2.9, x1: -2.65, z0: 1.4, z1: 5.8 });

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enabled = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 18;
  controls.maxDistance = 95;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.target.set(20, 0, 16);

  // start position: in the atrium corridor, looking east
  camera.position.set(-1.9, EYE, 3.57);
  state.yaw = -Math.PI / 2;
  state.pitch = -0.01;
  applyLook();

  raycaster = new THREE.Raycaster();
  pointerNDC = new THREE.Vector2();
  window.addEventListener('resize', onResize);
  bindEvents();
  buildMinimapBase();
  state.ready = true;
  animate();
}

function buildIntroWall() {
  const iw = D.objects.intro_wall;
  const [cx, cz] = iw.center;
  const [w, h, d] = [iw.size[0], iw.size[1], iw.size[2]];
  const g = new THREE.Group(); g.position.set(cx, 0, cz);
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), materials.wall);
  body.position.y = h / 2; g.add(body);
  // shadow gap / dark reveal at the base
  const base = new THREE.Mesh(new THREE.BoxGeometry(w + 0.015, 0.06, d + 0.015), materials.darkWood);
  base.position.y = 0.03; g.add(base);
  scene.add(g);
  blockers.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 });
}

function buildPartition() {
  const p = D.objects.partition;
  const z = p.z, x0 = p.x0, x1 = p.x1, h = p.height, t = p.thickness;
  const o0 = p.opening[0], o1 = p.opening[1];
  const segments = [[x0, o0], [o1, x1]];
  for (const [a, b] of segments) {
    if (b - a < 0.05) continue;
    const w = b - a, cx = (a + b) / 2;
    const g = new THREE.Group(); g.position.set(cx, 0, z);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, t), materials.wall);
    m.position.y = h / 2; g.add(m);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.05, t + 0.02), materials.darkWood);
    cap.position.y = h; g.add(cap);
    scene.add(g);
    blockers.push({ x0: a, x1: b, z0: z - t / 2, z1: z + t / 2 });
    // dark steel jamb on the opening side
    const jambX = (a === x0) ? b : a;
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.10, h, t + 0.03), materials.black);
    jamb.position.set(jambX, h / 2, z); scene.add(jamb);
  }
  // low threshold strip at the opening
  box(1.8, 0.012, 0.12, materials.darkWood, (o0 + o1) / 2, 0.008, z);

}

/* ------------------------------------------------------------------ camera */
function applyLook() {
  camera.rotation.order = 'YXZ';
  camera.rotation.set(state.pitch, state.yaw, 0);
}
function onResize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
}
function setMode(mode) {
  if (mode === state.mode) return;
  if (mode === 'overview') {
    state.viewSaved = { pos: camera.position.clone(), yaw: state.yaw, pitch: state.pitch, fov: camera.fov };
    state.mode = 'overview';
    controls.enabled = true;
    ceilingGroup.visible = false;
    camera.position.set(11.0, 30, 38);
    camera.fov = 50; camera.updateProjectionMatrix();
    controls.target.set(20.0, 0.5, 16.5);
    controls.update();
    document.body.classList.remove('walking');
    $('btn-view').textContent = 'Walk';
    $('hud-mode').textContent = 'OVERVIEW';
    $('crosshair').style.opacity = 0;
  } else {
    state.mode = 'walk';
    controls.enabled = false;
    ceilingGroup.visible = true;
    if (state.viewSaved) {
      camera.position.copy(state.viewSaved.pos);
      state.yaw = state.viewSaved.yaw; state.pitch = state.viewSaved.pitch;
      camera.fov = state.viewSaved.fov || 62;
    } else {
      camera.position.set(1.0, EYE, 3.57);
      state.yaw = -Math.PI / 2; state.pitch = 0;
      camera.fov = 62;
    }
    camera.updateProjectionMatrix();
    applyLook();
    document.body.classList.add('walking');
    $('btn-view').textContent = 'Overview';
    $('hud-mode').textContent = 'WALK';
    $('crosshair').style.opacity = '';
  }
  updateMinimap();
}

/* ----------------------------------------------------------------- movement */
function walkable(x, z) {
  if (x >= -2.55 && x <= 0.1 && z >= 1.6 && z <= 5.5) return true;
  if (!pointInPoly(x, z, D.room.polygon)) return false;
  const r = 0.30;
  const checks = [[x, z], [x + r, z], [x - r, z], [x, z + r], [x, z - r]];
  for (const [cx, cz] of checks) if (!pointInPoly(cx, cz, D.room.polygon)) return false;
  for (const b of blockers) {
    if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return false;
  }
  return true;
}
function updateWalk(dt) {
  if (state.mode !== 'walk' || !state.started || state.panelOpen || state.tour) return;
  let f = 0, s = 0;
  if (state.keys.has('KeyW') || state.keys.has('ArrowUp') || state.mobileMove.has('up')) f += 1;
  if (state.keys.has('KeyS') || state.keys.has('ArrowDown') || state.mobileMove.has('down')) f -= 1;
  if (state.keys.has('KeyD') || state.keys.has('ArrowRight') || state.mobileMove.has('right')) s += 1;
  if (state.keys.has('KeyA') || state.keys.has('ArrowLeft') || state.mobileMove.has('left')) s -= 1;
  if (!f && !s) return;
  const len = Math.hypot(f, s); f /= len; s /= len;
  const speed = (state.keys.has('ShiftLeft') || state.keys.has('ShiftRight') ? 5.4 : 2.6) * dt;
  const sin = Math.sin(state.yaw), cos = Math.cos(state.yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  const dx = (-sin * f + cos * s) * speed;
  const dz = (-cos * f - sin * s) * speed;
  const nx = camera.position.x + dx, nz = camera.position.z + dz;
  if (walkable(nx, camera.position.z)) camera.position.x = nx;
  if (walkable(camera.position.x, nz)) camera.position.z = nz;
  camera.position.y = EYE;
}

/* ------------------------------------------------------------------ events */
function bindEvents() {
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (e) => {
    if (!state.started) return;
    if (e.button !== 0) return;
    state.dragging = true;
    state.dragMoved = 0;
    state.lastPointer.x = e.clientX; state.lastPointer.y = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!state.started) return;
    if (state.dragging) {
      const dx = e.clientX - state.lastPointer.x;
      const dy = e.clientY - state.lastPointer.y;
      state.dragMoved += Math.abs(dx) + Math.abs(dy);
      if (state.mode === 'walk' && !state.tour) {
        state.yaw -= dx * 0.0032;
        state.pitch = clamp(state.pitch - dy * 0.0032, -1.35, 1.35);
        applyLook();
      }
      state.lastPointer.x = e.clientX; state.lastPointer.y = e.clientY;
    } else if (!IS_TOUCH) {
      updateHover(e.clientX, e.clientY);
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!state.started) return;
    const wasDragging = state.dragging;
    state.dragging = false;
    canvas.classList.remove('dragging');
    if (wasDragging && state.dragMoved < 8) {
      if (state.mode === 'walk' || state.mode === 'overview') handleClick(e.clientX, e.clientY);
    }
  });
  canvas.addEventListener('pointerleave', () => { state.hover = null; $('tooltip').classList.remove('show'); canvas.classList.remove('hovering'); });
  window.addEventListener('keydown', (e) => {
    if (!state.started) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
      state.keys.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    }
    if (e.code === 'Escape') {
      if (state.panelOpen) closePanel();
      else if (document.querySelector('#plan-modal.open')) $('plan-modal').classList.remove('open');
      else if (document.querySelector('#about-modal.open')) $('about-modal').classList.remove('open');
      else if (state.tour) endTour();
    }
    if (e.code === 'KeyF') { if (state.mode === 'walk') setMode('overview'); else setMode('walk'); }
    if (e.code === 'KeyP') { if (!state.panelOpen) toggleModal('plan-modal'); }
  });
  window.addEventListener('keyup', (e) => state.keys.delete(e.code));
  window.addEventListener('blur', () => state.keys.clear());

  $('btn-view').addEventListener('click', () => setMode(state.mode === 'walk' ? 'overview' : 'walk'));
  $('btn-plan').addEventListener('click', () => { drawPlanModal(); toggleModal('plan-modal'); });
  $('btn-about').addEventListener('click', () => toggleModal('about-modal'));
  const soundBtn = $('btn-sound');
  if (soundBtn) soundBtn.addEventListener('click', toggleSound);
  $('btn-tour').addEventListener('click', () => state.tour ? endTour() : startTour(0));
  $('panel-close').addEventListener('click', closePanel);
  $('btn-plan-premium')?.addEventListener('click', () => {});
  document.querySelectorAll('.modal-x').forEach(b => b.addEventListener('click', () => {
    const m = b.closest('.modal'); if (m) m.classList.remove('open');
  }));
  document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', (e) => {
    if (e.target === m && m.id !== 'intro-modal') m.classList.remove('open');
  }));
  $('intro-enter').addEventListener('click', () => {
    $('intro-modal').classList.remove('open');
    state.started = true;
    document.body.classList.add('walking');
    if (state.mode === 'walk') { camera.position.set(0.2, EYE, 3.57); state.yaw = -Math.PI / 2; state.pitch = 0.16; applyLook(); }
    toast('Walk forward. 向前走。');
    setTimeout(() => { if (!$('panel').classList.contains('open')) { /* subtle */ } }, 100);
  });
  $('intro-tour').addEventListener('click', () => {
    $('intro-modal').classList.remove('open');
    state.started = true;
    startTour(0);
  });
  $('tour-prev').addEventListener('click', () => showTourStop(state.tourIndex - 1));
  $('tour-next').addEventListener('click', () => { if (state.tourIndex >= D.tour.length - 1) endTour(); else showTourStop(state.tourIndex + 1); });
  $('tour-exit').addEventListener('click', endTour);

  // dream modal
  const dreamInput = $('dream-input');
  dreamInput.addEventListener('input', () => { $('dream-count').textContent = `${dreamInput.value.length} / 140`; });
  $('dream-submit').addEventListener('click', submitDream);
  dreamInput.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submitDream(); });

  // mobile dpad
  document.querySelectorAll('#mobile-controls button').forEach(b => {
    const dir = b.dataset.move;
    const on = (e) => { e.preventDefault(); state.mobileMove.add(dir); };
    const off = (e) => { e.preventDefault(); state.mobileMove.delete(dir); };
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off);
    b.addEventListener('pointerleave', off);
    b.addEventListener('pointercancel', off);
  });
}

function updateHover(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);
  const hits = raycaster.intersectObjects(hotspots, false);
  const tip = $('tooltip');
  if (hits.length) {
    const ud = hits[0].object.userData;
    state.hover = ud;
    renderer.domElement.classList.add('hovering');
    const art = D.artworks.find(a => a.id === ud.artworkId);
    if (art) {
      tip.innerHTML = `<b>${art.num} · ${art.title}</b><span>${art.artist} · ${art.year} — click for label</span>`;
    } else if (ud.dreamKiosk) {
      tip.innerHTML = `<b>Dream Recorder</b><span>Click to leave a dream on the wall</span>`;
    } else {
      tip.innerHTML = `<b>Interact</b><span>Click to open</span>`;
    }
    tip.style.left = `${clientX + 16}px`;
    tip.style.top = `${clientY + 14}px`;
    tip.classList.add('show');
  } else {
    state.hover = null;
    tip.classList.remove('show');
    renderer.domElement.classList.remove('hovering');
  }
}
function handleClick(x, y) {
  updateHover(x, y);
  if (!state.hover) return;
  if (state.hover.dreamKiosk) { openDreamModal(); return; }
  const art = D.artworks.find(a => a.id === state.hover.artworkId);
  if (art) openPanel(art);
}

/* -------------------------------------------------------------------- panel */
const specialHTML = {
  lijn_solar: `<div class="special-box">
    <h4>Voice interaction · 聲音互動</h4>
    <p>Speak softly to the sculptures. Your voice changes the light, as the work listens back. Nothing is recorded; the microphone only drives brightness.</p>
    <div class="row"><button id="mic-btn" class="btn solid small">Enable microphone</button></div>
    <div class="meter"><i id="mic-meter"></i></div>
  </div>`,
  communal_dreams: `<div class="special-box">
    <h4>Participatory environment · 參與式環境</h4>
    <p>The real work invites three visitors to sleep inside it for about an hour, with red light pulses and spatial sound. In this prototype, try a 30-second "nap" to feel the room dim and slow down.</p>
    <div class="row"><button id="nap-btn" class="btn solid small">Begin a 30-second nap</button></div>
  </div>`,
  rehearsal_room: `<div class="special-box">
    <h4>Listening · 聆聽</h4>
    <p>Put on headphones if you have them. The room is built from whispered dream reports, low frequencies and the sound of rest. Toggle the soundscape below.</p>
    <div class="row"><button id="room-audio-btn" class="btn solid small">Play the room</button></div>
  </div>`,
  viola_dreamers: `<div class="special-box">
    <h4>7-channel video · 七頻道錄像</h4>
    <p>The real installation is a dark 6.5 × 6.5 × 3.5 m room with seven vertical 65" screens and four-channel water sound. This prototype approximates the room and its seven portraits.</p>
  </div>`,
};

function openPanel(art) {
  state.panelOpen = true;
  state.activeArt = art;
  $('panel').classList.add('open');
  $('panel').setAttribute('aria-hidden', 'false');
  $('p-eyebrow').textContent = art.wall === 'object' ? 'INSTALLATION / VIDEO' : 'OBJECT LABEL';
  $('p-image').src = art.image;
  $('p-image').alt = `${art.title} by ${art.artist}`;
  $('p-num').textContent = art.num;
  $('p-title').textContent = art.title;
  $('p-title-zh').textContent = art.title_zh;
  $('p-meta').innerHTML = `<b>${art.artist}</b><br>${art.year} · ${art.medium}`;
  $('p-dims').innerHTML = `${art.dims[0]} × ${art.dims[1]} cm${art.dims[2] > 5 ? ' × ' + art.dims[2] + ' cm' : ''}<br>${art.collection}`;
  $('p-desc').textContent = art.description;
  $('p-desc-zh').textContent = art.description_zh;
  $('p-curatorial').textContent = art.curatorial;
  $('p-credit').textContent = art.credit;
  $('p-special').innerHTML = specialHTML[art.id] || '';
  bindPanelSpecial(art);
  $('p-listen').onclick = () => speak(art, 'en');
  $('p-listen-zh').onclick = () => speak(art, 'zh');
  $('sr-status').textContent = `Opened label: ${art.title} by ${art.artist}`;
}
function closePanel() {
  state.panelOpen = false;
  state.activeArt = null;
  $('panel').classList.remove('open');
  $('panel').setAttribute('aria-hidden', 'true');
  stopMic();
}
function bindPanelSpecial(art) {
  if (art.id === 'lijn_solar') {
    $('mic-btn')?.addEventListener('click', startMic);
  }
  if (art.id === 'communal_dreams') {
    $('nap-btn')?.addEventListener('click', () => sleepMode(30));
  }
  if (art.id === 'rehearsal_room') {
    $('room-audio-btn')?.addEventListener('click', () => {
      if (!state.soundOn) toggleSound(true);
      Audio.toggleRoom();
      $('room-audio-btn').textContent = 'Stop the room';
    });
  }
}

/* --------------------------------------------------------------- audio/tts */
function speak(art, lang) {
  if (!('speechSynthesis' in window)) { toast('Speech is not supported in this browser.'); return; }
  window.speechSynthesis.cancel();
  const zh = lang === 'zh';
  const u = new SpeechSynthesisUtterance(
    zh
      ? `${art.title_zh}，${art.artist}，${art.year}。${art.description_zh}`
      : `${art.title}. ${art.artist}, ${art.year}. ${art.description}`
  );
  u.lang = zh ? 'zh-HK' : 'en-US';
  u.rate = 0.92; u.pitch = 1.0;
  window.speechSynthesis.speak(u);
  toast(zh ? '正在播放聲音導賞…' : 'Playing audio guide…');
}

const Audio = {
  ctx: null,
  ambient: null,
  room: null,
  init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const master = this.ctx.createGain(); master.gain.value = 0.0; master.connect(this.ctx.destination);
    this.master = master;
  },
  startAmbient() {
    this.init();
    if (this.ambient) return;
    const ctx = this.ctx;
    const g = ctx.createGain(); g.gain.value = 0.035; g.connect(this.master);
    const freqs = [55, 82.41, 110, 164.81];
    const oscs = freqs.map((f, i) => {
      const o = ctx.createOscillator(); o.type = i === 3 ? 'sine' : 'sine'; o.frequency.value = f;
      const og = ctx.createGain(); og.gain.value = i === 3 ? 0.12 : 0.22; o.connect(og); og.connect(g); o.start(); return o;
    });
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.055;
    const lg = ctx.createGain(); lg.gain.value = 0.01; lfo.connect(lg); lg.connect(g.gain); lfo.start();
    this.ambient = { g, oscs, lfo };
  },
  stopAmbient() {
    if (!this.ambient) return;
    const { g, oscs, lfo } = this.ambient;
    const t = this.ctx.currentTime;
    g.gain.setTargetAtTime(0.0001, t, 0.4);
    setTimeout(() => { oscs.forEach(o => { try { o.stop(); } catch (e) {} }); try { lfo.stop(); } catch (e) {} }, 800);
    this.ambient = null;
  },
  toggleRoom() {
    this.init();
    if (this.room) {
      this.room.g.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.22);
      setTimeout(() => { if (this.room) { this.room.oscs.forEach(o => { try { o.stop(); } catch (e) {} }); this.room = null; } }, 500);
      toast('Sound circle · off');
      return;
    }
    const ctx = this.ctx;
    const g = ctx.createGain(); g.gain.value = 0.0; g.connect(this.master);
    g.gain.setTargetAtTime(0.03, ctx.currentTime, 0.8);
    const oscs = [];
    [174.61, 261.63, 349.23, 523.25].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const og = ctx.createGain(); og.gain.value = 0.1 / (i + 1); o.connect(og); og.connect(g); o.start(); oscs.push(o);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07 + i * 0.013;
      const lg = ctx.createGain(); lg.gain.value = 0.016; lfo.connect(lg); lg.connect(og.gain); lfo.start(); oscs.push(lfo);
    });
    this.room = { g, oscs };
    toast('Sound circle · on. Listen. 聆聽。');
  }
};

function toggleSound(force) {
  Audio.init();
  const on = force === true ? true : !state.soundOn;
  state.soundOn = on;
  const soundBtn = $('btn-sound');
  if (soundBtn) soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  if (on) {
    if (Audio.ctx.state === 'suspended') Audio.ctx.resume();
    Audio.master.gain.setTargetAtTime(0.9, Audio.ctx.currentTime, 0.5);
    Audio.startAmbient();
    toast('Soundscape on · 聲音導賞');
  } else {
    Audio.master.gain.setTargetAtTime(0.0001, Audio.ctx.currentTime, 0.3);
    Audio.stopAmbient();
    if (Audio.room) { Audio.room.g.gain.setTargetAtTime(0.0001, Audio.ctx.currentTime, 0.2); Audio.room = null; }
    toast('Soundscape muted');
  }
}

async function startMic() {
  if (!navigator.mediaDevices?.getUserMedia) { toast('Microphone not available in this browser.'); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.micStream = stream;
    Audio.init();
    if (Audio.ctx.state === 'suspended') await Audio.ctx.resume();
    const src = Audio.ctx.createMediaStreamSource(stream);
    micAnalyser = Audio.ctx.createAnalyser();
    micAnalyser.fftSize = 256;
    src.connect(micAnalyser);
    $('mic-btn').textContent = 'Listening…';
    toast('Speak softly. 對作品說話。');
  } catch (e) {
    toast('Microphone permission declined. The sculptures will pulse instead.');
    startMicFallback();
  }
}
function startMicFallback() { /* handled in animation */ }
function stopMic() {
  if (state.micStream) {
    state.micStream.getTracks().forEach(t => t.stop());
    state.micStream = null;
  }
  micAnalyser = null;
  state.micLevel = 0;
}

/* -------------------------------------------------------------------- tour */
function startTour(index = 0) {
  if (state.mode === 'overview') setMode('walk');
  state.tour = true;
  state.tourIndex = index;
  $('tourbar').classList.add('open');
  $('tourbar').setAttribute('aria-hidden', 'false');
  $('btn-tour').textContent = 'Exit tour';
  showTourStop(index, true);
}
function endTour() {
  state.tour = false;
  $('tourbar').classList.remove('open');
  $('tourbar').setAttribute('aria-hidden', 'true');
  $('btn-tour').textContent = 'Tour';
  toast('Free explore · 自由參觀');
}
function showTourStop(i, instant = false) {
  if (i < 0) i = D.tour.length - 1;
  state.tourIndex = clamp(i, 0, D.tour.length - 1);
  const stop = D.tour[state.tourIndex];
  $('tour-count').textContent = `${String(state.tourIndex + 1).padStart(2, '0')} / ${String(D.tour.length).padStart(2, '0')}`;
  $('tour-title').textContent = `${stop.title} · ${stop.title_zh}`;
  $('tour-text').textContent = stop.text;
  const [x, z] = stop.pos;
  const [lx, lz] = stop.look;
  const target = new THREE.Vector3(lx, 1.55, lz);
  const pos = new THREE.Vector3(x, EYE, z);
  let yaw = Math.atan2(-(target.x - pos.x), -(target.z - pos.z));
  let pitch = Math.atan2(target.y - pos.y, Math.hypot(target.x - pos.x, target.z - pos.z));
  const from = { p: camera.position.clone(), yaw: state.yaw, pitch: state.pitch };
  // shortest yaw
  let dyaw = yaw - from.yaw;
  while (dyaw > Math.PI) dyaw -= Math.PI * 2;
  while (dyaw < -Math.PI) dyaw += Math.PI * 2;
  if (instant) {
    camera.position.copy(pos); state.yaw = yaw; state.pitch = pitch; applyLook();
    tourAnim = null;
    return;
  }
  tourAnim = { t: 0, dur: 1.5, fromP: from.p, toP: pos, fromYaw: from.yaw, dyaw, fromPitch: from.pitch, toPitch: pitch };
}

/* ---------------------------------------------------------------- minimap */
function buildMinimapBase() {
  const c = makeCanvas(360, 400);
  minimapBase = c;
  drawMinimapBase(c.getContext('2d'), 360, 400);
}
function mapFit(W, H, pad) {
  const sx = (W - pad * 2) / 29.97;
  const sz = (H - pad * 2) / 32.83;
  const s = Math.min(sx, sz);
  const ox = (W - 29.97 * s) / 2;
  const oy = (H - 32.83 * s) / 2;
  return { s, ox, oy };
}
function drawMinimapBase(g, W, H) {
  const { s, ox, oy } = mapFit(W, H, 14);
  const X = x => ox + x * s, Z = z => oy + z * s;
  g.fillStyle = '#14120f'; g.fillRect(0, 0, W, H);
  // zones
  for (const zone of D.room.zones) {
    g.beginPath();
    zone.polygon.forEach(([x, z], i) => i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)));
    g.closePath();
    g.fillStyle = zone.color; g.globalAlpha = 0.22; g.fill(); g.globalAlpha = 1;
  }
  // room
  g.beginPath();
  D.room.polygon.forEach(([x, z], i) => i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)));
  g.closePath();
  g.fillStyle = 'rgba(232,221,203,.08)'; g.fill();
  g.strokeStyle = '#d8c9b5'; g.lineWidth = 2.2; g.stroke();
  // partition
  g.strokeStyle = '#8e8270'; g.lineWidth = 2.2;
  g.beginPath(); g.moveTo(X(12.84), Z(D.objects.partition.z)); g.lineTo(X(16.5), Z(D.objects.partition.z)); g.stroke();
  g.beginPath(); g.moveTo(X(18.3), Z(D.objects.partition.z)); g.lineTo(X(29.97), Z(D.objects.partition.z)); g.stroke();
  // objects
  g.strokeStyle = 'rgba(216,201,181,.35)'; g.lineWidth = 1;
  for (const b of D.objects.benches) {
    g.strokeRect(X(b.pos[0] - b.size[0] / 2), Z(b.pos[1] - 0.3), b.size[0] * s, 0.6 * s);
  }
  g.strokeRect(X(D.objects.vid_box.min[0]), Z(D.objects.vid_box.min[1]), (D.objects.vid_box.max[0] - D.objects.vid_box.min[0]) * s, (D.objects.vid_box.max[1] - D.objects.vid_box.min[1]) * s);
  g.strokeRect(X(D.objects.pod.pos[0] - 2.1), Z(D.objects.pod.pos[1] - 2.05), 4.2 * s, 4.1 * s);
  // artworks
  for (const art of D.artworks) {
    if (art.wall === 'north') {
      g.fillStyle = '#e7a37e'; g.beginPath(); g.arc(X(art.u), Z(0.2), 2.7, 0, Math.PI * 2); g.fill();
    } else if (art.wall === 'east') {
      g.fillStyle = '#e7a37e'; g.beginPath(); g.arc(X(29.8), Z(art.u), 2.7, 0, Math.PI * 2); g.fill();
    }
  }
  // entry / exit marks
  g.strokeStyle = '#9fb7d4'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(X(0), Z(1.5)); g.lineTo(X(0), Z(5.6)); g.stroke();
  g.strokeStyle = '#7fc29b';
  g.beginPath(); g.moveTo(X(13.55), Z(32.83)); g.lineTo(X(15.15), Z(32.83)); g.stroke();
  // labels
  g.fillStyle = '#9c9181'; g.font = '500 8px "Helvetica Neue",Arial,sans-serif';
  g.fillText('DREAM ARCHIVE', X(14.5), Z(11.0));
  
  g.fillText('ENTRY', X(0.5), Z(7.6));
}
function updateMinimap() {
  const c = $('minimap'), g = c.getContext('2d');
  g.clearRect(0, 0, 360, 400);
  g.drawImage(minimapBase, 0, 0);
  const { s, ox, oy } = mapFit(360, 400, 14);
  let px, pz;
  if (state.mode === 'overview') {
    px = camera.position.x; pz = camera.position.z;
  } else {
    px = camera.position.x; pz = camera.position.z;
  }
  const X = ox + px * s, Z = oy + pz * s;
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  // plan is north-up; the cone's zero direction is +x (east)
  const heading = Math.atan2(fwd.z, fwd.x);
  g.save();
  g.translate(X, Z);
  g.rotate(heading);
  g.fillStyle = 'rgba(231,163,126,.18)';
  g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 40, -0.55, 0.55); g.closePath(); g.fill();
  g.restore();
  g.fillStyle = '#e7a37e'; g.beginPath(); g.arc(X, Z, 4.2, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1.2; g.stroke();
}

/* -------------------------------------------------------------- plan modal */
function drawPlanModal() {
  planCanvas = $('plan-canvas');
  const g = planCanvas.getContext('2d');
  drawFinalPlan(g, planCanvas.width, planCanvas.height, { detailed: true });
}

function loadDreams() {
  try {
    const raw = localStorage.getItem('dreamscapes_dreams');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) state.dreams = parsed.slice(0, 24);
    }
  } catch (e) {}
}

function openDreamModal() {
  const m = $('dream-modal');
  if (!m) return;
  m.classList.add('open');
  setTimeout(() => { const i = $('dream-input'); if (i) i.focus(); }, 80);
}

function submitDream() {
  const input = $('dream-input');
  const text = input.value.trim();
  if (!text) { toast('Write a dream first. 先寫下一個夢。'); return; }
  state.dreams.unshift(text);
  state.dreams = state.dreams.slice(0, 24);
  try { localStorage.setItem('dreamscapes_dreams', JSON.stringify(state.dreams)); } catch (e) {}
  drawDreamWall();
  input.value = ''; $('dream-count').textContent = '0 / 140';
  $('dream-modal').classList.remove('open');
  toast('Your dream is now on the wall. 你的夢已出現在牆上。');
}

/* -------------------------------------------------------------------- toast */
let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

/* ------------------------------------------------------------------- modal */
function toggleModal(id) {
  const m = $(id);
  if (!m) return;
  if (m.classList.contains('open')) m.classList.remove('open');
  else { m.classList.add('open'); if (id === 'plan-modal') drawPlanModal(); }
}

/* --------------------------------------------------------------- capture/QA */
function lookAtPlan(pos, target) {
  camera.position.set(pos[0], pos[1], pos[2]);
  const dx = target[0] - pos[0], dy = target[1] - pos[1], dz = target[2] - pos[2];
  state.yaw = Math.atan2(-dx, -dz);
  state.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  applyLook();
}
function applyCaptureView(view) {
  const views = {
    intro: [[0.22, EYE, 3.57], [4.2, 2.34, 2.6]],
    entry: [[2.0, EYE, 6.15], [10.0, 1.6, 3.0]],
    archive: [[15.2, EYE, 5.35], [29.8, 1.65, 10.5]],
    archive2: [[22.4, EYE, 8.5], [29.8, 1.65, 11.0]],
    north: [[24.5, EYE, 4.6], [11.0, 1.55, 0.25]],
    east: [[24.8, EYE, 3.0], [29.9, 1.55, 6.0]],
    lab: [[18.0, EYE, 14.5], [22.0, 1.4, 21.5]],
    lab2: [[24.0, EYE, 15.0], [27.0, 1.3, 21.0]],
    threshold: [[23.4, EYE, 9.0], [21.4, 2.2, 12.36]],
    dreamwall: [[16.8, EYE, 27.2], [12.9, 2.0, 27.2]],
    large: [[24.0, EYE, 14.5], [18.0, 1.3, 21.0]],
    viola: [[24.3, EYE, 29.5], [27.2, 1.7, 30.1]],
    overview: null,
  };
  if (view === 'overview') { setMode('overview'); return; }
  const v = views[view] || views.intro;
  lookAtPlan(v[0], v[1]);
}

window.addEventListener('error', (e) => {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:12px;top:12px;z-index:9999;background:#5a1010;color:#fff;font:12px monospace;padding:10px;max-width:90vw;white-space:pre-wrap;border:1px solid #f88';
  box.textContent = 'JS ERROR: ' + (e.message || e.error) + '\n' + (e.filename || '') + ':' + (e.lineno || '');
  document.body.appendChild(box);
});
window.DS = {
  get state() { return state; },
  get camera() { return camera; },
  get scene() { return scene; },
  get data() { return D; },
  openArt(id) { const a = D.artworks.find(x => x.id === id); if (a) openPanel(a); },
  closePanel,
  setMode,
  startTour,
  openDreamModal,
  toggleModal,
  sleepMode,
  toggleSound,
};

/* ------------------------------------------------------------------- intro */
function setProgress(p, text) {
  $('load-progress').style.width = `${Math.round(p * 100)}%`;
  if (text) $('load-status').textContent = text;
}

async function boot() {
  try {
    setProgress(0.05, 'Reading the floor plan…');
    D = await fetch('data/exhibition.json').then(r => r.json());
    setProgress(0.18, 'Loading the works…');
    const manager = new THREE.LoadingManager();
    const loader = new THREE.TextureLoader(manager);
    const total = D.artworks.length;
    let loaded = 0;
    await Promise.all(D.artworks.map(art => new Promise(resolve => {
      loader.load(art.image, tex => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        artTextures[art.id] = tex;
        loaded++;
        setProgress(0.18 + 0.62 * loaded / total, `Loading ${art.num} · ${art.title}`);
        resolve();
      }, undefined, () => { loaded++; resolve(); });
    })));
    setProgress(0.86, 'Building Room 212…');
    loadDreams();
    await buildScene();
    setProgress(1, 'Ready');
    const params = new URLSearchParams(location.search);
    if (params.has('capture')) {
      // documentation / QA mode: skip the intro, hide UI, place a fixed camera
      document.body.classList.add('capture');
      $('loading').classList.add('hidden');
      $('intro-modal').classList.remove('open');
      state.started = true;
      document.body.classList.add('walking');
      applyCaptureView(params.get('view') || 'intro');
    } else {
      // The intro modal is already open in the HTML; just reveal the scene.
      $('loading').classList.add('hidden');
      $('intro-modal').classList.add('open');
    }
  } catch (err) {
    console.error(err);
    $('load-status').textContent = 'Could not load the exhibition. Open the browser console for details.';
    setProgress(0.2, 'Error');
  }
}

/* ------------------------------------------------------------------ animate */
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(state.clock.getDelta(), 0.05);
  const t = state.clock.elapsedTime;
  if (controls?.enabled) controls.update();
  updateWalk(dt);

  // tour camera tween
  if (tourAnim) {
    tourAnim.t += dt / tourAnim.dur;
    const k = clamp(tourAnim.t, 0, 1);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(tourAnim.fromP, tourAnim.toP, e);
    state.yaw = tourAnim.fromYaw + tourAnim.dyaw * e;
    state.pitch = lerp(tourAnim.fromPitch, tourAnim.toPitch, e);
    applyLook();
    if (k >= 1) tourAnim = null;
  }

  // subtle particles
  if (particleGroup) {
    const pos = particleGroup.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) + Math.sin(t * 0.15 + i) * 0.0006 + 0.0004;
      if (y > 5.35) y = 0.2;
      pos.setY(i, y);
    }
    pos.needsUpdate = true;
  }

  // Lijn video (procedural sleeping brain)
  if (lijnVideoTexture?.userData?.ctx) {
    if (Math.floor(t * 10) % 2 === 0) {
      const g = lijnVideoTexture.userData.ctx, W = 640, H = 360;
      g.fillStyle = '#07151e'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 26; i++) {
        const x = W / 2 + Math.sin(t * 0.2 + i) * (60 + i * 8);
        const y = H / 2 + Math.cos(t * 0.16 + i * 1.8) * (30 + i * 3);
        const r = 8 + Math.sin(t * 1.1 + i) * 5;
        const grd = g.createRadialGradient(x, y, 0, x, y, r * 2.4);
        grd.addColorStop(0, i % 2 ? 'rgba(110,180,235,.55)' : 'rgba(255,120,190,.45)');
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd; g.beginPath(); g.arc(x, y, r * 2.4, 0, Math.PI * 2); g.fill();
      }
      lijnVideoTexture.needsUpdate = true;
    }
  }

  // microphone affects Lijn lights
  if (micAnalyser) {
    const data = new Uint8Array(micAnalyser.fftSize);
    micAnalyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
    const rms = Math.sqrt(sum / data.length);
    state.micLevel = damp(state.micLevel, Math.min(1, rms * 6), 8, dt);
    lijnLights.forEach((l, i) => { if (l.isPointLight) l.intensity = 0.6 + state.micLevel * 2.2; });
    const meter = $('mic-meter'); if (meter) meter.style.width = `${Math.round(state.micLevel * 100)}%`;
  } else {
    state.micLevel = damp(state.micLevel, 0.12 + Math.sin(t * 0.7) * 0.08, 1.5, dt);
    lijnLights.forEach((l, i) => { if (l.isPointLight && !state.micStream) l.intensity = 0.85 + state.micLevel * 0.6; });
  }
  // slight screen caustic pulse
  if (caustic) caustic.intensity = 0.24 + Math.sin(t * 0.35) * 0.08;
  // halo rotation in rehearsal? subtle
  if (state.ready && Math.floor(t * 10) % 2 === 0) {
    updateHud();
  }
  updateMinimapIfNeeded(dt);
  renderer.render(scene, camera);
}

let minimapAccum = 0;
function updateMinimapIfNeeded(dt) {
  minimapAccum += dt;
  if (minimapAccum > 0.12) { minimapAccum = 0; updateMinimap(); }
}
let hudAccum = 0;
function updateHud() {
  hudAccum++;
  if (hudAccum % 3 !== 0) return;
  const z = camera.position.z;
  const x = camera.position.x;
  let label = 'Threshold / 門檻';
  if (state.mode === 'overview') label = 'Overview / 全覽';
  else if (z > D.objects.partition.z) label = 'II. The Feeling of Dreams / II. 夢的感覺';
  else if (z > 7.14 || x > 7.3) label = 'I. The Dream Archive / 夢的檔案';
  $('hud-zone').textContent = label;
}

/* -------------------------------------------------------------------- start */
boot();
