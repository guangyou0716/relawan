import type { Database } from "bun:sqlite";
import { formatShiftDate, formatShiftTimeRange, shiftDurationHours } from "./roster.ts";

export type RosterErrorCode =
  | "VALIDATION_ERROR"
  | "SHIFT_NOT_FOUND"
  | "EVENT_CANCELLED"
  | "ALREADY_SIGNED_UP"
  | "SHIFT_OVERLAP"
  | "SIGNUP_NOT_FOUND"
  | "ALREADY_CANCELLED"
  | "CANNOT_CANCEL_ATTENDED"
  | "EVENT_NOT_FOUND"
  | "DUPLICATE_SLUG"
  | "CAPACITY_TOO_LOW"
  | "SHIFT_HAS_SIGNUPS"
  | "INVALID_ATTENDANCE_TRANSITION";

export class RosterError extends Error {
  readonly code: RosterErrorCode;
  readonly httpStatus: 400 | 404 | 409;

  constructor(code: RosterErrorCode, httpStatus: 400 | 404 | 409, message: string) {
    super(message);
    this.name = "RosterError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface SignUpInput {
  shiftId: number;
  fullName: string;
  email: string;
  skills?: string;
}

export interface SignUpResult {
  signupId: number;
  status: "confirmed" | "waitlisted";
  waitlistPosition: number | null;
  shiftId: number;
  eventSlug: string;
  roleName: string;
  volunteerId: number;
  volunteerEmail: string;
}

export interface PromotedSignup {
  signupId: number;
  volunteerId: number;
  volunteerName: string;
  volunteerEmail: string;
}

export interface CancelSignupInput {
  signupId: number;
  email: string;
}

export interface CancelSignupResult {
  cancelledSignupId: number;
  previousStatus: "confirmed" | "waitlisted";
  shiftId: number;
  promoted: PromotedSignup | null;
  skippedConflictCount: number;
}

export interface VolunteerProfile {
  id: number;
  fullName: string;
  email: string;
  skills: string;
}

export interface VolunteerSignupView {
  id: number;
  shiftId: number;
  eventSlug: string;
  eventTitle: string;
  eventLocation: string;
  roleName: string;
  startAt: string;
  endAt: string;
  durationHours: number;
  status: "confirmed" | "waitlisted" | "cancelled" | "checked_in" | "no_show";
  waitlistPosition: number | null;
  createdAt: string;
}

export interface VolunteerSignupsResult {
  volunteer: VolunteerProfile | null;
  signups: VolunteerSignupView[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateEmail(raw: string): string {
  const email = normalizeEmail(raw);
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    throw new RosterError("VALIDATION_ERROR", 400, "Please enter a valid email address.");
  }
  return email;
}

export function windowsOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  const aStartMs = Date.parse(aStart);
  const aEndMs = Date.parse(aEnd);
  const bStartMs = Date.parse(bStart);
  const bEndMs = Date.parse(bEnd);
  if (
    Number.isNaN(aStartMs) ||
    Number.isNaN(aEndMs) ||
    Number.isNaN(bStartMs) ||
    Number.isNaN(bEndMs)
  ) {
    return aStart < bEnd && aEnd > bStart;
  }
  return aStartMs < bEndMs && aEndMs > bStartMs;
}

interface ActiveShiftWindow {
  shift_id: number;
  role_name: string;
  event_title: string;
  start_at: string;
  end_at: string;
}

export function findOverlappingConfirmedShift(
  db: Database,
  volunteerId: number,
  targetStartAt: string,
  targetEndAt: string,
  excludeShiftId: number,
): ActiveShiftWindow | null {
  const activeShifts = db
    .query<ActiveShiftWindow, [number, number]>(
      `SELECT
         s.id AS shift_id,
         s.role_name,
         e.title AS event_title,
         s.start_at,
         s.end_at
       FROM signups sg
       JOIN shifts s ON s.id = sg.shift_id
       JOIN events e ON e.id = s.event_id
       WHERE sg.volunteer_id = ?
         AND sg.status IN ('confirmed', 'checked_in')
         AND s.id != ?
       ORDER BY s.start_at ASC`,
    )
    .all(volunteerId, excludeShiftId);

  for (const row of activeShifts) {
    if (windowsOverlap(row.start_at, row.end_at, targetStartAt, targetEndAt)) {
      return row;
    }
  }
  return null;
}

export interface WaitlistPromotionResult {
  promoted: PromotedSignup[];
  skippedConflictCount: number;
}

export function promoteWaitlistForShift(
  db: Database,
  shiftId: number,
  startAt: string,
  endAt: string,
  capacity: number,
  now: string,
): WaitlistPromotionResult {
  const confirmedRow = db
    .query<{ cnt: number }, [number]>(
      `SELECT COUNT(*) AS cnt
       FROM signups
       WHERE shift_id = ? AND status IN ('confirmed', 'checked_in')`,
    )
    .get(shiftId);
  let currentConfirmed = confirmedRow?.cnt ?? 0;

  const promoted: PromotedSignup[] = [];
  let skippedConflictCount = 0;

  if (currentConfirmed >= capacity) {
    return { promoted, skippedConflictCount };
  }

  const candidates = db
    .query<
      {
        signup_id: number;
        volunteer_id: number;
        full_name: string;
        email: string;
      },
      [number]
    >(
      `SELECT
         sg.id AS signup_id,
         v.id AS volunteer_id,
         v.full_name,
         v.email
       FROM signups sg
       JOIN volunteers v ON v.id = sg.volunteer_id
       WHERE sg.shift_id = ? AND sg.status = 'waitlisted'
       ORDER BY sg.created_at ASC, sg.id ASC`,
    )
    .all(shiftId);

  for (const candidate of candidates) {
    if (currentConfirmed >= capacity) {
      break;
    }
    const conflict = findOverlappingConfirmedShift(
      db,
      candidate.volunteer_id,
      startAt,
      endAt,
      shiftId,
    );
    if (conflict) {
      skippedConflictCount += 1;
      continue;
    }

    db.query("UPDATE signups SET status = 'confirmed', updated_at = ? WHERE id = ?").run(
      now,
      candidate.signup_id,
    );
    currentConfirmed += 1;
    promoted.push({
      signupId: candidate.signup_id,
      volunteerId: candidate.volunteer_id,
      volunteerName: candidate.full_name,
      volunteerEmail: candidate.email,
    });
  }

  return { promoted, skippedConflictCount };
}

function computeWaitlistPosition(db: Database, shiftId: number, signupId: number): number {
  const target = db
    .query<{ created_at: string }, [number]>("SELECT created_at FROM signups WHERE id = ?")
    .get(signupId);
  if (!target) {
    return 1;
  }
  const ahead = db
    .query<{ cnt: number }, [number, string, string, number]>(
      `SELECT COUNT(*) AS cnt
       FROM signups
       WHERE shift_id = ?
         AND status = 'waitlisted'
         AND (created_at < ? OR (created_at = ? AND id < ?))`,
    )
    .get(shiftId, target.created_at, target.created_at, signupId);
  return (ahead?.cnt ?? 0) + 1;
}

export function signUpForShift(db: Database, input: SignUpInput): SignUpResult {
  if (!Number.isInteger(input.shiftId) || input.shiftId <= 0) {
    throw new RosterError("SHIFT_NOT_FOUND", 404, "Shift not found.");
  }

  const fullName = input.fullName.trim();
  if (fullName.length < 2 || fullName.length > 120) {
    throw new RosterError(
      "VALIDATION_ERROR",
      400,
      "Full name must be between 2 and 120 characters.",
    );
  }

  const email = validateEmail(input.email);
  const skills = (input.skills ?? "").trim();
  if (skills.length > 240) {
    throw new RosterError("VALIDATION_ERROR", 400, "Skills note must be 240 characters or fewer.");
  }

  const tx = db.transaction((): SignUpResult => {
    const shift = db
      .query<
        {
          id: number;
          role_name: string;
          start_at: string;
          end_at: string;
          capacity: number;
          event_slug: string;
          event_status: "published" | "cancelled";
        },
        [number]
      >(
        `SELECT
           s.id,
           s.role_name,
           s.start_at,
           s.end_at,
           s.capacity,
           e.slug AS event_slug,
           e.status AS event_status
         FROM shifts s
         JOIN events e ON e.id = s.event_id
         WHERE s.id = ?`,
      )
      .get(input.shiftId);

    if (!shift) {
      throw new RosterError("SHIFT_NOT_FOUND", 404, "Shift not found.");
    }
    if (shift.event_status !== "published") {
      throw new RosterError(
        "EVENT_CANCELLED",
        409,
        "This event has been cancelled and is no longer accepting sign-ups.",
      );
    }

    const now = new Date().toISOString();

    const volunteer = db
      .query<{ id: number; email: string }, [string, string, string, string]>(
        `INSERT INTO volunteers (full_name, email, skills, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(email) DO UPDATE SET
           full_name = excluded.full_name,
           skills = CASE WHEN excluded.skills != '' THEN excluded.skills ELSE volunteers.skills END
         RETURNING id, email`,
      )
      .get(fullName, email, skills, now);

    if (!volunteer) {
      throw new Error("Failed to upsert volunteer record");
    }

    const existing = db
      .query<{ id: number; status: string }, [number, number]>(
        `SELECT id, status
         FROM signups
         WHERE shift_id = ?
           AND volunteer_id = ?
           AND status IN ('confirmed', 'waitlisted', 'checked_in')`,
      )
      .get(shift.id, volunteer.id);

    if (existing) {
      throw new RosterError(
        "ALREADY_SIGNED_UP",
        409,
        `You already have an active (${existing.status.replace("_", " ")}) signup for this shift.`,
      );
    }

    const overlap = findOverlappingConfirmedShift(
      db,
      volunteer.id,
      shift.start_at,
      shift.end_at,
      shift.id,
    );
    if (overlap) {
      const when = `${formatShiftDate(overlap.start_at)} ${formatShiftTimeRange(overlap.start_at, overlap.end_at)}`;
      throw new RosterError(
        "SHIFT_OVERLAP",
        409,
        `This shift overlaps with your confirmed ${overlap.role_name} shift at ${overlap.event_title} (${when}).`,
      );
    }

    const confirmedRow = db
      .query<{ cnt: number }, [number]>(
        `SELECT COUNT(*) AS cnt
         FROM signups
         WHERE shift_id = ? AND status IN ('confirmed', 'checked_in')`,
      )
      .get(shift.id);
    const confirmedCount = confirmedRow?.cnt ?? 0;

    const status: "confirmed" | "waitlisted" =
      confirmedCount < shift.capacity ? "confirmed" : "waitlisted";

    const inserted = db
      .query<{ id: number }, [number, number, string, string, string]>(
        `INSERT INTO signups (shift_id, volunteer_id, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .get(shift.id, volunteer.id, status, now, now);

    if (!inserted) {
      throw new Error("Failed to insert signup record");
    }

    const waitlistPosition =
      status === "waitlisted" ? computeWaitlistPosition(db, shift.id, inserted.id) : null;

    return {
      signupId: inserted.id,
      status,
      waitlistPosition,
      shiftId: shift.id,
      eventSlug: shift.event_slug,
      roleName: shift.role_name,
      volunteerId: volunteer.id,
      volunteerEmail: volunteer.email,
    };
  });

  return tx.immediate();
}

export function cancelSignup(db: Database, input: CancelSignupInput): CancelSignupResult {
  if (!Number.isInteger(input.signupId) || input.signupId <= 0) {
    throw new RosterError("SIGNUP_NOT_FOUND", 404, "Signup not found.");
  }
  const email = validateEmail(input.email);

  const tx = db.transaction((): CancelSignupResult => {
    const row = db
      .query<
        {
          id: number;
          shift_id: number;
          status: "confirmed" | "waitlisted" | "cancelled" | "checked_in" | "no_show";
          volunteer_email: string;
          start_at: string;
          end_at: string;
          capacity: number;
        },
        [number]
      >(
        `SELECT
           sg.id,
           sg.shift_id,
           sg.status,
           v.email AS volunteer_email,
           s.start_at,
           s.end_at,
           s.capacity
         FROM signups sg
         JOIN volunteers v ON v.id = sg.volunteer_id
         JOIN shifts s ON s.id = sg.shift_id
         WHERE sg.id = ?`,
      )
      .get(input.signupId);

    if (!row || row.volunteer_email !== email) {
      throw new RosterError("SIGNUP_NOT_FOUND", 404, "Signup not found for this email address.");
    }

    if (row.status === "cancelled") {
      throw new RosterError("ALREADY_CANCELLED", 409, "This signup has already been cancelled.");
    }

    if (row.status === "checked_in" || row.status === "no_show") {
      throw new RosterError(
        "CANNOT_CANCEL_ATTENDED",
        409,
        "Attendance has already been recorded for this shift, so it can no longer be cancelled.",
      );
    }

    const previousStatus = row.status;
    const now = new Date().toISOString();

    db.query("UPDATE signups SET status = 'cancelled', updated_at = ? WHERE id = ?").run(
      now,
      row.id,
    );

    let promoted: PromotedSignup | null = null;
    let skippedConflictCount = 0;

    if (previousStatus === "confirmed") {
      const promoResult = promoteWaitlistForShift(
        db,
        row.shift_id,
        row.start_at,
        row.end_at,
        row.capacity,
        now,
      );
      promoted = promoResult.promoted[0] ?? null;
      skippedConflictCount = promoResult.skippedConflictCount;
    }

    return {
      cancelledSignupId: row.id,
      previousStatus,
      shiftId: row.shift_id,
      promoted,
      skippedConflictCount,
    };
  });

  return tx.immediate();
}

export function listVolunteerSignups(db: Database, rawEmail: string): VolunteerSignupsResult {
  const email = validateEmail(rawEmail);
  const volunteerRow = db
    .query<{ id: number; full_name: string; email: string; skills: string }, [string]>(
      "SELECT id, full_name, email, skills FROM volunteers WHERE email = ?",
    )
    .get(email);

  if (!volunteerRow) {
    return { volunteer: null, signups: [] };
  }

  const rows = db
    .query<
      {
        id: number;
        shift_id: number;
        event_slug: string;
        event_title: string;
        event_location: string;
        role_name: string;
        start_at: string;
        end_at: string;
        status: VolunteerSignupView["status"];
        created_at: string;
      },
      [number]
    >(
      `SELECT
         sg.id,
         sg.shift_id,
         e.slug AS event_slug,
         e.title AS event_title,
         e.location AS event_location,
         s.role_name,
         s.start_at,
         s.end_at,
         sg.status,
         sg.created_at
       FROM signups sg
       JOIN shifts s ON s.id = sg.shift_id
       JOIN events e ON e.id = s.event_id
       WHERE sg.volunteer_id = ?
       ORDER BY
         CASE sg.status
           WHEN 'confirmed' THEN 0
           WHEN 'checked_in' THEN 1
           WHEN 'waitlisted' THEN 2
           WHEN 'cancelled' THEN 3
           ELSE 4
         END ASC,
         s.start_at ASC,
         sg.id DESC`,
    )
    .all(volunteerRow.id);

  const signups: VolunteerSignupView[] = rows.map((r) => ({
    id: r.id,
    shiftId: r.shift_id,
    eventSlug: r.event_slug,
    eventTitle: r.event_title,
    eventLocation: r.event_location,
    roleName: r.role_name,
    startAt: r.start_at,
    endAt: r.end_at,
    durationHours: shiftDurationHours(r.start_at, r.end_at),
    status: r.status,
    waitlistPosition:
      r.status === "waitlisted" ? computeWaitlistPosition(db, r.shift_id, r.id) : null,
    createdAt: r.created_at,
  }));

  return {
    volunteer: {
      id: volunteerRow.id,
      fullName: volunteerRow.full_name,
      email: volunteerRow.email,
      skills: volunteerRow.skills,
    },
    signups,
  };
}
