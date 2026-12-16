// SwapON "ON's" clip-on looks. Patterns are drawn on canvases so no image files
// are needed, and every look carries the page colours it turns the site into.
import * as THREE from 'three';

const SIZE = 512;

function canvas(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  draw(c.getContext('2d'));
  return c;
}

// Seeded random so patterns look the same on every visit
function rng(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

function texture(c, tiles) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (tiles) {
    // UVs are in centimetres, so `tiles` is the pattern repeat size in cm
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tiles, 1 / tiles);
  } else {
    // Stretch once across the whole 14 cm wide frame
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.repeat.set(1 / 14.5, 1 / 6.5);
    t.offset.set(0.5, 0.45);
  }
  return t;
}

const gradient = (stops, vertical = false) => texture(canvas(g => {
  const gr = vertical ? g.createLinearGradient(0, SIZE, 0, 0) : g.createLinearGradient(0, 0, SIZE, 0);
  stops.forEach(([o, c]) => gr.addColorStop(o, c));
  g.fillStyle = gr;
  g.fillRect(0, 0, SIZE, SIZE);
}));

const plaid = () => texture(canvas(g => {
  g.fillStyle = '#b3212b';
  g.fillRect(0, 0, SIZE, SIZE);
  const band = (pos, w, col) => {
    g.fillStyle = col;
    g.fillRect(pos, 0, w, SIZE);
    g.fillRect(0, pos, SIZE, w);
  };
  band(40, 120, 'rgba(20,10,12,.45)');
  band(300, 60, 'rgba(20,10,12,.45)');
  band(210, 14, 'rgba(255,235,200,.55)');
  band(420, 6, 'rgba(255,235,200,.5)');
  band(96, 8, 'rgba(250,200,60,.45)');
}), 2.6);

const gingham = () => texture(canvas(g => {
  g.fillStyle = '#f7f9fd';
  g.fillRect(0, 0, SIZE, SIZE);
  const step = 64;
  g.fillStyle = 'rgba(46,92,184,.5)';
  for (let i = 0; i < SIZE; i += step * 2) {
    g.fillRect(i, 0, step, SIZE);
    g.fillRect(0, i, SIZE, step);
  }
}), 1.4);

const daisies = () => texture(canvas(g => {
  g.fillStyle = '#c9b4ef';
  g.fillRect(0, 0, SIZE, SIZE);
  const r = rng(7);
  const flower = (x, y, s) => {
    g.fillStyle = '#fffdf6';
    for (let k = 0; k < 8; k++) {
      g.save();
      g.translate(x, y);
      g.rotate((k / 8) * Math.PI * 2);
      g.beginPath();
      g.ellipse(0, s * 0.9, s * 0.38, s * 0.85, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    g.fillStyle = '#f6c431';
    g.beginPath();
    g.arc(x, y, s * 0.5, 0, Math.PI * 2);
    g.fill();
  };
  for (let i = 0; i < 14; i++) {
    const x = r() * SIZE, y = r() * SIZE, s = 18 + r() * 16;
    // draw wrapped copies so the tile repeats seamlessly
    for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) flower(x + dx, y + dy, s);
  }
}), 3.2);

const denim = () => texture(canvas(g => {
  g.fillStyle = '#2b4677';
  g.fillRect(0, 0, SIZE, SIZE);
  const r = rng(3);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,30,.12)';
    g.fillRect(r() * SIZE, r() * SIZE, 2, 2);
  }
  g.strokeStyle = 'rgba(200,215,240,.10)';
  g.lineWidth = 3;
  for (let i = -SIZE; i < SIZE * 2; i += 9) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + SIZE, SIZE);
    g.stroke();
  }
}), 2.0);

// bgA = backdrop centre, bgB = backdrop edge, ink = text colour, dark = light logo/menu
export const LOOKS = [
  { name: 'Sunset Orange',  tag: 'Solid colour',    price: 799,  color: '#ff6a13', bgA: '#ffab6b', bgB: '#b8380a', ink: '#fff6ec', dark: true },
  { name: 'Lime Fade',      tag: 'Gradient',        price: 799,  map: () => gradient([[0, '#b9dc22'], [1, '#f1fbc4']], true), bgA: '#fbffe6', bgB: '#b6d24e', ink: '#1d2a06' },
  { name: 'Red Plaid',      tag: 'Pattern',         price: 799,  map: plaid, bgA: '#f47a68', bgB: '#6e1010', ink: '#fff1ec', dark: true },
  { name: 'Sunglasses Clip-On', tag: '3D & Sunglasses', price: 1199, color: '#141414', sun: true, bgA: '#fbeed3', bgB: '#c29a5c', ink: '#24180a' },
  { name: 'Midnight Flame', tag: 'Limited edition', price: 799,  map: () => gradient([[0, '#1d1650'], [0.5, '#7a1f9e'], [1, '#ff5a1f']]), bgA: '#5a2a7e', bgB: '#0b0619', ink: '#fbeee2', dark: true },
  { name: 'Blue Gingham',   tag: 'Pattern',         price: 799,  map: gingham, bgA: '#f1f6ff', bgB: '#86a8e0', ink: '#0d1f45' },
  { name: 'Daisy Dream',    tag: 'Pattern',         price: 799,  map: daisies, bgA: '#f8f3ff', bgB: '#b49be6', ink: '#24133f' },
  { name: 'Dark Denim',     tag: 'Limited edition', price: 799,  map: denim, bgA: '#6c88b8', bgB: '#121d33', ink: '#eef3fb', dark: true },
  { name: 'Bubblegum Pink', tag: 'Limited edition', price: 799,  color: '#f39cc3', bgA: '#fff0f6', bgB: '#ec86b4', ink: '#3a0c22' },
];

export const rupees = n => '₹' + n.toLocaleString('en-IN');

export function buildLooks() {
  for (const l of LOOKS) l.texture = l.map ? l.map() : null;
  return LOOKS;
}

export function applyLook(mat, sunMat, look) {
  mat.map = look.texture;
  mat.color.set(look.texture ? '#ffffff' : look.color);
  mat.roughness = look.name === 'Dark Denim' ? 0.75 : 0.38;
  mat.clearcoat = look.name === 'Dark Denim' ? 0 : look.texture ? 0.8 : 0.45;
  mat.needsUpdate = true;
  sunMat.opacity = look.sun ? 0.82 : 0;
  sunMat.visible = !!look.sun;
}
