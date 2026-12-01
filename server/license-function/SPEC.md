# Magik license function: spec

Deployed on Supabase project `wmpcuqnoghjrxcdhvosi` as Edge Function `license`.
See README.md in this folder for secrets and pack upload. Machine binding is stored in Postgres
(`public.license_bindings`, RLS on, service-role only) and mirrored to Whop membership metadata when the API key allows it.

A small HTTPS function that sits between the studio on the buyer's computer and Whop. It holds the only secret
(`WHOP_API_KEY`), checks the license key, binds it to one computer, enforces the 12-month update window and returns a
short-lived download link to the paid course pack. The studio never contains an API key.

```
studio (scripts/activate.mjs, scripts/update.mjs)  ->  license function (holds WHOP_API_KEY)  ->  api.whop.com
                                                     ->  pack storage (private bucket, signed URLs)
```

## Hosting
- Supabase Edge Function `license` + private Storage bucket `magik-packs`.
- Base URL in `config/studio.json` -> `licenseServer`: `https://wmpcuqnoghjrxcdhvosi.functions.supabase.co/license/api/v1`.

## Whop setup
1. Add the **Software** app to the Magik AI Video Academy product so each membership gets a `license_key` (buyers see it in Whop > Orders).
2. Create an API key with `member:basic:read` and membership update rights; store it only as the function secret `WHOP_API_KEY`.
3. Valid statuses: `active`, `completed` (one-time purchase), `trialing`. Anything else (refunded, canceled, expired, past_due) -> `INACTIVE`.

Whop reference: GET `https://api.whop.com/api/v1/memberships/{license_key}` (accepts a license key in place of the `mem_` id),
PATCH `/memberships/{id}` with `metadata` (merged). Docs: https://docs.whop.com/supported-business-models/saas

## Endpoints

### POST /api/v1/activate
Request: `{licenseKey, machineId, machineLabel, studioVersion, os}`
- `machineId` is a salted SHA-256 of the OS hardware UUID (scripts/lib/machine.mjs); the raw id never leaves the computer.

Logic:
1. `GET /memberships/{licenseKey}`. 404 -> `INVALID_KEY`. Status not valid -> `INACTIVE`.
2. Machine binding (1 machine per license):
   - `metadata.hwid` empty -> PATCH `{hwid: machineId, machineLabel, activatedAt}` -> continue.
   - equal -> continue.
   - different -> `BOUND_TO_OTHER_MACHINE` (buyer resets the key in Whop Orders, which clears it; support can also clear `metadata`).
3. Update window: `updatesUntil = membership.created_at + 12 months` (store it in metadata on first activation so it never moves).
4. Pick the newest pack release with `releasedAt <= updatesUntil` (from `releases.json` in the bucket).
5. Return a 15-minute signed URL for each pack part (and the sha256 of the reassembled archive).

Response 200: `{code: "OK", updatesUntil, token, pack: {version, sha256, bytes, parts: [{file, url, sha256, bytes}]}}`.
`token` is omitted when `TOKEN_SECRET` is not set; the client still re-checks Whop on every call.
Errors (200 with code, so the client can show a plain message): `INVALID_KEY`, `INACTIVE`, `BOUND_TO_OTHER_MACHINE`, `RATE_LIMITED`.

`token` (optional): HMAC-SHA256 (secret `TOKEN_SECRET`) over `{membershipId, machineId, updatesUntil}`. Only issued when `TOKEN_SECRET` is set. Later calls still re-check Whop at least daily, and always when the token is absent.

### POST /api/v1/pack/latest
Request: `{licenseKey, machineId, have, token}`
- Same checks as activate (status + hwid must match; no new binding).
- If a release newer than `have` exists inside the window -> `OK` + signed URLs for every part.
- If the only newer releases are after `updatesUntil` -> `UPDATES_EXPIRED` + `updatesUntil` (the studio keeps working).
- If `have` is current -> `OK` with the same version (client does nothing).

### Sign in with Whop (OAuth 2.1 + PKCE)
Whop OAuth app `app_OxnelZXU5n7RNK` ("Magik Studio", hidden, public client, owned by biz_qxG0mkUx2zpmxS).
Registered redirect URI (exact match): `https://wmpcuqnoghjrxcdhvosi.functions.supabase.co/license/api/v1/oauth/callback`.
Scope: `openid` only. No client secret (public client); the PKCE verifier never leaves this function.

1. `POST /oauth/start {machineId, returnPort?}` -> `{code: OK, sessionId, pollSecret, authorizeUrl, expiresInSeconds}`.
   Session row in `license_oauth_sessions` (15 min). 20 starts per IP per hour.
2. The studio opens `authorizeUrl` (api.whop.com/oauth/authorize). Whop redirects to `GET /oauth/callback?code&state`.
   The function exchanges the code at `/oauth/token`, reads `sub` from `/oauth/userinfo`, revokes the refresh token,
   and lists memberships with our `WHOP_API_KEY`: `GET /memberships?account_id&user_id&product_id`. A valid
   membership's `license_key` is parked on the session. With `returnPort` the browser is sent to
   `http://localhost:<port>/?whop=ok|no_purchase|denied|error`; otherwise a plain-text page says to close the tab.
3. `POST /oauth/poll {sessionId, pollSecret}` -> `PENDING` | `OK {licenseKey}` (once, then the key is erased) |
   `NO_PURCHASE` | `DENIED` | `SIGN_IN_FAILED` | `EXPIRED`.
4. The studio then calls `/activate` with that license key, so binding, update window and pack delivery are unchanged
   and the paste-key path keeps working.

## Purchases webhook (function `whop-webhook`)
`POST https://wmpcuqnoghjrxcdhvosi.functions.supabase.co/whop-webhook` records `payment.*` events in
`public.whop_purchases` (payment, membership, user, email, product, plan, amount, status, checkout metadata such as
utm/fbclid/fbp/fbc). With `WHOP_WEBHOOK_SECRET` set the Standard Webhooks signature is required; without it the
payment is re-read from the Whop API and only that copy is stored. It never fulfils orders and never fires ad pixels.

## Pack storage
- Private bucket `magik-packs/`: `releases.json` + `magik-pack-<version>.tar.gz.partN` (built by `paid-pack/build.mjs`).
- Archives over 30 MiB are split so each object stays under the 50 MB Supabase Free upload cap.
- `releases.json`: `[{version, file, sha256, bytes, releasedAt, minStudio, parts: [{file, sha256, bytes}]}]`.
  `sha256` / `bytes` / `file` describe the complete reassembled archive; `parts` lists the objects in the bucket.

## Abuse controls
- Rate limit per license key and per IP (e.g. 10 activations/hour).
- Log activations (membership id, hashed machine id, time, studio version, os). No IP stored beyond rate limiting.
- Refund/chargeback: Whop status changes -> the next update check returns `INACTIVE`; files already on disk stay (accepted risk).

## Test plan
1. Sandbox membership -> activate on Mac A -> OK.
2. Same key on Mac B / Windows PC -> BOUND_TO_OTHER_MACHINE. Reset in Whop -> Windows PC -> OK.
3. Refund in sandbox -> pack/latest -> INACTIVE.
4. Set created_at window in the past (test data) -> UPDATES_EXPIRED while the current pack keeps working.
5. Signed URLs expire after 15 minutes; the client concatenates the parts and refuses the pack if the reassembled sha256 does not match.
