#!/usr/bin/env node
// Unlock the paid course pack.
//   node scripts/activate.mjs --key <LICENSE_KEY>   check the key with the Magik license server, download and install pack/
//   node scripts/activate.mjs --status              ACTIVE <pack version> <updates until> | NOT_ACTIVE
// Output codes for the activate skill: ACTIVATED, BOUND_TO_OTHER_MACHINE, INACTIVE, INVALID_KEY, NETWORK_ERROR.
import {cpSync, existsSync, mkdirSync, renameSync, rmSync} from 'node:fs';
import {concatFiles, config, download, p, readJson, run, sha256, writeJson, WIN} from './lib/common.mjs';
import {machineId, machineLabel} from './lib/machine.mjs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const samePath = (a, b) => WIN ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b);
const isMain = process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const cfg = config();
const licenseFile = p('settings', 'license.json');

export async function callServer(path, body) {
  let res;
  try {
    res = await fetch(`${cfg.licenseServer}${path}`, {method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000)});
  } catch { return {code: 'NETWORK_ERROR'}; }
  const data = await res.json().catch(() => ({}));
  return {code: data.code || (res.ok ? 'OK' : 'NETWORK_ERROR'), ...data};
}

/** Download the pack (one file or several parts), verify the reassembled archive, and swap it into pack/ atomically. */
export async function installPack(pack) {
  if (!pack?.version) throw Error('PACK_UNAVAILABLE');
  const {version, sha256: want, parts, url} = pack;
  const archive = p('.cache', `pack-${version}.tar.gz`);
  mkdirSync(p('.cache'), {recursive: true});
  if (Array.isArray(parts) && parts.length) {
    const partFiles = [];
    for (const [i, part] of parts.entries()) {
      if (!part?.url) throw Error('PACK_UNAVAILABLE');
      const dest = p('.cache', part.file || `pack-${version}.part${i + 1}`);
      await download(part.url, dest, {sha: part.sha256});
      partFiles.push(dest);
    }
    await concatFiles(partFiles, archive);
    for (const file of partFiles) rmSync(file, {force: true});
  } else if (url) {
    await download(url, archive, {sha: want});
  } else {
    throw Error('PACK_UNAVAILABLE');
  }
  if (want && await sha256(archive) !== want) throw Error('PACK_CHECKSUM_MISMATCH');
  const staging = p('.cache', `pack-${version}`);
  rmSync(staging, {recursive: true, force: true}); mkdirSync(staging, {recursive: true});
  const r = run('tar', ['-xzf', archive, '-C', staging]); // bsdtar ships with macOS and Windows 10+
  if (!r.ok) throw Error(`Could not unpack the course pack: ${r.out}`);
  if (!existsSync(join(staging, 'manifest.json'))) throw Error('The course pack is incomplete (no manifest.json).');
  const old = p('.cache', 'pack-previous');
  rmSync(old, {recursive: true, force: true});
  if (existsSync(p('pack'))) renameSync(p('pack'), old);
  renameSync(staging, p('pack'));
  for (const target of ['.claude/skills', '.agents/skills']) if (existsSync(p('pack', 'skills'))) cpSync(p('pack', 'skills'), p(target), {recursive: true, force: true});
  // House rules and templates: create if missing, never overwrite the buyer's edits.
  for (const item of ['SOUL.md', 'ARCHITECT.md', 'MEMORY.md', 'brand', 'templates']) {
    const from = p('pack', 'studio', item);
    if (existsSync(from) && !existsSync(p(item))) cpSync(from, p(item), {recursive: true});
  }
  rmSync(archive, {force: true});
}

if (isMain) try {
  if (args.includes('--status')) {
    const lic = readJson(licenseFile), manifest = readJson(p('pack', 'manifest.json'));
    console.log(lic && manifest ? `ACTIVE ${manifest.version} ${lic.updatesUntil}` : 'NOT_ACTIVE');
  } else {
    const key = args[args.indexOf('--key') + 1];
    if (!args.includes('--key') || !key) throw Error('Usage: node scripts/activate.mjs --key <LICENSE_KEY>');
    const answer = await callServer('/activate', {licenseKey: key.trim(), machineId: machineId(), machineLabel: machineLabel(),
      studioVersion: cfg.studioVersion, os: process.platform});
    if (answer.code !== 'OK') { console.log(answer.code + (answer.message ? `: ${answer.message}` : '')); process.exit(1); }
    writeJson(licenseFile, {licenseKey: key.trim(), keyHint: key.trim().slice(-4), activatedAt: new Date().toISOString(),
      updatesUntil: answer.updatesUntil, token: answer.token});
    await installPack(answer.pack);
    console.log(`ACTIVATED ${answer.pack.version} (updates until ${answer.updatesUntil})`);
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
