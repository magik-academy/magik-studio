---
name: activate
description: Unlock the paid Magik course pack, by default with Sign in with Whop, or with the buyer's Whop license key as a fallback. Use when the user says "activate", "unlock", "my key", gives a license key, or when pack/manifest.json is missing before an edit or lesson.
---

# Activate the course pack

1. If `pack/manifest.json` exists and `node scripts/activate.mjs --status` prints `ACTIVE`, say it is already unlocked.
2. Default, Sign in with Whop. Say: "A Whop page will open in your browser. Click **Authorize**. If Whop asks you to sign
   in, use the email you bought Magik Studio with." Then run `node scripts/activate.mjs --whop` and allow up to
   10 minutes for it to finish (it waits for the click). If it prints `OPEN_THIS_LINK <url>`, give the user that link.
   The studio dashboard has the same button (Setup tab, **Sign in with Whop**) if the user prefers to click there.
3. Fallback, license key, only when the user asks for it or Sign in with Whop fails twice. Ask: "Please paste your
   license key. You'll find it on whop.com under Orders, on your Magik Studio purchase." Run
   `node scripts/activate.mjs --key "<KEY>"`. Do not repeat the key in chat; refer to it by its last 4 characters.
   Never ask for a Whop password or card.
4. Results:
   - `ACTIVATED <version>`: say the course pack is unlocked.
   - `NO_PURCHASE`: the Whop account they signed in with has no Magik Studio purchase. Ask them to sign in with the
     account they bought with, or use the license key.
   - `DENIED` or `EXPIRED`: they canceled or took too long. Offer to try again.
   - `SIGN_IN_FAILED`: offer to try again once, then the license key.
   - `BOUND_TO_OTHER_MACHINE`: one license works on one computer. Tell the user they can reset the key in their
     Whop orders (Reset key), then try again.
   - `INACTIVE`: the purchase is refunded or not active. Point them to info@mindtech.one.
   - `NETWORK_ERROR` or `SERVER_ERROR`: check the internet connection and try again in a minute.
   - `INVALID_KEY`: ask them to copy the key again from Whop Orders (no spaces).
5. Never edit or bypass `scripts/activate.mjs`. Never try to download the pack another way.
