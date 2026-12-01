import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Whop webhook receiver for Magik Studio: records payments with their checkout metadata (utm, fbclid, fbp, fbc, lp)
// for our own attribution reports. Whop itself grants access and sends the receipt; nothing here fulfils orders,
// and nothing here fires ad pixels (Whop reports Whop-processed purchases to the ad platforms).
//
// Trust: when WHOP_WEBHOOK_SECRET (the ws_ secret Whop shows once) is set, the Standard Webhooks signature is
// required. Without it, the payment is re-read from the Whop API with WHOP_API_KEY and only that copy is stored.

const WHOP = "https://api.whop.com/api/v1";
const WHOP_API_VERSION = "2026-08-21-1";
const ACCOUNT = Deno.env.get("WHOP_ACCOUNT_ID") ?? "biz_qxG0mkUx2zpmxS";
const env = (name: string) => Deno.env.get(name) ?? "";

function serviceKey(): string {
  const legacy = env("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const parsed = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}") as Record<string, string>;
  return parsed.default ?? parsed.service_role ?? Object.values(parsed)[0];
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function validSignature(req: Request, raw: string, secret: string): Promise<boolean> {
  const id = req.headers.get("webhook-id") ?? "";
  const ts = req.headers.get("webhook-timestamp") ?? "";
  const header = req.headers.get("webhook-signature") ?? "";
  if (!id || !ts || !header) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${raw}`)));
  const expected = btoa(String.fromCharCode(...mac));
  return header.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    return version === "v1" && Boolean(sig) && timingSafeEqual(sig, expected);
  });
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? v as Obj : {});
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function money(v: unknown): number | null {
  const n = Number(v && typeof v === "object" ? (v as Obj).amount : v);
  return Number.isFinite(n) ? n : null;
}

async function fetchPayment(id: string): Promise<Obj | null> {
  const key = env("WHOP_API_KEY");
  if (!key) return null;
  const res = await fetch(`${WHOP}/payments/${encodeURIComponent(id)}`, {
    headers: { authorization: `Bearer ${key}`, "api-version-date": WHOP_API_VERSION },
  });
  if (res.status !== 200) {
    console.log(`whop payment read status=${res.status}`);
    return null;
  }
  return obj(await res.json());
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Not found", { status: 404 });
  const raw = await req.text();
  let event: Obj;
  try {
    event = obj(JSON.parse(raw));
  } catch {
    return new Response("bad json", { status: 400 });
  }

  const secret = env("WHOP_WEBHOOK_SECRET");
  let verifiedBy = "";
  if (secret) {
    if (!(await validSignature(req, raw, secret))) return new Response("bad signature", { status: 401 });
    verifiedBy = "signature";
  }

  const type = str(event.type) ?? "unknown";
  if (!type.startsWith("payment.")) return new Response("ignored", { status: 200 });
  let payment = obj(event.data);
  const paymentId = str(payment.id);
  if (!paymentId || !paymentId.startsWith("pay_")) return new Response("ignored", { status: 200 });

  if (!verifiedBy) {
    const fresh = await fetchPayment(paymentId);
    if (!fresh) return new Response("unverified", { status: 401 });
    payment = fresh;
    verifiedBy = "api";
  }

  const account = str(obj(payment.account).id) ?? str(obj(payment.company).id);
  if (account && account !== ACCOUNT) return new Response("ignored", { status: 200 });

  const user = obj(payment.user);
  const row = {
    payment_id: paymentId,
    event_type: type,
    membership_id: str(obj(payment.membership).id) ?? str(payment.membership_id),
    user_id: str(user.id) ?? str(payment.user_id),
    email: str(user.email),
    product_id: str(obj(payment.product).id) ?? str(payment.product_id),
    plan_id: str(obj(payment.plan).id) ?? str(obj(payment.variant).id) ?? str(payment.variant_id) ?? str(payment.plan_id),
    amount: money(payment.total ?? payment.final_amount ?? payment.subtotal),
    currency: str(obj(payment.total).currency) ?? str(payment.currency),
    status: str(payment.status) ?? str(payment.substatus),
    metadata: obj(payment.metadata),
    verified_by: verifiedBy,
    updated_at: new Date().toISOString(),
  };

  const db = createClient(env("SUPABASE_URL"), serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await db.from("whop_purchases").upsert(row, { onConflict: "payment_id" });
  if (error) {
    console.error("whop_purchases upsert failed", error.message);
    return new Response("retry", { status: 500 });
  }
  return new Response("ok", { status: 200 });
});
