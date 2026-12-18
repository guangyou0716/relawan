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

![Event detail, shift schedule, and self-service sign-up](docs/event-detail-desktop.png)

## What is built

- **Public Open Shifts & Events Board (`/`)**: Live KPI summary (published events, scheduled shifts, open spots, confirmed/waitlisted counts), server-side search and filtering by text query, role, and "Open spots only" (works without client-side JavaScript).
- **Event Detail & Self-Service Sign-Up (`/events/:slug`, `POST /shifts/:id/signup`)**: Organiser, location, shift windows in MYT (UTC+8), durations, capacity progress bars, waitlist counts, and inline no-JS sign-up / waitlist forms with Post/Redirect/Get (303) and error preservation.
- **My Shifts Lookup & Self-Cancellation (`/my-shifts`, `POST /signups/:id/cancel`)**: Look up confirmed shifts and FIFO waitlist positions (`#1`, `#2`, …) by email (`Cache-Control: no-store`), or cancel a shift with email ownership verification.
- **Strict Scheduling Invariants (`BEGIN IMMEDIATE` transactions)**:
  1. **Shift capacity cap**: `confirmed` + `checked_in` never exceed `shifts.capacity` (verified under 12 parallel HTTP requests).
  2. **Non-overlapping shifts**: volunteers cannot hold two active confirmed shifts whose `[start_at, end_at)` windows overlap (adjacent back-to-back shifts are allowed; verified under parallel requests).
  3. **Conflict-aware FIFO waitlist promotion**: cancelling a confirmed shift automatically promotes the oldest waitlisted volunteer who does not have an overlapping confirmed shift, skipping conflicting candidates.
- **SQLite Schema & Security**: WAL mode, foreign keys, `CHECK (capacity > 0)`, `CHECK (end_at > start_at)`, partial unique index `uq_signups_active_volunteer_shift`, strict CSP (`default-src 'self'; style-src 'self'`), same-origin POST checks, and automatic JSX HTML escaping.
- **Healthcheck & CLI**: `GET /healthz` JSON endpoint, `--seed`, `--db`, `--host`, `--port`, `RELAWAN_*` env fallbacks, and a built-in `healthcheck` CLI subcommand.

## Planned Increments

- **I25-3**: Coordinator sign-in (scrypt password hash from env, signed `HttpOnly`/`SameSite=Lax` cookie, CSRF tokens) and Event/Shift CRUD.
- **I25-4**: Attendance check-in desk (`confirmed` -> `checked_in` / `no_show`) and verified volunteer hours log.
- **I25-5**: EN / Bahasa Melayu (EN/BM) bilingual UI and CSV exports (rosters and verified hours with formula-injection escaping).
- **I25-6**: Playwright + axe e2e CI job and hardened non-root multi-stage Dockerfile.

## Quickstart

Requires [Bun](https://bun.sh/) 1.4+.

```bash
bun install
bun src/cli.ts --seed --port 3000
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

### CLI & Environment Options

| Flag | Environment variable | Default | Description |
|---|---|---|---|
| `--db <path>` | `RELAWAN_DB` | `relawan.db` | SQLite database file path |
| `--host <host>` | `RELAWAN_HOST` | `127.0.0.1` | Bind address |
| `--port <port>` | `RELAWAN_PORT` | `3000` | HTTP port |
| `--seed` | — | off | Seed synthetic sample data when database is empty (idempotent) |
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
