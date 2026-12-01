import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

// Magik Studio license function.
// The only required secret is WHOP_API_KEY. TOKEN_SECRET is optional; when unset the pack token is omitted
// and /pack/latest still re-checks Whop (allowed by the spec).
// Injected by Supabase: SUPABASE_URL, SUPABASE_SECRET_KEYS / SUPABASE_SERVICE_ROLE_KEY.

const WHOP = "https://api.whop.com/api/v1";
const WHOP_API_VERSION = "2026-08-21-1";
const VALID_STATUSES = new Set(["active", "completed", "trialing"]);
const ALLOWED_PRODUCTS = (Deno.env.get("WHOP_PRODUCT_IDS") ?? "prod_4rliW1JVPRh1d")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const ALLOWED_ACCOUNT = Deno.env.get("WHOP_ACCOUNT_ID") ?? "biz_qxG0mkUx2zpmxS";
const PACK_BUCKET = "magik-packs";
const SIGNED_URL_SECONDS = 900;
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MACHINE_ID_RE = /^[a-f0-9]{64}$/;

// Sign in with Whop (OAuth 2.1 + PKCE, public client). The PKCE verifier stays on this server; the buyer's computer only
// gets a session id + poll secret, and receives its own license key once Whop confirms the purchase.
const WHOP_OAUTH = "https://api.whop.com/oauth";
const OAUTH_CLIENT_ID = Deno.env.get("WHOP_OAUTH_CLIENT_ID") ?? "app_OxnelZXU5n7RNK";
const OAUTH_REDIRECT_URI = Deno.env.get("WHOP_OAUTH_REDIRECT_URI") ??
  "https://wmpcuqnoghjrxcdhvosi.functions.supabase.co/license/api/v1/oauth/callback";
const OAUTH_SESSION_MS = 15 * 60 * 1000;
const OAUTH_START_LIMIT = 20;

const cors: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type, authorization, apikey",
  "access-control-allow-methods": "POST, OPTIONS",
  "content-type": "application/json",
};

const env = (name: string) => Deno.env.get(name) ?? "";

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}
const ok = (body: Record<string, unknown>) => json({ code: "OK", ...body });
const fail = (code: string, extra: Record<string, unknown> = {}) => json({ code, ...extra });

function serviceKey(): string {
  const legacy = env("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const raw = env("SUPABASE_SECRET_KEYS");
  if (raw) {
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed.default ?? parsed.service_role ?? Object.values(parsed)[0];
  }
  throw new Error("missing supabase secret key");
}

function admin(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), serviceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomToken(bytes = 32): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function pkceChallenge(verifier: string): Promise<string> {
  const buf = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return btoa(String.fromCharCode(...buf)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function addMonths(iso: string, n: number): string {
  const d = new Date(iso);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString();
}

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for") ?? "";
  const first = forwarded.split(",")[0]?.trim();
  return first || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "unknown";
}

async function signToken(payload: Record<string, string>): Promise<string | undefined> {
  const secret = env("TOKEN_SECRET");
  if (!secret) return undefined;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const body = btoa(JSON.stringify(payload));
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return `${body}.${btoa(String.fromCharCode(...mac))}`;
}

type Membership = {
  id: string;
  status: string;
  created_at: string;
  metadata?: Record<string, unknown> | null;
  product_id?: string;
  account?: { id?: string } | null;
};

async function whop(path: string, init: RequestInit = {}): Promise<{ status: number; body: unknown }> {
  const key = env("WHOP_API_KEY");
  if (!key) return { status: 0, body: { error: "WHOP_API_KEY unset" } };
  const res = await fetch(`${WHOP}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      "api-version-date": WHOP_API_VERSION,
      ...init.headers,
    },
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  // Status only — never log the path (it may contain a license key) or the body.
  if (res.status !== 200) console.log(`whop ${init.method ?? 'GET'} status=${res.status}`);
  return { status: res.status, body };
}

type Binding = {
  membership_id: string;
  machine_id: string | null;
  updates_until: string;
  whop_hwid_synced: boolean;
};

async function rateLimited(db: SupabaseClient, licenseKey: string, ip: string): Promise<boolean> {
  const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
  await db.from("license_rate_limits").delete().lt("created_at", since);
  const keyHash = await sha256Hex(`key:${licenseKey}`);
  const ipHash = await sha256Hex(`ip:${ip}`);
  for (const limitKey of [keyHash, ipHash]) {
    const { count, error } = await db
      .from("license_rate_limits")
      .select("*", { count: "exact", head: true })
      .eq("limit_key", limitKey)
      .gte("created_at", since);
    if (error) throw error;
    if ((count ?? 0) >= RATE_LIMIT) return true;
  }
  const { error } = await db.from("license_rate_limits").insert([{ limit_key: keyHash }, { limit_key: ipHash }]);
  if (error) throw error;
  return false;
}

async function check(
  db: SupabaseClient,
  body: Record<string, unknown>,
  bind: boolean,
): Promise<{ error: string } | { membership: Membership; updatesUntil: string; machineId: string }> {
  const licenseKey = typeof body.licenseKey === "string" ? body.licenseKey.trim() : "";
  const machineId = typeof body.machineId === "string" ? body.machineId.trim() : "";
  const machineLabel = typeof body.machineLabel === "string" ? body.machineLabel.slice(0, 200) : null;
  const studioVersion = typeof body.studioVersion === "string" ? body.studioVersion.slice(0, 64) : null;
  const os = typeof body.os === "string" ? body.os.slice(0, 64) : null;

  if (!licenseKey || !MACHINE_ID_RE.test(machineId)) return { error: "INVALID_KEY" };
  if (!env("WHOP_API_KEY")) {
    console.error("WHOP_API_KEY is not set");
    return { error: "SERVER_ERROR" };
  }

  const got = await whop(`/memberships/${encodeURIComponent(licenseKey)}`);
  if (got.status === 404) return { error: "INVALID_KEY" };
  if (got.status === 0 || got.status >= 500) {
    console.error("whop retrieve failed", got.status);
    return { error: "SERVER_ERROR" };
  }
  if (got.status !== 200 || !got.body || typeof got.body !== "object") return { error: "INVALID_KEY" };

  const membership = got.body as Membership;
  const accountId = membership.account?.id;
  if (!membership.id || (accountId && accountId !== ALLOWED_ACCOUNT)) return { error: "INVALID_KEY" };
  if (membership.product_id && !ALLOWED_PRODUCTS.includes(membership.product_id)) return { error: "INVALID_KEY" };
  if (!VALID_STATUSES.has(membership.status)) return { error: "INACTIVE" };

  const meta = (membership.metadata ?? {}) as Record<string, unknown>;
  const whopHwid = typeof meta.hwid === "string" && meta.hwid ? meta.hwid : "";

  const { data: existing, error: selectError } = await db
    .from("license_bindings")
    .select("membership_id, machine_id, updates_until, whop_hwid_synced")
    .eq("membership_id", membership.id)
    .maybeSingle();
  if (selectError) throw selectError;
  const row = (existing ?? null) as Binding | null;

  // If we previously wrote hwid to Whop and it is now empty, the buyer reset the key in Whop Orders.
  const resetInWhop = Boolean(row?.whop_hwid_synced && !whopHwid);
  const bound = resetInWhop ? "" : (whopHwid || row?.machine_id || "");

  if (bound && bound !== machineId) return { error: "BOUND_TO_OTHER_MACHINE" };
  if (!bound && !bind) return { error: "NOT_ACTIVATED" };

  const updatesUntil = row?.updates_until ||
    (typeof meta.updatesUntil === "string" && meta.updatesUntil) ||
    addMonths(membership.created_at, 12);
  const purchasedAt = membership.created_at;
  const keyHash = await sha256Hex(licenseKey);

  let synced = Boolean(row?.whop_hwid_synced) && !resetInWhop;

  if (bind && (!bound || resetInWhop || !row)) {
    const patch = await whop(`/memberships/${encodeURIComponent(membership.id)}`, {
      method: "PATCH",
      body: JSON.stringify({
        metadata: {
          hwid: machineId,
          machineLabel,
          activatedAt: new Date().toISOString(),
          updatesUntil,
        },
      }),
    });
    synced = patch.status === 200;
    if (!synced) console.error("whop metadata patch failed", patch.status);
  } else if (row && !row.whop_hwid_synced && bound === machineId) {
    const patch = await whop(`/memberships/${encodeURIComponent(membership.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ metadata: { hwid: machineId, machineLabel, updatesUntil } }),
    });
    synced = patch.status === 200;
  }

  const record = {
    membership_id: membership.id,
    license_key_hash: keyHash,
    machine_id: machineId,
    machine_label: machineLabel,
    activated_at: new Date().toISOString(),
    updates_until: updatesUntil,
    purchased_at: purchasedAt,
    last_seen_at: new Date().toISOString(),
    studio_version: studioVersion,
    os,
    whop_hwid_synced: synced,
    updated_at: new Date().toISOString(),
  };

  if (!row) {
    const { error } = await db.from("license_bindings").insert(record);
    if (error) {
      // Race: another activate landed first.
      const { data: again, error: againError } = await db
        .from("license_bindings")
        .select("machine_id, updates_until")
        .eq("membership_id", membership.id)
        .maybeSingle();
      if (againError) throw againError;
      if (again?.machine_id && again.machine_id !== machineId) return { error: "BOUND_TO_OTHER_MACHINE" };
      if (error.code !== "23505") throw error;
    }
  } else if (resetInWhop || !row.machine_id || row.machine_id === machineId) {
    const { data: updated, error } = await db
      .from("license_bindings")
      .update({
        machine_id: machineId,
        machine_label: machineLabel,
        last_seen_at: record.last_seen_at,
        studio_version: studioVersion,
        os,
        whop_hwid_synced: synced,
        updated_at: record.updated_at,
        activated_at: row.machine_id ? undefined : record.activated_at,
      })
      .eq("membership_id", membership.id)
      .or(`machine_id.is.null,machine_id.eq.${machineId}${resetInWhop ? `,machine_id.neq.${machineId}` : ""}`)
      .select("machine_id, updates_until")
      .maybeSingle();
    if (error) throw error;
    // If the filter matched nothing, re-read.
    if (!updated && !resetInWhop) {
      const { data: again } = await db
        .from("license_bindings")
        .select("machine_id")
        .eq("membership_id", membership.id)
        .maybeSingle();
      if (again?.machine_id && again.machine_id !== machineId) return { error: "BOUND_TO_OTHER_MACHINE" };
    }
  }

  const { error: logError } = await db.from("license_activation_logs").insert({
    membership_id: membership.id,
    machine_id: machineId,
    studio_version: studioVersion,
    os,
    action: bind ? "activate" : "pack",
  });
  if (logError) console.error("activation log failed", logError);

  return { membership, updatesUntil: row?.updates_until || updatesUntil, machineId };
}

type PackPart = { file: string; sha256: string; bytes: number };
type Release = {
  version: string;
  file: string;
  sha256: string;
  bytes: number;
  releasedAt: string;
  minStudio?: string;
  parts?: PackPart[];
};

async function pickRelease(db: SupabaseClient, updatesUntil: string): Promise<{
  release: Release | null;
  newestOverall: Release | null;
}> {
  const { data, error } = await db.storage.from(PACK_BUCKET).download("releases.json");
  if (error || !data) throw new Error(`releases.json: ${error?.message ?? "missing"}`);
  const all = (JSON.parse(await data.text()) as Release[]).sort((a, b) => a.releasedAt.localeCompare(b.releasedAt));
  const inWindow = all.filter((r) => r.releasedAt <= updatesUntil);
  return { release: inWindow.at(-1) ?? all[0] ?? null, newestOverall: all.at(-1) ?? null };
}

async function signedUrl(db: SupabaseClient, file: string): Promise<string> {
  const { data, error } = await db.storage.from(PACK_BUCKET).createSignedUrl(file, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) throw new Error(`signed url: ${error?.message ?? "empty"}`);
  return data.signedUrl;
}


// ---------- Sign in with Whop ----------

type OAuthSession = {
  id: string;
  poll_secret_hash: string;
  state: string;
  code_verifier: string;
  return_port: number | null;
  status: string;
  license_key: string | null;
  expires_at: string;
};

const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

async function ipLimited(db: SupabaseClient, ip: string): Promise<boolean> {
  const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
  const limitKey = await sha256Hex(`oauth-ip:${ip}`);
  const { count, error } = await db
    .from("license_rate_limits")
    .select("*", { count: "exact", head: true })
    .eq("limit_key", limitKey)
    .gte("created_at", since);
  if (error) throw error;
  if ((count ?? 0) >= OAUTH_START_LIMIT) return true;
  const { error: insertError } = await db.from("license_rate_limits").insert({ limit_key: limitKey });
  if (insertError) throw insertError;
  return false;
}

async function oauthStart(db: SupabaseClient, body: Record<string, unknown>, ip: string): Promise<Response> {
  const machineId = typeof body.machineId === "string" ? body.machineId.trim() : "";
  if (!MACHINE_ID_RE.test(machineId)) return fail("INVALID_REQUEST");
  const port = Number(body.returnPort);
  const returnPort = Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : null;
  if (await ipLimited(db, ip)) return fail("RATE_LIMITED");
  await db.from("license_oauth_sessions").delete().lt("expires_at", new Date().toISOString());

  const id = randomToken(24);
  const pollSecret = randomToken(32);
  const state = randomToken(24);
  const nonce = randomToken(16);
  const codeVerifier = randomToken(48);
  const { error } = await db.from("license_oauth_sessions").insert({
    id,
    poll_secret_hash: await sha256Hex(pollSecret),
    state,
    code_verifier: codeVerifier,
    machine_id: machineId,
    return_port: returnPort,
    status: "pending",
    expires_at: new Date(Date.now() + OAUTH_SESSION_MS).toISOString(),
  });
  if (error) throw error;

  const params = new URLSearchParams({
    response_type: "code",
    client_id: OAUTH_CLIENT_ID,
    redirect_uri: OAUTH_REDIRECT_URI,
    scope: "openid",
    state,
    nonce,
    code_challenge: await pkceChallenge(codeVerifier),
    code_challenge_method: "S256",
  });
  return ok({ sessionId: id, pollSecret, authorizeUrl: `${WHOP_OAUTH}/authorize?${params}`, expiresInSeconds: OAUTH_SESSION_MS / 1000 });
}

// Finds the buyer's valid Magik Studio membership with our account key.
async function findMembership(userId: string): Promise<{ id: string; license_key?: string | null } | null> {
  for (const product of ALLOWED_PRODUCTS) {
    const q = new URLSearchParams({ account_id: ALLOWED_ACCOUNT, user_id: userId, product_id: product, first: "50" });
    const got = await whop(`/memberships?${q}`);
    if (got.status !== 200) throw new Error(`whop list memberships status ${got.status}`);
    const data = ((got.body as { data?: unknown[] })?.data ?? []) as Array<Record<string, unknown>>;
    const hit = data.find((m) =>
      VALID_STATUSES.has(String(m.status)) &&
      (!m.product_id || ALLOWED_PRODUCTS.includes(String(m.product_id))) &&
      typeof m.license_key === "string" && m.license_key
    );
    if (hit) return { id: String(hit.id), license_key: String(hit.license_key) };
  }
  return null;
}

function finish(session: OAuthSession | null, result: string, message: string): Response {
  if (session?.return_port) {
    return new Response(null, {
      status: 302,
      headers: { location: `http://localhost:${session.return_port}/?whop=${encodeURIComponent(result)}`, "cache-control": "no-store" },
    });
  }
  return text(message);
}

async function oauthCallback(db: SupabaseClient, url: URL): Promise<Response> {
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const oauthError = url.searchParams.get("error");
  if (!state) return text("Magik Studio: this sign-in link is incomplete. Go back to Magik Studio and click Sign in with Whop again.", 400);

  const { data, error } = await db.from("license_oauth_sessions").select("*").eq("state", state).maybeSingle();
  if (error) throw error;
  const session = (data ?? null) as OAuthSession | null;
  if (!session || session.status !== "pending" || session.expires_at < new Date().toISOString()) {
    return text("Magik Studio: this sign-in link expired. Go back to Magik Studio and click Sign in with Whop again.", 400);
  }
  const setStatus = async (status: string, extra: Record<string, unknown> = {}) => {
    const { error: e } = await db.from("license_oauth_sessions").update({ status, ...extra }).eq("id", session.id);
    if (e) throw e;
  };

  if (oauthError || !code) {
    await setStatus("denied");
    return finish(session, "denied", "Magik Studio: sign-in was canceled. You can close this tab and try again in Magik Studio.");
  }

  const tokenRes = await fetch(`${WHOP_OAUTH}/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      code,
      redirect_uri: OAUTH_REDIRECT_URI,
      client_id: OAUTH_CLIENT_ID,
      code_verifier: session.code_verifier,
    }),
  });
  const tokens = await tokenRes.json().catch(() => ({})) as Record<string, string>;
  if (!tokenRes.ok || !tokens.access_token) {
    console.error("oauth token exchange failed", tokenRes.status, tokens.error ?? "");
    await setStatus("error", { error: `token ${tokenRes.status} ${tokens.error ?? ""}`.slice(0, 200) });
    return finish(session, "error", "Magik Studio: Whop sign-in failed. Close this tab and try again, or use your license key.");
  }

  try {
    const infoRes = await fetch(`${WHOP_OAUTH}/userinfo`, { headers: { authorization: `Bearer ${tokens.access_token}` } });
    const info = await infoRes.json().catch(() => ({})) as Record<string, string>;
    const userId = typeof info.sub === "string" ? info.sub : "";
    if (!infoRes.ok || !userId) throw new Error(`userinfo ${infoRes.status}`);
    const membership = await findMembership(userId);
    if (!membership) {
      await setStatus("no_purchase", { whop_user_id: userId });
      return finish(session, "no_purchase",
        "Magik Studio: we could not find a Magik Studio purchase on this Whop account. Sign in with the account you bought with, or use your license key from Whop > Orders.");
    }
    await setStatus("ready", { whop_user_id: userId, membership_id: membership.id, license_key: membership.license_key });
    return finish(session, "ok", "Magik Studio is unlocked. You can close this tab and go back to Magik Studio.");
  } catch (e) {
    console.error("oauth callback failed", e instanceof Error ? e.message : e);
    await setStatus("error", { error: String(e instanceof Error ? e.message : e).slice(0, 200) });
    return finish(session, "error", "Magik Studio: something went wrong. Close this tab and try again, or use your license key.");
  } finally {
    if (tokens.refresh_token) {
      fetch(`${WHOP_OAUTH}/revoke`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: tokens.refresh_token, client_id: OAUTH_CLIENT_ID }),
      }).catch(() => {});
    }
  }
}

async function oauthPoll(db: SupabaseClient, body: Record<string, unknown>): Promise<Response> {
  const id = typeof body.sessionId === "string" ? body.sessionId : "";
  const pollSecret = typeof body.pollSecret === "string" ? body.pollSecret : "";
  if (!id || !pollSecret) return fail("INVALID_REQUEST");
  const { data, error } = await db.from("license_oauth_sessions").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  const session = (data ?? null) as OAuthSession | null;
  if (!session || session.poll_secret_hash !== await sha256Hex(pollSecret)) return fail("EXPIRED");
  if (session.status === "pending") {
    return session.expires_at < new Date().toISOString() ? fail("EXPIRED") : fail("PENDING");
  }
  if (session.status === "ready" && session.license_key) {
    // Hand the key over exactly once, then forget it.
    const { data: claimed, error: claimError } = await db
      .from("license_oauth_sessions")
      .update({ status: "delivered", license_key: null })
      .eq("id", id)
      .eq("status", "ready")
      .select("id")
      .maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) return fail("EXPIRED");
    return ok({ licenseKey: session.license_key });
  }
  const map: Record<string, string> = { no_purchase: "NO_PURCHASE", denied: "DENIED", error: "SIGN_IN_FAILED" };
  return fail(map[session.status] ?? "EXPIRED");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");

  if (req.method === "GET" && path.endsWith("/oauth/callback")) {
    try {
      return await oauthCallback(admin(), url);
    } catch (error) {
      console.error(error);
      return text("Magik Studio: something went wrong. Close this tab and try again, or use your license key.", 500);
    }
  }
  if (req.method !== "POST") return new Response("Not found", { status: 404, headers: cors });
  if (path.endsWith("/oauth/start") || path.endsWith("/oauth/poll")) {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    try {
      const db = admin();
      return path.endsWith("/oauth/start") ? await oauthStart(db, body, clientIp(req)) : await oauthPoll(db, body);
    } catch (error) {
      console.error(error);
      return fail("SERVER_ERROR");
    }
  }

  const activate = path.endsWith("/activate");
  const packLatest = path.endsWith("/pack/latest");
  if (!activate && !packLatest) return new Response("Not found", { status: 404, headers: cors });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const db = admin();
    const licenseKey = typeof body.licenseKey === "string" ? body.licenseKey.trim() : "";
    const machineId = typeof body.machineId === "string" ? body.machineId.trim() : "";
    if (!licenseKey || !MACHINE_ID_RE.test(machineId)) return fail("INVALID_KEY");
    if (await rateLimited(db, licenseKey, clientIp(req))) return fail("RATE_LIMITED");

    const result = await check(db, body, activate);
    if ("error" in result) return fail(result.error);

    let release: Release | null = null;
    let newestOverall: Release | null = null;
    try {
      const picked = await pickRelease(db, result.updatesUntil);
      release = picked.release;
      newestOverall = picked.newestOverall;
    } catch (error) {
      console.error(error);
      // Pack may not be uploaded yet; still return a clean license result without a URL.
      if (!activate) return fail("SERVER_ERROR");
      const token = await signToken({ mid: result.membership.id, hw: result.machineId, until: result.updatesUntil });
      return ok({ updatesUntil: result.updatesUntil, token, pack: null, warning: "PACK_UNAVAILABLE" });
    }

    if (!release) {
      const token = await signToken({ mid: result.membership.id, hw: result.machineId, until: result.updatesUntil });
      return ok({ updatesUntil: result.updatesUntil, token, pack: null, warning: "PACK_UNAVAILABLE" });
    }

    if (!activate && body.have === release.version && newestOverall && newestOverall.version !== release.version) {
      return fail("UPDATES_EXPIRED", { updatesUntil: result.updatesUntil });
    }

    const partSpecs: PackPart[] = Array.isArray(release.parts) && release.parts.length
      ? release.parts
      : [{ file: release.file, sha256: release.sha256, bytes: release.bytes }];
    const parts = [];
    for (const part of partSpecs) {
      parts.push({
        file: part.file,
        sha256: part.sha256,
        bytes: part.bytes,
        url: await signedUrl(db, part.file),
      });
    }
    const token = await signToken({ mid: result.membership.id, hw: result.machineId, until: result.updatesUntil });
    return ok({
      updatesUntil: result.updatesUntil,
      token,
      pack: { version: release.version, sha256: release.sha256, bytes: release.bytes, parts },
    });
  } catch (error) {
    console.error(error);
    return fail("SERVER_ERROR");
  }
});
