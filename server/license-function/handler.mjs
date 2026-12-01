// Deployed implementation is index.ts (Supabase Edge Function `license`). This file is the platform-neutral sketch.
// Reference implementation of the license function (NOT deployed). Platform-neutral: export default (Request) => Response.
// Wire `storage` to Supabase Storage or R2 when the hosting choice is made. Secrets: WHOP_API_KEY, TOKEN_SECRET.
const WHOP = 'https://api.whop.com/api/v1';
const VALID = new Set(['active', 'completed', 'trialing']);
const env = name => (globalThis.Deno?.env.get(name) ?? globalThis.process?.env[name]);

const ok = body => new Response(JSON.stringify({code: 'OK', ...body}), {headers: {'content-type': 'application/json'}});
const fail = (code, extra = {}) => new Response(JSON.stringify({code, ...extra}), {headers: {'content-type': 'application/json'}});

async function whop(path, init = {}) {
  const res = await fetch(`${WHOP}${path}`, {...init, headers: {authorization: `Bearer ${env('WHOP_API_KEY')}`, 'content-type': 'application/json', ...init.headers}});
  if (res.status === 404) return null;
  if (!res.ok) throw Error(`whop ${res.status}`);
  return res.json();
}
const addMonths = (iso, n) => { const d = new Date(iso); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString(); };

async function sign(payload) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env('TOKEN_SECRET')), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const body = btoa(JSON.stringify(payload));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  return `${body}.${btoa(String.fromCharCode(...mac))}`;
}

/** Storage adapter: replace with Supabase Storage (createSignedUrl) or R2 presigned URLs. */
export const storage = {
  async releases() { throw Error('storage.releases not configured'); },          // -> [{version, file, sha256, bytes, releasedAt}]
  async signedUrl(file, seconds) { throw Error('storage.signedUrl not configured'); },
};

async function check({licenseKey, machineId, machineLabel}, {bind}) {
  if (!licenseKey || !/^[a-f0-9]{64}$/.test(machineId || '')) return {error: 'INVALID_KEY'};
  const m = await whop(`/memberships/${encodeURIComponent(licenseKey)}`);
  if (!m) return {error: 'INVALID_KEY'};
  if (!VALID.has(m.status)) return {error: 'INACTIVE'};
  const meta = m.metadata || {};
  if (meta.hwid && meta.hwid !== machineId) return {error: 'BOUND_TO_OTHER_MACHINE'};
  const updatesUntil = meta.updatesUntil || addMonths(m.created_at, 12);
  if (!meta.hwid || !meta.updatesUntil) {
    if (!meta.hwid && !bind) return {error: 'NOT_ACTIVATED'};
    await whop(`/memberships/${m.id}`, {method: 'PATCH', body: JSON.stringify({metadata: {hwid: machineId, machineLabel, activatedAt: meta.activatedAt || new Date().toISOString(), updatesUntil}})});
  }
  return {membership: m, updatesUntil};
}

async function pickRelease(updatesUntil) {
  const all = (await storage.releases()).sort((a, b) => a.releasedAt.localeCompare(b.releasedAt));
  const inWindow = all.filter(r => r.releasedAt <= updatesUntil);
  return {release: inWindow.at(-1) || all[0], newestOverall: all.at(-1)};
}

export default async function handler(req) {
  if (req.method !== 'POST') return new Response('Not found', {status: 404});
  const path = new URL(req.url).pathname;
  const body = await req.json().catch(() => ({}));
  // TODO: rate limit by licenseKey and IP before calling Whop.
  try {
    if (path.endsWith('/activate') || path.endsWith('/pack/latest')) {
      const activate = path.endsWith('/activate');
      const r = await check(body, {bind: activate});
      if (r.error) return fail(r.error);
      const {release, newestOverall} = await pickRelease(r.updatesUntil);
      if (!activate && body.have === release.version && newestOverall.version !== release.version) return fail('UPDATES_EXPIRED', {updatesUntil: r.updatesUntil});
      const url = await storage.signedUrl(release.file, 900);
      const token = await sign({mid: r.membership.id, hw: body.machineId, until: r.updatesUntil});
      return ok({updatesUntil: r.updatesUntil, token, pack: {version: release.version, url, sha256: release.sha256, bytes: release.bytes}});
    }
    return new Response('Not found', {status: 404});
  } catch (error) {
    console.error(error);
    return fail('SERVER_ERROR');
  }
}
