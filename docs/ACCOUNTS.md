# Accounts, saves and the sign-in flow

Code: `server/accounts/*` (store, service, HTTP API, room hooks), `client/src/net/account.ts`, `client/src/ui/auth.ts`, and the `profile` / `buy_upgrade` / `set_character` / `journal_sync` messages in `shared/protocol.ts`.

## Flow
1. The game boots to the title menu. If a valid session token is stored, `GET /api/me` signs the player in silently.
2. **Play** (and Join / invite links) opens the account gate once: *Login*, *Create account* (password optional, a recovery key is always generated and shown once) or *Use key*; *Continue as guest* is allowed after a warning. Training skips the gate (it uses the stored session if there is one, otherwise a guest).
3. The WebSocket `join` carries only the opaque `sessionToken` (or nothing for a guest). **Upgrades are never taken from the client**: the server binds the player to the account's meta (or a throwaway guest profile) and sends a `profile` message (cash, upgrades, character, resumable run, and for accounts the persisted `career` + `journal`).
4. Purchases (`buy_upgrade`, also `POST /api/buy`) and character edits (`set_character`) are validated server-side; the client only changes state when a `profile` comes back.
5. At the end of a run the server credits cash, folds the run into the account's career with `applyRunResult` (stats, achievements, bestiary, best floors, daily bests), clears the run save and sends `run_end` + `profile`.
6. Run checkpoints (floor start, bank, push, disconnect) store hp, lucidity, inventory, banked value, seed, floor, **mode and daily id**. The Resume button sends `start { resume: true }`.

## Storage
JSON file store in `DATA_DIR/accounts.json` (default `./data`, `/var/lib/stratum` in production): atomic tmp+rename writes, debounced, flushed on exit. Passwords are scrypt-hashed; account keys and session tokens are stored only as SHA-256. Session TTL 30 days. Rate limits on `/api/*` (`TRUST_PROXY=1` behind nginx so the real client IP is used).

## Tests
`npm run test:accounts -w server` covers registration/login/key login, rate limits, server-validated purchases, run resume (including career persistence and the journal blob). Browser e2e helpers (`e2e/lib.mjs`): `registerAccount()` creates a real account and `openGame(..., { account })` boots signed in; without it the helpers click through the gate as a guest.
