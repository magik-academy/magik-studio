#!/usr/bin/env node
// Magik Studio local dashboard. Listens on 127.0.0.1 and ::1 only (default port 4700, or the next free one).
//   node dashboard/serve.mjs [port]
// Pages live in dashboard/public. The API reads the studio's own files; nothing leaves this computer.
import {createReadStream, existsSync, readdirSync, readFileSync, statSync, appendFileSync, mkdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {extname, join, relative, resolve, isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {config, p, readJson, writeJson, WIN} from '../scripts/lib/common.mjs';
import {activateWithKey, whopStart, whopWait} from '../scripts/activate.mjs';

const PUBLIC = p('dashboard', 'public');
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8'};

const fold = s => WIN ? s.toLowerCase() : s;
const inside = (base, rel) => {
  const root = resolve(base);
  const full = resolve(root, rel);
  const relTo = relative(fold(root), fold(full));
  if (relTo.startsWith('..') || isAbsolute(relTo)) return null;
  return full;
};
const samePath = (a, b) => fold(resolve(a)) === fold(resolve(b));
const json = (res, code, value) => { res.writeHead(code, {'content-type': 'application/json', 'cache-control': 'no-store'}); res.end(JSON.stringify(value)); };
const foreignOrigin = req => { const o = req.headers.origin; return Boolean(o) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(o); };

function stream(req, res, file) {
  if (!file || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
  const size = statSync(file).size, type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (range) {
    const start = range[1] ? Number(range[1]) : 0, end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    res.writeHead(206, {'content-type': type, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1});
    return createReadStream(file, {start, end}).pipe(res);
  }
  res.writeHead(200, {'content-type': type, 'content-length': size, 'accept-ranges': 'bytes'});
  createReadStream(file).pipe(res);
}

// Activation from the dashboard: Sign in with Whop (primary) or a pasted license key (fallback).
// One job at a time; the page polls GET /api/activate/status.
let activation = {state: 'idle'};
const ACTIVATION_MESSAGES = {
  OK: 'Your course pack is unlocked.',
  NO_PURCHASE: 'We could not find a Magik Studio purchase on that Whop account. Sign in with the account you bought with, or use your license key.',
  DENIED: 'Sign-in was canceled. Try again when you are ready.',
  EXPIRED: 'The sign-in took too long. Click Sign in with Whop again.',
  SIGN_IN_FAILED: 'Whop sign-in did not finish. Try again, or use your license key.',
  BOUND_TO_OTHER_MACHINE: 'This license is already used on another computer. Reset the key in your Whop orders, then try again.',
  INACTIVE: 'This purchase is refunded or not active. Write to support if this looks wrong.',
  INVALID_KEY: 'That license key was not found. Copy it again from your Whop orders.',
  RATE_LIMITED: 'Too many tries. Wait a few minutes and try again.',
  NETWORK_ERROR: 'Could not reach the license server. Check your internet connection and try again.',
  SERVER_ERROR: 'The license server had a problem. Try again in a minute.',
};
function finishActivation(result) {
  activation = {state: result.code === 'OK' ? 'done' : 'error', code: result.code,
    message: ACTIVATION_MESSAGES[result.code] || result.message || result.code, version: result.version ?? null};
}
async function runKeyActivation(key) {
  activation = {state: 'installing', message: 'Checking your license and downloading the course pack...'};
  try { finishActivation(await activateWithKey(key)); }
  catch (e) { activation = {state: 'error', code: 'INSTALL_FAILED', message: `The course pack did not install: ${e.message}`}; }
}
async function runWhopActivation(session) {
  const result = await whopWait(session);
  if (result.code !== 'OK') return finishActivation(result);
  await runKeyActivation(result.licenseKey);
}
async function readBody(req) {
  let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 20000) break; }
  try { return JSON.parse(body || '{}'); } catch { return {}; }
}

function state() {
  const manifest = readJson(p('pack', 'manifest.json'));
  const license = readJson(p('settings', 'license.json'));
  const features = readJson(p('config', 'features.json'))?.features ?? {};
  const installed = readJson(p('.state', 'features.json'), {});
  return {
    studioVersion: config().studioVersion,
    setup: readJson(p('.state', 'setup.json'), {steps: {}}),
    pack: manifest ? {version: manifest.version, updatesUntil: license?.updatesUntil ?? null, keyHint: license?.keyHint ?? null} : null,
    features: Object.fromEntries(Object.entries(features).map(([id, f]) => [id, {title: f.title, installed: Boolean(installed[id]?.installed)}])),
    user: readJson(p('settings', 'user.json'), null)?.name ?? null,
    segment: readJson(p('settings', 'user.json'), null)?.segment ?? 'general',
  };
}
function lessons() {
  const data = readJson(p('lessons', 'lessons.json'), {lessons: []});
  const done = readJson(p('.state', 'lessons.json'), {done: []}).done;
  return data.lessons.map(l => ({...l, done: done.includes(l.id), hasVideo: existsSync(p(l.video))}));
}
function projects() {
  const dir = p('projects');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, {withFileTypes: true}).filter(d => d.isDirectory()).map(d => {
    const exportsDir = ['06_Exports', 'exports'].map(x => join(dir, d.name, x)).find(existsSync);
    const exports = exportsDir ? readdirSync(exportsDir).filter(f => f.toLowerCase().endsWith('.mp4'))
      .map(f => ({file: f, url: `/media/project/${encodeURIComponent(d.name)}/${encodeURIComponent(f)}`, modified: statSync(join(exportsDir, f)).mtime})) : [];
    return {name: d.name, exports: exports.sort((a, b) => b.modified - a.modified)};
  }).sort((a, b) => b.name.localeCompare(a.name));
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const path = decodeURIComponent(url.pathname);
  if (req.method === 'POST') {
    if (foreignOrigin(req)) return json(res, 403, {error: 'forbidden'});
    if (path === '/api/notes') {
      let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 20000) break; }
      const note = JSON.parse(body || '{}');
      mkdirSync(p('.state'), {recursive: true});
      appendFileSync(p('.state', 'notes.jsonl'), JSON.stringify({at: new Date().toISOString(), kind: String(note.kind || 'note'),
        where: String(note.where || ''), text: String(note.text || '').slice(0, 4000)}) + '\n');
      return json(res, 200, {ok: true});
    }
    if (path === '/api/activate/whop') {
      if (['waiting', 'installing'].includes(activation.state)) return json(res, 409, {error: 'busy', activation});
      const session = await whopStart(req.socket.localPort);
      if (session.code !== 'OK') { finishActivation(session); return json(res, 200, {activation}); }
      activation = {state: 'waiting', message: 'Waiting for you to click Authorize on the Whop page...'};
      runWhopActivation(session).catch(e => { activation = {state: 'error', code: 'INSTALL_FAILED', message: e.message}; });
      return json(res, 200, {authorizeUrl: session.authorizeUrl, activation});
    }
    if (path === '/api/activate/key') {
      if (['waiting', 'installing'].includes(activation.state)) return json(res, 409, {error: 'busy', activation});
      const {key} = await readBody(req);
      if (!key || typeof key !== 'string') return json(res, 400, {error: 'missing key'});
      runKeyActivation(key);
      return json(res, 200, {activation});
    }
    return json(res, 404, {error: 'not found'});
  }
  if (path === '/api/activate/status') return json(res, 200, activation);
  if (path === '/api/whoami') return json(res, 200, {app: 'magik-studio', version: config().studioVersion, root: p()});
  if (path === '/api/state') return json(res, 200, state());
  if (path === '/api/lessons') return json(res, 200, lessons());
  if (path === '/api/projects') return json(res, 200, projects());
  if (path === '/api/presets') return json(res, 200, readJson(p('pack', 'presets', 'practices', 'presets.json'), null));
  if (path === '/api/playbook') {
    const file = p('pack', 'playbook', 'playbook-148-en.md');
    return existsSync(file) ? json(res, 200, {markdown: readFileSync(file, 'utf8')}) : json(res, 404, {error: 'locked'});
  }
  let m;
  if ((m = /^\/media\/lesson\/(\d{2})$/.exec(path))) return stream(req, res, (() => { const l = lessons().find(x => x.id === m[1]); return l ? p(l.video) : null; })());
  if (path === '/media/setup') return stream(req, res, p(readJson(p('lessons', 'lessons.json')).setupVideo));
  if ((m = /^\/media\/project\/([^/]+)\/([^/]+\.mp4)$/i.exec(path))) {
    const dir = inside(p('projects'), m[1]);
    const file = dir && (['06_Exports', 'exports'].map(x => inside(dir, join(x, m[2]))).find(f => f && existsSync(f)));
    return stream(req, res, file);
  }
  return stream(req, res, inside(PUBLIC, path === '/' ? 'index.html' : path.slice(1)));
}

function listen(port, host) {
  return new Promise((ok, fail) => {
    const server = createServer((req, res) => handle(req, res).catch(e => json(res, 500, {error: e.message})));
    server.once('error', fail);
    server.listen(port, host, () => ok(server));
  });
}

// 127.0.0.1 only would miss http://localhost on machines that resolve localhost to ::1 (common on Windows).
export async function start(port) {
  const v4 = await listen(port, '127.0.0.1');
  try { await listen(port, '::1'); } catch (e) {
    if (e.code !== 'EADDRINUSE' && e.code !== 'EAFNOSUPPORT' && e.code !== 'EADDRNOTAVAIL') { v4.close(); throw e; }
  }
  return v4;
}

const isMain = process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url));
if (isMain) {
  let port = Number(process.argv[2] || process.env.PORT || config().dashboardPort || 4700);
  for (let i = 0; i < 20; i++, port++) {
    try { await start(port); writeJson(p('.state', 'dashboard.json'), {port, pid: process.pid}); console.log(`Magik Studio: http://localhost:${port}/`); break; }
    catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
  }
}
