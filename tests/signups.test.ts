import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.tsx";
import { openDatabase } from "../src/db/schema.ts";
import {
  RosterError,
  cancelSignup,
  listVolunteerSignups,
  signUpForShift,
  windowsOverlap,
} from "../src/domain/signups.ts";

function setupEventWithShifts<
  const T extends readonly { role: string; start: string; end: string; capacity: number }[],
>(
  db: ReturnType<typeof openDatabase>,
  shifts: T,
  status: "published" | "cancelled" = "published",
): { [K in keyof T]: number } {
  const now = "2026-12-18T12:00:00+08:00";
  const ev = db
    .query<{ id: number }, [string, string, string, string, string, string, string]>(
      `INSERT INTO events (slug, title, organiser, location, summary, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .get(
      `evt-${crypto.randomUUID().slice(0, 8)}`,
      "Test Community Drive",
      "Test NGO",
      "George Town",
      "Synthetic test event",
      status,
      now,
    );
  if (!ev) throw new Error("failed to create event");

  const ids: number[] = [];
  for (const s of shifts) {
    const row = db
      .query<{ id: number }, [number, string, string, string, number]>(
        `INSERT INTO shifts (event_id, role_name, start_at, end_at, capacity)
         VALUES (?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(ev.id, s.role, s.start, s.end, s.capacity);
    if (!row) throw new Error("failed to create shift");
    ids.push(row.id);
  }
  return ids as unknown as { [K in keyof T]: number };
}

describe("windowsOverlap", () => {
  test("detects overlapping windows and permits adjacent windows", () => {
    expect(
      windowsOverlap(
        "2026-12-26T08:00:00+08:00",
        "2026-12-26T11:00:00+08:00",
        "2026-12-26T10:00:00+08:00",
        "2026-12-26T13:00:00+08:00",
      ),
    ).toBe(true);
    // Adjacent [08:00, 11:00) and [11:00, 14:00) must NOT overlap
    expect(
      windowsOverlap(
        "2026-12-26T08:00:00+08:00",
        "2026-12-26T11:00:00+08:00",
        "2026-12-26T11:00:00+08:00",
        "2026-12-26T14:00:00+08:00",
      ),
    ).toBe(false);
  });
});

describe("signUpForShift invariants", () => {
  test("enforces shift capacity cap and queues overflow on FIFO waitlist", () => {
    const db = openDatabase(":memory:");
    const [shiftId] = setupEventWithShifts(db, [
      {
        role: "Registration",
        start: "2026-12-26T08:00:00+08:00",
        end: "2026-12-26T11:00:00+08:00",
        capacity: 2,
      },
    ]);

    const r1 = signUpForShift(db, {
      shiftId,
      fullName: "Volunteer One",
      email: "v1@example.test",
    });
    const r2 = signUpForShift(db, {
      shiftId,
      fullName: "Volunteer Two",
      email: "v2@example.test",
    });
    const r3 = signUpForShift(db, {
      shiftId,
      fullName: "Volunteer Three",
      email: "v3@example.test",
    });
    const r4 = signUpForShift(db, {
      shiftId,
      fullName: "Volunteer Four",
      email: "v4@example.test",
    });

    expect(r1.status).toBe("confirmed");
    expect(r1.waitlistPosition).toBeNull();
    expect(r2.status).toBe("confirmed");
    expect(r3.status).toBe("waitlisted");
    expect(r3.waitlistPosition).toBe(1);
    expect(r4.status).toBe("waitlisted");
    expect(r4.waitlistPosition).toBe(2);

    db.close();
  });

  test("rejects duplicate active signup with case-insensitive email normalization", () => {
    const db = openDatabase(":memory:");
    const [shiftId] = setupEventWithShifts(db, [
      {
        role: "Marshal",
        start: "2026-12-26T08:00:00+08:00",
        end: "2026-12-26T11:00:00+08:00",
        capacity: 3,
      },
    ]);

    signUpForShift(db, {
      shiftId,
      fullName: "Siti Aminah",
      email: "Siti.Aminah@Example.Test",
    });

    expect(() =>
      signUpForShift(db, {
        shiftId,
        fullName: "Siti Aminah",
        email: "  siti.aminah@example.test ",
      }),
    ).toThrow(RosterError);

    try {
      signUpForShift(db, {
        shiftId,
        fullName: "Siti Aminah",
        email: "siti.aminah@example.test",
      });
    } catch (e) {
      expect(e).toBeInstanceOf(RosterError);
      expect((e as RosterError).code).toBe("ALREADY_SIGNED_UP");
      expect((e as RosterError).httpStatus).toBe(409);
    }

    db.close();
  });

  test("rejects overlapping shifts but allows adjacent back-to-back shifts", () => {
    const db = openDatabase(":memory:");
    const [morningId, overlapId, afternoonId] = setupEventWithShifts(db, [
      {
        role: "Morning Setup",
        start: "2026-12-26T08:00:00+08:00",
        end: "2026-12-26T11:00:00+08:00",
        capacity: 3,
      },
      {
        role: "Midday Sort",
        start: "2026-12-26T10:30:00+08:00",
        end: "2026-12-26T12:30:00+08:00",
        capacity: 3,
      },
      {
        role: "Afternoon Pack",
        start: "2026-12-26T11:00:00+08:00",
        end: "2026-12-26T14:00:00+08:00",
        capacity: 3,
      },
    ]);

    const s1 = signUpForShift(db, {
      shiftId: morningId,
      fullName: "Aiman Zaki",
      email: "aiman@example.test",
    });
    expect(s1.status).toBe("confirmed");

    let overlapErr: RosterError | null = null;
    try {
      signUpForShift(db, {
        shiftId: overlapId,
        fullName: "Aiman Zaki",
        email: "aiman@example.test",
      });
    } catch (e) {
      overlapErr = e as RosterError;
    }
    expect(overlapErr).not.toBeNull();
    expect(overlapErr?.code).toBe("SHIFT_OVERLAP");
    expect(overlapErr?.httpStatus).toBe(409);

    const s3 = signUpForShift(db, {
      shiftId: afternoonId,
      fullName: "Aiman Zaki",
      email: "aiman@example.test",
    });
    expect(s3.status).toBe("confirmed");

    db.close();
  });

  test("rejects invalid input and cancelled events", () => {
    const db = openDatabase(":memory:");
    const [cancelledShiftId] = setupEventWithShifts(
      db,
      [
        {
          role: "Helper",
          start: "2026-12-26T08:00:00+08:00",
          end: "2026-12-26T10:00:00+08:00",
          capacity: 2,
        },
      ],
      "cancelled",
    );

    expect(() =>
      signUpForShift(db, { shiftId: cancelledShiftId, fullName: "A", email: "ok@example.test" }),
    ).toThrow(RosterError);
    expect(() =>
      signUpForShift(db, { shiftId: cancelledShiftId, fullName: "Valid Name", email: "bad-email" }),
    ).toThrow(RosterError);
    expect(() =>
      signUpForShift(db, {
        shiftId: cancelledShiftId,
        fullName: "Valid Name",
        email: "ok@example.test",
      }),
    ).toThrow("cancelled");

    db.close();
  });
});

describe("cancelSignup and conflict-aware FIFO waitlist promotion", () => {
  test("promotes oldest waitlisted volunteer on cancel and skips conflicting candidates", () => {
    const db = openDatabase(":memory:");
    const [shiftA, shiftB] = setupEventWithShifts(db, [
      {
        role: "Beach Sweep",
        start: "2026-12-27T08:00:00+08:00",
        end: "2026-12-27T11:00:00+08:00",
        capacity: 1,
      },
      {
        role: "Food Packing",
        start: "2026-12-27T09:00:00+08:00",
        end: "2026-12-27T12:00:00+08:00",
        capacity: 2,
      },
    ]);

    // V0 confirms Shift A (now full)
    const v0 = signUpForShift(db, {
      shiftId: shiftA,
      fullName: "Zero",
      email: "v0@example.test",
    });
    expect(v0.status).toBe("confirmed");

    // V1 and V2 join Shift A's waitlist in FIFO order
    const v1 = signUpForShift(db, {
      shiftId: shiftA,
      fullName: "First Waiter",
      email: "v1@example.test",
    });
    const v2 = signUpForShift(db, {
      shiftId: shiftA,
      fullName: "Second Waiter",
      email: "v2@example.test",
    });
    expect(v1.status).toBe("waitlisted");
    expect(v2.status).toBe("waitlisted");

    // Meanwhile V1 signs up and is confirmed on overlapping Shift B!
    const v1ShiftB = signUpForShift(db, {
      shiftId: shiftB,
      fullName: "First Waiter",
      email: "v1@example.test",
    });
    expect(v1ShiftB.status).toBe("confirmed");

    // Now V0 cancels Shift A -> V1 must be skipped due to Shift B conflict; V2 promoted!
    const cancelRes = cancelSignup(db, { signupId: v0.signupId, email: "v0@example.test" });
    expect(cancelRes.previousStatus).toBe("confirmed");
    expect(cancelRes.skippedConflictCount).toBe(1);
    expect(cancelRes.promoted?.volunteerEmail).toBe("v2@example.test");

    const v1List = listVolunteerSignups(db, "v1@example.test");
    const v1ShiftAStatus = v1List.signups.find((s) => s.shiftId === shiftA)?.status;
    expect(v1ShiftAStatus).toBe("waitlisted");

    const v2List = listVolunteerSignups(db, "v2@example.test");
    const v2ShiftAStatus = v2List.signups.find((s) => s.shiftId === shiftA)?.status;
    expect(v2ShiftAStatus).toBe("confirmed");

    db.close();
  });

  test("refuses cancel with wrong email or after attendance check-in, and allows re-signup after cancel", () => {
    const db = openDatabase(":memory:");
    const [shiftId] = setupEventWithShifts(db, [
      {
        role: "Logistics",
        start: "2026-12-27T08:00:00+08:00",
        end: "2026-12-27T11:00:00+08:00",
        capacity: 2,
      },
    ]);

    const s1 = signUpForShift(db, {
      shiftId,
      fullName: "Nadia Tan",
      email: "nadia@example.test",
    });

    // Wrong email must fail with 404
    expect(() => cancelSignup(db, { signupId: s1.signupId, email: "other@example.test" })).toThrow(
      RosterError,
    );

    // Valid cancel succeeds
    const c1 = cancelSignup(db, { signupId: s1.signupId, email: "NADIA@example.test" });
    expect(c1.promoted).toBeNull();

    // Re-signup after cancel succeeds
    const s2 = signUpForShift(db, {
      shiftId,
      fullName: "Nadia Tan",
      email: "nadia@example.test",
    });
    expect(s2.status).toBe("confirmed");
    expect(s2.signupId).not.toBe(s1.signupId);

    // Once checked_in, self-cancel is blocked
    db.query("UPDATE signups SET status = 'checked_in' WHERE id = ?").run(s2.signupId);
    let err: RosterError | null = null;
    try {
      cancelSignup(db, { signupId: s2.signupId, email: "nadia@example.test" });
    } catch (e) {
      err = e as RosterError;
    }
    expect(err?.code).toBe("CANNOT_CANCEL_ATTENDED");
    expect(err?.httpStatus).toBe(409);

    db.close();
  });
});

describe("concurrency under parallel HTTP requests", () => {
  test("never exceeds shift capacity across 12 simultaneous sign-ups", async () => {
    const dir = mkdtempSync(join(tmpdir(), "relawan-conc-"));
    const dbPath = join(dir, "roster.db");
    const db = openDatabase(dbPath);
    try {
      const [shiftId] = setupEventWithShifts(db, [
        {
          role: "Limited Role",
          start: "2026-12-28T08:00:00+08:00",
          end: "2026-12-28T11:00:00+08:00",
          capacity: 2,
        },
      ]);
      const app = createApp(db);

      const responses = await Promise.all(
        Array.from({ length: 12 }, (_, i) => {
          const form = new URLSearchParams({
            full_name: `Concurrent Volunteer ${i + 1}`,
            email: `conc${i + 1}@example.test`,
          });
          return app.request(`/shifts/${shiftId}/signup`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: form.toString(),
          });
        }),
      );

      let confirmedRedirects = 0;
      let waitlistedRedirects = 0;
      for (const res of responses) {
        expect(res.status).toBe(303);
        const loc = res.headers.get("location") ?? "";
        if (loc.includes("msg=confirmed")) confirmedRedirects += 1;
        if (loc.includes("msg=waitlisted")) waitlistedRedirects += 1;
      }

      expect(confirmedRedirects).toBe(2);
      expect(waitlistedRedirects).toBe(10);

      const counts = db
        .query<{ status: string; cnt: number }, [number]>(
          "SELECT status, COUNT(*) AS cnt FROM signups WHERE shift_id = ? GROUP BY status",
        )
        .all(shiftId);
      const map = Object.fromEntries(counts.map((c) => [c.status, c.cnt]));
      expect(map.confirmed).toBe(2);
      expect(map.waitlisted).toBe(10);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("prevents double-booking overlapping shifts under simultaneous requests", async () => {
    const dir = mkdtempSync(join(tmpdir(), "relawan-overlap-"));
    const dbPath = join(dir, "roster.db");
    const db = openDatabase(dbPath);
    try {
      const [shift1, shift2] = setupEventWithShifts(db, [
        {
          role: "Shift One",
          start: "2026-12-28T09:00:00+08:00",
          end: "2026-12-28T12:00:00+08:00",
          capacity: 5,
        },
        {
          role: "Shift Two",
          start: "2026-12-28T10:00:00+08:00",
          end: "2026-12-28T13:00:00+08:00",
          capacity: 5,
        },
      ]);
      const app = createApp(db);

      const body = new URLSearchParams({
        full_name: "Same Volunteer",
        email: "same@example.test",
      }).toString();

      const [r1, r2] = await Promise.all([
        app.request(`/shifts/${shift1}/signup`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
        }),
        app.request(`/shifts/${shift2}/signup`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
        }),
      ]);

      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([303, 409]);

      const confirmed = db
        .query<{ cnt: number }, []>(
          "SELECT COUNT(*) AS cnt FROM signups WHERE status = 'confirmed'",
        )
        .get();
      expect(confirmed?.cnt).toBe(1);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
