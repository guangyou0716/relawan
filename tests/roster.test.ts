import type { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { openDatabase } from "../src/db/schema.ts";
import { seedDatabase } from "../src/db/seed.ts";
import {
  formatShiftDate,
  formatShiftTimeRange,
  getBoardSummary,
  getEventDetail,
  listDistinctRoles,
  listEventsWithShifts,
  shiftDurationHours,
} from "../src/domain/roster.ts";

let db: Database;

beforeEach(() => {
  db = openDatabase(":memory:");
});

afterEach(() => {
  db.close();
});

describe("schema constraints", () => {
  test("rejects non-positive shift capacity", () => {
    db.prepare(
      "INSERT INTO events (slug, title, organiser, location, summary, status, created_at) VALUES ('ev1', 'Ev 1', 'Org', 'Penang', 'Desc', 'published', '2026-12-18T12:00:00+08:00')",
    ).run();
    expect(() =>
      db
        .prepare(
          "INSERT INTO shifts (event_id, role_name, start_at, end_at, capacity) VALUES (1, 'Marshal', '2027-01-01T08:00:00+08:00', '2027-01-01T10:00:00+08:00', 0)",
        )
        .run(),
    ).toThrow();
  });

  test("rejects shift where end_at <= start_at", () => {
    db.prepare(
      "INSERT INTO events (slug, title, organiser, location, summary, status, created_at) VALUES ('ev1', 'Ev 1', 'Org', 'Penang', 'Desc', 'published', '2026-12-18T12:00:00+08:00')",
    ).run();
    expect(() =>
      db
        .prepare(
          "INSERT INTO shifts (event_id, role_name, start_at, end_at, capacity) VALUES (1, 'Marshal', '2027-01-01T10:00:00+08:00', '2027-01-01T09:00:00+08:00', 5)",
        )
        .run(),
    ).toThrow();
  });

  test("partial unique index blocks duplicate active signup but allows re-signup after cancel", () => {
    db.prepare(
      "INSERT INTO events (slug, title, organiser, location, summary, status, created_at) VALUES ('ev1', 'Ev 1', 'Org', 'Penang', 'Desc', 'published', '2026-12-18T12:00:00+08:00')",
    ).run();
    db.prepare(
      "INSERT INTO shifts (event_id, role_name, start_at, end_at, capacity) VALUES (1, 'Marshal', '2027-01-01T08:00:00+08:00', '2027-01-01T10:00:00+08:00', 5)",
    ).run();
    db.prepare(
      "INSERT INTO volunteers (full_name, email, skills, created_at) VALUES ('Test Vol', 'test@example.test', '', '2026-12-18T12:00:00+08:00')",
    ).run();

    db.prepare(
      "INSERT INTO signups (shift_id, volunteer_id, status, created_at, updated_at) VALUES (1, 1, 'confirmed', '2026-12-18T12:00:00+08:00', '2026-12-18T12:00:00+08:00')",
    ).run();

    expect(() =>
      db
        .prepare(
          "INSERT INTO signups (shift_id, volunteer_id, status, created_at, updated_at) VALUES (1, 1, 'waitlisted', '2026-12-18T12:01:00+08:00', '2026-12-18T12:01:00+08:00')",
        )
        .run(),
    ).toThrow();

    db.prepare("UPDATE signups SET status = 'cancelled' WHERE id = 1").run();
    expect(() =>
      db
        .prepare(
          "INSERT INTO signups (shift_id, volunteer_id, status, created_at, updated_at) VALUES (1, 1, 'confirmed', '2026-12-18T12:02:00+08:00', '2026-12-18T12:02:00+08:00')",
        )
        .run(),
    ).not.toThrow();
  });
});

describe("seed and roster queries", () => {
  test("seedDatabase is idempotent", () => {
    expect(seedDatabase(db)).toBe(true);
    expect(seedDatabase(db)).toBe(false);

    const summary = getBoardSummary(db);
    expect(summary.eventCount).toBe(4);
    expect(summary.shiftCount).toBe(10);
    expect(summary.confirmedCount).toBe(34);
    expect(summary.waitlistedCount).toBe(3);
    expect(summary.openSpots).toBe(18);
  });

  test("filters by search query, role, and openOnly", () => {
    seedDatabase(db);

    const roles = listDistinctRoles(db);
    expect(roles.length).toBe(10);
    expect(roles).toContain("Junction Marshal");

    const byQuery = listEventsWithShifts(db, { q: "Butterworth" });
    expect(byQuery.length).toBe(1);
    expect(byQuery[0]?.slug).toBe("butterworth-food-rescue");

    const byRole = listEventsWithShifts(db, { role: "Junction Marshal" });
    expect(byRole.length).toBe(1);
    expect(byRole[0]?.shifts.length).toBe(1);
    expect(byRole[0]?.shifts[0]?.roleName).toBe("Junction Marshal");

    const openOnly = listEventsWithShifts(db, { openOnly: true });
    const allOpenShifts = openOnly.flatMap((e) => e.shifts);
    expect(allOpenShifts.length).toBe(8);
    expect(allOpenShifts.every((s) => s.spotsLeft > 0)).toBe(true);

    const empty = listEventsWithShifts(db, { q: "nonexistent-xyz" });
    expect(empty.length).toBe(0);
  });

  test("getEventDetail returns shifts and counts or null for unknown slug", () => {
    seedDatabase(db);
    const ev = getEventDetail(db, "pantai-bersih-penang");
    expect(ev).not.toBeNull();
    expect(ev?.shifts.length).toBe(3);
    expect(ev?.totalCapacity).toBe(14);
    expect(ev?.totalConfirmed).toBe(11);
    expect(ev?.totalWaitlisted).toBe(2);

    expect(getEventDetail(db, "does-not-exist")).toBeNull();
  });

  test("time formatting and duration helpers", () => {
    expect(shiftDurationHours("2027-01-09T07:30:00+08:00", "2027-01-09T10:30:00+08:00")).toBe(3);
    expect(shiftDurationHours("2027-01-09T07:15:00+08:00", "2027-01-09T11:45:00+08:00")).toBe(4.5);
    expect(formatShiftTimeRange("2027-01-09T07:30:00+08:00", "2027-01-09T10:30:00+08:00")).toBe(
      "07:30–10:30 MYT",
    );
    expect(formatShiftDate("2027-01-09T07:30:00+08:00")).toContain("2027");
  });

  test("seeded data has zero overlapping confirmed shifts for any volunteer", () => {
    seedDatabase(db);
    const conflicts = db
      .query<{ volunteer_id: number; s1: number; s2: number }, []>(
        `SELECT a.volunteer_id, a.shift_id AS s1, b.shift_id AS s2
         FROM signups a
         JOIN shifts sa ON sa.id = a.shift_id
         JOIN signups b ON b.volunteer_id = a.volunteer_id AND b.shift_id > a.shift_id
         JOIN shifts sb ON sb.id = b.shift_id
         WHERE a.status IN ('confirmed', 'checked_in')
           AND b.status IN ('confirmed', 'checked_in')
           AND sa.start_at < sb.end_at
           AND sb.start_at < sa.end_at`,
      )
      .all();
    expect(conflicts).toEqual([]);
  });
});
