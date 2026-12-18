#!/usr/bin/env node
// Vela Gateway: one file, no dependencies, Node.js 18 or newer.
//
// Runs an OpenAI- and Anthropic-compatible endpoint on your own computer (port 8377 by default).
// Each request is sent to the AI model market through OpenRouter with your own OpenRouter key,
// routed by the rule you pick: cheapest provider, fastest, lowest latency, or privacy-first.
// You hand each agent or tool its own local key with its own daily budget, and every request is
// logged on your machine. Nothing is sent anywhere except the request itself, to OpenRouter.
//
//   node vela.mjs login            save your OpenRouter API key
//   node vela.mjs start            start the gateway on http://127.0.0.1:8377
//   node vela.mjs help             every command
//
// MIT License. Source: https://github.com/velahub-xyz/vela-gateway (based on https://github.com/usesporelink/gateway)

import http from 'node:http';
import { spawn } from 'node:child_process';
import { openSync, unlinkSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, basename } from 'node:path';
import { createInterface } from 'node:readline';

const VERSION = '1.2.0';
// how to call this program in messages: `vela` after npm install -g, else `node vela.mjs`
const ME = /\.m?js$/.test(basename(process.argv[1] || '')) ? 'node vela.mjs' : 'vela';
const HOME = process.env.VELA_HOME || join(homedir(), '.vela');
const CONFIG = join(HOME, 'config.json');
const USAGE = join(HOME, 'usage.jsonl');
const PIDFILE = join(HOME, 'gateway.pid');
const LOGFILE = join(HOME, 'gateway.log');
const UPSTREAM = (process.env.VELA_UPSTREAM || 'https://openrouter.ai/api').replace(/\/$/, '');
const RPC = process.env.VELA_RPC || 'https://rpc.mainnet.chain.robinhood.com';
const USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168'; // Global Dollar (USDG) on Robinhood Chain, 6 decimals
const ROUTES = {
  balanced: null, // OpenRouter's default: weighs price, throughput, latency and uptime
  price: { sort: 'price' },
  speed: { sort: 'throughput' },
  latency: { sort: 'latency' },
};

// ---------------------------------------------------------------- config
const defaults = () => ({ port: 8377, host: '127.0.0.1', route: 'balanced', private: false, upstreamKey: '', keys: [] });
function load() {
  if (!existsSync(CONFIG)) return defaults();
  try { return { ...defaults(), ...JSON.parse(readFileSync(CONFIG, 'utf8')) }; } catch (e) { die(`Could not read ${CONFIG}: ${e.message}`); }
}
function save(cfg) {
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  try { chmodSync(CONFIG, 0o600); } catch (e) { /* not supported on this system */ }
}
const upstreamKey = (cfg) => process.env.OPENROUTER_API_KEY || cfg.upstreamKey;
const newKey = () => `vl-${randomBytes(20).toString('hex')}`;

// ---------------------------------------------------------------- output helpers
const tty = process.stdout.isTTY;
const c = (n) => (s) => (tty ? `\x1b[${n}m${s}\x1b[0m` : String(s));
const dim = c(2), bold = c(1), green = c(32), red = c(31), accent = c(97);
function die(msg, code = 1) { console.error(red('error ') + msg); process.exit(code); }
const usd = (v) => (v == null ? '—' : v === 0 ? '$0' : v < 0.01 ? `$${v.toPrecision(2)}` : `$${v.toFixed(v < 1 ? 4 : 2)}`);
const perM = (s) => (s == null || s === '' ? null : parseFloat(s) * 1e6);
const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);
function args(list) {
  const out = { _: [] };
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.startsWith('--')) { const [k, v] = a.slice(2).split('='); out[k] = v ?? (list[i + 1] && !list[i + 1].startsWith('--') ? list[++i] : true); } else out._.push(a);
  }
  return out;
}
function ask(q, hidden = false) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(q)) rl.output.write(s); };
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); });
  });
}

// ---------------------------------------------------------------- usage log
function logUsage(row) {
  try { mkdirSync(HOME, { recursive: true, mode: 0o700 }); appendFileSync(USAGE, JSON.stringify(row) + '\n', { mode: 0o600 }); } catch (e) { /* logging must never break a request */ }
}
function readUsage(sinceMs = 0) {
  if (!existsSync(USAGE)) return [];
  return readFileSync(USAGE, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter((r) => r && r.t >= sinceMs);
}
const dayStart = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d.getTime(); };
function spentToday(keyName) { return readUsage(dayStart()).filter((r) => r.key === keyName).reduce((s, r) => s + (r.cost || 0), 0); }

// ---------------------------------------------------------------- the gateway
const OPENAI_PATHS = new Set(['/v1/chat/completions', '/v1/completions', '/v1/responses', '/v1/embeddings']);
const isAnthropic = (p) => p === '/v1/messages' || p.startsWith('/v1/messages/');

function errorBody(path, status, message) {
  return isAnthropic(path)
    ? { type: 'error', error: { type: status === 401 ? 'authentication_error' : status === 402 ? 'billing_error' : status === 403 ? 'permission_error' : 'invalid_request_error', message } }
    : { error: { message, type: status === 401 ? 'invalid_api_key' : status === 402 ? 'insufficient_quota' : 'invalid_request_error', code: status } };
}
function send(res, status, body) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); }

function readBody(req, limit = 32 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (ch) => { n += ch.length; if (n > limit) { reject(new Error('Request body is larger than 32 MB')); req.destroy(); } else chunks.push(ch); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function findKey(cfg, req) {
  const h = req.headers;
  const bearer = (h.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const token = bearer || String(h['x-api-key'] || '').trim();
  return token ? cfg.keys.find((k) => k.key === token) || null : null;
}

// pull token counts, cost and the serving provider out of a JSON body or an SSE stream tail
function usageFrom(text) {
  const out = {};
  const take = (o) => {
    if (!o || typeof o !== 'object') return;
    if (o.provider && typeof o.provider === 'string') out.provider = o.provider;
    if (o.model && typeof o.model === 'string') out.served = o.model;
    const u = o.usage || o.message?.usage || o.response?.usage;
    if (u) {
      out.in = u.prompt_tokens ?? u.input_tokens ?? out.in;
      out.out = u.completion_tokens ?? u.output_tokens ?? out.out;
      if (typeof u.cost === 'number') out.cost = u.cost;
    }
  };
  const t = text.trim();
  if (t.startsWith('{')) { try { take(JSON.parse(t)); return out; } catch (e) { /* fall through to SSE */ } }
  for (const line of t.split('\n')) {
    if (!line.startsWith('data:')) continue;
    const d = line.slice(5).trim();
    if (d && d !== '[DONE]') { try { take(JSON.parse(d)); } catch (e) { /* partial line */ } }
  }
  return out;
}

async function handle(cfg, req, res) {
  const url = new URL(req.url, 'http://local');
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (path === '/' || path === '/health') return send(res, 200, { ok: true, name: 'vela-gateway', version: VERSION, route: cfg.route, private: !!cfg.private, keys: cfg.keys.length });

  const key = findKey(cfg, req);
  if (!key) return send(res, 401, errorBody(path, 401, `Missing or unknown Vela key. Create one with: ${ME} keys add <name>`));
  const upKey = upstreamKey(cfg);
  if (!upKey) return send(res, 500, errorBody(path, 500, `No OpenRouter key on this gateway. Run: ${ME} login`));

  if (req.method === 'GET' && path === '/v1/models') {
    const r = await fetch(`${UPSTREAM}/v1/models`, { headers: { 'user-agent': `vela-gateway/${VERSION}` } });
    const j = await r.json();
    if (key.models?.length && Array.isArray(j.data)) j.data = j.data.filter((m) => key.models.includes(m.id));
    return send(res, r.status, j);
  }
  if (req.method !== 'POST' || !(OPENAI_PATHS.has(path) || isAnthropic(path))) return send(res, 404, errorBody(path, 404, `Vela does not serve ${req.method} ${path}`));

  if (key.budget > 0) {
    const spent = spentToday(key.name);
    if (spent >= key.budget) return send(res, 402, errorBody(path, 402, `Key "${key.name}" reached its daily budget of ${usd(key.budget)} (spent ${usd(spent)} today, UTC).`));
  }

  let body;
  try { body = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch (e) { return send(res, 400, errorBody(path, 400, `Body is not valid JSON: ${e.message}`)); }
  if (key.models?.length && body.model && !key.models.includes(body.model)) return send(res, 403, errorBody(path, 403, `Key "${key.name}" may only use: ${key.models.join(', ')}`));

  // routing rule: the key's own rule wins over the gateway default; a request that sets provider keeps it
  const route = ROUTES[key.route || cfg.route] || null;
  const privacy = key.private ?? cfg.private ? { data_collection: 'deny', zdr: true } : null;
  const only = key.providers?.length ? { only: key.providers } : null;
  if (!body.provider && (route || privacy || only)) body.provider = { ...route, ...privacy, ...only };
  if (path === '/v1/chat/completions' || path === '/v1/completions') body.usage = { include: true, ...(body.usage || {}) };

  const headers = { 'content-type': 'application/json', authorization: `Bearer ${upKey}`, 'user-agent': `vela-gateway/${VERSION}`, 'x-title': 'Vela Gateway' };
  for (const h of ['anthropic-version', 'anthropic-beta', 'accept']) if (req.headers[h]) headers[h] = req.headers[h];

  const t0 = Date.now();
  let up;
  try { up = await fetch(`${UPSTREAM}${path}`, { method: 'POST', headers, body: JSON.stringify(body) }); } catch (e) {
    return send(res, 502, errorBody(path, 502, `Could not reach OpenRouter: ${e.message}`));
  }
  const keep = {};
  up.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(k)) keep[k] = v; });
  res.writeHead(up.status, keep);

  // stream the answer straight through, keeping the tail to read usage from
  let tail = '';
  const dec = new TextDecoder();
  if (up.body) {
    const reader = up.body.getReader();
    req.on('close', () => { if (!res.writableEnded) reader.cancel().catch(() => {}); });
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
      tail = (tail + dec.decode(value, { stream: true })).slice(-65536);
    }
  }
  res.end();

  const u = usageFrom(tail);
  const row = { t: Date.now(), key: key.name, path, model: body.model || null, served: u.served || null, provider: u.provider || null, status: up.status, in: u.in ?? null, out: u.out ?? null, cost: u.cost ?? null, ms: Date.now() - t0, route: key.route || cfg.route, private: !!privacy };
  logUsage(row);
  const tok = row.in != null ? `${row.in}→${row.out ?? '?'} tok` : '';
  console.log(`${up.status < 400 ? green(up.status) : red(up.status)} ${pad(row.model || '-', 34)} ${dim(row.provider ? `via ${row.provider}` : '')} ${tok} ${row.cost != null ? usd(row.cost) : ''} ${row.ms} ms ${dim(`[${key.name}]`)}`);
}

// the config is read again for every request, so keys added while the gateway runs work at once
function serve(cfg, port, host) {
  const over = { port, host, route: cfg.route, private: cfg.private };
  const server = http.createServer((req, res) => {
    let live; try { live = { ...load(), ...over }; } catch (e) { live = cfg; }
    handle(live, req, res).catch((e) => {
      if (!res.headersSent) send(res, 500, { error: { message: e.message } }); else res.end();
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', (e) => reject(e.code === 'EADDRINUSE' ? new Error(`Port ${port} is already in use. Is the gateway already running? Try: ${ME} status`) : e));
    server.listen(port, host, () => resolve(server));
  });
}

async function running(cfg) {
  try { const r = await fetch(`http://${cfg.host}:${cfg.port}/health`, { signal: AbortSignal.timeout(800) }); return r.ok && (await r.json()).name === 'vela-gateway'; } catch (e) { return false; }
}

// ---------------------------------------------------------------- commands
const commands = {
  async help() {
    console.log(`${bold('Vela Gateway')} ${dim(`v${VERSION}`)}
Your own AI router: one local endpoint, every model on the market, your rules.

${bold('Setup')}
  login [--key sk-or-...]          save your OpenRouter API key (or set OPENROUTER_API_KEY)
  login --stdin                    read the key from standard input instead of asking
  start [--port 8377] [--host 127.0.0.1] [--route price|speed|latency|balanced] [--private]
                                   run the gateway in this terminal
  start --detach                   run it in the background (log: ${LOGFILE})
  stop                             stop a gateway started with --detach
  status                           is it running, which key, how much credit is left

${bold('Keys')} (one per agent or tool)
  keys                             list keys and what each spent today
  keys add <name> [--budget 5] [--route price] [--private] [--models a,b] [--providers x,y]
  keys rm <name>

${bold('Market')}
  models [search] [--sort price|context|new] [--limit 20] [--all]   (--all adds :free, :tee and :batch variants)
  usage [--days 7]                 spend and tokens per key and per model

${bold('Launch tools through the gateway')}
  claude [args]                    Claude Code
  codex [args]                     OpenAI Codex CLI

${bold('Robinhood Chain')}
  chain                            live block, gas and transaction rate
  usdg <0xaddress>                 USDG balance of an address

status, keys and usage also take --json.

Endpoints: POST /v1/chat/completions, /v1/responses, /v1/completions, /v1/embeddings (OpenAI)
           POST /v1/messages (Anthropic), GET /v1/models, GET /health
Config and usage log live in ${HOME}`);
  },

  async version() { console.log(VERSION); },

  async login(a) {
    const cfg = load();
    let k = typeof a.key === 'string' ? a.key : '';
    if (!k && a.stdin) k = (await readStdin()).trim();
    if (!k) {
      console.log(`Paste your OpenRouter API key. Create one at ${accent('https://openrouter.ai/settings/keys')}`);
      k = await ask('OpenRouter key: ', true);
    }
    if (!/^sk-or-/.test(k)) console.log(dim('That does not look like an OpenRouter key (they start with sk-or-). Checking it anyway.'));
    const r = await fetch(`${UPSTREAM}/v1/key`, { headers: { authorization: `Bearer ${k}` } }).catch(() => null);
    if (!r || !r.ok) die(`OpenRouter did not accept that key${r ? ` (HTTP ${r.status})` : ''}.`);
    const info = (await r.json()).data || {};
    cfg.upstreamKey = k; save(cfg);
    console.log(`${green('saved')} key ${dim(info.label || '')} to ${CONFIG} ${dim('(readable only by you)')}`);
    if (!cfg.keys.length) { const nk = { name: 'default', key: newKey(), route: null, budget: 0, created: Date.now() }; cfg.keys.push(nk); save(cfg); console.log(`created local key ${bold('default')}: ${nk.key}`); }
    console.log(`next: ${bold(`${ME} start`)}`);
  },

  async start(a, raw) {
    if (a.detach) return detach(raw);
    const cfg = load();
    if (a.port) cfg.port = +a.port;
    if (a.host) cfg.host = a.host;
    if (a.route) { if (!(a.route in ROUTES)) die(`--route must be one of: ${Object.keys(ROUTES).join(', ')}`); cfg.route = a.route; }
    if (a.private) cfg.private = true;
    if (!upstreamKey(cfg)) die(`No OpenRouter key yet. Run: ${ME} login (or set OPENROUTER_API_KEY)`);
    if (!cfg.keys.length) { cfg.keys.push({ name: 'default', key: newKey(), route: null, budget: 0, created: Date.now() }); save(cfg); }
    if (cfg.host !== '127.0.0.1' && cfg.host !== 'localhost') console.log(red('note ') + `listening on ${cfg.host}: anyone who can reach this machine and holds a key can spend your credit.`);
    await serve(cfg, cfg.port, cfg.host).catch((e) => die(e.message));
    console.log(`${bold('Vela Gateway')} ${dim(`v${VERSION}`)} on ${accent(`http://${cfg.host}:${cfg.port}`)}`);
    console.log(`route ${bold(cfg.route)}${cfg.private ? ` · ${bold('private')} (no data collection, zero retention)` : ''} · ${cfg.keys.length} key${cfg.keys.length === 1 ? '' : 's'} · upstream ${UPSTREAM}`);
    console.log(dim('OpenAI base URL  ') + `http://${cfg.host}:${cfg.port}/v1`);
    console.log(dim('Anthropic base   ') + `http://${cfg.host}:${cfg.port}`);
    console.log(dim(process.env.VELA_DETACHED ? `Running in the background, pid ${process.pid}. Stop it with: ${ME} stop` : 'Press Ctrl+C to stop. Requests:'));
    try { writeFileSync(PIDFILE, String(process.pid), { mode: 0o600 }); } catch (e) { /* the pid file is a convenience */ }
    const bye = () => { try { if (readFileSync(PIDFILE, 'utf8').trim() === String(process.pid)) unlinkSync(PIDFILE); } catch (e) { /* already gone */ } process.exit(0); };
    process.on('SIGINT', bye); process.on('SIGTERM', bye);
  },

  async stop() {
    const cfg = load();
    let pid = 0;
    try { pid = parseInt(readFileSync(PIDFILE, 'utf8'), 10); } catch (e) { /* no pid file */ }
    if (!pid) {
      if (await running(cfg)) die('The gateway is running, but it was not started with --detach. Stop it with Ctrl+C in its terminal.');
      return console.log('The gateway is not running.');
    }
    try { process.kill(pid, 'SIGTERM'); } catch (e) { if (e.code !== 'ESRCH') die(`Could not stop process ${pid}: ${e.message}`); }
    for (let i = 0; i < 20 && (await running(cfg)); i++) await new Promise((ok) => setTimeout(ok, 150));
    try { unlinkSync(PIDFILE); } catch (e) { /* already gone */ }
    console.log(`${green('stopped')} gateway (pid ${pid})`);
  },

  async status(a) {
    const cfg = load();
    const up = await running(cfg);
    if (a.json) {
      const k = upstreamKey(cfg); let key = null;
      if (k) { const r = await fetch(`${UPSTREAM}/v1/key`, { headers: { authorization: `Bearer ${k}` } }).catch(() => null); key = r ? (r.ok ? { ok: true, ...(((await r.json()).data) || {}) } : { ok: false, status: r.status }) : { ok: false, status: 0 }; }
      return console.log(JSON.stringify({ version: VERSION, running: up, url: `http://${cfg.host}:${cfg.port}`, route: cfg.route, private: !!cfg.private, home: HOME, hasKey: !!k, openrouter: key, keys: cfg.keys.map((x) => x.name), detached: existsSync(PIDFILE) }));
    }
    console.log(`gateway   ${up ? green('running') : red('not running')} on http://${cfg.host}:${cfg.port}`);
    const k = upstreamKey(cfg);
    if (!k) return console.log(`openrouter ${red('no key')} · run: ${ME} login`);
    const r = await fetch(`${UPSTREAM}/v1/key`, { headers: { authorization: `Bearer ${k}` } }).catch(() => null);
    if (!r || !r.ok) return console.log(`openrouter ${red('key rejected')}${r ? ` (HTTP ${r.status})` : ''}`);
    const d = (await r.json()).data || {};
    console.log(`openrouter ${green('key ok')} ${dim(d.label || '')} · used ${usd(d.usage)}${d.limit != null ? ` of ${usd(d.limit)}` : ''}${d.is_free_tier ? ' · free tier' : ''}`);
    console.log(`keys      ${cfg.keys.map((x) => x.name).join(', ') || 'none'} · default route ${cfg.route}${cfg.private ? ' · private' : ''}`);
  },

  async keys(a) {
    const cfg = load();
    const [sub, name] = a._;
    if (!sub && a.json) return console.log(JSON.stringify(cfg.keys.map((k) => ({ ...k, spentToday: spentToday(k.name) }))));
    if (!sub) {
      if (!cfg.keys.length) return console.log(`No keys yet. Add one: ${ME} keys add my-agent --budget 5`);
      for (const k of cfg.keys) console.log(`${pad(bold(k.name), 22)} ${dim(k.key.slice(0, 10) + '…')}  route ${pad(k.route || `${cfg.route} (default)`, 20)} ${k.budget ? `budget ${usd(k.budget)}/day, spent ${usd(spentToday(k.name))}` : `spent ${usd(spentToday(k.name))} today`}${k.private ? ' · private' : ''}${k.models?.length ? ` · models: ${k.models.join(', ')}` : ''}`);
      return;
    }
    if (sub === 'add') {
      if (!name || !/^[\w.-]{1,40}$/.test(name)) die('Give the key a name: letters, numbers, dot, dash or underscore.');
      if (cfg.keys.some((k) => k.name === name)) die(`A key named "${name}" already exists.`);
      if (a.route && !(a.route in ROUTES)) die(`--route must be one of: ${Object.keys(ROUTES).join(', ')}`);
      const k = { name, key: newKey(), route: a.route || null, budget: a.budget ? +a.budget : 0, private: a.private ? true : undefined, models: a.models ? String(a.models).split(',').map((s) => s.trim()).filter(Boolean) : undefined, providers: a.providers ? String(a.providers).split(',').map((s) => s.trim()).filter(Boolean) : undefined, created: Date.now() };
      cfg.keys.push(k); save(cfg);
      console.log(`${green('created')} ${bold(name)}: ${k.key}`);
      console.log(dim('A running gateway accepts it right away.'));
      return;
    }
    if (sub === 'rm') {
      const i = cfg.keys.findIndex((k) => k.name === name);
      if (i < 0) die(`No key named "${name}".`);
      cfg.keys.splice(i, 1); save(cfg); console.log(`${green('removed')} ${name}`);
      return;
    }
    die('Use: keys, keys add <name>, keys rm <name>');
  },

  async models(a) {
    const q = (a._[0] || '').toLowerCase();
    const r = await fetch(`${UPSTREAM}/v1/models`, { headers: { 'user-agent': `vela-gateway/${VERSION}` } });
    if (!r.ok) die(`OpenRouter answered HTTP ${r.status}`);
    let list = (await r.json()).data.filter((m) => (a.all || !m.id.includes(':')) && (!q || m.id.toLowerCase().includes(q) || (m.name || '').toLowerCase().includes(q)));
    list = list.filter((m) => perM(m.pricing?.prompt) >= 0);
    const sort = a.sort || 'price';
    list.sort(sort === 'context' ? (x, y) => (y.context_length || 0) - (x.context_length || 0) : sort === 'new' ? (x, y) => (y.created || 0) - (x.created || 0) : (x, y) => perM(x.pricing.completion) - perM(y.pricing.completion));
    const n = +(a.limit || 20);
    console.log(dim(`${pad('model', 48)} ${lpad('in /1M', 9)} ${lpad('out /1M', 9)} ${lpad('context', 9)}`));
    for (const m of list.slice(0, n)) console.log(`${pad(m.id, 48)} ${lpad(usd(perM(m.pricing.prompt)), 9)} ${lpad(usd(perM(m.pricing.completion)), 9)} ${lpad(m.context_length ? `${Math.round(m.context_length / 1000)}K` : '—', 9)}`);
    console.log(dim(`${Math.min(n, list.length)} of ${list.length} models · list prices from OpenRouter, sorted by ${sort}`));
  },

  async usage(a) {
    const days = +(a.days || 7);
    const rows = readUsage(Date.now() - days * 864e5);
    if (a.json) return console.log(JSON.stringify(rows.slice(-500)));
    if (!rows.length) return console.log(`No requests in the last ${days} day${days === 1 ? '' : 's'}.`);
    const by = (f) => { const m = new Map(); for (const r of rows) { const k = f(r) || '—'; const v = m.get(k) || { n: 0, in: 0, out: 0, cost: 0 }; v.n++; v.in += r.in || 0; v.out += r.out || 0; v.cost += r.cost || 0; m.set(k, v); } return [...m].sort((x, y) => y[1].cost - x[1].cost); };
    const show = (title, list) => { console.log(bold(title)); for (const [k, v] of list) console.log(`  ${pad(k, 40)} ${lpad(v.n, 6)} req ${lpad(v.in.toLocaleString(), 10)} in ${lpad(v.out.toLocaleString(), 10)} out ${lpad(usd(v.cost), 10)}`); };
    show(`Last ${days} days, by key`, by((r) => r.key));
    show('By model', by((r) => r.model));
    show('By provider', by((r) => r.provider));
  },

  async claude(a, raw) { await launch('claude', raw, (cfg, key) => ({ ANTHROPIC_BASE_URL: `http://${cfg.host}:${cfg.port}`, ANTHROPIC_AUTH_TOKEN: key.key, ANTHROPIC_API_KEY: '' }), []); },

  async codex(a, raw) {
    await launch('codex', raw, (cfg, key) => ({ VELA_API_KEY: key.key }), (cfg) => [
      '-c', 'model_provider="vela"',
      '-c', 'model_providers.vela.name="Vela"',
      '-c', `model_providers.vela.base_url="http://${cfg.host}:${cfg.port}/v1"`,
      '-c', 'model_providers.vela.env_key="VELA_API_KEY"',
      '-c', 'model_providers.vela.wire_api="responses"',
    ]);
  },

  async chain() {
    const t0 = Date.now();
    const [head, gas, id] = await Promise.all([rpc('eth_blockNumber'), rpc('eth_gasPrice'), rpc('eth_chainId')]);
    const n = parseInt(head, 16) - 2; // the newest block can lag behind on some RPC nodes
    const a = await block(n), b = await block(n - 200);
    const secs = (parseInt(a.timestamp, 16) - parseInt(b.timestamp, 16)) / 200;
    const sample = [];
    for (let i = 0; i < 20; i += 5) sample.push(...(await Promise.all([0, 1, 2, 3, 4].map((j) => block(n - i - j)))));
    const txs = sample.reduce((s, blk) => s + blk.transactions.length, 0);
    const span = parseInt(sample[0].timestamp, 16) - parseInt(sample[19].timestamp, 16) || 1;
    console.log(`${bold('Robinhood Chain')} ${dim(`chain ${parseInt(id, 16)}`)}`);
    console.log(`block      ${n.toLocaleString()}`);
    console.log(`block time ${secs.toFixed(3)} s ${dim('(average of the last 200 blocks)')}`);
    console.log(`gas price  ${(parseInt(gas, 16) / 1e9).toFixed(4)} gwei`);
    console.log(`tx rate    ${(txs / span).toFixed(1)} tx/s ${dim('(last 20 blocks)')}`);
    console.log(dim(`read live from ${RPC} in ${Date.now() - t0} ms`));
  },

  async usdg(a) {
    const addr = a._[0];
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr || '')) die(`Give a 0x address: ${ME} usdg 0x...`);
    const data = '0x70a08231' + addr.slice(2).toLowerCase().padStart(64, '0');
    const [bal, sup] = await Promise.all([rpc('eth_call', [{ to: USDG, data }, 'latest']), rpc('eth_call', [{ to: USDG, data: '0x18160ddd' }, 'latest'])]);
    const v = Number(BigInt(bal)) / 1e6;
    console.log(`${bold('USDG')} balance of ${addr}`);
    console.log(`${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })} USDG`);
    console.log(dim(`total supply ${(Number(BigInt(sup)) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 0 })} USDG · contract ${USDG} · Robinhood Chain`));
  },
};

async function block(n) {
  for (let i = 0; i < 4; i++) {
    const b = await rpc('eth_getBlockByNumber', ['0x' + n.toString(16), false]);
    if (b) return b;
    await new Promise((ok) => setTimeout(ok, 400));
  }
  die(`Block ${n} is not available from the RPC right now.`);
}

async function rpc(method, params = []) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': `vela-gateway/${VERSION}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).catch((e) => ({ ok: false, status: e.message }));
    if (r.ok) { const j = await r.json(); if (j.error) die(`${method}: ${j.error.message}`); return j.result; }
    if (r.status === 429) { await new Promise((ok) => setTimeout(ok, 1500 * (i + 1))); continue; }
    die(`Robinhood Chain RPC answered ${r.status}`);
  }
  die('Robinhood Chain RPC is rate limiting; try again in a minute.');
}

function readStdin() {
  return new Promise((resolve) => { let d = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', (c) => { d += c; }); process.stdin.on('end', () => resolve(d)); });
}

// run `start` again as a background process that outlives this terminal, logging to LOGFILE
async function detach(raw) {
  const cfg = load();
  if (await running(cfg)) return console.log(`The gateway is already running on http://${cfg.host}:${cfg.port}`);
  if (!upstreamKey(cfg)) die(`No OpenRouter key yet. Run: ${ME} login (or set OPENROUTER_API_KEY)`);
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  const log = openSync(LOGFILE, 'a', 0o600);
  const child = spawn(process.execPath, [process.argv[1], 'start', ...raw.filter((x) => x !== '--detach')], { detached: true, stdio: ['ignore', log, log], env: { ...process.env, VELA_DETACHED: '1' }, windowsHide: true });
  child.unref();
  const o = args(raw), want = { ...cfg };
  if (o.port) want.port = +o.port;
  if (o.host) want.host = o.host;
  for (let i = 0; i < 30; i++) {
    await new Promise((ok) => setTimeout(ok, 200));
    if (await running(want)) { console.log(`${green('started')} Vela Gateway in the background on ${accent(`http://${want.host}:${want.port}`)} (pid ${child.pid})`); console.log(dim(`log: ${LOGFILE} · stop: ${ME} stop`)); return; }
  }
  die(`The gateway did not come up. See the log: ${LOGFILE}`);
}

// start the gateway if needed, then run a tool with its environment pointed at it
async function launch(bin, raw, env, extra) {
  const cfg = load();
  const keyName = process.env.VELA_KEY || 'default';
  let key = cfg.keys.find((k) => k.name === keyName);
  if (!key) { key = { name: keyName, key: newKey(), route: null, budget: 0, created: Date.now() }; cfg.keys.push(key); save(cfg); }
  let server = null;
  if (!(await running(cfg))) {
    if (!upstreamKey(cfg)) die(`No OpenRouter key yet. Run: ${ME} login`);
    server = await serve(cfg, cfg.port, cfg.host).catch((e) => die(e.message));
    console.log(dim(`Vela Gateway started on http://${cfg.host}:${cfg.port} for this session · key ${key.name}`));
  }
  const pre = typeof extra === 'function' ? extra(cfg) : extra;
  const child = spawn(bin, [...pre, ...raw], { stdio: 'inherit', env: { ...process.env, ...env(cfg, key) } });
  child.on('error', (e) => { if (e.code === 'ENOENT') die(`${bin} is not installed or not on your PATH.`); die(e.message); });
  child.on('exit', (code) => { if (server) server.close(); process.exit(code ?? 0); });
}

// ---------------------------------------------------------------- main
const [cmd = 'help', ...rest] = process.argv.slice(2);
const fn = commands[cmd] || (cmd === '-h' || cmd === '--help' ? commands.help : cmd === '-v' || cmd === '--version' ? commands.version : null);
if (!fn) die(`Unknown command "${cmd}". Run: ${ME} help`);
if (Number(process.versions.node.split('.')[0]) < 18) die('Vela Gateway needs Node.js 18 or newer.');
fn(args(rest), rest).catch((e) => die(e.message));
