import type { Database } from "bun:sqlite";
import { shiftDurationHours } from "./roster.ts";
import { RosterError, findOverlappingConfirmedShift } from "./signups.ts";

export type AttendanceStatus = "confirmed" | "checked_in" | "no_show";

export interface CheckInSignupRow {
  id: number;
  shiftId: number;
  volunteerId: number;
  volunteerName: string;
  volunteerEmail: string;
  volunteerSkills: string;
  status: "confirmed" | "checked_in" | "no_show" | "waitlisted";
  waitlistPosition: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CheckInShiftView {
  id: number;
  eventId: number;
  roleName: string;
  startAt: string;
  endAt: string;
  capacity: number;
  durationHours: number;
  confirmedCount: number;
  checkedInCount: number;
  noShowCount: number;
  waitlistedCount: number;
  roster: CheckInSignupRow[];
}

export interface CheckInEventView {
  id: number;
  slug: string;
  title: string;
  organiser: string;
  location: string;
  status: "published" | "cancelled";
  totalConfirmed: number;
  totalCheckedIn: number;
  totalNoShow: number;
  totalWaitlisted: number;
  verifiedHours: number;
  shifts: CheckInShiftView[];
}

export interface RecordAttendanceInput {
  signupId: number;
  status: AttendanceStatus;
}

export interface RecordAttendanceResult {
  signupId: number;
  shiftId: number;
  eventId: number;
  volunteerId: number;
  volunteerName: string;
  previousStatus: AttendanceStatus;
  status: AttendanceStatus;
  changed: boolean;
}

export interface VerifiedHoursEntry {
  signupId: number;
  shiftId: number;
  eventId: number;
  eventTitle: string;
  eventSlug: string;
  roleName: string;
  startAt: string;
  endAt: string;
  durationHours: number;
  checkedInAt: string;
}

export interface VolunteerHoursSummary {
  volunteerId: number;
  fullName: string;
  email: string;
  skills: string;
  checkedInShiftCount: number;
  verifiedHours: number;
  entries: VerifiedHoursEntry[];
}

export interface HoursLogFilter {
  q?: string;
  eventId?: number;
}

export interface HoursLogEventOption {
  id: number;
  title: string;
}

export interface HoursLogOverview {
  totalVerifiedHours: number;
  totalCheckedInShifts: number;
  volunteerCount: number;
  events: HoursLogEventOption[];
  volunteers: VolunteerHoursSummary[];
}

const VALID_ATTENDANCE_STATUSES = new Set<string>(["confirmed", "checked_in", "no_show"]);

function roundHours(hours: number): number {
  return Math.round(hours * 10) / 10;
}

export function parseAttendanceStatus(raw: string): AttendanceStatus {
  const trimmed = raw.trim();
  if (!VALID_ATTENDANCE_STATUSES.has(trimmed)) {
    throw new RosterError(
      "VALIDATION_ERROR",
      400,
      "Attendance status must be confirmed, checked_in, or no_show.",
    );
  }
  return trimmed as AttendanceStatus;
}

export function getEventIdForSignup(db: Database, signupId: number): number | null {
  if (!Number.isInteger(signupId) || signupId <= 0) {
    return null;
  }
  const row = db
    .query<{ event_id: number }, [number]>(
      `SELECT s.event_id
       FROM signups sg
       JOIN shifts s ON s.id = sg.shift_id
       WHERE sg.id = ?`,
    )
    .get(signupId);
  return row?.event_id ?? null;
}

export function getEventCheckInDesk(db: Database, eventId: number): CheckInEventView | null {
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return null;
  }

  const eventRow = db
    .query<
      {
        id: number;
        slug: string;
        title: string;
        organiser: string;
        location: string;
        status: "published" | "cancelled";
      },
      [number]
    >(
      `SELECT id, slug, title, organiser, location, status
       FROM events
       WHERE id = ?`,
    )
    .get(eventId);

  if (!eventRow) {
    return null;
  }

  const shiftRows = db
    .query<
      {
        id: number;
        event_id: number;
        role_name: string;
        start_at: string;
        end_at: string;
        capacity: number;
      },
      [number]
    >(
      `SELECT id, event_id, role_name, start_at, end_at, capacity
       FROM shifts
       WHERE event_id = ?
       ORDER BY start_at ASC, id ASC`,
    )
    .all(eventId);

  const signupRows = db
    .query<
      {
        id: number;
        shift_id: number;
        volunteer_id: number;
        full_name: string;
        email: string;
        skills: string;
        status: "confirmed" | "checked_in" | "no_show" | "waitlisted";
        created_at: string;
        updated_at: string;
      },
      [number]
    >(
      `SELECT
         sg.id,
         sg.shift_id,
         sg.volunteer_id,
         v.full_name,
         v.email,
         v.skills,
         sg.status,
         sg.created_at,
         sg.updated_at
       FROM signups sg
       JOIN shifts s ON s.id = sg.shift_id
       JOIN volunteers v ON v.id = sg.volunteer_id
       WHERE s.event_id = ?
         AND sg.status != 'cancelled'
       ORDER BY
         CASE sg.status
           WHEN 'confirmed' THEN 1
           WHEN 'checked_in' THEN 2
           WHEN 'no_show' THEN 3
           WHEN 'waitlisted' THEN 4
           ELSE 5
         END ASC,
         sg.created_at ASC,
         sg.id ASC`,
    )
    .all(eventId);

  const rosterByShift = new Map<number, CheckInSignupRow[]>();
  const waitlistCounter = new Map<number, number>();

  for (const row of signupRows) {
    let waitlistPosition: number | null = null;
    if (row.status === "waitlisted") {
      const nextPos = (waitlistCounter.get(row.shift_id) ?? 0) + 1;
      waitlistCounter.set(row.shift_id, nextPos);
      waitlistPosition = nextPos;
    }

    const list = rosterByShift.get(row.shift_id) ?? [];
    list.push({
      id: row.id,
      shiftId: row.shift_id,
      volunteerId: row.volunteer_id,
      volunteerName: row.full_name,
      volunteerEmail: row.email,
      volunteerSkills: row.skills,
      status: row.status,
      waitlistPosition,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
    rosterByShift.set(row.shift_id, list);
  }

  let totalConfirmed = 0;
  let totalCheckedIn = 0;
  let totalNoShow = 0;
  let totalWaitlisted = 0;
  let verifiedHours = 0;

  const shifts: CheckInShiftView[] = shiftRows.map((sh) => {
    const roster = rosterByShift.get(sh.id) ?? [];
    const durationHours = shiftDurationHours(sh.start_at, sh.end_at);

    let confirmedCount = 0;
    let checkedInCount = 0;
    let noShowCount = 0;
    let waitlistedCount = 0;

    for (const item of roster) {
      if (item.status === "confirmed") {
        confirmedCount += 1;
      } else if (item.status === "checked_in") {
        checkedInCount += 1;
      } else if (item.status === "no_show") {
        noShowCount += 1;
      } else if (item.status === "waitlisted") {
        waitlistedCount += 1;
      }
    }

    totalConfirmed += confirmedCount;
    totalCheckedIn += checkedInCount;
    totalNoShow += noShowCount;
    totalWaitlisted += waitlistedCount;
    verifiedHours += checkedInCount * durationHours;

    return {
      id: sh.id,
      eventId: sh.event_id,
      roleName: sh.role_name,
      startAt: sh.start_at,
      endAt: sh.end_at,
      capacity: sh.capacity,
      durationHours,
      confirmedCount,
      checkedInCount,
      noShowCount,
      waitlistedCount,
      roster,
    };
  });

  return {
    id: eventRow.id,
    slug: eventRow.slug,
    title: eventRow.title,
    organiser: eventRow.organiser,
    location: eventRow.location,
    status: eventRow.status,
    totalConfirmed,
    totalCheckedIn,
    totalNoShow,
    totalWaitlisted,
    verifiedHours: roundHours(verifiedHours),
    shifts,
  };
}

export function recordAttendance(
  db: Database,
  input: RecordAttendanceInput,
): RecordAttendanceResult {
  if (!Number.isInteger(input.signupId) || input.signupId <= 0) {
    throw new RosterError("SIGNUP_NOT_FOUND", 404, "Signup not found.");
  }
  const targetStatus = parseAttendanceStatus(input.status);

  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .query<
        {
          id: number;
          shift_id: number;
          volunteer_id: number;
          status: "confirmed" | "waitlisted" | "cancelled" | "checked_in" | "no_show";
          event_id: number;
          event_status: "published" | "cancelled";
          start_at: string;
          end_at: string;
          capacity: number;
          full_name: string;
        },
        [number]
      >(
        `SELECT
           sg.id,
           sg.shift_id,
           sg.volunteer_id,
           sg.status,
           s.event_id,
           e.status AS event_status,
           s.start_at,
           s.end_at,
           s.capacity,
           v.full_name
         FROM signups sg
         JOIN shifts s ON s.id = sg.shift_id
         JOIN events e ON e.id = s.event_id
         JOIN volunteers v ON v.id = sg.volunteer_id
         WHERE sg.id = ?`,
      )
      .get(input.signupId);

    if (!row) {
      throw new RosterError("SIGNUP_NOT_FOUND", 404, "Signup not found.");
    }

    if (row.event_status === "cancelled") {
      throw new RosterError(
        "EVENT_CANCELLED",
        409,
        "Cannot record attendance for a cancelled event.",
      );
    }

    if (row.status === "waitlisted" || row.status === "cancelled") {
      throw new RosterError(
        "INVALID_ATTENDANCE_TRANSITION",
        409,
        "Attendance can only be recorded for confirmed, checked-in, or no-show signups.",
      );
    }

    if (row.status === targetStatus) {
      db.exec("COMMIT");
      return {
        signupId: row.id,
        shiftId: row.shift_id,
        eventId: row.event_id,
        volunteerId: row.volunteer_id,
        volunteerName: row.full_name,
        previousStatus: row.status,
        status: targetStatus,
        changed: false,
      };
    }

    // Reinstating a no_show back to confirmed or checked_in must preserve
    // uniqueness, shift capacity cap, and non-overlapping shift invariants.
    if (
      row.status === "no_show" &&
      (targetStatus === "confirmed" || targetStatus === "checked_in")
    ) {
      const duplicate = db
        .query<{ id: number }, [number, number, number]>(
          `SELECT id
           FROM signups
           WHERE shift_id = ?
             AND volunteer_id = ?
             AND id != ?
             AND status IN ('confirmed', 'waitlisted', 'checked_in')
           LIMIT 1`,
        )
        .get(row.shift_id, row.volunteer_id, row.id);

      if (duplicate) {
        throw new RosterError(
          "ALREADY_SIGNED_UP",
          409,
          "Cannot reinstate this no-show because the volunteer already has an active signup for this shift.",
        );
      }

      const activeCountRow = db
        .query<{ cnt: number }, [number]>(
          `SELECT COUNT(*) AS cnt
           FROM signups
           WHERE shift_id = ?
             AND status IN ('confirmed', 'checked_in')`,
        )
        .get(row.shift_id);

      if ((activeCountRow?.cnt ?? 0) >= row.capacity) {
        throw new RosterError(
          "CAPACITY_TOO_LOW",
          409,
          "Cannot reinstate this volunteer because the shift is already at full capacity.",
        );
      }

      const conflict = findOverlappingConfirmedShift(
        db,
        row.volunteer_id,
        row.start_at,
        row.end_at,
        row.shift_id,
      );
      if (conflict) {
        throw new RosterError(
          "SHIFT_OVERLAP",
          409,
          `Cannot reinstate this volunteer because it overlaps with their active shift "${conflict.role_name}" (${conflict.event_title}).`,
        );
      }
    }

    const now = new Date().toISOString();
    db.query("UPDATE signups SET status = ?, updated_at = ? WHERE id = ?").run(
      targetStatus,
      now,
      row.id,
    );

    db.exec("COMMIT");

    return {
      signupId: row.id,
      shiftId: row.shift_id,
      eventId: row.event_id,
      volunteerId: row.volunteer_id,
      volunteerName: row.full_name,
      previousStatus: row.status,
      status: targetStatus,
      changed: true,
    };
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Already rolled back
    }
    throw err;
  }
}

export function getVerifiedHoursLog(db: Database, filter: HoursLogFilter = {}): HoursLogOverview {
  const q = filter.q?.trim().toLowerCase() ?? "";
  const eventId =
    filter.eventId !== undefined && Number.isInteger(filter.eventId) && filter.eventId > 0
      ? filter.eventId
      : undefined;

  const events = db
    .query<HoursLogEventOption, []>(
      `SELECT id, title
       FROM events
       ORDER BY id DESC`,
    )
    .all();

  const rows = db
    .query<
      {
        signup_id: number;
        shift_id: number;
        event_id: number;
        event_title: string;
        event_slug: string;
        role_name: string;
        start_at: string;
        end_at: string;
        checked_in_at: string;
        volunteer_id: number;
        full_name: string;
        email: string;
        skills: string;
      },
      []
    >(
      `SELECT
         sg.id AS signup_id,
         s.id AS shift_id,
         e.id AS event_id,
         e.title AS event_title,
         e.slug AS event_slug,
         s.role_name,
         s.start_at,
         s.end_at,
         sg.updated_at AS checked_in_at,
         v.id AS volunteer_id,
         v.full_name,
         v.email,
         v.skills
       FROM signups sg
       JOIN shifts s ON s.id = sg.shift_id
       JOIN events e ON e.id = s.event_id
       JOIN volunteers v ON v.id = sg.volunteer_id
       WHERE sg.status = 'checked_in'
       ORDER BY s.start_at DESC, sg.id DESC`,
    )
    .all();

  const byVolunteer = new Map<number, VolunteerHoursSummary>();
  let totalVerifiedHours = 0;
  let totalCheckedInShifts = 0;

  for (const r of rows) {
    if (eventId !== undefined && r.event_id !== eventId) {
      continue;
    }
    if (q !== "") {
      const hay =
        `${r.full_name} ${r.email} ${r.skills} ${r.event_title} ${r.role_name}`.toLowerCase();
      if (!hay.includes(q)) {
        continue;
      }
    }

    const durationHours = shiftDurationHours(r.start_at, r.end_at);
    const entry: VerifiedHoursEntry = {
      signupId: r.signup_id,
      shiftId: r.shift_id,
      eventId: r.event_id,
      eventTitle: r.event_title,
      eventSlug: r.event_slug,
      roleName: r.role_name,
      startAt: r.start_at,
      endAt: r.end_at,
      durationHours,
      checkedInAt: r.checked_in_at,
    };

    const existing = byVolunteer.get(r.volunteer_id);
    if (existing) {
      existing.checkedInShiftCount += 1;
      existing.verifiedHours = roundHours(existing.verifiedHours + durationHours);
      existing.entries.push(entry);
    } else {
      byVolunteer.set(r.volunteer_id, {
        volunteerId: r.volunteer_id,
        fullName: r.full_name,
        email: r.email,
        skills: r.skills,
        checkedInShiftCount: 1,
        verifiedHours: roundHours(durationHours),
        entries: [entry],
      });
    }

    totalVerifiedHours += durationHours;
    totalCheckedInShifts += 1;
  }

  const volunteers = Array.from(byVolunteer.values()).sort((a, b) => {
    if (b.verifiedHours !== a.verifiedHours) {
      return b.verifiedHours - a.verifiedHours;
    }
    if (b.checkedInShiftCount !== a.checkedInShiftCount) {
      return b.checkedInShiftCount - a.checkedInShiftCount;
    }
    return a.fullName.localeCompare(b.fullName);
  });

  return {
    totalVerifiedHours: roundHours(totalVerifiedHours),
    totalCheckedInShifts,
    volunteerCount: volunteers.length,
    events,
    volunteers,
  };
}

export function getVolunteerVerifiedHours(
  db: Database,
  volunteerId: number,
): { verifiedHours: number; checkedInCount: number } {
  const rows = db
    .query<{ start_at: string; end_at: string }, [number]>(
      `SELECT s.start_at, s.end_at
       FROM signups sg
       JOIN shifts s ON s.id = sg.shift_id
       WHERE sg.volunteer_id = ?
         AND sg.status = 'checked_in'`,
    )
    .all(volunteerId);

  let hours = 0;
  for (const r of rows) {
    hours += shiftDurationHours(r.start_at, r.end_at);
  }
  return {
    verifiedHours: roundHours(hours),
    checkedInCount: rows.length,
  };
}
