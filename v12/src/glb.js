// GLB export of the front curve with its animation.
// The geometry follows the model (1 unit = 1 sub-beat, curve start at the origin, flat in the
// XY plane, Y up). Two animation clips, both one loop long:
//   Draw: the first drawing: segments appear at their birth time, the head travels along the
//         curve, the ripple grows from the start point and fades.
//   Loop: the repeating cycle afterwards: the moving gap hides the segments it passes, the head
//         rides just behind it, the ripple grows again.
// Spectrum light is a screen shader and has no glTF equivalent, so it is not exported.
import * as T from 'three';
import {GLTFExporter} from '../vendor/GLTFExporter.js';
import {gapPhase,visibleIntervals,rippleOpacity} from './model.js';

const TUBE = .06, JOINT = .11, HEAD = .16, RING = .05, SIDES = 8, GROUP = 2, STEP_RATE = 120, SAMPLE_RATE = 60;

// Tube along points in the XY plane: rings perpendicular to the path, normals pointing out.
function tube(points, radius) {
  const position = [], normal = [], index = [], z = new T.Vector3(0, 0, 1);
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const t = new T.Vector3().subVectors(b, a).normalize(), side = new T.Vector3().crossVectors(t, z).normalize();
    for (let k = 0; k < SIDES; k++) {
      const angle = k / SIDES * Math.PI * 2, n = side.clone().multiplyScalar(Math.cos(angle)).addScaledVector(z, Math.sin(angle));
      position.push(p.x + n.x * radius, p.y + n.y * radius, p.z + n.z * radius);
      normal.push(n.x, n.y, n.z);
    }
  });
  for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < SIDES; k++) {
    const a = i * SIDES + k, b = i * SIDES + (k + 1) % SIDES, c = a + SIDES, d = b + SIDES;
    index.push(a, c, b, b, c, d);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

// Ripple ring: a flat annulus of constant width. Morph target 0 moves it out to the full
// radius; morph target 1 narrows it to nothing (the fade).
function ripple(maxRadius) {
  const n = 128, base = [], grow = [], fade = [], index = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    base.push(0, 0, 0, c * RING, s * RING, 0);
    grow.push(c * maxRadius, s * maxRadius, 0, c * maxRadius, s * maxRadius, 0);
    fade.push(c * RING / 2, s * RING / 2, 0, -c * RING / 2, -s * RING / 2, 0);
    const j = (i + 1) % n;
    index.push(2 * i, 2 * i + 1, 2 * j, 2 * j, 2 * i + 1, 2 * j + 1);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(base, 3));
  geometry.setIndex(index);
  geometry.morphAttributes.position = [new T.Float32BufferAttribute(grow, 3), new T.Float32BufferAttribute(fade, 3)];
  geometry.morphTargetsRelative = true;
  return geometry;
}

// Visible / hidden changes of one node, as STEP scale keys.
function visibilityTrack(name, duration, visible) {
  const times = [], values = [];
  let last = null;
  for (let i = 0; i <= Math.ceil(duration * STEP_RATE); i++) {
    const t = Math.min(i / STEP_RATE, duration), v = visible(t);
    if (v !== last) { times.push(t); values.push(...(v ? [1, 1, 1] : [0, 0, 0])); last = v; }
  }
  return new T.VectorKeyframeTrack(`${name}.scale`, times, values, T.InterpolateDiscrete);
}

const sampleTimes = duration => Array.from({length: Math.ceil(duration * SAMPLE_RATE) + 1}, (_, i) => Math.min(i / SAMPLE_RATE, duration));

// Point on the path at a given birth time (the path's birth times increase along it).
function pointAtTime(path, time) {
  let lo = 0, hi = path.length - 1;
  if (time <= path[0].birth) return path[0].p;
  if (time >= path[hi].birth) return path[hi].p;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (path[m].birth <= time) lo = m; else hi = m; }
  const a = path[lo], b = path[hi], k = (time - a.birth) / Math.max(1e-9, b.birth - a.birth);
  return a.p.map((v, i) => v + (b.p[i] - v) * k);
}

export function buildFrontScene(g, {color = [0.07, 0.07, 0.07], name = 'RhythmicVisual'} = {}) {
  const duration = g.duration, path = g.path, root = new T.Group(), material = new T.MeshBasicMaterial({color: new T.Color(...color)});
  root.name = name;
  const draw = [], loop = [];
  const inGap = (time, phase) => !visibleIntervals(g, phase, true).some(([a, b]) => time >= a && time <= b);

  // Curve segments, GROUP path steps per node.
  const curve = new T.Group();
  curve.name = 'curve';
  root.add(curve);
  for (let k = 0, n = 0; k < path.length - 1; k += GROUP, n++) {
    const end = Math.min(path.length - 1, k + GROUP), points = path.slice(k, end + 1).map(q => new T.Vector3(...q.p));
    const mesh = new T.Mesh(tube(points, TUBE), material);
    mesh.name = `segment_${String(n).padStart(4, '0')}`;
    curve.add(mesh);
    const born = path[k].birth, middle = (path[k].birth + path[end].birth) / 2;
    draw.push(visibilityTrack(mesh.name, duration, t => t > born));
    loop.push(visibilityTrack(mesh.name, duration, t => !inGap(middle, t)));
  }

  // Joint points at every beat boundary.
  const joints = [];
  g.curves.forEach((c, i) => {
    if (i === 0) joints.push({p: c.samples[0].p, time: c.start});
    joints.push({p: c.samples.at(-1).p, time: c.start + c.duration});
  });
  const sphere = radius => new T.SphereGeometry(radius, 16, 12);
  joints.forEach((j, i) => {
    const mesh = new T.Mesh(sphere(JOINT), material);
    mesh.name = `joint_${String(i).padStart(2, '0')}`;
    mesh.position.set(...j.p);
    root.add(mesh);
    draw.push(visibilityTrack(mesh.name, duration, t => t >= j.time));
    loop.push(visibilityTrack(mesh.name, duration, t => !inGap(j.time, t)));
  });

  // Moving head.
  const head = new T.Mesh(sphere(HEAD), material);
  head.name = 'head';
  root.add(head);
  const times = sampleTimes(duration);
  const headTrack = time => new T.VectorKeyframeTrack('head.position', times, times.flatMap(time));
  draw.push(headTrack(t => pointAtTime(path, Math.min(t, duration))));
  loop.push(headTrack(t => pointAtTime(path, (gapPhase(g, t) - .05 + duration) % duration)));

  // Ripple: radius 1.3 x figure radius over one loop, fading out as on screen.
  const ring = new T.Mesh(ripple(1.3 * g.radius), material);
  ring.name = 'ripple';
  ring.morphTargetInfluences = [0, 0];
  root.add(ring);
  const rippleTrack = () => new T.NumberKeyframeTrack('ripple.morphTargetInfluences', times, times.flatMap(t => [t / duration, 1 - rippleOpacity(Math.min(t, duration - 1e-6), duration)]));
  draw.push(rippleTrack());
  loop.push(rippleTrack());

  return {scene: root, clips: [new T.AnimationClip('Draw', duration, draw), new T.AnimationClip('Loop', duration, loop)]};
}

export async function exportGlb(g, options) {
  const {scene, clips} = buildFrontScene(g, options);
  const buffer = await new GLTFExporter().parseAsync(scene, {binary: true, animations: clips});
  scene.traverse(o => o.geometry?.dispose());
  return new Blob([buffer], {type: 'model/gltf-binary'});
}
