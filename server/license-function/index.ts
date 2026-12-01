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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Not found", { status: 404, headers: cors });

  const path = new URL(req.url).pathname.replace(/\/+$/, "");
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
