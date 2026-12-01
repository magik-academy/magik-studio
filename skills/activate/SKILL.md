---
name: activate
description: Unlock the paid Magik course pack with the buyer's Whop license key. Use when the user gives a license key, says "activate", "unlock", "my key", or when pack/manifest.json is missing before an edit or lesson.
---

# Activate the course pack

1. If `pack/manifest.json` exists and `node scripts/activate.mjs --status` prints `ACTIVE`, say it is already unlocked.
2. Otherwise ask: "Please paste your license key. You'll find it on whop.com under Orders, on your Magik AI Video
   Academy purchase." Never ask for a Whop password or card.
3. Run `node scripts/activate.mjs --key "<KEY>"`. Do not repeat the key in chat; refer to it by its last 4 characters.
4. Results:
   - `ACTIVATED <version>`: say the course pack is unlocked.
   - `BOUND_TO_OTHER_MACHINE`: one license works on one computer. Tell the user they can reset the key in their
     Whop orders (Reset key), then paste it again.
   - `INACTIVE`: the purchase is refunded or not active. Point them to info@mindtech.one.
   - `NETWORK_ERROR` or `SERVER_ERROR`: check the internet connection and try again in a minute.
   - `INVALID_KEY`: ask them to copy the key again from Whop Orders (no spaces).
5. Never edit or bypass `scripts/activate.mjs`. Never try to download the pack another way.
