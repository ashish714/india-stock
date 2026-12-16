import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Glasses } from './glasses.js';
import { buildLooks, applyLook, rupees } from './looks.js';

const { gsap, ScrollTrigger, Lenis } = window;
gsap.registerPlugin(ScrollTrigger);

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const body = document.body;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const backdrop = $('#backdrop');
const backtext = $('#backtext');
const loaderBar = $('#loaderBar');
loaderBar.style.width = '45%';

const looks = buildLooks();
const FRAME_PRICE = 2299;

// Scene colours. bgA/bgB paint the backdrop, ink is the text colour.
const SCENES = {
  hero:    { bgA: '#ffab6b', bgB: '#b8380a', ink: '#fff6ec', dark: 1 },
  studio:  { bgA: '#fffdf8', bgB: '#d8cfbf', ink: '#0a0a0a', dark: 0 },
  tech:    { bgA: '#24573f', bgB: '#030d08', ink: '#f3efe6', dark: 1 },
  details: { bgA: '#ffffff', bgB: '#cfcac0', ink: '#0a0a0a', dark: 0 },
};
backdrop.style.setProperty('--bgA', SCENES.hero.bgA);
backdrop.style.setProperty('--bgB', SCENES.hero.bgB);
body.style.setProperty('--ink', SCENES.hero.ink);

// ---------------------------------------------------------------------------
// Smooth scrolling, kept in step with ScrollTrigger
// ---------------------------------------------------------------------------
let lenis = null;
if (!reduceMotion && Lenis) {
  lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.85 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(t => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
$$('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  const target = document.querySelector(a.getAttribute('href'));
  if (!target) return;
  e.preventDefault();
  lenis ? lenis.scrollTo(target, { duration: 1.6 }) : target.scrollIntoView({ behavior: 'smooth' });
}));

// ---------------------------------------------------------------------------
// Scene state. The scroll timeline tweens S; the render loop reads it.
// x is a fraction of the visible half-width, so layout holds on any screen.
// ---------------------------------------------------------------------------
const S = {
  x: 0.0, y: 0.75, rx: 0.04, ry: 0.0, rz: 0, camZ: 11,
  clip: 0, burst: 0, magnet: 0, swap: 0, sway: 0, explode: 0,
  dark: 1, dust: 0.8, shadow: 0, backtext: 0,
};
const cfg = { shape: 0, look: null, from: 0, fill: 0, dragY: 0, vel: 0 };
const exit = { v: 0 };
const intro = { v: reduceMotion ? 1 : 0 };
const mouse = { x: 0, y: 0, tx: 0, ty: 0 };

// ---------------------------------------------------------------------------
// Three.js setup
// ---------------------------------------------------------------------------
const canvas = $('#stage');
let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
} catch (err) {
  body.classList.add('no-webgl');
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, innerWidth / innerHeight, 0.1, 200);
const TAN = Math.tan(THREE.MathUtils.degToRad(14));

function radialTexture(stops, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const glowTex = radialTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]);
const bokehTex = radialTexture([[0, 'rgba(255,255,255,.9)'], [0.55, 'rgba(255,255,255,.75)'], [0.8, 'rgba(255,255,255,.25)'], [1, 'rgba(255,255,255,0)']]);
const shadowTex = radialTexture([[0, 'rgba(0,0,0,.55)'], [0.45, 'rgba(0,0,0,.22)'], [1, 'rgba(0,0,0,0)']]);

const mats = {
  base: new THREE.MeshPhysicalMaterial({ color: '#121212', roughness: 0.28, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.15 }),
  clip: new THREE.MeshPhysicalMaterial({ color: '#ff6a13', roughness: 0.38, clearcoat: 0.45, clearcoatRoughness: 0.2, envMapIntensity: 0.75 }),
  lens: new THREE.MeshPhysicalMaterial({ color: '#dbe9ff', roughness: 0.02, metalness: 0, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }),
  sunLens: new THREE.MeshPhysicalMaterial({ color: '#1b1208', roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, visible: false }),
  magnet: new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 1, roughness: 0.25, emissive: '#9ad7b7', emissiveIntensity: 0 }),
  glow: new THREE.SpriteMaterial({ map: glowTex, color: '#9ad7b7', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
};

// Liquid fill: the incoming look rises through the clip-on from the bottom up,
// with a wavy, slightly bright surface, the way the drink fills the glass in the reference.
const FILL = { uLevel: { value: -99 }, uTime: { value: 0 }, uAmp: { value: 0 } };
function liquid(mat) {
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, FILL);
    sh.vertexShader = 'varying vec3 vFillPos;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n  vFillPos = position;');
    sh.fragmentShader = 'uniform float uLevel;\nuniform float uTime;\nuniform float uAmp;\nvarying vec3 vFillPos;\n' + sh.fragmentShader
      .replace('void main() {', `void main() {
  float fillSurf = uLevel + (sin(vFillPos.x * 1.7 + uTime * 4.0) + 0.5 * sin(vFillPos.x * 3.9 - uTime * 2.6)) * uAmp;
  if (vFillPos.y > fillSurf) discard;`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
  gl_FragColor.rgb += smoothstep(0.22, 0.0, fillSurf - vFillPos.y) * 0.22;`);
  };
  mat.customProgramCacheKey = () => 'liquid';
  return mat;
}
mats.clipFill = liquid(mats.clip.clone());
mats.sunFill = liquid(mats.sunLens.clone());
mats.stream = new THREE.MeshPhysicalMaterial({ color: '#ff6a13', roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.94 });

const pivot = new THREE.Group();   // position + scale
const spin = new THREE.Group();    // scroll, mouse and drag rotation
pivot.add(spin);
scene.add(pivot);

const square = new Glasses('square', mats);
const cat = new Glasses('cat', mats);
spin.add(square.group, cat.group);
cat.group.visible = false;
const rigs = [square, cat];

// Soft floor shadow, grounded under the frame
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0 }));
shadow.renderOrder = -1;
pivot.add(shadow);

// Snap: a ring pulse plus sparks thrown out from the magnets
const rings = [0, 1].map(() => {
  const m = new THREE.Mesh(new THREE.RingGeometry(7.1, 7.26, 128),
    new THREE.MeshBasicMaterial({ color: '#1e6548', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  m.position.z = 1;
  spin.add(m);
  return m;
});
const SPARKS = 90;
const sparkDir = new Float32Array(SPARKS * 3);
const sparkOrigin = new Float32Array(SPARKS * 3);
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
for (let i = 0; i < SPARKS; i++) {
  const m = square.magnets[i % square.magnets.length].position;
  sparkOrigin.set([m.x, m.y + square.group.position.y, m.z + 0.3], i * 3);
  const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 6;
  sparkDir.set([Math.cos(a) * sp, Math.abs(Math.sin(a)) * sp * 0.9 + 1, (Math.random() - 0.2) * 4], i * 3);
}
const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({
  map: glowTex, color: '#2f8a5c', size: 0.42, transparent: true, opacity: 0, depthWrite: false,
}));
spin.add(sparks);

// Out-of-focus dust drifting through the scene, for the macro-lens feel
const dust = new THREE.Group();
scene.add(dust);
const motes = [];
for (let i = 0; i < 70; i++) {
  const near = i < 14;
  const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: bokehTex, transparent: true, depthWrite: false, opacity: 0 }));
  m.position.set((Math.random() - 0.5) * 60, (Math.random() - 0.5) * 36, near ? 6 + Math.random() * 10 : -24 + Math.random() * 26);
  const s = near ? 1.4 + Math.random() * 2.2 : 0.12 + Math.random() * 0.45;
  m.scale.setScalar(s);
  m.userData = { base: (near ? 0.12 : 0.35) + Math.random() * 0.4, speed: 0.15 + Math.random() * 0.4, phase: Math.random() * 6.28 };
  dust.add(m);
  motes.push(m);
}

if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.8;
  const key = new THREE.DirectionalLight('#fff4e6', 1.15);
  key.position.set(8, 12, 14);
  const rim = new THREE.DirectionalLight('#ffe9d6', 2.6);
  rim.position.set(-10, 6, -12);
  scene.add(key, rim);
  for (const l of looks) if (l.texture) renderer.initTexture(l.texture);
}

// ---------------------------------------------------------------------------
// Looks: swatches, labels, instant clicks
// ---------------------------------------------------------------------------
// One flat swatch style, used by the studio swatches and the "now on" card
function swatchCss(l) {
  if (l.texture) {
    const tiled = l.texture.wrapS === THREE.RepeatWrapping;
    return `url(${l.texture.image.toDataURL('image/png')}) center / ${tiled ? '220%' : 'cover'}`;
  }
  return l.sun ? 'linear-gradient(160deg, #3a2c1f 0%, #120c06 100%)' : l.color;
}
function avgColor(l) {
  if (!l.texture) return l.sun ? '#2a1d12' : l.color;
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d');
  g.drawImage(l.texture.image, 0, 0, 1, 1);
  const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${gg}, ${b})`;
}
for (const l of looks) { l.swatch = swatchCss(l); l.avg = avgColor(l); }

const swatchSets = $$('[data-swatches]').map(list => looks.map((l, i) => {
  const li = document.createElement('li');
  const b = document.createElement('button');
  b.type = 'button';
  b.title = l.name;
  b.setAttribute('aria-label', l.name);
  b.style.background = l.swatch;
  b.addEventListener('click', () => pickLook(i));
  li.appendChild(b);
  list.appendChild(li);
  return b;
}));

// Arrows on the "now on" card step through the looks
$$('[data-step]').forEach(btn => btn.addEventListener('click', () => {
  const cur = shownLook < 0 ? 0 : shownLook;
  pickLook((cur + Number(btn.dataset.step) + looks.length) % looks.length);
}));

let shownLook = -1;
function showLook(i) {
  if (i === shownLook) return;
  shownLook = i;
  const l = looks[i];
  const nameEl = $('#lookName');
  nameEl.textContent = l.name;
  $('#lookTag').textContent = l.tag;
  $('#lookPrice').textContent = rupees(l.price);
  $('#lookCount').textContent = `${String(i + 1).padStart(2, '0')} / ${String(looks.length).padStart(2, '0')}`;
  $('#lookSwatch').style.background = l.swatch;
  if (!reduceMotion) {
    gsap.fromTo(nameEl, { yPercent: 105 }, { yPercent: 0, duration: 0.55, ease: 'power3.out', overwrite: true });
    gsap.fromTo('#lookSwatch', { scale: 0.6, rotate: -60 }, { scale: 1, rotate: 0, duration: 0.6, ease: 'back.out(2)', overwrite: true });
  }
  backtext.textContent = l.name.replace(' Clip-On', '');
  swatchSets.forEach(set => set.forEach((b, k) => b.classList.toggle('is-active', k === i)));
  updateStudio();
}

const scrollLook = () => Math.min(looks.length - 1, Math.round(S.swap));

// Which look sits on the clip-on, and which one is pouring in over it
let baseLook = -1, fillLook = -1;
function setBase(i) {
  if (i === baseLook) return;
  baseLook = i;
  applyLook(mats.clip, mats.sunLens, looks[i]);
}
function setFill(i) {
  if (i === fillLook) return;
  fillLook = i;
  applyLook(mats.clipFill, mats.sunFill, looks[i]);
  mats.stream.color.set(looks[i].avg);
}

// Clicking a swatch pours that look into the clip-on right away
let fillTween = null;
function pickLook(i) {
  const current = cfg.look ?? scrollLook();
  if (i === current && !fillTween?.isActive()) return;
  fillTween?.kill();
  cfg.from = current;              // whatever is showing now becomes the old colour
  cfg.look = i;
  cfg.fill = 0.001;
  fillTween = gsap.to(cfg, {
    fill: 1, duration: reduceMotion ? 0.01 : 1.6, ease: 'power1.inOut',
    onComplete: () => { cfg.fill = 0; },
  });
  // The page follows the look, chameleon style
  const l = looks[i];
  gsap.to(backdrop, { '--bgA': l.bgA, '--bgB': l.bgB, duration: 0.8, ease: 'power2.out' });
  gsap.to(body, { '--ink': l.ink, duration: 0.8 });
  S.dark = l.dark ? 1 : 0;
}

// Shape and finish buttons
$$('[data-shape]').forEach(btn => btn.addEventListener('click', () => {
  $$('[data-shape]').forEach(b => b.classList.toggle('is-active', b === btn));
  gsap.to(cfg, { shape: btn.dataset.shape === 'cat' ? 1 : 0, duration: reduceMotion ? 0.01 : 1.1, ease: 'power3.inOut', onUpdate: updateStudio });
}));
$$('[data-finish]').forEach(btn => btn.addEventListener('click', () => {
  $$('[data-finish]').forEach(b => b.classList.toggle('is-active', b === btn));
  const clear = btn.dataset.finish === 'clear';
  Object.assign(mats.base, clear
    ? { transparent: true, opacity: 0.42, roughness: 0.06, depthWrite: false }
    : { transparent: false, opacity: 1, roughness: 0.28, depthWrite: true });
  mats.base.color.set(clear ? '#e9efee' : '#121212');
  mats.base.needsUpdate = true;
  updateStudio();
}));

function updateStudio() {
  if (shownLook < 0) return;
  const l = looks[shownLook];
  const isCat = cfg.shape > 0.5;
  const finish = $('[data-finish].is-active')?.textContent ?? 'Black';
  $('#studioName').textContent = `The ${isCat ? 'Cat Eye' : 'Square'} · ${finish} · ${l.name}`;
  $('#studioPrice').textContent = rupees(FRAME_PRICE + l.price);
  $('#studioBuy').href = `https://wearswapon.com/products/the-${isCat ? 'cat-eye' : 'square'}`;
}

// Drag to turn the glasses in the studio chapter
const story = $('#story');
let drag = null;
story.addEventListener('pointerdown', e => {
  if (!story.classList.contains('is-studio') || e.target.closest('button, a, .studio')) return;
  drag = { x: e.clientX };
  story.classList.add('is-dragging');
});
addEventListener('pointermove', e => {
  mouse.tx = (e.clientX / innerWidth) * 2 - 1;
  mouse.ty = (e.clientY / innerHeight) * 2 - 1;
  if (!drag) return;
  const dx = e.clientX - drag.x;
  drag.x = e.clientX;
  cfg.dragY += dx * 0.01;
  cfg.vel = dx * 0.01;
});
addEventListener('pointerup', () => { drag = null; story.classList.remove('is-dragging'); });

// ---------------------------------------------------------------------------
// The scroll story
// ---------------------------------------------------------------------------
const chapters = $$('.chapter');
const DUR = [1.5, 1.2, 1.1, 1.3, 4.2, 1.2, 1.4];
const START = DUR.reduce((a, d, i) => (a.push(i ? a[i - 1] + DUR[i - 1] : 0), a), []);
const TOTAL = DUR.reduce((a, b) => a + b, 0);
const SWAP_FROM = 1;                                  // look shown when the clip snaps on
const SWAP_STEP = (DUR[4] - 0.5) / (looks.length - 1 - SWAP_FROM);
$('#chapterTotal').textContent = String(chapters.length).padStart(2, '0');

const tl = gsap.timeline({
  defaults: { ease: 'power2.inOut' },
  scrollTrigger: {
    trigger: '#story',
    pin: true,
    start: 'top top',
    end: () => '+=' + Math.round(TOTAL * innerHeight * 0.95),
    scrub: reduceMotion ? true : 1,
    invalidateOnRefresh: true,
    onUpdate: syncChapter,
  },
});

const sceneAt = (sc, at, dur = 0.45) => {
  tl.to(backdrop, { '--bgA': sc.bgA, '--bgB': sc.bgB, duration: dur, ease: 'none' }, at);
  tl.to(body, { '--ink': sc.ink, duration: dur, ease: 'none' }, at);
  tl.to(S, { dark: sc.dark ? 1 : 0, duration: 0.01, ease: 'none' }, at + dur * 0.5);
};

// Text panels in and out
chapters.forEach((el, c) => {
  if (c > 0) tl.fromTo(el, { autoAlpha: 0, y: 34 }, { autoAlpha: 1, y: 0, duration: 0.3, ease: 'power3.out' }, START[c]);
  if (c === 0) tl.to(el, { autoAlpha: 0, y: -40, duration: 0.3, ease: 'power2.in' }, 0.15);
  else if (c < chapters.length - 1) tl.to(el, { autoAlpha: 0, y: -26, duration: 0.24, ease: 'power2.in' }, START[c + 1] - 0.28);
});
tl.fromTo('#studio', { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: 0.35, ease: 'power3.out' }, START[6] + 0.1);

// 0. Hero: the camera pushes into the photo, through to the 3D glasses
const heroImg = $('#heroPhoto img');
tl.to(heroImg, { scale: 3.2, filter: 'blur(14px)', duration: 1.05, ease: 'power2.in' }, 0.05);
tl.to('#heroPhoto', { autoAlpha: 0, duration: 0.4, ease: 'none' }, 0.72);
tl.to(S, { camZ: 38, y: 0.9, ry: -0.5, rx: 0.14, shadow: 1, duration: 1.0, ease: 'power2.inOut' }, 0.55);

// 1. The base: the top frame lifts off, studio white
sceneAt(SCENES.studio, START[1] - 0.3);
tl.to(S, { clip: 1, duration: 0.65, ease: 'power3.in' }, START[1] + 0.05);
tl.to(S, { ry: 0.55, rx: 0.1, duration: 0.9 }, START[1] + 0.2);
tl.set(S, { swap: SWAP_FROM }, START[2]);           // load the next look while it's off screen

// 2. The tech: macro on the brow, dark green, magnets glow
tl.to(S, { camZ: 19, y: -1.85, x: 0.16, rx: 0.36, ry: -0.22, magnet: 1, shadow: 0, duration: 0.65 }, START[2] - 0.25);
sceneAt(SCENES.tech, START[2] - 0.25);

// 3. The snap: pull back, the clip-on drops in and clicks on
tl.to(S, { camZ: 36, y: 0.9, x: 0, rx: 0.06, ry: 0, magnet: 0.35, shadow: 1, duration: 0.5 }, START[3] - 0.25);
sceneAt(SCENES.studio, START[3] - 0.25);
tl.to(S, { clip: 0, duration: 0.55, ease: 'power3.in' }, START[3] + 0.1);
tl.to(S, { magnet: 0, duration: 0.2 }, START[3] + 0.6);
tl.fromTo(S, { burst: 0 }, { burst: 1, duration: 0.5, ease: 'power1.out' }, START[3] + 0.64);
tl.fromTo('.click', { scale: 0.5, rotate: -10, autoAlpha: 0 }, { scale: 1, rotate: 0, autoAlpha: 1, duration: 0.25, ease: 'back.out(3)' }, START[3] + 0.64);

// 4. The swap: each look pours in over the last; backdrop and giant name follow
sceneAt(looks[SWAP_FROM], START[4] - 0.2, 0.3);
tl.to(S, { sway: 1, camZ: 33, duration: DUR[4], ease: 'none' }, START[4]);
tl.to(S, { backtext: 1, duration: 0.3 }, START[4] - 0.1);
tl.to(S, { backtext: 0, duration: 0.25 }, START[5] - 0.3);
for (let k = SWAP_FROM + 1; k < looks.length; k++) {
  const t = START[4] + 0.25 + (k - SWAP_FROM - 1) * SWAP_STEP;
  tl.to(S, { swap: k, duration: SWAP_STEP * 0.62, ease: 'power2.inOut' }, t);
  sceneAt(looks[k], t + SWAP_STEP * 0.2, SWAP_STEP * 0.32);
}

// 5. The details: exploded three-quarter view on white
tl.to(S, { ry: -0.85, rx: 0.24, x: 0.06, camZ: 40, explode: 1, duration: 0.6 }, START[5] - 0.25);
sceneAt(SCENES.details, START[5] - 0.25);

// 6. The studio: reassemble, hand over to the visitor
tl.to(S, { explode: 0, ry: -0.3, rx: 0.12, x: -0.3, camZ: 42, duration: 0.55 }, START[6] - 0.25);
sceneAt(SCENES.studio, START[6] - 0.25);
tl.set({}, {}, TOTAL);   // keep the timeline exactly TOTAL long

function syncChapter(self) {
  const t = self.progress * tl.duration();
  let c = 0;
  START.forEach((s, i) => { if (t >= s - 0.12) c = i; });
  chapters.forEach((el, i) => el.classList.toggle('is-live', i === c));
  story.classList.toggle('is-studio', c === 6);
  $('#chapterNum').textContent = String(c + 1).padStart(2, '0');
  $('#progressBar').style.transform = `scaleX(${self.progress})`;
}

// After the story: glasses fold up and lift away as the gallery arrives
gsap.to(exit, {
  v: 1, ease: 'none',
  scrollTrigger: { trigger: '#gallery', start: 'top bottom', end: 'top 15%', scrub: true },
});

// Menu colours over the gallery (light) and the bundles and footer (dark)
ScrollTrigger.create({
  trigger: '#gallery', start: 'top 70px', endTrigger: '#bundles', end: 'top 70px',
  toggleClass: { targets: body, className: 'nav-on-light' },
});
ScrollTrigger.create({
  trigger: '#bundles', start: 'top 70px', endTrigger: '.footer', end: 'bottom top',
  toggleClass: { targets: body, className: 'nav-on-dark' },
});

// Gallery drifts sideways while you scroll down
const track = $('#track');
gsap.to(track, {
  x: () => -Math.max(0, track.scrollWidth - innerWidth),
  ease: 'none',
  scrollTrigger: { trigger: track, start: 'top 75%', end: 'bottom top', scrub: true, invalidateOnRefresh: true },
});

// ---------------------------------------------------------------------------
// Layout helpers
// ---------------------------------------------------------------------------
// Aim the hero zoom at the glasses in the photo (46% across, 34% down the image)
function aimHeroZoom() {
  const iw = heroImg.naturalWidth || 1200, ih = heroImg.naturalHeight || 1600;
  const W = innerWidth, H = innerHeight;
  const k = Math.max(W / iw, H / ih);
  const dw = iw * k, dh = ih * k;
  const ox = (dw - W) * 0.46, oy = (dh - H) * 0.27;   // matches object-position in CSS
  heroImg.style.transformOrigin = `${0.46 * dw - ox}px ${0.34 * dh - oy}px`;
}
heroImg.complete ? aimHeroZoom() : heroImg.addEventListener('load', aimHeroZoom);

function resize() {
  aimHeroZoom();
  if (!renderer) return;
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------
const smooth = t => t * t * (3 - 2 * t);
const clamp01 = v => Math.min(1, Math.max(0, v));
const timer = new THREE.Timer();
let wasDark = null;
let lastScrollLook = null;

function render() {
  timer.update();
  const t = timer.getElapsed();
  const dt = Math.min(0.05, timer.getDelta());
  mouse.x += (mouse.tx - mouse.x) * 0.05;
  mouse.y += (mouse.ty - mouse.y) * 0.05;

  const aspect = innerWidth / innerHeight;
  const mobile = innerWidth <= 820;
  const halfH = S.camZ * TAN;
  const halfW = halfH * aspect;
  const iv = smooth(clamp01(intro.v));
  const ex = smooth(clamp01(exit.v));
  const studio = story.classList.contains('is-studio');

  // Layout: centred and large on desktop; above the text on phones
  let scale, px, py;
  if (mobile) {
    scale = Math.min(1, Math.max(0.5, aspect * 1.2)) * (studio ? 0.85 : 1);
    px = 0;
    py = S.y * scale + halfH * (studio ? 0.12 : 0.3);
  } else {
    scale = Math.min(1.1, Math.max(0.75, aspect / 1.55));
    px = S.x * halfW;
    py = S.y;
  }
  const float = Math.sin(t * 1.1) * 0.14;
  pivot.position.set(px, py + float + ex * halfH * 1.4, 0);
  pivot.scale.setScalar(scale * (0.85 + 0.15 * iv));

  // Drag spin with inertia; eases back to the scroll pose outside the studio
  if (!drag) {
    cfg.dragY += cfg.vel;
    cfg.vel *= 0.92;
    if (!studio) cfg.dragY *= 0.96;
  }
  const sway = Math.sin(S.sway * Math.PI * 2) * 0.42;
  spin.rotation.set(
    S.rx + mouse.y * 0.08 + ex * 0.9,
    S.ry + sway + mouse.x * 0.16 + cfg.dragY + (1 - iv) * 0.8,
    S.rz + Math.sin(t * 0.7) * 0.025,
  );

  camera.position.set(0, 0, S.camZ - Math.sin(clamp01(S.burst) * Math.PI) * 1.4);
  camera.lookAt(0, 0, 0);

  // Which look is on: the scroll decides, unless a swatch was clicked since
  const sIdx = scrollLook();
  if (lastScrollLook !== null && sIdx !== lastScrollLook && cfg.fill === 0) cfg.look = null;
  lastScrollLook = sIdx;
  showLook(cfg.look ?? sIdx);

  // Fill level 0..1: from a click (cfg.fill) or from scrolling between two looks
  let level01 = 0;
  if (cfg.look !== null) {
    if (cfg.fill > 0) { setBase(cfg.from); setFill(cfg.look); level01 = cfg.fill; }
    else setBase(cfg.look);
  } else {
    const k = Math.min(looks.length - 1, Math.floor(S.swap + 1e-4));
    const frac = S.swap - k;
    setBase(k);
    if (frac > 1e-3 && k + 1 < looks.length) { setFill(k + 1); level01 = frac; }
  }
  const pouring = level01 > 0 && level01 < 1;
  const [lo, hi] = [Math.min(square.fillRange[0], cat.fillRange[0]), Math.max(square.fillRange[1], cat.fillRange[1])];
  const surface = lo + (hi - lo) * smooth(level01);
  FILL.uLevel.value = pouring ? surface : -99;
  FILL.uAmp.value = 0.17 * Math.sin(Math.PI * level01);
  // Old sunglasses lenses drain away as a clear look pours in
  if (baseLook >= 0 && looks[baseLook].sun) {
    const draining = pouring && !looks[fillLook].sun;
    mats.sunLens.opacity = 0.82 * (draining ? 1 - smooth(level01) : 1);
  }
  FILL.uTime.value = t;

  const sh = smooth(clamp01(cfg.shape));
  rigs.forEach((g, i) => {
    const w = i === 0 ? 1 - sh : sh;
    g.group.visible = w > 0.01;
    g.group.scale.setScalar(Math.max(0.001, w));
    g.group.rotation.y = i === 0 ? -sh * Math.PI : (1 - sh) * Math.PI;

    const lift = S.clip;
    g.clip.visible = lift < 0.995;
    g.clip.position.set(0, lift * 15 + S.explode * 0.7, g.clipRestZ + lift * 3 + S.explode * 3.4);
    g.clip.rotation.set(-lift * 0.9, 0, lift * 0.35);

    // The pouring stream: falls from above onto the rising surface, then breaks off
    g.stream.visible = pouring && g.group.visible;
    if (g.stream.visible) {
      const bottom = surface;
      const top = 18 - (18 - bottom) * smooth(clamp01((level01 - 0.8) / 0.2));
      const r = 0.13 + 0.025 * Math.sin(t * 22) + 0.04 * Math.sin(Math.PI * level01);
      g.stream.position.y = (top + bottom) / 2;
      g.stream.scale.set(r, Math.max(0.01, top - bottom), r);
    }

    g.setFold(ex);
    g.magnets.forEach((m, j) => m.scale.setScalar(0.001 + S.magnet * (1.15 + 0.3 * Math.sin(t * 4 + j))));
    g.dots.forEach(d => d.scale.setScalar(0.001 + clamp01(S.magnet * 1.5)));
  });
  mats.glow.opacity = S.magnet;
  mats.magnet.emissiveIntensity = S.magnet * 1.6;

  // Floor shadow shrinks as the glasses float up
  shadow.position.set(0, -4.6 - float * 0.4, -3);
  const sw = 15 * (1 - float * 0.15);
  shadow.scale.set(sw, sw * 0.16, 1);
  shadow.material.opacity = S.shadow * (1 - S.dark) * 0.5 * (1 - ex) * (1 - S.explode * 0.5);

  // Snap: ring pulse and sparks
  const b = clamp01(S.burst);
  rings.forEach((r, i) => {
    const bb = clamp01((b - i * 0.18) / (1 - i * 0.18));
    const live = bb > 0 && bb < 1;
    r.visible = live;
    r.material.opacity = live ? (1 - bb) * 0.6 : 0;
    r.scale.set(1 + bb * 0.55, (1 + bb * 0.55) * 0.48, 1);
  });
  const sp = sparkGeo.attributes.position;
  const bt = smooth(b);
  for (let i = 0; i < SPARKS; i++) {
    sp.array[i * 3] = sparkOrigin[i * 3] + sparkDir[i * 3] * bt;
    sp.array[i * 3 + 1] = sparkOrigin[i * 3 + 1] + sparkDir[i * 3 + 1] * bt - 3 * bt * bt;
    sp.array[i * 3 + 2] = sparkOrigin[i * 3 + 2] + sparkDir[i * 3 + 2] * bt;
  }
  sp.needsUpdate = true;
  sparks.material.opacity = b > 0 && b < 1 ? 1 - b : 0;
  sparks.visible = sparks.material.opacity > 0;

  // Dust: drifts upward, glows on dark scenes, parallaxes with the camera
  const glow = S.dark > 0.5;
  motes.forEach(m => {
    const u = m.userData;
    m.position.y += u.speed * dt;
    m.position.x += Math.sin(t * 0.3 + u.phase) * 0.004;
    if (m.position.y > 20) m.position.y = -20;
    m.material.opacity = u.base * S.dust * (glow ? 1 : 0.7) * (1 - ex);
    if (m.material.blending !== (glow ? THREE.AdditiveBlending : THREE.NormalBlending)) {
      m.material.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
      m.material.color.set(glow ? '#cfeedd' : '#ffffff');
    }
  });
  dust.position.z = (38 - S.camZ) * 0.35;

  backtext.style.opacity = String(S.backtext * 0.16);

  const dark = S.dark > 0.5;
  if (dark !== wasDark) { body.classList.toggle('is-dark', dark); wasDark = dark; }

  canvas.style.opacity = String(1 - ex);
  if (renderer && ex < 1) renderer.render(scene, camera);
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
function start() {
  loaderBar.style.width = '100%';
  setTimeout(() => {
    $('#loader').classList.add('is-done');
    if (!reduceMotion) {
      gsap.to(intro, { v: 1, duration: 2.2, ease: 'expo.out', delay: 0.15 });
      gsap.from('.chapter--hero > *', { y: 40, autoAlpha: 0, duration: 1.1, stagger: 0.1, ease: 'power3.out', delay: 0.35 });
    } else {
      intro.v = 1;
    }
  }, 350);
}

if (renderer) renderer.setAnimationLoop(render);
else gsap.ticker.add(render);
render();
Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]).then(() => {
  ScrollTrigger.refresh();
  start();
});
