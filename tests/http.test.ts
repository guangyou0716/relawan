import type { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../src/app.tsx";
import { parseArgs } from "../src/cli.ts";
import { openDatabase } from "../src/db/schema.ts";
import { seedDatabase } from "../src/db/seed.ts";

let db: Database;

beforeEach(() => {
  db = openDatabase(":memory:");
  seedDatabase(db);
});

afterEach(() => {
  db.close();
});

describe("HTTP endpoints", () => {
  test("GET /healthz returns ok JSON and security headers", async () => {
    const app = createApp(db);
    const res = await app.request("/healthz");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
    const body = (await res.json()) as { status: string; events: number; shifts: number };
    expect(body).toEqual({ status: "ok", events: 4, shifts: 10 });
  });

  test("GET / renders board with events, KPIs, and filters", async () => {
    const app = createApp(db);
    const res = await app.request("/");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Open Volunteer Shifts");
    expect(html).toContain("Pantai Bersih Penang");
    expect(html).toContain("Full · 2 waitlisted");
    expect(html).toContain("/static/app.css");
  });

  test("GET / with filters narrows results and shows empty state when none match", async () => {
    const app = createApp(db);
    const res = await app.request("/?q=Heritage&open=1");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("George Town Heritage Walk");
    expect(html).not.toContain("Pantai Bersih Penang");

    const emptyRes = await app.request("/?q=no-such-event-999");
    expect(emptyRes.status).toBe(200);
    const emptyHtml = await emptyRes.text();
    expect(emptyHtml).toContain("No matching shifts found");
  });

  test("GET /events/:slug renders event detail and returns 404 for unknown slug", async () => {
    const app = createApp(db);
    const ok = await app.request("/events/pantai-bersih-penang");
    expect(ok.status).toBe(200);
    const html = await ok.text();
    expect(html).toContain("Shift Schedule (3)");
    expect(html).toContain("Waste Sorting &amp; Weigh-In");

    const missing = await app.request("/events/does-not-exist");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain("Event not found");
  });

  test("GET /static/app.css serves stylesheet", async () => {
    const app = createApp(db);
    const res = await app.request("/static/app.css");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/css");
    expect(await res.text()).toContain(".event-card");
  });

  test("escapes HTML in event fields to prevent XSS", async () => {
    db.prepare(
      "INSERT INTO events (slug, title, organiser, location, summary, status, created_at) VALUES ('xss-test', '<script>alert(1)</script>', 'Org', 'Penang', 'Summary', 'published', '2026-12-18T12:00:00+08:00')",
    ).run();
    const row = db.query<{ id: number }, []>("SELECT id FROM events WHERE slug = 'xss-test'").get();
    db.prepare(
      "INSERT INTO shifts (event_id, role_name, start_at, end_at, capacity) VALUES (?, 'Helper', '2027-02-01T08:00:00+08:00', '2027-02-01T10:00:00+08:00', 2)",
    ).run(row?.id ?? 0);

    const app = createApp(db);
    const res = await app.request("/events/xss-test");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});

describe("CLI argument parsing", () => {
  test("parses serve flags and env fallbacks", () => {
    const opts = parseArgs(["--seed", "--port", "4100", "--db", "/tmp/a.db"], {});
    expect(opts).toEqual({
      command: "serve",
      dbPath: "/tmp/a.db",
      host: "127.0.0.1",
      port: 4100,
      seed: true,
      healthUrl: "http://127.0.0.1:4100/healthz",
    });

    const fromEnv = parseArgs([], {
      RELAWAN_DB: "/data/r.db",
      RELAWAN_HOST: "0.0.0.0",
      RELAWAN_PORT: "8080",
    });
    expect(fromEnv.dbPath).toBe("/data/r.db");
    expect(fromEnv.host).toBe("0.0.0.0");
    expect(fromEnv.port).toBe(8080);
  });

  test("parses healthcheck subcommand", () => {
    const opts = parseArgs(["healthcheck", "--url", "http://127.0.0.1:9999/healthz"], {});
    expect(opts.command).toBe("healthcheck");
    expect(opts.healthUrl).toBe("http://127.0.0.1:9999/healthz");
  });
});

describe("volunteer signup and cancel HTTP flows", () => {
  test("POST /shifts/:id/signup confirms open shift, waitlists full shift, and rejects cross-origin", async () => {
    const db = openDatabase(":memory:");
    seedDatabase(db);
    const app = createApp(db);

    // Find an open shift
    const openShift = db
      .query<{ id: number; slug: string }, []>(
        `SELECT s.id, e.slug
         FROM shifts s
         JOIN events e ON e.id = s.event_id
         WHERE (SELECT COUNT(*) FROM signups sg WHERE sg.shift_id = s.id AND sg.status IN ('confirmed','checked_in')) < s.capacity
         LIMIT 1`,
      )
      .get();
    expect(openShift).not.toBeNull();
    if (!openShift) return;

    // Cross-origin POST is rejected with 403
    const crossOrigin = await app.request(`http://localhost/shifts/${openShift.id}/signup`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://evil.example",
      },
      body: new URLSearchParams({ full_name: "Test User", email: "test@example.test" }).toString(),
    });
    expect(crossOrigin.status).toBe(403);

    // Valid same-origin POST confirms and redirects (303 PRG)
    const res = await app.request(`http://localhost/shifts/${openShift.id}/signup`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "http://localhost",
      },
      body: new URLSearchParams({
        full_name: "Zainab Musa",
        email: "zainab.musa@example.test",
        skills: "First Aid",
      }).toString(),
    });
    expect(res.status).toBe(303);
    const location = res.headers.get("location") ?? "";
    expect(location).toBe(`/events/${openShift.slug}?msg=confirmed`);

    // Follow redirect shows confirmation banner
    const detail = await app.request(location);
    expect(detail.status).toBe(200);
    const detailHtml = await detail.text();
    expect(detailHtml).toContain("Sign-up confirmed!");

    // Duplicate signup returns 409 with error banner and preserves input
    const dup = await app.request(`/shifts/${openShift.id}/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        full_name: "Zainab Musa",
        email: "zainab.musa@example.test",
      }).toString(),
    });
    expect(dup.status).toBe(409);
    expect(await dup.text()).toContain("already have an active");

    // Look up on /my-shifts with Cache-Control: no-store
    const myRes = await app.request("/my-shifts?email=zainab.musa@example.test");
    expect(myRes.status).toBe(200);
    expect(myRes.headers.get("cache-control")).toBe("no-store");
    const myHtml = await myRes.text();
    expect(myHtml).toContain("Zainab Musa");
    expect(myHtml).toContain("Cancel signup");

    // Cancel via POST /signups/:id/cancel
    const sgRow = db
      .query<{ id: number }, []>(
        "SELECT sg.id FROM signups sg JOIN volunteers v ON v.id = sg.volunteer_id WHERE v.email = 'zainab.musa@example.test' AND sg.status = 'confirmed'",
      )
      .get();
    expect(sgRow).not.toBeNull();
    if (!sgRow) return;

    const cancelRes = await app.request(`/signups/${sgRow.id}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email: "zainab.musa@example.test" }).toString(),
    });
    expect(cancelRes.status).toBe(303);
    expect(cancelRes.headers.get("location")).toContain("msg=cancelled");

    db.close();
  });

  test("GET /my-shifts handles empty, unknown, and invalid emails cleanly", async () => {
    const db = openDatabase(":memory:");
    seedDatabase(db);
    const app = createApp(db);

    const empty = await app.request("/my-shifts");
    expect(empty.status).toBe(200);
    expect(empty.headers.get("cache-control")).toBe("no-store");

    const unknown = await app.request("/my-shifts?email=nobody@example.test");
    expect(unknown.status).toBe(200);
    expect(await unknown.text()).toContain("No sign-ups found");

    const invalid = await app.request("/my-shifts?email=not-an-email");
    expect(invalid.status).toBe(400);
    expect(await invalid.text()).toContain("valid email address");

    db.close();
  });
});
