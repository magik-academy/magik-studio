#!/usr/bin/env node
// Update the public studio and, inside the 12-month update window, the paid course pack.
//   node scripts/update.mjs --check   STUDIO <local> -> <remote> | PACK <local> -> <latest> | UPDATES_EXPIRED <date>
//   node scripts/update.mjs           apply: git pull --ff-only, re-run setup if requirements changed, install the new pack
// Projects, settings, style and installed features are never touched.
import {existsSync} from 'node:fs';
import {config, p, readJson, run} from './lib/common.mjs';
import {callServer, installPack} from './activate.mjs';
import {machineId} from './lib/machine.mjs';

const check = process.argv.includes('--check');
const busy = () => existsSync(p('.state', 'render.lock'));

try {
  if (!check && busy()) throw Error('BUSY: a render is running. Try the update when it finishes.');
  // 1. Public studio (git)
  if (existsSync(p('.git'))) {
    run('git', ['-C', p(), 'fetch', '--quiet']);
    const behind = run('git', ['-C', p(), 'rev-list', '--count', 'HEAD..@{u}']).out;
    console.log(`STUDIO ${config().studioVersion} ${behind && behind !== '0' ? `(${behind} new changes)` : '(current)'}`);
    if (!check && behind && behind !== '0') {
      const before = run('git', ['-C', p(), 'rev-parse', 'HEAD']).out;
      const pull = run('git', ['-C', p(), 'pull', '--ff-only', '--quiet']);
      if (!pull.ok) throw Error(`GIT_PULL_FAILED: ${pull.out}`);
      const changed = run('git', ['-C', p(), 'diff', '--name-only', before, 'HEAD']).out;
      if (/^config\/|^scripts\/setup\.mjs/m.test(changed)) {
        const setup = run(process.execPath, [p('scripts', 'setup.mjs')], {stdio: 'inherit'});
        if (!setup.ok) throw Error('SETUP_AFTER_UPDATE_FAILED');
      }
    }
  }
  // 2. Paid pack
  const lic = readJson(p('settings', 'license.json'));
  const local = readJson(p('pack', 'manifest.json'))?.version ?? null;
  if (!lic) { console.log('PACK NOT_ACTIVE'); process.exit(0); }
  const answer = await callServer('/pack/latest', {licenseKey: lic.licenseKey, machineId: machineId(), have: local, token: lic.token});
  if (answer.code === 'UPDATES_EXPIRED') { console.log(`UPDATES_EXPIRED ${answer.updatesUntil}`); process.exit(0); }
  if (answer.code !== 'OK') { console.log(answer.code); process.exit(1); }
  console.log(`PACK ${local} -> ${answer.pack.version}`);
  if (!check && answer.pack.version !== local) { await installPack(answer.pack); console.log(`PACK_UPDATED ${answer.pack.version}`); }
} catch (error) { console.error(error.message); process.exitCode = 1; }
