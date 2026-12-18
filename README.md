# Relawan — Volunteer Shift Roster

Community and NGO volunteer event and shift coordination web system built with **Bun**, **Hono** (server-rendered JSX), **TypeScript**, and **SQLite** (`bun:sqlite`).

> **Synthetic data only:** All seeded organisations, events, locations, and volunteer accounts (`@example.test`) are synthetic sample data. No payments, donations, or external paid APIs.

## Screenshots

| Desktop — Open Shifts Board (1280 px) | Mobile — Open Shifts Board (390 px) |
|---|---|
| ![Open shifts board on desktop](docs/board-desktop.png) | ![Open shifts board on mobile](docs/board-mobile.png) |

| Desktop — My Shifts & Cancellation (1280 px) | Mobile — My Shifts (390 px) |
|---|---|
| ![My shifts on desktop](docs/my-shifts-desktop.png) | ![My shifts on mobile](docs/my-shifts-mobile.png) |

| Desktop — Coordinator Dashboard (1280 px) | Mobile — Manage Event & Shifts (390 px) |
|---|---|
| ![Coordinator dashboard on desktop](docs/coordinator-desktop.png) | ![Manage event and shifts on mobile](docs/coordinator-event-mobile.png) |

| Desktop — Attendance Check-In Desk (1280 px) | Desktop — Verified Volunteer Hours Log (1280 px) |
|---|---|
| ![Attendance check-in desk on desktop](docs/checkin-desk-desktop.png) | ![Verified volunteer hours log on desktop](docs/hours-log-desktop.png) |

![Event detail, shift schedule, and self-service sign-up](docs/event-detail-desktop.png)

## What is built

- **Public Open Shifts & Events Board (`/`)**: Live KPI summary (published events, scheduled shifts, open spots, confirmed/waitlisted counts), server-side search and filtering by text query, role, and "Open spots only" (works without client-side JavaScript).
- **Event Detail & Self-Service Sign-Up (`/events/:slug`, `POST /shifts/:id/signup`)**: Organiser, location, shift windows in MYT (UTC+8), durations, capacity progress bars, waitlist counts, and inline no-JS sign-up / waitlist forms with Post/Redirect/Get (303) and error preservation.
- **My Shifts Lookup & Self-Cancellation (`/my-shifts`, `POST /signups/:id/cancel`)**: Look up confirmed shifts and FIFO waitlist positions (`#1`, `#2`, …) by email (`Cache-Control: no-store`), or cancel a shift with email ownership verification.
- **Coordinator Sign-In & Event/Shift CRUD (`/coordinator/*`)**:
  - **Authentication & CSRF**: Password verification using `scrypt` (`RELAWAN_ADMIN_PASSWORD_HASH`, generated via `bun src/cli.ts hash-password`) with constant-time comparison, HMAC-SHA256 signed `HttpOnly` / `SameSite=Lax` session cookies, `Cache-Control: no-store`, same-origin POST checks, and per-session CSRF tokens on every state-changing route.
  - **Event & Shift Management**: Create, edit, and soft-cancel/republish events; add, edit, and delete empty shifts. Updating a shift enforces the capacity floor (cannot drop below confirmed volunteers), rejects schedule changes that would overlap a confirmed volunteer's other shift, and automatically promotes eligible FIFO waitlisted volunteers when capacity is increased.
  - **Attendance Check-In Desk & Verified Volunteer Hours (`/coordinator/events/:id/checkin`, `/coordinator/hours`)**: Record `confirmed` → `checked_in` / `no_show` transitions (with coordinator undo/reinstatement guarded by capacity, overlap, and uniqueness invariants inside `BEGIN IMMEDIATE` transactions), aggregate strictly `checked_in` hours per volunteer with search & event filters, and surface each volunteer's verified hours badge on `/my-shifts`.
- **Strict Scheduling Invariants (`BEGIN IMMEDIATE` transactions)**:
  1. **Shift capacity cap**: `confirmed` + `checked_in` never exceed `shifts.capacity` (verified under 12 parallel HTTP requests).
  2. **Non-overlapping shifts**: volunteers cannot hold two active confirmed shifts whose `[start_at, end_at)` windows overlap (adjacent back-to-back shifts are allowed; verified under parallel requests).
  3. **Conflict-aware FIFO waitlist promotion**: cancelling a confirmed shift or increasing shift capacity automatically promotes the oldest waitlisted volunteer who does not have an overlapping confirmed shift, skipping conflicting candidates.
  4. **Verified volunteer hours**: only coordinator-verified `checked_in` signups count toward volunteer hours totals; `confirmed`, `waitlisted`, `cancelled`, and `no_show` records are excluded.
- **SQLite Schema & Security**: WAL mode, foreign keys, `CHECK (capacity > 0)`, `CHECK (end_at > start_at)`, partial unique index `uq_signups_active_volunteer_shift`, strict CSP (`default-src 'self'; style-src 'self'`), same-origin POST checks, and automatic JSX HTML escaping.
- **Healthcheck & CLI**: `GET /healthz` JSON endpoint, `--seed`, `--db`, `--host`, `--port`, `RELAWAN_*` env fallbacks, `hash-password`, and a built-in `healthcheck` CLI subcommand.

## Planned Increments

- **I25-5**: EN / Bahasa Melayu (EN/BM) bilingual UI and CSV exports (rosters and verified hours with formula-injection escaping).
- **I25-6**: Playwright + axe e2e CI job and hardened non-root multi-stage Dockerfile.

## Quickstart

Requires [Bun](https://bun.sh/) 1.4+.

```bash
bun install
# Generate an scrypt hash for coordinator access (optional; omit to run public board only)
HASH=$(bun src/cli.ts hash-password "your-local-password")
RELAWAN_ADMIN_PASSWORD_HASH="$HASH" bun src/cli.ts --seed --port 3000
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) (coordinator dashboard at `/coordinator`).

### CLI & Environment Options

| Flag | Environment variable | Default | Description |
|---|---|---|---|
| `--db <path>` | `RELAWAN_DB` | `relawan.db` | SQLite database file path |
| `--host <host>` | `RELAWAN_HOST` | `127.0.0.1` | Bind address |
| `--port <port>` | `RELAWAN_PORT` | `3000` | HTTP port |
| `--seed` | — | off | Seed synthetic sample data when database is empty (idempotent) |
| — | `RELAWAN_ADMIN_PASSWORD_HASH` | unset (disabled) | `scrypt$<salt>$<hash>` from `bun src/cli.ts hash-password` |
| — | `RELAWAN_ADMIN_PASSWORD` | unset | Plaintext dev fallback (hashed with scrypt at startup) |
| — | `RELAWAN_SESSION_SECRET` | random per start | Secret for HMAC-SHA256 signed session cookies (>=16 chars) |
| — | `RELAWAN_COOKIE_SECURE` | `0` | Set `1` behind TLS reverse proxy to force `Secure` cookie flag |
| `hash-password <pw>` | — | — | Print a salted `scrypt` hash for `RELAWAN_ADMIN_PASSWORD_HASH` |
| `healthcheck --url <url>` | — | `http://127.0.0.1:3000/healthz` | Exit 0 if `/healthz` returns `{"status":"ok"}` |

## Verification

```bash
bun run lint       # Biome format + lint check
bun run typecheck  # Strict TypeScript (tsc --noEmit)
bun test           # Unit, schema-constraint, concurrency, and HTTP integration tests
bun run check      # All of the above
```

## License

MIT — see [LICENSE](LICENSE).
