// Darzi body-node engine.
// Puts many nodes on the body (pose joints + points on the body outline),
// measures the distance between linked nodes, and keeps the nodes stuck to
// the body while it moves (adaptive smoothing).
// Pure functions: runs in the browser and in Node (for tests).
import { median, verticalExtent } from './measure-core.mjs';

const T = 0.5; // mask threshold

// pose joints used as nodes (MediaPipe index)
export const JOINTS = {
  nose: 0, lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28, lHeel: 29, rHeel: 30, lToe: 31, rToe: 32
};

// joint-to-joint links (bones), with a name for the ones worth a label
export const BONES = [
  ['lShoulder', 'rShoulder', 'Shoulder pts'],
  ['lShoulder', 'lElbow', 'Upper arm'], ['lElbow', 'lWrist', 'Forearm'],
  ['rShoulder', 'rElbow', 'Upper arm'], ['rElbow', 'rWrist', 'Forearm'],
  ['lShoulder', 'lHip', ''], ['rShoulder', 'rHip', ''], ['lHip', 'rHip', ''],
  ['lHip', 'lKnee', 'Thigh'], ['lKnee', 'lAnkle', 'Shin'],
  ['rHip', 'rKnee', 'Thigh'], ['rKnee', 'rAnkle', 'Shin'],
  ['lAnkle', 'lHeel', ''], ['lHeel', 'lToe', ''], ['rAnkle', 'rHeel', ''], ['rHeel', 'rToe', '']
];

// all solid runs [left, right] of person pixels on row y (runs shorter than minLen are noise)
export function rowRuns(mask, W, H, y, minLen = 2) {
  y = Math.round(y);
  const out = [];
  if (y < 0 || y >= H) return out;
  const o = y * W;
  let s = -1;
  for (let x = 0; x < W; x++) {
    const v = mask[o + x] > T;
    if (v && s < 0) s = x;
    else if (!v && s >= 0) { if (x - s >= minLen) out.push([s, x - 1]); s = -1; }
  }
  if (s >= 0 && W - s >= minLen) out.push([s, W - 1]);
  return out;
}

// run that contains x, else the nearest one within reach px
function runNear(runs, x, reach) {
  let best = null, bd = Infinity;
  for (const r of runs) {
    const d = x < r[0] ? r[0] - x : x > r[1] ? x - r[1] : 0;
    if (d < bd) { bd = d; best = r; }
  }
  return bd <= reach ? best : null;
}

// width of the run near x, median over rows y-band..y+band (smooths jagged edges)
function widthAt(mask, W, H, y, x, band = 2) {
  const w = [];
  for (let d = -band; d <= band; d++) {
    const r = runNear(rowRuns(mask, W, H, y + d), x, W * 0.05);
    if (r) w.push(r[1] - r[0] + 1);
  }
  return w.length ? median(w) : 0;
}
function maxWidth(mask, W, H, y0, y1, x) {
  let best = 0;
  for (let y = Math.round(y0); y <= Math.round(y1); y++) best = Math.max(best, widthAt(mask, W, H, y, x, 1));
  return best;
}

const mean = (...v) => v.reduce((s, x) => s + x, 0) / v.length;
const lerp = (a, b, t) => a + (b - a) * t;

// x of a limb (a polyline of points) at height y
function xOnLimb(pts, y) {
  if (y <= pts[0].y) return pts[0].x;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (y <= b.y) return b.y === a.y ? b.x : lerp(a.x, b.x, (y - a.y) / (b.y - a.y));
  }
  return pts[pts.length - 1].x;
}

/**
 * Build body nodes and the links between them.
 * mask: Float32Array W*H (0..1) or null (then joints only), lm: 33 normalized landmarks
 * view: 'front' | 'side', opts.levels: outline rows between shoulders and ankles
 * returns { nodes:[{id,x,y,kind}], links:[{a,b,kind,name}], frame:{top,bottom,full,...} | null }
 */
export function bodyNodes(mask, W, H, lm, view, opts = {}) {
  const levels = opts.levels || 26;
  if (!lm || lm.length < 33) return { nodes: [], links: [], frame: null };
  const P = i => ({ x: lm[i].x * W, y: lm[i].y * H });
  const nodes = [], links = [];
  for (const [name, i] of Object.entries(JOINTS)) nodes.push({ id: 'j:' + name, x: P(i).x, y: P(i).y, kind: 'joint', vis: lm[i].visibility ?? 1 });
  for (const [a, b, name] of BONES) links.push({ a: 'j:' + a, b: 'j:' + b, kind: 'bone', name });
  if (!mask) return { nodes, links, frame: null };

  const shoulderY = mean(P(11).y, P(12).y), hipY = mean(P(23).y, P(24).y);
  const torso = hipY - shoulderY;
  const ankleY = mean(P(27).y, P(28).y);
  if (!(torso > H * 0.04) || !(ankleY > hipY)) return { nodes, links, frame: null };
  const cx = view === 'front' ? mean(P(11).x, P(12).x, P(23).x, P(24).x) : mean(P(23).x, P(24).x);
  const xs = lm.map(p => p.x * W), span = Math.max(...xs) - Math.min(...xs);
  const { top, bottom } = verticalExtent(mask, W, H, Math.min(...xs) - span * 0.3, Math.max(...xs) + span * 0.3);
  if (top < 0 || bottom <= top) return { nodes, links, frame: null };

  const legL = [P(23), P(25), P(27)], legR = [P(24), P(26), P(28)];
  const reach = W * 0.05;

  // crotch: first row below the hips where the centre column leaves the body
  let crotchY = -1;
  if (view === 'front') {
    for (let y = Math.round(hipY); y < bottom; y++) {
      const c = Math.round(cx);
      if (c < 1 || c >= W - 1) break;
      if (!(mask[y * W + c] > T) && !(mask[y * W + c - 1] > T) && !(mask[y * W + c + 1] > T)) { crotchY = y; break; }
    }
  }

  // outline rows: evenly spaced shoulder -> ankle, plus named tailor rows
  const named = { chest: shoulderY + 0.33 * torso, waist: shoulderY + 0.70 * torso, hip: hipY + 0.06 * torso };
  const kneeY = mean(P(25).y, P(26).y);
  if (crotchY > 0) named.thigh = crotchY + 0.06 * torso;
  named.knee = kneeY;
  named.calf = kneeY + 0.33 * (ankleY - kneeY);
  const rows = [];
  for (let k = 0; k < levels; k++) rows.push({ y: lerp(shoulderY + 0.04 * torso, ankleY - 0.02 * torso, k / (levels - 1)), name: '' });
  for (const [name, y] of Object.entries(named)) rows.push({ y, name });
  rows.sort((p, q) => p.y - q.y);

  const chain = {}; // last edge node per outline chain, to link the outline
  rows.forEach((row, k) => {
    const y = Math.round(row.y);
    if (y <= top || y >= bottom) return;
    const runs = rowRuns(mask, W, H, y);
    const segs = [];
    const both = crotchY < 0 || y < crotchY; // above the crotch the torso / both legs are one solid run
    if (y < hipY || view === 'side' || both) {
      const x = view === 'side' && y >= hipY ? mean(xOnLimb(legL, y), xOnLimb(legR, y)) : cx;
      const r = runNear(runs, x, reach);
      if (r) segs.push(['T', r]);
    } else {
      const rl = runNear(runs, xOnLimb(legL, y), reach), rr = runNear(runs, xOnLimb(legR, y), reach);
      if (rl) segs.push(['L', rl]);
      if (rr && rr !== rl) segs.push(['R', rr]);
    }
    for (const [seg, [l, r]] of segs) {
      const tag = row.name || 'r' + k;
      const a = { id: `e:${tag}:${seg}:a`, x: l, y, kind: 'edge' }, b = { id: `e:${tag}:${seg}:b`, x: r + 1, y, kind: 'edge' };
      nodes.push(a, b);
      links.push({ a: a.id, b: b.id, kind: 'width', name: row.name ? row.name[0].toUpperCase() + row.name.slice(1) : '' });
      // outline chains: torso continues into each leg
      for (const [side, n] of [['a', a], ['b', b]]) {
        const key = seg === 'T' ? 'T' + side : seg + side;
        const prev = chain[key] || (seg !== 'T' ? chain['T' + side] : null);
        if (prev) links.push({ a: prev.id, b: n.id, kind: 'outline', name: '' });
        chain[key] = n;
      }
    }
  });

  // head top and floor nodes (full body height)
  let topX = cx;
  const topRuns = rowRuns(mask, W, H, top + 2, 1);
  const tr = runNear(topRuns, P(0).x, W * 0.1);
  if (tr) topX = (tr[0] + tr[1]) / 2;
  nodes.push({ id: 'c:top', x: topX, y: top, kind: 'edge' }, { id: 'c:floor', x: topX, y: bottom + 1, kind: 'edge' });
  links.push({ a: 'c:top', b: 'c:floor', kind: 'height', name: 'Height' });
  if (crotchY > 0) {
    nodes.push({ id: 'c:crotch', x: cx, y: crotchY, kind: 'edge' }, { id: 'c:crotchFloor', x: cx, y: bottom + 1, kind: 'edge' });
    links.push({ a: 'c:crotch', b: 'c:crotchFloor', kind: 'length', name: 'Inseam' });
  }
  return { nodes, links, frame: { top, bottom, full: bottom - top + 1, shoulderY, hipY, torso, cx, crotchY } };
}

/**
 * Named tailor measurements in cm from one frame.
 * heightCm: the person's real height, used as the ruler (cm per pixel).
 */
export function liveMeasures(mask, W, H, lm, view, frame, heightCm) {
  if (!frame || !(heightCm > 0)) return null;
  const s = heightCm / frame.full; // cm per pixel
  const P = i => ({ x: lm[i].x * W, y: lm[i].y * H });
  const d = (i, j) => Math.hypot(P(i).x - P(j).x, P(i).y - P(j).y);
  const { shoulderY, hipY, torso, cx, crotchY, bottom } = frame;
  const r1 = v => Math.round(v * 10) / 10;
  const out = {};
  if (view === 'front') {
    out.shoulder = maxWidth(mask, W, H, shoulderY, shoulderY + 0.22 * torso, cx) * s;
    out.chest = widthAt(mask, W, H, shoulderY + 0.33 * torso, cx) * s;
    out.waist = widthAt(mask, W, H, shoulderY + 0.70 * torso, cx) * s;
    out.hip = maxWidth(mask, W, H, hipY - 0.05 * torso, hipY + 0.18 * torso, cx) * s;
    out.arm = mean(d(11, 13) + d(13, 15), d(12, 14) + d(14, 16)) * s;
    out.torso = torso * s;
    out.outseam = (bottom - (shoulderY + 0.70 * torso)) * s;
    if (crotchY > 0) {
      out.inseam = (bottom + 1 - crotchY) * s;
      const ty = crotchY + 0.06 * torso, legL = [P(23), P(25), P(27)], legR = [P(24), P(26), P(28)];
      const wl = widthAt(mask, W, H, ty, xOnLimb(legL, ty)), wr = widthAt(mask, W, H, ty, xOnLimb(legR, ty));
      if (wl && wr) out.thigh = mean(wl, wr) * s;
    }
  } else {
    out.chestDepth = widthAt(mask, W, H, shoulderY + 0.33 * torso, cx) * s;
    out.waistDepth = widthAt(mask, W, H, shoulderY + 0.70 * torso, cx) * s;
    out.hipDepth = maxWidth(mask, W, H, hipY - 0.05 * torso, hipY + 0.18 * torso, cx) * s;
  }
  for (const k of Object.keys(out)) { if (!(out[k] > 0)) delete out[k]; else out[k] = r1(out[k]); }
  return out;
}

export const MEASURE_NAMES = {
  shoulder: 'Shoulder width', chest: 'Chest width', waist: 'Waist width', hip: 'Hip width',
  arm: 'Arm length', torso: 'Shoulder to hip', outseam: 'Waist to floor', inseam: 'Inseam', thigh: 'Thigh width',
  chestDepth: 'Chest depth', waistDepth: 'Waist depth', hipDepth: 'Hip depth'
};

/**
 * Keeps nodes stuck to the body while it moves.
 * 1. Whole-body motion (sliding, stepping closer/farther) is measured from all
 *    nodes together and applied to every node, so nodes move with the body at once.
 * 2. What is left (each node's own shake) is smoothed: strongly when small,
 *    hardly at all when a limb really moves.
 */
export class NodeTracker {
  constructor({ minAlpha = 0.15, fastPx = 0.035, snap = 0.15, keep = 3 } = {}) {
    Object.assign(this, { minAlpha, fastPx, snap, keep });
    this.state = new Map();
    this.prevRaw = new Map();
  }
  reset() { this.state.clear(); this.prevRaw.clear(); }
  // translation + scale of the body between the last frame and this one
  motion(nodes) {
    const pairs = [];
    for (const n of nodes) { const p = this.prevRaw.get(n.id); if (p) pairs.push([p, n]); }
    if (pairs.length < 5) return null;
    const c0 = { x: 0, y: 0 }, c1 = { x: 0, y: 0 };
    for (const [a, b] of pairs) { c0.x += a.x; c0.y += a.y; c1.x += b.x; c1.y += b.y; }
    c0.x /= pairs.length; c0.y /= pairs.length; c1.x /= pairs.length; c1.y /= pairs.length;
    let s0 = 0, s1 = 0;
    for (const [a, b] of pairs) { s0 += Math.hypot(a.x - c0.x, a.y - c0.y); s1 += Math.hypot(b.x - c1.x, b.y - c1.y); }
    return { c0, c1, sc: s0 > 0 ? s1 / s0 : 1 };
  }
  update(nodes, H) {
    const mv = this.motion(nodes);
    const move = p => mv ? { x: mv.c1.x + mv.sc * (p.x - mv.c0.x), y: mv.c1.y + mv.sc * (p.y - mv.c0.y) } : { x: p.x, y: p.y };
    const seen = new Set(), out = [];
    for (const n of nodes) {
      seen.add(n.id);
      const p = this.state.get(n.id);
      let x = n.x, y = n.y;
      if (p) {
        const q = move(p);
        const r = Math.hypot(n.x - q.x, n.y - q.y);
        if (r < this.snap * H) {
          const a = Math.min(1, this.minAlpha + r / (this.fastPx * H));
          x = q.x + a * (n.x - q.x); y = q.y + a * (n.y - q.y);
        }
      }
      const s = { ...n, x, y, age: 0 };
      this.state.set(n.id, s);
      out.push(s);
    }
    for (const [id, s] of this.state) {
      if (seen.has(id)) continue;
      if (++s.age > this.keep) { this.state.delete(id); continue; }
      Object.assign(s, move(s)); // a hidden node keeps moving with the body
      out.push(s);
    }
    this.prevRaw = new Map(nodes.map(n => [n.id, n]));
    return out;
  }
}

// distance of every link (px and cm) from the current node positions
export function measureLinks(links, nodes, cmPerPx) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const out = [];
  for (const l of links) {
    const a = byId.get(l.a), b = byId.get(l.b);
    if (!a || !b) continue;
    const px = Math.hypot(a.x - b.x, a.y - b.y);
    out.push({ ...l, ax: a.x, ay: a.y, bx: b.x, by: b.y, px, cm: cmPerPx ? px * cmPerPx : null });
  }
  return out;
}

// median of the last n readings per measurement (stable numbers on screen)
export class RollingStats {
  constructor(n = 15) { this.n = n; this.buf = {}; }
  reset() { this.buf = {}; }
  push(m) {
    if (!m) return;
    for (const [k, v] of Object.entries(m)) {
      const b = (this.buf[k] = this.buf[k] || []);
      b.push(v);
      if (b.length > this.n) b.shift();
    }
  }
  get() {
    const o = {};
    for (const [k, b] of Object.entries(this.buf)) if (b.length) o[k] = Math.round(median(b) * 10) / 10;
    return o;
  }
  count() { return Math.max(0, ...Object.values(this.buf).map(b => b.length)); }
}
