// node tests/nodes.test.mjs  - body nodes: count, accuracy, tracking while moving, jitter, speed
import { bodyNodes, liveMeasures, NodeTracker, measureLinks, RollingStats } from '../public/body-nodes.mjs';
import { makeBody, TRUTH } from './synth.mjs';

let fail = 0;
const check = (name, cond, info = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== '' ? '  ' + info : '')); if (!cond) fail++; };
const HEIGHT_CM = 176.2;                       // 881 px tall at s=1 -> 0.2 cm per px
const cm = px => px * HEIGHT_CM / TRUTH.fullHeightPx;
const std = a => { const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length); };

// 1. many nodes, all on the body outline
const F = makeBody();
const nf = bodyNodes(F.m, F.W, F.H, F.lm, 'front');
const edges = nf.nodes.filter(n => n.kind === 'edge' && n.id.startsWith('e:'));
check('front: many nodes on the body', nf.nodes.length >= 80, nf.nodes.length + ' nodes, ' + nf.links.length + ' links');
const onEdge = edges.every(n => {
  const x = Math.round(n.x), y = Math.round(n.y), at = (xx) => F.m[y * F.W + xx] > 0.5;
  return n.id.endsWith(':a') ? at(x) && !at(x - 1) : at(x - 1) && !at(x);
});
check('front: every outline node sits exactly on the body edge', onEdge);
const torsoWidths = measureLinks(nf.links, nf.nodes).filter(l => l.kind === 'width' && l.a.includes(':T:') && l.ay < 520);
check('front: arms are not counted in torso widths', torsoWidths.every(l => l.px <= 301), 'max ' + Math.max(...torsoWidths.map(l => l.px)));
const legRows = new Set(edges.filter(n => n.id.includes(':L:')).map(n => n.y));
check('front: legs get their own nodes below the crotch', legRows.size >= 8 && edges.some(n => n.id.includes(':R:')), legRows.size + ' leg rows');
const named = measureLinks(nf.links, nf.nodes).filter(l => l.name);
const chestLink = named.find(l => l.name === 'Chest');
check('front: chest link distance = real chest width', chestLink && Math.abs(chestLink.px - TRUTH.chestPx) <= 1, chestLink && chestLink.px);

// 2. accuracy in cm at different camera distances (body size in the frame)
for (const s of [1, 0.7, 0.45]) {
  const B = makeBody({ s, dx: 20 });
  const n = bodyNodes(B.m, B.W, B.H, B.lm, 'front');
  const m = liveMeasures(B.m, B.W, B.H, B.lm, 'front', n.frame, HEIGHT_CM);
  const errs = { chest: m.chest - cm(TRUTH.chestPx), waist: m.waist - cm(TRUTH.waistPx), hip: m.hip - cm(TRUTH.hipPx), inseam: m.inseam - cm(TRUTH.inseamPx), thigh: m.thigh - cm(TRUTH.thighPx) };
  const worst = Math.max(...Object.values(errs).map(Math.abs));
  check(`front cm accurate at scale ${s}`, worst < 1.0, 'worst error ' + worst.toFixed(2) + ' cm ' + JSON.stringify(m));
  const S = makeBody({ s, view: 'side', dx: -15 });
  const ns = bodyNodes(S.m, S.W, S.H, S.lm, 'side');
  const ms = liveMeasures(S.m, S.W, S.H, S.lm, 'side', ns.frame, HEIGHT_CM);
  const ws = Math.max(Math.abs(ms.chestDepth - cm(TRUTH.chestDepthPx)), Math.abs(ms.waistDepth - cm(TRUTH.waistDepthPx)), Math.abs(ms.hipDepth - cm(TRUTH.hipDepthPx)));
  check(`side cm accurate at scale ${s}`, ws < 1.0, 'worst error ' + ws.toFixed(2) + ' cm');
}

// 3. nodes move with the body (walking sideways 8 px per frame)
{
  const tr = new NodeTracker();
  let maxLag = 0;
  for (let f = 0; f < 25; f++) {
    const B = makeBody({ dx: -100 + f * 8, s: 0.8 });
    const raw = bodyNodes(B.m, B.W, B.H, B.lm, 'front');
    const sm = tr.update(raw.nodes, B.H);
    const byId = new Map(sm.map(n => [n.id, n]));
    if (f > 2) for (const n of raw.nodes) { const q = byId.get(n.id); if (q) maxLag = Math.max(maxLag, Math.hypot(q.x - n.x, q.y - n.y)); }
  }
  check('tracking: nodes follow a moving body (lag < 1.5 px)', maxLag < 1.5, 'max lag ' + maxLag.toFixed(2) + ' px');
}
{ // stepping closer / farther (body grows)
  const tr = new NodeTracker();
  let maxLag = 0;
  for (let f = 0; f < 20; f++) {
    const s = 0.6 + f * 0.015;
    const B = makeBody({ s, dy: (1 - s) * 500 });
    const raw = bodyNodes(B.m, B.W, B.H, B.lm, 'front');
    const sm = new Map(tr.update(raw.nodes, B.H).map(n => [n.id, n]));
    if (f > 2) for (const n of raw.nodes) { const q = sm.get(n.id); if (q) maxLag = Math.max(maxLag, Math.hypot(q.x - n.x, q.y - n.y)); }
  }
  check('tracking: nodes follow when walking closer (lag < 2 px)', maxLag < 2, 'max lag ' + maxLag.toFixed(2) + ' px');
}

// 4. standing still with a shaky camera model: smoothing removes the shake
{
  const tr = new NodeTracker(), st = new RollingStats(15);
  const rawX = [], smX = [], rawChest = [], medChest = [];
  for (let f = 0; f < 60; f++) {
    const B = makeBody({ s: 0.8, noise: 1.5, seed: 100 + f });
    const raw = bodyNodes(B.m, B.W, B.H, B.lm, 'front');
    const sm = new Map(tr.update(raw.nodes, B.H).map(n => [n.id, n]));
    const id = 'j:lElbow';
    rawX.push(raw.nodes.find(n => n.id === id).x); smX.push(sm.get(id).x);
    const m = liveMeasures(B.m, B.W, B.H, B.lm, 'front', raw.frame, HEIGHT_CM);
    st.push(m); rawChest.push(m.chest); if (f >= 15) medChest.push(st.get().chest);
  }
  const a = std(rawX.slice(5)), b = std(smX.slice(5));
  check('still: node shake cut by half or more', b < a * 0.5, `raw ${a.toFixed(2)} px -> smooth ${b.toFixed(2)} px`);
  const c = std(rawChest), d = std(medChest);
  check('still: chest reading steadier with rolling median', d < c * 0.6, `raw ${c.toFixed(2)} cm -> ${d.toFixed(2)} cm`);
  const bias = Math.abs(medChest.reduce((s, x) => s + x, 0) / medChest.length - cm(TRUTH.chestPx));
  check('still: averaged chest still accurate', bias < 1.0, 'error ' + bias.toFixed(2) + ' cm');
}

{ // only one arm moves (body still): that arm's nodes must follow it
  const tr = new NodeTracker();
  let maxLag = 0;
  for (let f = 0; f < 20; f++) {
    const B = makeBody({ s: 0.8 });
    B.lm[15] = { ...B.lm[15], y: B.lm[15].y - f * 0.006 }; // wrist rises 6 px per frame
    const raw = bodyNodes(B.m, B.W, B.H, B.lm, 'front');
    const sm = new Map(tr.update(raw.nodes, B.H).map(n => [n.id, n]));
    if (f > 2) { const n = raw.nodes.find(q => q.id === 'j:lWrist'); maxLag = Math.max(maxLag, Math.hypot(sm.get(n.id).x - n.x, sm.get(n.id).y - n.y)); }
  }
  const bodyPx = 881 * 0.8;
  check('tracking: a fast moving arm is followed (lag < 1% of body height)', maxLag < bodyPx * 0.01, 'max lag ' + maxLag.toFixed(2) + ' px of ' + bodyPx.toFixed(0) + ' px body');
}
{ // moving AND shaky: smoothed nodes closer to the true body than raw ones
  const tr = new NodeTracker();
  const eRaw = [], eSm = [];
  for (let f = 0; f < 30; f++) {
    const B = makeBody({ dx: -100 + f * 6, s: 0.8, noise: 1.5, seed: 900 + f }), C = makeBody({ dx: -100 + f * 6, s: 0.8 });
    const raw = bodyNodes(B.m, B.W, B.H, B.lm, 'front'), tru = bodyNodes(C.m, C.W, C.H, C.lm, 'front');
    const sm = new Map(tr.update(raw.nodes, B.H).map(n => [n.id, n]));
    if (f > 5) for (const t of tru.nodes.filter(n => n.kind === 'joint')) {
      const r = raw.nodes.find(n => n.id === t.id);
      eRaw.push(Math.hypot(r.x - t.x, r.y - t.y)); eSm.push(Math.hypot(sm.get(t.id).x - t.x, sm.get(t.id).y - t.y));
    }
  }
  const mr = eRaw.reduce((s, x) => s + x, 0) / eRaw.length, ms = eSm.reduce((s, x) => s + x, 0) / eSm.length;
  check('tracking: moving + shaky, nodes closer to the true body', ms < mr * 0.75, `raw ${mr.toFixed(2)} px -> smooth ${ms.toFixed(2)} px`);
}

// 5. a node that disappears for a frame does not vanish at once
{
  const tr = new NodeTracker({ keep: 3 });
  const B = makeBody();
  const raw = bodyNodes(B.m, B.W, B.H, B.lm, 'front');
  tr.update(raw.nodes, B.H);
  const out = tr.update(raw.nodes.filter(n => n.id !== 'j:lWrist'), B.H);
  check('tracking: missing node kept for a few frames', out.some(n => n.id === 'j:lWrist'));
}

// 6. no mask -> joints only, no crash
const j = bodyNodes(null, 600, 1000, F.lm, 'front');
check('no mask: joints and bones only', j.nodes.length === 17 && j.links.length > 10 && j.frame === null);
check('no person: empty', bodyNodes(F.m, 600, 1000, null, 'front').nodes.length === 0);

// 7. fast enough for the live camera (384 x 512 frame)
{
  const B = makeBody({ W: 384, H: 512, s: 0.45, dx: -108 });
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) { const n = bodyNodes(B.m, B.W, B.H, B.lm, 'front'); liveMeasures(B.m, B.W, B.H, B.lm, 'front', n.frame, HEIGHT_CM); }
  const ms = (performance.now() - t0) / 200;
  check('speed: nodes + cm per frame under 4 ms', ms < 4, ms.toFixed(2) + ' ms');
}

console.log(fail ? `\n${fail} test(s) failed` : '\nAll node tests passed');
process.exit(fail ? 1 : 0);
