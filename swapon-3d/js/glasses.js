// Procedural SwapON-style glasses: a base frame plus a magnetic clip-on top frame.
// Units are centimetres, so the real measurements (55 mm lens, 15–18 mm bridge,
// 145 mm temples) can be used directly.
import * as THREE from 'three';

const SPEC = {
  square: { a: 2.75, b: 2.0, p: 5.0, bridge: 1.5, hingeY: 1.25 },
  cat:    { a: 2.6, b: 2.0, p: 3.2, bridge: 1.8, hingeY: 2.05 },
};

// Lens outline for one eye, in eye-local coordinates where +x is the temple side.
function lensContour(shape, n = 120) {
  if (shape === 'cat') return catContour(n);
  const { a, b, p } = SPEC[shape];
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const c = Math.cos(t), s = Math.sin(t);
    const x = a * Math.sign(c) * Math.pow(Math.abs(c), 2 / p);
    let y = b * Math.sign(s) * Math.pow(Math.abs(s), 2 / p);
    if (y < 0) y *= 0.96;
    pts.push(new THREE.Vector2(x, y));
  }
  return pts;
}

// Cat eye: the brow rises towards the temple and ends in a soft upswept tip.
function catContour(n) {
  const s = new THREE.Shape();
  s.moveTo(-2.6, 0.15);
  s.bezierCurveTo(-2.62, 1.35, -1.6, 1.75, -0.3, 1.78);   // inner brow
  s.bezierCurveTo(1.1, 1.8, 2.2, 2.05, 2.95, 2.45);       // brow rising outward
  s.quadraticCurveTo(3.25, 2.6, 3.12, 2.05);             // upswept tip
  s.bezierCurveTo(2.95, 0.4, 2.55, -1.45, 0.9, -1.8);     // outer cheek
  s.bezierCurveTo(-0.6, -2.05, -2.15, -1.55, -2.5, -0.75); // bottom
  s.quadraticCurveTo(-2.62, -0.35, -2.6, 0.15);
  const pts = s.getSpacedPoints(n);
  pts.pop();                       // last point repeats the first
  return pts.reverse();            // drawn clockwise; offset() expects counter-clockwise
}

// Offset a counter-clockwise polygon outward. The brow (top) gets thicker,
// which gives the chunky acetate look of the real frames.
function offset(pts, d, browBoost = 0.7) {
  const n = pts.length;
  return pts.map((p, i) => {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[(i + 1) % n];
    const tx = p1.x - p0.x, ty = p1.y - p0.y;
    const L = Math.hypot(tx, ty) || 1;
    const nx = ty / L, ny = -tx / L;
    const dd = d * (1 + browBoost * Math.max(0, ny));
    return new THREE.Vector2(p.x + nx * dd, p.y + ny * dd);
  });
}

// Move an eye-local outline to the left or right eye position in frame space.
function place(pts, side, cx) {
  const out = pts.map(p => new THREE.Vector2(side * p.x + side * cx, p.y));
  return side < 0 ? out.reverse() : out;
}

function rimGeometry(outer, hole, depth, bevel) {
  const shape = new THREE.Shape(outer);
  shape.holes.push(new THREE.Path(hole));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9,
    bevelSegments: 4, curveSegments: 1, steps: 1,
  });
  g.computeVertexNormals();
  return g;
}

function bridgeGeometry(w, top, bottom, arch, depth, bevel) {
  const s = new THREE.Shape();
  s.moveTo(-w, top);
  s.lineTo(w, top);
  s.lineTo(w, bottom);
  s.quadraticCurveTo(0, arch, -w, bottom);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8,
    bevelSegments: 3, curveSegments: 16,
  });
}

// Highest point of an outline near a given x, used to seat the magnets in the brow.
function topAt(pts, x) {
  let best = null;
  for (const p of pts) {
    if (p.y <= 0) continue;
    if (!best || Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
  }
  return best ? best.y : 0;
}

export class Glasses {
  constructor(shape, mats) {
    const spec = SPEC[shape];
    const cx = spec.bridge / 2 + spec.a;          // lens centre distance from the nose
    this.shape = shape;
    this.group = new THREE.Group();
    this.base = new THREE.Group();
    this.clip = new THREE.Group();
    this.group.add(this.base, this.clip);

    // Base frame
    const lens = lensContour(shape);
    const rimT = 0.42, depth = 0.42, bevel = 0.12;
    const outerLocal = offset(lens, rimT);
    for (const side of [-1, 1]) {
      const hole = place(lens, side, cx);
      const outer = place(outerLocal, side, cx);
      this.base.add(new THREE.Mesh(rimGeometry(outer, hole, depth, bevel), mats.base));
      const lensMesh = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(hole), 1), mats.lens);
      lensMesh.position.z = depth * 0.5;
      lensMesh.renderOrder = 2;
      this.base.add(lensMesh);
    }
    const bTop = (shape === 'cat' ? 2.25 : 2.55);
    const bw = spec.bridge / 2 - 0.12;              // stays inside the rims, clear of the lens openings
    this.base.add(new THREE.Mesh(bridgeGeometry(bw, bTop, 1.45, 2.0, depth, bevel), mats.base));
    this.frontZ = depth + bevel;

    // Hinges and temples
    const maxX = Math.max(...outerLocal.map(p => p.x)) + cx;
    this.temples = [];
    for (const side of [-1, 1]) {
      const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.8, 0.9), mats.base);
      hinge.position.set(side * (maxX - 0.25), spec.hingeY, -0.25);
      this.base.add(hinge);

      const pivot = new THREE.Group();
      pivot.position.set(side * (maxX - 0.3), spec.hingeY, -0.55);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0.08, -5),
        new THREE.Vector3(0, -0.05, -10.5),
        new THREE.Vector3(0, -0.9, -13),
        new THREE.Vector3(0, -2.3, -14.4),
      ]);
      const arm = new THREE.Mesh(new THREE.TubeGeometry(curve, 90, 0.26, 12, false), mats.base);
      arm.scale.x = 0.42;
      pivot.add(arm);
      pivot.userData.side = side;
      this.base.add(pivot);
      this.temples.push(pivot);
    }

    // Magnets, seated in the brow of the base frame
    this.magnets = [];
    const dotGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.06, 20);
    for (const side of [-1, 1]) {
      for (const dx of [-1.35, 1.35]) {
        const lx = dx;
        const y = topAt(lens, lx) + rimT * 0.85;
        const dot = new THREE.Mesh(dotGeo, mats.magnet);
        dot.rotation.x = Math.PI / 2;
        dot.position.set(side * (cx + lx), y, this.frontZ + 0.01);
        dot.scale.setScalar(0.001);
        this.base.add(dot);
        this.dots = this.dots || [];
        this.dots.push(dot);
        const glow = new THREE.Sprite(mats.glow);
        glow.position.copy(dot.position);
        glow.position.z += 0.05;
        glow.scale.setScalar(0.001);
        this.base.add(glow);
        this.magnets.push(glow);
      }
    }

    // Clip-on top frame: same opening, slightly larger outline, sits flush in front
    const cDepth = 0.2, cBevel = 0.07;
    const clipOuterLocal = offset(lens, rimT + 0.1, 0.75);
    const clipHoleLocal = offset(lens, 0.03, 0);
    for (const side of [-1, 1]) {
      const hole = place(clipHoleLocal, side, cx);
      const outer = place(clipOuterLocal, side, cx);
      this.clip.add(new THREE.Mesh(rimGeometry(outer, hole, cDepth, cBevel), mats.clip));
      const sun = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(hole), 1), mats.sunLens);
      sun.position.z = cDepth * 0.5;
      sun.renderOrder = 3;
      this.clip.add(sun);
    }
    this.clip.add(new THREE.Mesh(bridgeGeometry(bw + 0.05, bTop + 0.08, 1.4, 1.95, cDepth, cBevel), mats.clip));

    // Liquid layer: the same clip-on shape in the incoming look, cut off above a
    // rising "fill level" so the new colour pours in from the bottom up.
    if (mats.clipFill) {
      for (const m of [...this.clip.children]) {
        const fill = new THREE.Mesh(m.geometry, m.material === mats.clip ? mats.clipFill : mats.sunFill);
        fill.position.copy(m.position);
        fill.renderOrder = m.renderOrder + 1;
        this.clip.add(fill);
      }
      // The pouring stream, landing on the outer edge of the left rim
      const sx = -(cx + Math.max(...clipOuterLocal.map(p => p.x)) - 0.45);
      this.stream = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true), mats.stream);
      this.stream.position.set(sx, 0, cDepth * 0.5);
      this.stream.visible = false;
      this.clip.add(this.stream);
      this.fillRange = [Math.min(...clipOuterLocal.map(p => p.y)) - 0.15, Math.max(...clipOuterLocal.map(p => p.y)) + 0.15];
    }
    this.clipRestZ = this.frontZ + cBevel + 0.03;
    this.clip.position.z = this.clipRestZ;

    // Centre the whole frame vertically on the lenses
    this.group.position.y = -0.2;
  }

  // 0 = open, 1 = folded flat
  setFold(f) {
    for (const p of this.temples) {
      p.rotation.y = p.userData.side * f * Math.PI * 0.49;
      p.position.y = SPEC[this.shape].hingeY - (p.userData.side > 0 ? f * 0.12 : 0);
    }
  }
}
