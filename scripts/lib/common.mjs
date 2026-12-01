// Shared helpers for the Magik Studio scripts. Node 22+, no npm dependencies.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const WIN = process.platform === 'win32';
export const MAC = process.platform === 'darwin';
export const p = (...parts) => join(root, ...parts);

export const readJson = (file, fallback = null) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
/** Replace dest with tmp. On Windows, rename cannot overwrite an existing file. */
export function replaceFile(tmp, dest) {
  try { renameSync(tmp, dest); }
  catch (error) {
    if (!WIN || (error.code !== 'EPERM' && error.code !== 'EEXIST' && error.code !== 'EACCES')) throw error;
    unlinkSync(dest);
    renameSync(tmp, dest);
  }
}

export function writeJson(file, value) {
  mkdirSync(dirname(file), {recursive: true});
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  replaceFile(tmp, file);
}

export const config = () => readJson(p('config', 'studio.json'), {});

/** Keep caches inside the studio (ported from kit v1.1 Studio checks/studio-env.sh|ps1). */
export const studioEnv = () => ({...process.env,
  HF_HOME: join(root, '.tools', 'hf'), HF_HUB_DISABLE_TELEMETRY: '1', TORCH_HOME: join(root, '.tools', 'torch'),
  UV_CACHE_DIR: join(root, '.tools', 'uv-cache'), PIP_DISABLE_PIP_VERSION_CHECK: '1',
  npm_config_cache: join(root, '.tools', 'npm-cache'), PUPPETEER_CACHE_DIR: join(root, '.tools', 'browsers'),
  HYPERFRAMES_NO_TELEMETRY: '1', DS_BUILD_OPS: '0'});

/** Run a command; returns {ok, code, out}. Never uses a shell, so paths with spaces are safe. */
export function run(cmd, args = [], opts = {}) {
  const r = spawnSync(cmd, args, {encoding: 'utf8', shell: false, windowsHide: true, env: studioEnv(), ...opts});
  return {ok: r.status === 0, code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), error: r.error};
}
export function which(cmd) {
  const r = WIN ? run('where', [cmd]) : run('/bin/sh', ['-c', `command -v ${cmd}`]);
  return r.ok ? r.out.split(/\r?\n/)[0] : null;
}

/** Progress shown in chat (stdout) and on the dashboard (.state/setup.json). */
export function progress(step, status, detail = '') {
  const file = p('.state', 'setup.json');
  const state = readJson(file, {steps: {}});
  state.steps[step] = {status, detail, at: new Date().toISOString()};
  state.updatedAt = new Date().toISOString();
  writeJson(file, state);
  console.log(`[${status}] ${step}${detail ? ': ' + detail : ''}`);
}

export async function gitBlobSha(file) {
  const h = createHash('sha1');
  h.update(`blob ${statSync(file).size}\0`);
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
}
const verified = async (file, {sha, gitBlob}) => sha ? await sha256(file) === sha : gitBlob ? await gitBlobSha(file) === gitBlob : true;

export async function sha256(file) {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
}

/** Concatenate files in order into dest (used to reassemble a split pack archive). */
export async function concatFiles(sources, dest) {
  mkdirSync(dirname(dest), {recursive: true});
  const tmp = `${dest}.tmp`;
  await new Promise((resolve, reject) => {
    const out = createWriteStream(tmp);
    const fail = (error) => { out.destroy(); reject(error); };
    out.on('error', fail);
    const writeNext = (i) => {
      if (i >= sources.length) { out.end(); return; }
      const inp = createReadStream(sources[i]);
      inp.on('error', fail);
      inp.on('end', () => writeNext(i + 1));
      inp.pipe(out, {end: false});
    };
    out.on('finish', resolve);
    writeNext(0);
  });
  replaceFile(tmp, dest);
}


/** Download with resume (HTTP Range) and up to 5 retries; verifies sha256 when given. */
export async function download(url, dest, {sha, gitBlob, onProgress} = {}) {
  if (existsSync(dest) && await verified(dest, {sha, gitBlob})) return 'cached';
  mkdirSync(dirname(dest), {recursive: true});
  const part = `${dest}.part`;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const have = existsSync(part) ? statSync(part).size : 0;
      const res = await fetch(url, {headers: have ? {Range: `bytes=${have}-`} : {}});
      if (!res.ok && res.status !== 206) throw Error(`HTTP ${res.status}`);
      const append = res.status === 206 && have > 0;
      const total = Number(res.headers.get('content-length') || 0) + (append ? have : 0);
      let done = append ? have : 0;
      const body = Readable.fromWeb(res.body);
      body.on('data', chunk => { done += chunk.length; onProgress?.(done, total); });
      await pipeline(body, createWriteStream(part, {flags: append ? 'a' : 'w'}));
      if (!await verified(part, {sha, gitBlob})) { writeFileSync(part, ''); throw Error('checksum mismatch'); }
      replaceFile(part, dest);
      return 'downloaded';
    } catch (error) {
      if (attempt === 5) throw Error(`Download failed after 5 tries (${url}): ${error.message}`);
      await new Promise(r => setTimeout(r, 2000 * attempt));
    }
  }
}

/** Python interpreter inside a uv virtual environment in .tools/venv-<name>. */
export const venvPython = name => WIN ? p('.tools', `venv-${name}`, 'Scripts', 'python.exe') : p('.tools', `venv-${name}`, 'bin', 'python');

export function ensureVenv({name, requirements, check}, pythonVersion = '3.12') {
  const py = venvPython(name);
  if (!existsSync(py)) {
    const r = run('uv', ['venv', '--python', pythonVersion, p('.tools', `venv-${name}`)]);
    if (!r.ok) throw Error(`Could not create the ${name} Python environment: ${r.out}`);
  }
  const reqFile = p(requirements);
  const stamp = p('.tools', `venv-${name}`, '.requirements.sha');
  const want = createHash('sha256').update(readFileSync(reqFile)).digest('hex');
  if (readJson(stamp)?.sha !== want) {
    const r = run('uv', ['pip', 'install', '--quiet', '--python', py, '-r', reqFile]);
    if (!r.ok) throw Error(`Could not install the ${name} packages: ${r.out}`);
    writeJson(stamp, {sha: want});
  }
  const test = run(py, ['-c', check]);
  if (!test.ok) {
    if (WIN && /blocked|Application Control|0x800711c7/i.test(test.out)) throw Error(`WINDOWS_APP_CONTROL ${name}: ${test.out}`);
    throw Error(`The ${name} environment failed its check (${check}): ${test.out}`);
  }
  return py;
}

export const gb = bytes => `${(bytes / 1e9).toFixed(1)} GB`;
