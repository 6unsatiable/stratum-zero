# STRATUM ZERO

A 1-4 player co-op extraction horror game that runs in the browser. You descend a collapsing mine in a retro low-res
look (PS1-style shading, Bayer dithering), loot what you can carry, and ride the freight elevator out. The twist is
**split reality**: your Lucidity drains in the dark, and the mine starts showing *you* things your teammates cannot see
(private hallucinations, fake loot crates, lying HUD). Teammates can "Reality Check" a delusion to dissolve it, but if
their own Lucidity is low it spreads to them.

- Authoritative Node WebSocket server (20 Hz tick); all damage, loot and banking are server-side.
- Three.js client with one low-res render target and a single dither blit pass (mobile friendly). Desktop and touch controls.
- Floors are generated deterministically from a shared seed (`shared/levelGen.ts` + `shared/rng.ts`).

Design details: [docs/HANDOFF.md](docs/HANDOFF.md). Contributor rules: [docs/AGENTS.md](docs/AGENTS.md).

## Run it

Requires Node 22+.

```bash
npm ci

# development: Vite client (http://localhost:5173) + tsx watch server (:8080), /ws proxied by Vite
npm run dev

# production: build the client, then serve
npm run build
npm start                    # game server on $PORT (default 8080), GET /health -> ok
```

`npm start` runs the server from source with `tsx`, so keep dev dependencies installed (`npm ci`). The static client in
`client/dist` must be served by any web server that also proxies `/ws` (WebSocket) and `/health` to the game server
(see `client/nginx.conf`).

### Server environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8080` | Listen port |
| `ALLOWED_ORIGIN` | unset (any) | Comma-separated allowed browser origins, e.g. `https://stratum.noahs.world` |
| `TRUST_PROXY` | unset | `1` behind a reverse proxy: use `X-Forwarded-For` for the per-IP connection cap |
| `MAX_CONN_PER_IP` | `16` with `TRUST_PROXY`, else off | Max concurrent sockets per IP |

## Controls

| Desktop | Action |
| --- | --- |
| WASD / arrows, mouse | Move, look (click to lock pointer) |
| Shift / C | Sprint / toggle crouch |
| LMB / Q | Primary use / secondary |
| RMB | Reality Check |
| E | Interact (loot, revive, elevator) |
| F | Headlamp |
| V | Ping |
| 1-4 / Tab | Hotbar / pack |

Mobile: floating thumbstick (left), drag to look (right), on-screen action buttons.

## Tests

```bash
npm run typecheck    # all workspaces
npm run build        # tsc + vite build
npm test             # level-gen determinism + headless bot run through a floor
npm run test:leak    # split-reality leak test: a teammate's sockets never see your private hallucinations
```

CI (`.github/workflows/ci.yml`) runs all four on every push.

## Repo layout

```
shared/   protocol, constants, deterministic level generator and RNG (used by both sides)
server/   ws server, rooms/ (GameRoom, validation), systems/ (AI, combat, loot, lucidity, split reality), test/
client/   Vite + Three.js: engine/ (renderer, input, audio), world/ (meshes, textures), ui/, game/, net/wsClient.ts
deploy/   auto-update scripts for the LXC deployment
docs/     HANDOFF.md (spec), AGENTS.md (rules), DEPLOY_LXC.md (Proxmox LXC runbook)
```

## Deployment

- Docker: `docker compose up --build -d` serves the client on `127.0.0.1:8081` (nginx, proxies `/ws` and `/health`
  to the `server` service) and the server on `127.0.0.1:8080`. Set `ALLOWED_ORIGIN` to your public origin.
  Put TLS in front (Zoraxy / Cloudflare); keep WebSocket upgrade enabled and timeouts above 180 s.
- Proxmox LXC without Docker (systemd + nginx): [docs/DEPLOY_LXC.md](docs/DEPLOY_LXC.md); pull-based auto update in [deploy/](deploy/).
