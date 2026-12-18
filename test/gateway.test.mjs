// End-to-end tests: run the real gateway against a stand-in for OpenRouter on this machine.
// No network, no OpenRouter key and no dependencies:  npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(ROOT, 'vela.mjs');
const HOME = mkdtempSync(join(tmpdir(), 'vela-test-'));
const UPSTREAM_KEY = 'sk-or-test-key';

let upstream, upPort, gateway, gwPort;
const seen = []; // every request the stand-in OpenRouter received

const freePort = () => new Promise((ok) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const env = () => ({ ...process.env, VELA_HOME: HOME, VELA_UPSTREAM: `http://127.0.0.1:${upPort}/api`, OPENROUTER_API_KEY: UPSTREAM_KEY });
const cli = (...args) => execFileSync(process.execPath, [CLI, ...args], { env: env(), encoding: 'utf8' });
const newKey = (...args) => cli('keys', 'add', ...args).match(/vl-[0-9a-f]{40}/)[0];
const usageRows = () => (existsSync(join(HOME, 'usage.jsonl')) ? readFileSync(join(HOME, 'usage.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function waitFor(fn, ms = 4000) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await sleep(25); } throw new Error('timed out'); }
const url = (p) => `http://127.0.0.1:${gwPort}${p}`;
const post = (p, key, body, headers = {}) => fetch(url(p), { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}), ...headers }, body: JSON.stringify(body) });
const chat = (key, extra = {}) => post('/v1/chat/completions', key, { model: 'lab/model-a', messages: [{ role: 'user', content: 'Hello' }], ...extra });

// a stand-in for OpenRouter: answers in its formats and remembers what it was sent
function fakeOpenRouter(req, res) {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : null;
    seen.push({ method: req.method, path: req.url, headers: req.headers, body });
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'GET' && req.url === '/api/v1/models') return json({ data: [{ id: 'lab/model-a' }, { id: 'lab/model-b' }] });
    if (req.url === '/api/v1/chat/completions' && body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ provider: 'TestCloud', model: body.model, choices: [{ delta: { content: 'Hel' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'lo' } }], usage: { prompt_tokens: 5, completion_tokens: 2, cost: 0.0015 } })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    if (req.url === '/api/v1/chat/completions') return json({ id: 'c1', provider: 'TestCloud', model: body.model, choices: [{ message: { role: 'assistant', content: 'Hello back' } }], usage: { prompt_tokens: 5, completion_tokens: 2, cost: 0.0015 } });
    if (req.url === '/api/v1/messages') return json({ id: 'm1', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text: 'Hi' }], usage: { input_tokens: 4, output_tokens: 3 } });
    if (req.url === '/api/v1/responses') return json({ id: 'r1', object: 'response', model: body.model, output: [], usage: { input_tokens: 3, output_tokens: 1 } });
    res.writeHead(404); res.end();
  });
}

let KEY, PRICE_KEY, PRIVATE_KEY, LIMITED_KEY, BUDGET_KEY;

before(async () => {
  upPort = await freePort();
  gwPort = await freePort();
  upstream = http.createServer(fakeOpenRouter);
  await new Promise((ok) => upstream.listen(upPort, '127.0.0.1', ok));
  KEY = newKey('plain');
  PRICE_KEY = newKey('cheap', '--route', 'price');
  PRIVATE_KEY = newKey('secret-bot', '--private');
  LIMITED_KEY = newKey('reviewer', '--models', 'lab/model-a');
  BUDGET_KEY = newKey('tight', '--budget', '0.002');
  gateway = spawn(process.execPath, [CLI, 'start', '--port', String(gwPort)], { env: env(), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(url('/health'))).ok) return; } catch (e) { /* not up yet */ } await sleep(50); }
  throw new Error('gateway did not start');
});

after(() => {
  gateway?.kill();
  upstream?.close();
  try { rmSync(HOME, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { /* Windows may hold the folder a moment longer */ }
});

test('version matches package.json', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(cli('--version').trim(), pkg.version);
});

test('health answers without a key', async () => {
  const r = await fetch(url('/health'));
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.equal(j.name, 'vela-gateway');
  assert.equal(j.keys, 5);
});

test('config is private to the user', { skip: process.platform === 'win32' && 'file modes do not apply on Windows' }, async () => {
  const { statSync } = await import('node:fs');
  assert.equal(statSync(join(HOME, 'config.json')).mode & 0o777, 0o600);
});

test('a request without a key, or with an unknown key, is refused', async () => {
  assert.equal((await chat(null)).status, 401);
  assert.equal((await chat('vl-' + '0'.repeat(40))).status, 401);
});

test('a chat request is forwarded with the OpenRouter key and asks for usage', async () => {
  const n = seen.length;
  const r = await chat(KEY);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).choices[0].message.content, 'Hello back');
  const up = seen[n];
  assert.equal(up.path, '/api/v1/chat/completions');
  assert.equal(up.headers.authorization, `Bearer ${UPSTREAM_KEY}`);
  assert.equal(up.headers['x-title'], 'Vela Gateway');
  assert.deepEqual(up.body.usage, { include: true });
  assert.equal(up.body.provider, undefined, 'balanced route adds no provider preferences');
});

test('a key with a route adds the provider sort', async () => {
  const n = seen.length;
  assert.equal((await chat(PRICE_KEY)).status, 200);
  assert.deepEqual(seen[n].body.provider, { sort: 'price' });
});

test('a private key asks for no data collection and zero retention', async () => {
  const n = seen.length;
  assert.equal((await chat(PRIVATE_KEY)).status, 200);
  assert.deepEqual(seen[n].body.provider, { data_collection: 'deny', zdr: true });
});

test('provider preferences sent by the caller are kept as they are', async () => {
  const n = seen.length;
  assert.equal((await chat(PRICE_KEY, { provider: { order: ['TestCloud'] } })).status, 200);
  assert.deepEqual(seen[n].body.provider, { order: ['TestCloud'] });
});

test('a key limited to some models refuses others and lists only its own', async () => {
  assert.equal((await chat(LIMITED_KEY)).status, 200);
  const r = await chat(LIMITED_KEY, { model: 'lab/model-b' });
  assert.equal(r.status, 403);
  assert.match((await r.json()).error.message, /may only use: lab\/model-a/);
  const list = await (await fetch(url('/v1/models'), { headers: { authorization: `Bearer ${LIMITED_KEY}` } })).json();
  assert.deepEqual(list.data.map((m) => m.id), ['lab/model-a']);
});

test('Anthropic Messages work with an x-api-key header', async () => {
  const n = seen.length;
  const r = await post('/v1/messages', null, { model: 'lab/model-a', max_tokens: 50, messages: [{ role: 'user', content: 'Hi' }] }, { 'x-api-key': KEY, 'anthropic-version': '2023-06-01' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).content[0].text, 'Hi');
  assert.equal(seen[n].path, '/api/v1/messages');
  assert.equal(seen[n].headers['anthropic-version'], '2023-06-01');
});

test('the Responses API is forwarded as is', async () => {
  const r = await post('/v1/responses', KEY, { model: 'lab/model-a', input: 'Hi' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).object, 'response');
});

test('a streamed answer passes through and its usage is logged', async () => {
  const before = usageRows().length;
  const r = await chat(KEY, { stream: true });
  const text = await r.text();
  assert.match(text, /"Hel"/);
  assert.match(text, /\[DONE\]/);
  await waitFor(() => usageRows().length > before);
  const row = usageRows().at(-1);
  assert.equal(row.key, 'plain');
  assert.equal(row.in, 5);
  assert.equal(row.out, 2);
  assert.equal(row.cost, 0.0015);
  assert.equal(row.provider, 'TestCloud');
});

test('a key stops at its daily budget with HTTP 402', async () => {
  assert.equal((await chat(BUDGET_KEY)).status, 200); // spends 0.0015
  await waitFor(() => usageRows().filter((r) => r.key === 'tight').length === 1);
  assert.equal((await chat(BUDGET_KEY)).status, 200); // 0.0015 < 0.002, so this one still goes through
  await waitFor(() => usageRows().filter((r) => r.key === 'tight').length === 2);
  const r = await chat(BUDGET_KEY);
  assert.equal(r.status, 402);
  assert.match((await r.json()).error.message, /Key "tight" reached its daily budget of \$0\.002/);
});

test('a key added while the gateway runs works at once', async () => {
  const fresh = newKey('late-arrival');
  assert.equal((await chat(fresh)).status, 200);
});

test('an unknown path is refused with 404', async () => {
  assert.equal((await post('/v1/images/generations', KEY, {})).status, 404);
});

test('usage and keys report what was spent', () => {
  const rows = JSON.parse(cli('usage', '--json'));
  assert.ok(rows.some((r) => r.key === 'tight'));
  const keys = JSON.parse(cli('keys', '--json'));
  assert.equal(keys.find((k) => k.name === 'tight').spentToday, 0.003);
});

test('keys rm removes a key', () => {
  cli('keys', 'rm', 'late-arrival');
  assert.ok(!JSON.parse(cli('keys', '--json')).some((k) => k.name === 'late-arrival'));
});
