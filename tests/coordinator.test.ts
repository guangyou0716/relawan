import { describe, expect, test } from "bun:test";
import { createApp } from "../src/app.tsx";
import {
  SESSION_COOKIE_NAME,
  createSessionCookieValue,
  hashCoordinatorPassword,
  resolveCoordinatorAuth,
  verifyCoordinatorPassword,
  verifyCsrfToken,
  verifySessionCookieValue,
} from "../src/auth/coordinator.ts";
import { parseArgs } from "../src/cli.ts";
import { openDatabase } from "../src/db/schema.ts";
import { seedDatabase } from "../src/db/seed.ts";
import {
  buildMytIsoTimestamp,
  createEvent,
  createShift,
  deleteShift,
  getCoordinatorEventById,
  setEventStatus,
  slugifyTitle,
  updateEvent,
  updateShift,
} from "../src/domain/admin.ts";
import { getEventDetail, listEventsWithShifts } from "../src/domain/roster.ts";
import { RosterError, cancelSignup, signUpForShift } from "../src/domain/signups.ts";

function extractCookiePair(setCookie: string | null): string {
  if (!setCookie) {
    return "";
  }
  return setCookie.split(";")[0] ?? "";
}

function extractCsrfFromHtml(html: string): string {
  const match = /name="_csrf"\s+value="([0-9a-f]+)"/.exec(html);
  return match?.[1] ?? "";
}

describe("coordinator auth & session security", () => {
  test("scrypt password hashing verifies matching password and rejects wrong/malformed inputs", () => {
    const hash = hashCoordinatorPassword("penang-volunteer-2027");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(verifyCoordinatorPassword("penang-volunteer-2027", hash)).toBe(true);
    expect(verifyCoordinatorPassword("wrong-password", hash)).toBe(false);
    expect(verifyCoordinatorPassword("penang-volunteer-2027", "plain$abc$def")).toBe(false);
  });

  test("signed session cookies reject tampering, wrong secret, and expiry", () => {
    const secret = "unit-test-session-key-alpha";
    const { value, session } = createSessionCookieValue(secret, 3600, 1_700_000_000);

    const verified = verifySessionCookieValue(value, secret, 1_700_000_100);
    expect(verified).not.toBeNull();
    expect(verified?.csrf).toBe(session.csrf);
    expect(verifyCsrfToken(session, session.csrf)).toBe(true);
    expect(verifyCsrfToken(session, "0".repeat(session.csrf.length))).toBe(false);

    // Expired
    expect(verifySessionCookieValue(value, secret, 1_700_003_600)).toBeNull();
    // Wrong secret
    expect(verifySessionCookieValue(value, "unit-test-session-key-beta", 1_700_000_100)).toBeNull();
    // Tampered payload
    const [payload, sig] = value.split(".");
    const tampered = `${payload}x.${sig}`;
    expect(verifySessionCookieValue(tampered, secret, 1_700_000_100)).toBeNull();
  });

  test("resolveCoordinatorAuth stays disabled when unset and parses hash-password CLI subcommand", () => {
    const disabled = resolveCoordinatorAuth({}, {});
    expect(disabled.enabled).toBe(false);

    const hash = hashCoordinatorPassword("coord-secret");
    const fromHash = resolveCoordinatorAuth({}, { RELAWAN_ADMIN_PASSWORD_HASH: hash });
    expect(fromHash.enabled).toBe(true);
    expect(fromHash.passwordHash).toBe(hash);

    const cliOpts = parseArgs(["hash-password", "my-pass"]);
    expect(cliOpts.command).toBe("hash-password");
    expect(cliOpts.passwordArg).toBe("my-pass");
  });
});

describe("coordinator event and shift domain invariants", () => {
  test("creates, updates, and soft-cancels events with slug uniqueness", () => {
    const db = openDatabase(":memory:");
    expect(slugifyTitle("George Town Heritage Walk 2027!")).toBe("george-town-heritage-walk-2027");

    const created = createEvent(db, {
      title: "George Town Heritage Walk 2027",
      organiser: "Warisan Pulau Pinang (Sample Org)",
      location: "Armenian Street, George Town",
      summary: "Guided community heritage trail marshals and water station support.",
    });
    expect(created.slug).toBe("george-town-heritage-walk-2027");

    // Duplicate slug rejected
    expect(() =>
      createEvent(db, {
        title: "Duplicate Walk",
        slug: created.slug,
        organiser: "Org B",
        location: "Penang",
        summary: "Another event trying to reuse the same slug.",
      }),
    ).toThrow(RosterError);

    updateEvent(db, created.id, {
      title: "George Town Heritage Walk (Updated)",
      organiser: "Warisan Pulau Pinang (Sample Org)",
      location: "Lebuh Armenian, Penang",
      summary: "Updated summary with morning briefing details.",
      status: "published",
    });

    const detail = getEventDetail(db, created.slug);
    expect(detail?.title).toBe("George Town Heritage Walk (Updated)");

    // Soft-cancel hides event from public board
    setEventStatus(db, created.id, "cancelled");
    expect(listEventsWithShifts(db, {})).toHaveLength(0);
    expect(getCoordinatorEventById(db, created.id)?.status).toBe("cancelled");
  });

  test("validates shift timestamps and rejects impossible calendar dates", () => {
    expect(buildMytIsoTimestamp("2027-02-14", "08:30")).toBe("2027-02-14T08:30:00+08:00");
    expect(() => buildMytIsoTimestamp("2027-02-30", "08:30")).toThrow(RosterError);
    expect(() => buildMytIsoTimestamp("2027-02-14", "25:00")).toThrow(RosterError);

    const db = openDatabase(":memory:");
    const ev = createEvent(db, {
      title: "Riverbank Cleanup",
      organiser: "Sahabat Sungai",
      location: "Sungai Pinang",
      summary: "Weekend riverbank litter sweep and native sapling planting.",
    });

    expect(() =>
      createShift(db, ev.id, {
        roleName: "Sweeper",
        date: "2027-03-01",
        startTime: "10:00",
        endTime: "09:00",
        capacity: 5,
      }),
    ).toThrow(RosterError);
  });

  test("updateShift enforces capacity floor, prevents volunteer overlap, and auto-promotes waitlist on increase", () => {
    const db = openDatabase(":memory:");
    const ev = createEvent(db, {
      title: "Food Rescue Drive",
      organiser: "Dapur Komuniti (Sample Org)",
      location: "Butterworth Community Hall",
      summary: "Sorting and packing surplus produce for community distribution.",
    });

    const shiftA = createShift(db, ev.id, {
      roleName: "Packer",
      date: "2027-03-10",
      startTime: "09:00",
      endTime: "11:00",
      capacity: 1,
    });
    const shiftB = createShift(db, ev.id, {
      roleName: "Driver",
      date: "2027-03-10",
      startTime: "12:00",
      endTime: "14:00",
      capacity: 2,
    });

    // Ali confirmed on shiftA (09-11) and shiftB (12-14)
    signUpForShift(db, { shiftId: shiftA.id, fullName: "Ali Ahmad", email: "ali@example.test" });
    signUpForShift(db, { shiftId: shiftB.id, fullName: "Ali Ahmad", email: "ali@example.test" });

    // Bala waitlisted on shiftA, AND also confirmed on another shift overlapping shiftA
    const shiftConflict = createShift(db, ev.id, {
      roleName: "Intake",
      date: "2027-03-10",
      startTime: "10:00",
      endTime: "12:00",
      capacity: 2,
    });
    signUpForShift(db, { shiftId: shiftA.id, fullName: "Bala Subra", email: "bala@example.test" });
    signUpForShift(db, {
      shiftId: shiftConflict.id,
      fullName: "Bala Subra",
      email: "bala@example.test",
    });

    // Mei waitlisted second on shiftA with no conflicts
    signUpForShift(db, { shiftId: shiftA.id, fullName: "Mei Tan", email: "mei@example.test" });

    // Cannot shift shiftA into 11:30-13:00 because Ali is confirmed on shiftB (12:00-14:00)
    expect(() =>
      updateShift(db, shiftA.id, {
        roleName: "Packer",
        date: "2027-03-10",
        startTime: "11:30",
        endTime: "13:00",
        capacity: 1,
      }),
    ).toThrow(RosterError);

    // Increase capacity from 1 to 2 -> skips conflicting Bala, promotes Mei!
    const updated = updateShift(db, shiftA.id, {
      roleName: "Packer",
      date: "2027-03-10",
      startTime: "09:00",
      endTime: "11:00",
      capacity: 2,
    });
    expect(updated.promoted).toHaveLength(1);
    expect(updated.promoted[0]?.volunteerEmail).toBe("mei@example.test");

    // Now 2 volunteers are confirmed on shiftA -> reducing capacity back to 1 is rejected
    expect(() =>
      updateShift(db, shiftA.id, {
        roleName: "Packer",
        date: "2027-03-10",
        startTime: "09:00",
        endTime: "11:00",
        capacity: 1,
      }),
    ).toThrow(RosterError);
  });

  test("deleteShift blocks deletion when active/waitlisted signups exist and allows empty shift deletion", () => {
    const db = openDatabase(":memory:");
    const ev = createEvent(db, {
      title: "Book Sorting Day",
      organiser: "Komuniti Ilmu",
      location: "Seberang Jaya",
      summary: "Sorting donated schoolbooks for rural libraries.",
    });
    const shift = createShift(db, ev.id, {
      roleName: "Sorter",
      date: "2027-04-05",
      startTime: "09:00",
      endTime: "12:00",
      capacity: 3,
    });

    const signup = signUpForShift(db, {
      shiftId: shift.id,
      fullName: "Nadia Lim",
      email: "nadia@example.test",
    });

    // Active signup blocks deletion
    expect(() => deleteShift(db, shift.id)).toThrow(RosterError);

    // After cancelling the only signup, shift can be deleted
    cancelSignup(db, { signupId: signup.signupId, email: "nadia@example.test" });
    const res = deleteShift(db, shift.id);
    expect(res.eventId).toBe(ev.id);
    expect(getCoordinatorEventById(db, ev.id)?.shifts).toHaveLength(0);
  });
});

describe("coordinator HTTP routes, CSRF, and full CRUD flow", () => {
  test("guards unauthenticated access, verifies scrypt login + CSRF, and runs full Event/Shift CRUD", async () => {
    const db = openDatabase(":memory:");
    seedDatabase(db);
    const passwordHash = hashCoordinatorPassword("test-coordinator-pass");
    const app = createApp(db, {
      auth: {
        adminPasswordHash: passwordHash,
        sessionSecret: "unit-test-only-session-key",
      },
    });

    // Unauthenticated redirect + no-store
    const unauthRes = await app.request("http://localhost/coordinator");
    expect(unauthRes.status).toBe(303);
    expect(unauthRes.headers.get("location")).toBe("/coordinator/login");
    expect(unauthRes.headers.get("cache-control")).toBe("no-store");

    // Wrong password -> 401
    const badLoginForm = new URLSearchParams({ password: "wrong-password" });
    const badLoginRes = await app.request("http://localhost/coordinator/login", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "http://localhost" },
      body: badLoginForm.toString(),
    });
    expect(badLoginRes.status).toBe(401);

    // Valid login -> 303 + HttpOnly SameSite=Lax cookie
    const goodLoginForm = new URLSearchParams({ password: "test-coordinator-pass" });
    const loginRes = await app.request("http://localhost/coordinator/login", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "http://localhost" },
      body: goodLoginForm.toString(),
    });
    expect(loginRes.status).toBe(303);
    expect(loginRes.headers.get("location")).toBe("/coordinator");
    const setCookie = loginRes.headers.get("set-cookie");
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    const cookieHeader = extractCookiePair(setCookie);

    // Dashboard renders and exposes CSRF token
    const dashRes = await app.request("http://localhost/coordinator", {
      headers: { Cookie: cookieHeader },
    });
    expect(dashRes.status).toBe(200);
    const dashHtml = await dashRes.text();
    expect(dashHtml).toContain("Coordinator dashboard");
    const csrf = extractCsrfFromHtml(dashHtml);
    expect(csrf.length).toBeGreaterThanOrEqual(32);

    // Missing CSRF token rejected with 403
    const noCsrfRes = await app.request("http://localhost/coordinator/events", {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "http://localhost",
      },
      body: new URLSearchParams({
        title: "Missing CSRF Event",
        organiser: "Org",
        location: "Penang",
        summary: "Should be blocked by CSRF check.",
      }).toString(),
    });
    expect(noCsrfRes.status).toBe(403);

    // Cross-origin POST rejected with 403
    const crossOriginRes = await app.request("http://localhost/coordinator/events", {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://evil.example",
      },
      body: new URLSearchParams({ _csrf: csrf, title: "X" }).toString(),
    });
    expect(crossOriginRes.status).toBe(403);

    // Create event with valid CSRF
    const createEventRes = await app.request("http://localhost/coordinator/events", {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "http://localhost",
      },
      body: new URLSearchParams({
        _csrf: csrf,
        title: "Penang Hill Trail Maintenance",
        slug: "penang-hill-trail",
        organiser: "Rakan Bukit Bendera (Sample Org)",
        location: "Penang Hill Lower Station",
        summary: "Clearing drainage culverts and trimming trail edges with park volunteers.",
      }).toString(),
    });
    expect(createEventRes.status).toBe(303);
    const manageLoc = createEventRes.headers.get("location") ?? "";
    expect(manageLoc).toMatch(/^\/coordinator\/events\/\d+\?msg=event_created$/);
    const eventId = Number(manageLoc.split("/")[3]?.split("?")[0]);

    // Add shift
    const addShiftRes = await app.request(`http://localhost/coordinator/events/${eventId}/shifts`, {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "http://localhost",
      },
      body: new URLSearchParams({
        _csrf: csrf,
        role_name: "Trail Marshal",
        date: "2027-02-20",
        start_time: "07:30",
        end_time: "10:30",
        capacity: "5",
        notes: "Bring hiking shoes and gloves.",
      }).toString(),
    });
    expect(addShiftRes.status).toBe(303);
    expect(addShiftRes.headers.get("location")).toBe(
      `/coordinator/events/${eventId}?msg=shift_created`,
    );

    const managed = getCoordinatorEventById(db, eventId);
    expect(managed?.shifts).toHaveLength(1);
    const shiftId = managed?.shifts[0]?.id as number;

    // Edit shift
    const editShiftRes = await app.request(`http://localhost/coordinator/shifts/${shiftId}/edit`, {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "http://localhost",
      },
      body: new URLSearchParams({
        _csrf: csrf,
        role_name: "Lead Trail Marshal",
        date: "2027-02-20",
        start_time: "08:00",
        end_time: "11:00",
        capacity: "6",
        notes: "Updated meeting time.",
      }).toString(),
    });
    expect(editShiftRes.status).toBe(303);
    expect(getCoordinatorEventById(db, eventId)?.shifts[0]?.roleName).toBe("Lead Trail Marshal");

    // Delete empty shift
    const delShiftRes = await app.request(`http://localhost/coordinator/shifts/${shiftId}/delete`, {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "http://localhost",
      },
      body: new URLSearchParams({ _csrf: csrf }).toString(),
    });
    expect(delShiftRes.status).toBe(303);
    expect(getCoordinatorEventById(db, eventId)?.shifts).toHaveLength(0);

    // Logout clears cookie
    const logoutRes = await app.request("http://localhost/coordinator/logout", {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "http://localhost",
      },
      body: new URLSearchParams({ _csrf: csrf }).toString(),
    });
    expect(logoutRes.status).toBe(303);
    expect(logoutRes.headers.get("set-cookie")).toContain("Max-Age=0");
  });
});
