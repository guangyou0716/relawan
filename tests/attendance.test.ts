import type { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../src/app.tsx";
import { hashCoordinatorPassword } from "../src/auth/coordinator.ts";
import { openDatabase } from "../src/db/schema.ts";
import { seedDatabase } from "../src/db/seed.ts";
import { createEvent, createShift, setEventStatus } from "../src/domain/admin.ts";
import {
  getEventCheckInDesk,
  getVerifiedHoursLog,
  getVolunteerVerifiedHours,
  parseAttendanceStatus,
  recordAttendance,
} from "../src/domain/attendance.ts";
import { RosterError, cancelSignup, signUpForShift } from "../src/domain/signups.ts";

function extractCookie(setCookie: string | null): string {
  if (!setCookie) {
    return "";
  }
  return setCookie.split(";")[0] ?? "";
}

function extractCsrf(html: string): string {
  const match = html.match(/name="_csrf" value="([^"]+)"/);
  return match?.[1] ?? "";
}

describe("attendance check-in desk and verified hours domain", () => {
  let db: Database;

  beforeEach(() => {
    db = openDatabase(":memory:");
  });

  afterEach(() => {
    db.close();
  });

  test("records confirmed -> checked_in / no_show transitions and only counts checked_in toward verified hours", () => {
    const ev = createEvent(db, {
      title: "Penang Coastal Cleanup",
      organiser: "Rakan Pantai (Sample Org)",
      location: "Batu Ferringhi",
      summary: "Synthetic beach cleanup event for attendance testing.",
    });
    const sh1 = createShift(db, ev.id, {
      roleName: "Shoreline Sweep",
      date: "2027-02-01",
      startTime: "08:00",
      endTime: "10:30",
      capacity: 2,
      notes: "2.5h shift",
    });
    const sh2 = createShift(db, ev.id, {
      roleName: "Sorting Station",
      date: "2027-02-01",
      startTime: "11:00",
      endTime: "13:00",
      capacity: 2,
      notes: "2h shift",
    });

    const a1 = signUpForShift(db, {
      shiftId: sh1.id,
      fullName: "Aisyah Rahman",
      email: "aisyah@example.test",
      skills: "First aid",
    });
    const b1 = signUpForShift(db, {
      shiftId: sh1.id,
      fullName: "Bala Subramaniam",
      email: "bala@example.test",
    });
    const w1 = signUpForShift(db, {
      shiftId: sh1.id,
      fullName: "Chong Wei Ming",
      email: "chong@example.test",
    });
    const a2 = signUpForShift(db, {
      shiftId: sh2.id,
      fullName: "Aisyah Rahman",
      email: "aisyah@example.test",
    });

    expect(a1.status).toBe("confirmed");
    expect(b1.status).toBe("confirmed");
    expect(w1.status).toBe("waitlisted");
    expect(a2.status).toBe("confirmed");

    // Before check-in, verified hours must be 0
    expect(getVerifiedHoursLog(db).totalVerifiedHours).toBe(0);

    // Check in Aisyah on both shifts (2.5h + 2h = 4.5h) and mark Bala as no_show
    const res1 = recordAttendance(db, { signupId: a1.signupId, status: "checked_in" });
    expect(res1.changed).toBe(true);
    expect(res1.previousStatus).toBe("confirmed");
    expect(res1.status).toBe("checked_in");

    // Idempotent repeat check-in
    const repeat = recordAttendance(db, { signupId: a1.signupId, status: "checked_in" });
    expect(repeat.changed).toBe(false);

    recordAttendance(db, { signupId: a2.signupId, status: "checked_in" });
    recordAttendance(db, { signupId: b1.signupId, status: "no_show" });

    // Waitlisted signup cannot be checked in
    expect(() => recordAttendance(db, { signupId: w1.signupId, status: "checked_in" })).toThrow(
      RosterError,
    );

    const desk = getEventCheckInDesk(db, ev.id);
    expect(desk).not.toBeNull();
    expect(desk?.totalCheckedIn).toBe(2);
    expect(desk?.totalNoShow).toBe(1);
    expect(desk?.totalConfirmed).toBe(0);
    expect(desk?.totalWaitlisted).toBe(1);
    expect(desk?.verifiedHours).toBe(4.5);

    const log = getVerifiedHoursLog(db);
    expect(log.totalVerifiedHours).toBe(4.5);
    expect(log.totalCheckedInShifts).toBe(2);
    expect(log.volunteerCount).toBe(1);
    expect(log.volunteers[0]?.fullName).toBe("Aisyah Rahman");
    expect(log.volunteers[0]?.verifiedHours).toBe(4.5);
    expect(log.volunteers[0]?.entries).toHaveLength(2);

    expect(getVolunteerVerifiedHours(db, a1.volunteerId)).toEqual({
      verifiedHours: 4.5,
      checkedInCount: 2,
    });
    expect(getVolunteerVerifiedHours(db, b1.volunteerId)).toEqual({
      verifiedHours: 0,
      checkedInCount: 0,
    });

    // Undo check-in removes hours immediately
    recordAttendance(db, { signupId: a2.signupId, status: "confirmed" });
    expect(getVerifiedHoursLog(db).totalVerifiedHours).toBe(2.5);
  });

  test("rejects attendance on cancelled signups, cancelled events, and invalid statuses", () => {
    const ev = createEvent(db, {
      title: "Heritage Walk",
      organiser: "Warisan Sample",
      location: "George Town",
      summary: "Synthetic heritage walk event.",
    });
    const sh = createShift(db, ev.id, {
      roleName: "Marshal",
      date: "2027-02-05",
      startTime: "07:00",
      endTime: "09:00",
      capacity: 3,
      notes: "",
    });
    const s1 = signUpForShift(db, {
      shiftId: sh.id,
      fullName: "Farah Nabilah",
      email: "farah@example.test",
    });
    const s2 = signUpForShift(db, {
      shiftId: sh.id,
      fullName: "Goh Kah Wai",
      email: "goh@example.test",
    });

    cancelSignup(db, { signupId: s1.signupId, email: "farah@example.test" });

    expect(() => parseAttendanceStatus("invalid")).toThrow(RosterError);
    expect(() => recordAttendance(db, { signupId: s1.signupId, status: "checked_in" })).toThrow(
      RosterError,
    );

    setEventStatus(db, ev.id, "cancelled");
    expect(() => recordAttendance(db, { signupId: s2.signupId, status: "checked_in" })).toThrow(
      RosterError,
    );
  });

  test("reinstating a no_show enforces capacity cap, overlap, and duplicate active signup invariants", () => {
    const ev = createEvent(db, {
      title: "Food Rescue Packing",
      organiser: "Dapur Komuniti (Sample Org)",
      location: "Butterworth",
      summary: "Synthetic food packing event.",
    });
    const sh1 = createShift(db, ev.id, {
      roleName: "Packer",
      date: "2027-02-08",
      startTime: "09:00",
      endTime: "12:00",
      capacity: 1,
      notes: "",
    });
    const shOverlap = createShift(db, ev.id, {
      roleName: "Dispatcher",
      date: "2027-02-08",
      startTime: "10:00",
      endTime: "13:00",
      capacity: 2,
      notes: "",
    });

    // Case 1: capacity cap blocks reinstatement if another volunteer took the slot
    const v1 = signUpForShift(db, {
      shiftId: sh1.id,
      fullName: "Hafiz Zulkifli",
      email: "hafiz@example.test",
    });
    recordAttendance(db, { signupId: v1.signupId, status: "no_show" });

    const v2 = signUpForShift(db, {
      shiftId: sh1.id,
      fullName: "Intan Suraya",
      email: "intan@example.test",
    });
    expect(v2.status).toBe("confirmed");

    try {
      recordAttendance(db, { signupId: v1.signupId, status: "checked_in" });
      throw new Error("Expected CAPACITY_TOO_LOW");
    } catch (err) {
      expect(err).toBeInstanceOf(RosterError);
      expect((err as RosterError).code).toBe("CAPACITY_TOO_LOW");
    }

    // Free capacity by cancelling v2, then give v1 an overlapping shift -> SHIFT_OVERLAP
    cancelSignup(db, { signupId: v2.signupId, email: "intan@example.test" });
    signUpForShift(db, {
      shiftId: shOverlap.id,
      fullName: "Hafiz Zulkifli",
      email: "hafiz@example.test",
    });

    try {
      recordAttendance(db, { signupId: v1.signupId, status: "confirmed" });
      throw new Error("Expected SHIFT_OVERLAP");
    } catch (err) {
      expect(err).toBeInstanceOf(RosterError);
      expect((err as RosterError).code).toBe("SHIFT_OVERLAP");
    }
  });

  test("verified hours log filters by search query and event", () => {
    const ev1 = createEvent(db, {
      title: "Beach Cleanup",
      organiser: "Org A",
      location: "Penang",
      summary: "Cleanup summary",
    });
    const ev2 = createEvent(db, {
      title: "Relief Kit Packing",
      organiser: "Org B",
      location: "Simpang Ampat",
      summary: "Relief summary",
    });
    const s1 = createShift(db, ev1.id, {
      roleName: "Sweeper",
      date: "2027-02-10",
      startTime: "08:00",
      endTime: "10:00",
      capacity: 4,
      notes: "",
    });
    const s2 = createShift(db, ev2.id, {
      roleName: "Packer",
      date: "2027-02-11",
      startTime: "09:00",
      endTime: "12:00",
      capacity: 4,
      notes: "",
    });

    const a = signUpForShift(db, {
      shiftId: s1.id,
      fullName: "Lim Mei Ling",
      email: "meiling@example.test",
    });
    const b = signUpForShift(db, {
      shiftId: s2.id,
      fullName: "Kumar Velu",
      email: "kumar@example.test",
    });

    recordAttendance(db, { signupId: a.signupId, status: "checked_in" });
    recordAttendance(db, { signupId: b.signupId, status: "checked_in" });

    const all = getVerifiedHoursLog(db);
    expect(all.totalVerifiedHours).toBe(5);
    expect(all.volunteers[0]?.fullName).toBe("Kumar Velu"); // 3h > 2h

    const byEvent = getVerifiedHoursLog(db, { eventId: ev1.id });
    expect(byEvent.totalVerifiedHours).toBe(2);
    expect(byEvent.volunteers).toHaveLength(1);
    expect(byEvent.volunteers[0]?.fullName).toBe("Lim Mei Ling");

    const byQuery = getVerifiedHoursLog(db, { q: "Packer" });
    expect(byQuery.totalVerifiedHours).toBe(3);
    expect(byQuery.volunteers).toHaveLength(1);
    expect(byQuery.volunteers[0]?.fullName).toBe("Kumar Velu");
  });
});

describe("coordinator attendance and hours HTTP routes", () => {
  let db: Database;

  beforeEach(() => {
    db = openDatabase(":memory:");
    seedDatabase(db);
  });

  afterEach(() => {
    db.close();
  });

  test("guards unauthenticated access, enforces CSRF + same-origin, and runs check-in to hours log flow", async () => {
    const password = "test-attendance-pass";
    const app = createApp(db, {
      auth: {
        adminPasswordHash: hashCoordinatorPassword(password),
        sessionSecret: "test-session-secret-attendance",
      },
    });

    // Unauthenticated redirects to login with no-store
    const unauthCheckIn = await app.request("/coordinator/events/1/checkin");
    expect(unauthCheckIn.status).toBe(303);
    expect(unauthCheckIn.headers.get("location")).toBe("/coordinator/login");
    expect(unauthCheckIn.headers.get("cache-control")).toBe("no-store");

    const unauthHours = await app.request("/coordinator/hours");
    expect(unauthHours.status).toBe(303);
    expect(unauthHours.headers.get("location")).toBe("/coordinator/login");

    // Sign in as coordinator
    const loginRes = await app.request("/coordinator/login", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password }).toString(),
    });
    expect(loginRes.status).toBe(303);
    const cookie = extractCookie(loginRes.headers.get("set-cookie"));

    // Open check-in desk for event 1
    const deskRes = await app.request("/coordinator/events/1/checkin", {
      headers: { Cookie: cookie },
    });
    expect(deskRes.status).toBe(200);
    expect(deskRes.headers.get("cache-control")).toBe("no-store");
    const deskHtml = await deskRes.text();
    expect(deskHtml).toContain("Attendance check-in desk");
    const csrf = extractCsrf(deskHtml);
    expect(csrf.length).toBeGreaterThan(10);

    // Grab one confirmed signup and one waitlisted signup on event 1
    const confirmedRow = db
      .query<{ id: number; email: string; full_name: string }, []>(
        `SELECT sg.id, v.email, v.full_name
         FROM signups sg
         JOIN shifts s ON s.id = sg.shift_id
         JOIN volunteers v ON v.id = sg.volunteer_id
         WHERE s.event_id = 1 AND sg.status = 'confirmed'
         ORDER BY sg.id ASC
         LIMIT 1`,
      )
      .get();
    expect(confirmedRow).not.toBeNull();

    const waitlistedRow = db
      .query<{ id: number }, []>(
        `SELECT sg.id
         FROM signups sg
         JOIN shifts s ON s.id = sg.shift_id
         WHERE s.event_id = 1 AND sg.status = 'waitlisted'
         ORDER BY sg.id ASC
         LIMIT 1`,
      )
      .get();
    expect(waitlistedRow).not.toBeNull();
    if (!confirmedRow || !waitlistedRow) {
      throw new Error("Expected seeded confirmed and waitlisted signups on event 1");
    }

    // Missing CSRF -> 403
    const badCsrf = await app.request(`/coordinator/signups/${confirmedRow.id}/attendance`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ status: "checked_in" }).toString(),
    });
    expect(badCsrf.status).toBe(403);

    // Cross-origin POST -> 403
    const badOrigin = await app.request(`/coordinator/signups/${confirmedRow.id}/attendance`, {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: "https://evil.example",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ _csrf: csrf, status: "checked_in" }).toString(),
    });
    expect(badOrigin.status).toBe(403);

    // Waitlisted signup attendance attempt -> 409
    const waitlistAttempt = await app.request(
      `/coordinator/signups/${waitlistedRow.id}/attendance`,
      {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ _csrf: csrf, status: "checked_in" }).toString(),
      },
    );
    expect(waitlistAttempt.status).toBe(409);

    // Valid check-in -> 303 redirect
    const checkInRes = await app.request(`/coordinator/signups/${confirmedRow.id}/attendance`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ _csrf: csrf, status: "checked_in" }).toString(),
    });
    expect(checkInRes.status).toBe(303);
    expect(checkInRes.headers.get("location")).toBe("/coordinator/events/1/checkin?msg=checked_in");

    // Verified hours log reflects the check-in
    const hoursRes = await app.request("/coordinator/hours", {
      headers: { Cookie: cookie },
    });
    expect(hoursRes.status).toBe(200);
    const hoursHtml = await hoursRes.text();
    expect(hoursHtml).toContain(confirmedRow.full_name);
    expect(hoursHtml).toContain("verified");

    // Volunteer's /my-shifts page displays their verified hours badge
    const myShiftsRes = await app.request(
      `/my-shifts?email=${encodeURIComponent(confirmedRow.email)}`,
    );
    expect(myShiftsRes.status).toBe(200);
    const myShiftsHtml = await myShiftsRes.text();
    expect(myShiftsHtml).toContain("Verified hours:");
    expect(myShiftsHtml).toContain("Checked in");
  });
});
