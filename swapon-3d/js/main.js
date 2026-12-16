import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Glasses } from './glasses.js';
import { buildLooks, applyLook } from './looks.js';

const { gsap, ScrollTrigger, Lenis } = window;
gsap.registerPlugin(ScrollTrigger);

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const body = document.body;
body.style.setProperty('--bg', '#f3eee5');
body.style.setProperty('--ink', '#0a0a0a');
const $ = s => document.querySelector(s);
const loaderBar = $('#loaderBar');
loaderBar.style.width = '45%';

// ---------------------------------------------------------------------------
// Smooth scrolling, kept in step with ScrollTrigger
// ---------------------------------------------------------------------------
let lenis = null;
if (!reduceMotion && Lenis) {
  lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 0.9 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(t => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  const target = document.querySelector(a.getAttribute('href'));
  if (!target) return;
  e.preventDefault();
  lenis ? lenis.scrollTo(target, { duration: 1.6 }) : target.scrollIntoView({ behavior: 'smooth' });
}));

// ---------------------------------------------------------------------------
// Scene state. The scroll timeline tweens these numbers; the render loop reads them.
// x is a fraction of the visible half-width, so layout holds on any screen size.
// ---------------------------------------------------------------------------
const S = {
  x: 0.3, y: -0.2, rx: 0.2, ry: -0.65, rz: 0.05, camZ: 46,
  clip: 1, burst: 0, magnet: 0, swap: 0, sway: 0, explode: 0, shape: 0, dark: 0,
};
const exit = { v: 0 };
const intro = { v: reduceMotion ? 1 : 0 };
const mouse = { x: 0, y: 0, tx: 0, ty: 0 };

const looks = buildLooks();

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

const mats = {
  base: new THREE.MeshPhysicalMaterial({ color: '#121212', roughness: 0.28, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.15 }),
  clip: new THREE.MeshPhysicalMaterial({ color: '#ff6a13', roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.2, envMapIntensity: 0.75 }),
  lens: new THREE.MeshPhysicalMaterial({ color: '#dbe9ff', roughness: 0.02, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
  sunLens: new THREE.MeshPhysicalMaterial({ color: '#1b1208', roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, visible: false }),
  magnet: new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 1, roughness: 0.25, emissive: '#9ad7b7', emissiveIntensity: 0 }),
  glow: new THREE.SpriteMaterial({ map: glowTexture(), color: '#9ad7b7', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
};

const pivot = new THREE.Group();   // position + scale
const spin = new THREE.Group();    // scroll + mouse rotation
pivot.add(spin);
scene.add(pivot);

const square = new Glasses('square', mats);
const cat = new Glasses('cat', mats);
spin.add(square.group, cat.group);
cat.group.visible = false;
const rigs = [square, cat];

// Snap rings
const ringMat = () => new THREE.MeshBasicMaterial({ color: '#1e6548', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
const rings = [0, 1].map(() => {
  const m = new THREE.Mesh(new THREE.RingGeometry(7.1, 7.28, 128), ringMat());
  m.position.z = 1;
  spin.add(m);
  return m;
});

if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.8;
  const key = new THREE.DirectionalLight('#fff4e6', 1.15);
  key.position.set(8, 12, 14);
  const rim = new THREE.DirectionalLight('#cfeee0', 2.4);
  rim.position.set(-10, 6, -12);
  scene.add(key, rim);
  for (const l of looks) if (l.texture) renderer.initTexture(l.texture);
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// ---------------------------------------------------------------------------
// Swatches and the current-look label
// ---------------------------------------------------------------------------
const swatchList = $('#swatches');
const swatches = looks.map((l, i) => {
  const li = document.createElement('li');
  li.title = l.name;
  if (l.texture) {
    li.style.backgroundImage = `url(${l.texture.image.toDataURL('image/png')})`;
    li.style.backgroundSize = l.texture.wrapS === THREE.RepeatWrapping ? '200%' : 'cover';
  } else {
    li.style.background = l.sun ? 'radial-gradient(circle at 35% 35%, #6b5a45, #120c06 70%)' : l.color;
  }
  li.addEventListener('click', () => scrollToLook(i));
  swatchList.appendChild(li);
  return li;
});

let shownLook = -1;
function showLook(i) {
  if (i === shownLook) return;
  shownLook = i;
  const l = looks[i];
  applyLook(mats.clip, mats.sunLens, l);
  $('#lookName').textContent = l.name;
  $('#lookTag').textContent = l.tag;
  $('#lookPrice').textContent = l.price;
  swatches.forEach((s, k) => s.classList.toggle('is-active', k === i));
}
showLook(0);

// Finish toggle (Black / Clear)
document.querySelectorAll('[data-finish]').forEach(btn => btn.addEventListener('click', () => {
  document.querySelectorAll('[data-finish]').forEach(b => b.classList.toggle('is-active', b === btn));
  const clear = btn.dataset.finish === 'clear';
  Object.assign(mats.base, clear
    ? { transparent: true, opacity: 0.42, roughness: 0.06, depthWrite: false }
    : { transparent: false, opacity: 1, roughness: 0.28, depthWrite: true });
  mats.base.color.set(clear ? '#e9efee' : '#121212');
  mats.base.needsUpdate = true;
}));

// ---------------------------------------------------------------------------
// The scroll story
// ---------------------------------------------------------------------------
const chapters = [...document.querySelectorAll('.chapter')];
const DUR = [1, 1, 1.1, 1.3, 4.6, 1.2, 1.6];        // relative length of each chapter
const START = DUR.reduce((a, d, i) => (a.push(i ? a[i - 1] + DUR[i - 1] : 0), a), []);
const TOTAL = DUR.reduce((a, b) => a + b, 0);
const SWAP_STEP = (DUR[4] - 0.6) / (looks.length - 1);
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

const page = (bg, ink, at, dur = 0.4) => tl.to(body, { '--bg': bg, '--ink': ink, duration: dur, ease: 'none' }, at);
const darkAt = (v, at) => tl.to(S, { dark: v, duration: 0.01, ease: 'none' }, at);

// Text panels in and out
chapters.forEach((el, c) => {
  if (c > 0) tl.fromTo(el, { autoAlpha: 0, y: 46 }, { autoAlpha: 1, y: 0, duration: 0.3, ease: 'power3.out' }, START[c]);
  if (c < chapters.length - 1) tl.to(el, { autoAlpha: 0, y: -36, duration: 0.24, ease: 'power2.in' }, START[c + 1] - 0.28);
});

// 1. The base: turn to face the camera
tl.to(S, { ry: 0, rx: 0.03, rz: 0, x: 0.32, duration: 0.6 }, START[1] - 0.25);

// 2. The tech: dolly in to the brow, dark green, magnets glow
tl.to(S, { camZ: 26, y: -2.5, x: 0.52, rx: 0.36, ry: -0.18, magnet: 1, duration: 0.65 }, START[2] - 0.25);
page('#0f2419', '#faf7f2', START[2] - 0.25);
darkAt(1, START[2] - 0.05);

// 3. The snap: pull back, the clip-on drops in and clicks on
tl.to(S, { camZ: 43, y: 0, x: 0.32, rx: 0.06, ry: 0, magnet: 0.3, duration: 0.5 }, START[3] - 0.25);
page('#f3eee5', '#0a0a0a', START[3] - 0.25);
darkAt(0, START[3] - 0.1);
tl.to(S, { clip: 0, duration: 0.55, ease: 'power3.in' }, START[3] + 0.1);
tl.to(S, { magnet: 0, duration: 0.2 }, START[3] + 0.6);
tl.fromTo(S, { burst: 0 }, { burst: 1, duration: 0.45, ease: 'power1.out' }, START[3] + 0.64);
tl.fromTo('.click', { scale: 0.5, rotate: -10, autoAlpha: 0 }, { scale: 1, rotate: 0, autoAlpha: 1, duration: 0.25, ease: 'back.out(3)' }, START[3] + 0.64);

// 4. The swap: flip through every look, the page changes colour with it
page(looks[0].bg, looks[0].ink, START[4] - 0.2, 0.3);
tl.to(S, { sway: 1, duration: DUR[4], ease: 'none' }, START[4]);
looks.forEach((l, k) => {
  if (!k) return;
  const t = START[4] + 0.3 + (k - 1) * SWAP_STEP;
  tl.to(S, { swap: k, duration: SWAP_STEP * 0.62, ease: 'power2.inOut' }, t);
  page(l.bg, l.ink, t + SWAP_STEP * 0.2, SWAP_STEP * 0.3);
  darkAt(l.dark ? 1 : 0, t + SWAP_STEP * 0.31);
});

// 5. The details: exploded three-quarter view
tl.to(S, { ry: -0.85, rx: 0.24, x: 0.3, camZ: 46, explode: 1, duration: 0.6 }, START[5] - 0.25);
page('#ebe5da', '#0a0a0a', START[5] - 0.25);
darkAt(0, START[5] - 0.2);

// 6. The shapes: Square morphs into Cat Eye
tl.to(S, { explode: 0, ry: -0.25, rx: 0.1, camZ: 44, duration: 0.5 }, START[6] - 0.25);
page('#faf7f2', '#0a0a0a', START[6] - 0.25);
tl.to(S, { shape: 1, duration: 0.7 }, START[6] + 0.35);
tl.to(S, { ry: 0.35, duration: 0.6 }, START[6] + 0.95);

tl.set({}, {}, TOTAL);   // keep the timeline exactly TOTAL long

function syncChapter(self) {
  const t = self.progress * tl.duration();
  let c = 0;
  START.forEach((s, i) => { if (t >= s - 0.12) c = i; });
  chapters.forEach((el, i) => el.classList.toggle('is-live', i === c));
  $('#chapterNum').textContent = String(c + 1).padStart(2, '0');
}

// Jump to a look from its swatch
function scrollToLook(i) {
  const st = tl.scrollTrigger;
  const t = i === 0 ? START[4] + 0.1 : START[4] + 0.3 + (i - 1) * SWAP_STEP + SWAP_STEP * 0.75;
  const y = st.start + (t / tl.duration()) * (st.end - st.start);
  lenis ? lenis.scrollTo(y, { duration: 1.2 }) : scrollTo({ top: y, behavior: 'smooth' });
}

// After the story: glasses fold up and lift away as the gallery arrives
gsap.to(exit, {
  v: 1, ease: 'none',
  scrollTrigger: { trigger: '#gallery', start: 'top bottom', end: 'top 15%', scrub: true },
});

// Light menu over the dark green bundles and footer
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
// Render loop
// ---------------------------------------------------------------------------
addEventListener('pointermove', e => {
  mouse.tx = (e.clientX / innerWidth) * 2 - 1;
  mouse.ty = (e.clientY / innerHeight) * 2 - 1;
});

function resize() {
  if (!renderer) return;
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const smooth = t => t * t * (3 - 2 * t);
const clamp01 = v => Math.min(1, Math.max(0, v));
const timer = new THREE.Timer();
let wasDark = null;

function render() {
  timer.update();
  const t = timer.getElapsed();
  mouse.x += (mouse.tx - mouse.x) * 0.05;
  mouse.y += (mouse.ty - mouse.y) * 0.05;

  const aspect = innerWidth / innerHeight;
  const mobile = innerWidth <= 820;
  const halfH = S.camZ * TAN;
  const halfW = halfH * aspect;
  const iv = smooth(clamp01(intro.v));
  const ex = smooth(clamp01(exit.v));

  // Layout: right of the text on desktop, above it on phones
  let scale, px, py;
  if (mobile) {
    scale = Math.min(1.05, Math.max(0.5, aspect * 1.25)) * (S.camZ / 46) ** 0.15;
    px = 0;
    py = S.y * scale + halfH * 0.34;
  } else {
    scale = Math.min(1.08, Math.max(0.72, aspect / 1.6));
    px = S.x * halfW;
    py = S.y;
  }
  const float = Math.sin(t * 1.1) * 0.14;
  pivot.position.set(px, py + float + (1 - iv) * -3 + ex * halfH * 1.4, 0);
  pivot.scale.setScalar(scale * (0.6 + 0.4 * iv));

  const sway = Math.sin(S.sway * Math.PI * 2) * 0.42;
  spin.rotation.set(
    S.rx + mouse.y * 0.1 + ex * 0.9,
    S.ry + sway + mouse.x * 0.18 + (1 - iv) * 2.6,
    S.rz + Math.sin(t * 0.7) * 0.025,
  );

  camera.position.set(0, 0, S.camZ - Math.sin(clamp01(S.burst) * Math.PI) * 1.4);
  camera.lookAt(0, 0, 0);

  // Swap flip: the clip lifts, turns over and lands with the next look
  const k = Math.floor(S.swap + 1e-4);
  const frac = S.swap - k;
  const flip = frac > 1e-3 ? Math.sin(frac * Math.PI) : 0;
  showLook(Math.min(looks.length - 1, Math.round(S.swap)));

  // Shape morph
  const sh = smooth(clamp01(S.shape));
  const fold = ex;
  rigs.forEach((g, i) => {
    const w = i === 0 ? 1 - sh : sh;
    g.group.visible = w > 0.01;
    g.group.scale.setScalar(Math.max(0.001, w));
    g.group.rotation.y = i === 0 ? -sh * Math.PI : (1 - sh) * Math.PI;

    const lift = S.clip;
    g.clip.visible = lift < 0.995;
    g.clip.position.set(0, lift * 15 + S.explode * 0.7 + flip * 0.5, g.clipRestZ + lift * 3 + S.explode * 3.4 + flip * 3.6);
    g.clip.rotation.set(-lift * 0.9 + (frac > 1e-3 ? frac * Math.PI * 2 : 0), 0, lift * 0.35);

    g.setFold(fold);
    g.magnets.forEach((m, j) => m.scale.setScalar(0.001 + S.magnet * (1.15 + 0.3 * Math.sin(t * 4 + j))));
    g.dots.forEach(d => d.scale.setScalar(0.001 + clamp01(S.magnet * 1.5)));
  });
  mats.glow.opacity = S.magnet;
  mats.magnet.emissiveIntensity = S.magnet * 1.6;

  // Snap rings
  rings.forEach((r, i) => {
    const b = clamp01((S.burst - i * 0.18) / (1 - i * 0.18));
    const live = b > 0 && b < 1;
    r.visible = live;
    r.material.opacity = live ? (1 - b) * 0.7 : 0;
    r.scale.set(1 + b * 0.55, (1 + b * 0.55) * 0.48, 1);
  });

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
      gsap.from('.chapter[data-chapter="0"] > *', { y: 40, autoAlpha: 0, duration: 1.1, stagger: 0.09, ease: 'power3.out', delay: 0.3 });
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
