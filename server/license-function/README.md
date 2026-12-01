# Magik license function (Supabase)

Deployed as the `license` Edge Function on the `magik-studio` Supabase project
(`wmpcuqnoghjrxcdhvosi`, us-east-1). The studio calls:

`https://wmpcuqnoghjrxcdhvosi.functions.supabase.co/license/api/v1`

JWT verification is off; the function authenticates buyers with a Whop license key.
Secrets never belong in this repo.

## Secrets (Dashboard)

Open [Edge Function Secrets](https://supabase.com/dashboard/project/wmpcuqnoghjrxcdhvosi/functions/secrets)
and add:

- `WHOP_API_KEY` — Account API key from [Whop Developer → Account API Keys](https://whop.com/dashboard/developer).
  Grant `member:basic:read` (retrieve a membership by license key) and `member:manage`
  (write `hwid` into membership metadata so the buyer can reset the machine in Whop Orders).
  If the dashboard lists `membership:update` instead of `member:manage`, grant that too.
  Copy the secret once when Whop shows it. Do not put it in the kit or this repo.
- `TOKEN_SECRET` — a long random string (`openssl rand -hex 32`). Used to HMAC the
  short-lived pack token. The function works without it, but later `/pack/latest`
  calls cannot skip a Whop round trip.

Secrets are read immediately; you do not need to redeploy after setting them.

## Paid pack

Build with `node paid-pack/build.mjs`, then upload `releases.json` and
`magik-pack-<version>.tar.gz` to the private Storage bucket `magik-packs`.
The current pack is about 58 MB. The Mindtech org is on the Supabase Free plan,
which caps a single file at 50 MB, so the upload needs either a plan that allows
a higher file size or a split pack.

## Reset a machine binding

Preferred: the buyer resets the key in Whop Orders (clears metadata), then
activates again. That only works after `WHOP_API_KEY` has `member:manage` and a
successful metadata write (`whop_hwid_synced` is true).

Support can also clear the row:

```sql
update public.license_bindings
set machine_id = null, machine_label = null, activated_at = null,
    whop_hwid_synced = false, updated_at = now()
where membership_id = 'mem_...';
```

`updates_until` is left alone so the 12-month window does not move.
