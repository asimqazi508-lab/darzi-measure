// node tests/models.test.mjs  - one-time model download (uses a local fake server, no internet)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
const require = createRequire(import.meta.url);
const S = require('../server.js');
let fail = 0;
const check = (name, cond, info = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!cond) fail++; };

const big = Buffer.alloc(300_000, 7);
let hits = 0;
const srv = http.createServer((req, res) => {
  hits++;
  if (req.url === '/redirect') { res.writeHead(302, { Location: '/model' }); return res.end(); }
  if (req.url === '/model') { res.writeHead(200); return res.end(big); }
  res.writeHead(404); res.end();
}).listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darzi-models-'));
const logs = [];
const log = m => logs.push(m);

await S.ensureModels({ 'a.task': base + '/redirect', 'b.task': base + '/missing' }, dir, log);
check('model downloaded (follows redirect)', fs.existsSync(path.join(dir, 'a.task')) && fs.statSync(path.join(dir, 'a.task')).size === big.length);
check('failed download leaves no broken file', !fs.existsSync(path.join(dir, 'b.task')) && !fs.existsSync(path.join(dir, 'b.task.part')));
check('failed download is reported, not a crash', logs.some(l => /Could not download b\.task/.test(l)));
const before = hits;
await S.ensureModels({ 'a.task': base + '/redirect' }, dir, log);
check('second start does not download again', hits === before);

srv.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log(fail ? `\n${fail} test(s) failed` : '\nAll model tests passed');
process.exit(fail ? 1 : 0);
