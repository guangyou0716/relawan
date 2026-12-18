import type { Database } from "bun:sqlite";
import { formatShiftDate, formatShiftTimeRange, shiftDurationHours } from "./roster.ts";
import {
  type PromotedSignup,
  RosterError,
  findOverlappingConfirmedShift,
  promoteWaitlistForShift,
} from "./signups.ts";

export interface CoordinatorShiftView {
  id: number;
  eventId: number;
  roleName: string;
  startAt: string;
  endAt: string;
  date: string;
  startTime: string;
  endTime: string;
  capacity: number;
  notes: string;
  confirmedCount: number;
  checkedInCount: number;
  waitlistedCount: number;
  activeSignupCount: number;
  durationHours: number;
  canDelete: boolean;
}

export interface CoordinatorEventView {
  id: number;
  slug: string;
  title: string;
  organiser: string;
  location: string;
  summary: string;
  status: "published" | "cancelled";
  createdAt: string;
  shifts: CoordinatorShiftView[];
  totalCapacity: number;
  totalConfirmed: number;
  totalWaitlisted: number;
}

export interface CoordinatorShiftDetail {
  shift: CoordinatorShiftView;
  event: {
    id: number;
    slug: string;
    title: string;
    status: "published" | "cancelled";
  };
}

export interface CreateEventInput {
  title: string;
  slug?: string;
  organiser: string;
  location: string;
  summary: string;
}

export interface UpdateEventInput {
  title: string;
  organiser: string;
  location: string;
  summary: string;
  status: "published" | "cancelled";
}

export interface ShiftInput {
  roleName: string;
  date: string;
  startTime: string;
  endTime: string;
  capacity: number;
  notes?: string;
}

export interface UpdateShiftResult {
  shiftId: number;
  eventId: number;
  promoted: PromotedSignup[];
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72)
    .replace(/-+$/g, "");
  return base;
}

export function buildMytIsoTimestamp(dateStr: string, timeStr: string): string {
  const dMatch = DATE_RE.exec(dateStr.trim());
  if (!dMatch) {
    throw new RosterError("VALIDATION_ERROR", 400, "Date must be in YYYY-MM-DD format.");
  }
  const year = Number(dMatch[1]);
  const month = Number(dMatch[2]);
  const day = Number(dMatch[3]);
  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    throw new RosterError("VALIDATION_ERROR", 400, "Please enter a valid calendar date.");
  }

  const tMatch = TIME_RE.exec(timeStr.trim());
  if (!tMatch) {
    throw new RosterError("VALIDATION_ERROR", 400, "Time must be in 24-hour HH:MM format.");
  }

  return `${dMatch[1]}-${dMatch[2]}-${dMatch[3]}T${tMatch[1]}:${tMatch[2]}:00+08:00`;
}

export function extractDateAndTime(iso: string): { date: string; time: string } {
  return {
    date: iso.slice(0, 10),
    time: iso.slice(11, 16),
  };
}

interface RawCoordinatorShiftRow {
  id: number;
  event_id: number;
  role_name: string;
  start_at: string;
  end_at: string;
  capacity: number;
  notes: string;
  confirmed_count: number;
  checked_in_count: number;
  waitlisted_count: number;
}

function toCoordinatorShiftView(row: RawCoordinatorShiftRow): CoordinatorShiftView {
  const start = extractDateAndTime(row.start_at);
  const end = extractDateAndTime(row.end_at);
  const activeSignupCount = row.confirmed_count + row.waitlisted_count;
  return {
    id: row.id,
    eventId: row.event_id,
    roleName: row.role_name,
    startAt: row.start_at,
    endAt: row.end_at,
    date: start.date,
    startTime: start.time,
    endTime: end.time,
    capacity: row.capacity,
    notes: row.notes,
    confirmedCount: row.confirmed_count,
    checkedInCount: row.checked_in_count,
    waitlistedCount: row.waitlisted_count,
    activeSignupCount,
    durationHours: shiftDurationHours(row.start_at, row.end_at),
    canDelete: activeSignupCount === 0,
  };
}

function validateEventTextFields(input: {
  title: string;
  organiser: string;
  location: string;
  summary: string;
}): { title: string; organiser: string; location: string; summary: string } {
  const title = input.title.trim();
  const organiser = input.organiser.trim();
  const location = input.location.trim();
  const summary = input.summary.trim();

  if (title.length < 3 || title.length > 140) {
    throw new RosterError(
      "VALIDATION_ERROR",
      400,
      "Event title must be between 3 and 140 characters.",
    );
  }
  if (organiser.length < 2 || organiser.length > 120) {
    throw new RosterError(
      "VALIDATION_ERROR",
      400,
      "Organiser name must be between 2 and 120 characters.",
    );
  }
  if (location.length < 2 || location.length > 140) {
    throw new RosterError(
      "VALIDATION_ERROR",
      400,
      "Location must be between 2 and 140 characters.",
    );
  }
  if (summary.length < 5 || summary.length > 500) {
    throw new RosterError(
      "VALIDATION_ERROR",
      400,
      "Event summary must be between 5 and 500 characters.",
    );
  }
  return { title, organiser, location, summary };
}

function validateShiftFields(input: ShiftInput): {
  roleName: string;
  startAt: string;
  endAt: string;
  capacity: number;
  notes: string;
} {
  const roleName = input.roleName.trim();
  if (roleName.length < 2 || roleName.length > 80) {
    throw new RosterError(
      "VALIDATION_ERROR",
      400,
      "Shift role name must be between 2 and 80 characters.",
    );
  }

  const startAt = buildMytIsoTimestamp(input.date, input.startTime);
  const endAt = buildMytIsoTimestamp(input.date, input.endTime);
  if (Date.parse(endAt) <= Date.parse(startAt)) {
    throw new RosterError(
      "VALIDATION_ERROR",
      400,
      "Shift end time must be later than the start time.",
    );
  }

  if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 500) {
    throw new RosterError(
      "VALIDATION_ERROR",
      400,
      "Shift capacity must be a whole number between 1 and 500.",
    );
  }

  const notes = (input.notes ?? "").trim();
  if (notes.length > 300) {
    throw new RosterError("VALIDATION_ERROR", 400, "Shift notes must be 300 characters or fewer.");
  }

  return { roleName, startAt, endAt, capacity: input.capacity, notes };
}

export function listCoordinatorEvents(db: Database): CoordinatorEventView[] {
  const eventRows = db
    .query<
      {
        id: number;
        slug: string;
        title: string;
        organiser: string;
        location: string;
        summary: string;
        status: "published" | "cancelled";
        created_at: string;
      },
      []
    >(
      `SELECT id, slug, title, organiser, location, summary, status, created_at
       FROM events
       ORDER BY CASE status WHEN 'published' THEN 0 ELSE 1 END ASC, id DESC`,
    )
    .all();

  const shiftRows = db
    .query<RawCoordinatorShiftRow, []>(
      `SELECT
         s.id,
         s.event_id,
         s.role_name,
         s.start_at,
         s.end_at,
         s.capacity,
         s.notes,
         COALESCE(SUM(CASE WHEN sg.status IN ('confirmed', 'checked_in') THEN 1 ELSE 0 END), 0) AS confirmed_count,
         COALESCE(SUM(CASE WHEN sg.status = 'checked_in' THEN 1 ELSE 0 END), 0) AS checked_in_count,
         COALESCE(SUM(CASE WHEN sg.status = 'waitlisted' THEN 1 ELSE 0 END), 0) AS waitlisted_count
       FROM shifts s
       LEFT JOIN signups sg ON sg.shift_id = s.id
       GROUP BY s.id
       ORDER BY s.start_at ASC, s.id ASC`,
    )
    .all();

  const shiftsByEvent = new Map<number, CoordinatorShiftView[]>();
  for (const row of shiftRows) {
    const view = toCoordinatorShiftView(row);
    const list = shiftsByEvent.get(row.event_id) ?? [];
    list.push(view);
    shiftsByEvent.set(row.event_id, list);
  }

  return eventRows.map((ev) => {
    const shifts = shiftsByEvent.get(ev.id) ?? [];
    return {
      id: ev.id,
      slug: ev.slug,
      title: ev.title,
      organiser: ev.organiser,
      location: ev.location,
      summary: ev.summary,
      status: ev.status,
      createdAt: ev.created_at,
      shifts,
      totalCapacity: shifts.reduce((acc, s) => acc + s.capacity, 0),
      totalConfirmed: shifts.reduce((acc, s) => acc + s.confirmedCount, 0),
      totalWaitlisted: shifts.reduce((acc, s) => acc + s.waitlistedCount, 0),
    };
  });
}

export function getCoordinatorEventById(
  db: Database,
  eventId: number,
): CoordinatorEventView | null {
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return null;
  }
  const ev = db
    .query<
      {
        id: number;
        slug: string;
        title: string;
        organiser: string;
        location: string;
        summary: string;
        status: "published" | "cancelled";
        created_at: string;
      },
      [number]
    >(
      `SELECT id, slug, title, organiser, location, summary, status, created_at
       FROM events
       WHERE id = ?`,
    )
    .get(eventId);

  if (!ev) {
    return null;
  }

  const shiftRows = db
    .query<RawCoordinatorShiftRow, [number]>(
      `SELECT
         s.id,
         s.event_id,
         s.role_name,
         s.start_at,
         s.end_at,
         s.capacity,
         s.notes,
         COALESCE(SUM(CASE WHEN sg.status IN ('confirmed', 'checked_in') THEN 1 ELSE 0 END), 0) AS confirmed_count,
         COALESCE(SUM(CASE WHEN sg.status = 'checked_in' THEN 1 ELSE 0 END), 0) AS checked_in_count,
         COALESCE(SUM(CASE WHEN sg.status = 'waitlisted' THEN 1 ELSE 0 END), 0) AS waitlisted_count
       FROM shifts s
       LEFT JOIN signups sg ON sg.shift_id = s.id
       WHERE s.event_id = ?
       GROUP BY s.id
       ORDER BY s.start_at ASC, s.id ASC`,
    )
    .all(eventId);

  const shifts = shiftRows.map(toCoordinatorShiftView);

  return {
    id: ev.id,
    slug: ev.slug,
    title: ev.title,
    organiser: ev.organiser,
    location: ev.location,
    summary: ev.summary,
    status: ev.status,
    createdAt: ev.created_at,
    shifts,
    totalCapacity: shifts.reduce((acc, s) => acc + s.capacity, 0),
    totalConfirmed: shifts.reduce((acc, s) => acc + s.confirmedCount, 0),
    totalWaitlisted: shifts.reduce((acc, s) => acc + s.waitlistedCount, 0),
  };
}

export function getCoordinatorShiftById(
  db: Database,
  shiftId: number,
): CoordinatorShiftDetail | null {
  if (!Number.isInteger(shiftId) || shiftId <= 0) {
    return null;
  }
  const row = db
    .query<
      RawCoordinatorShiftRow & {
        event_slug: string;
        event_title: string;
        event_status: "published" | "cancelled";
      },
      [number]
    >(
      `SELECT
         s.id,
         s.event_id,
         s.role_name,
         s.start_at,
         s.end_at,
         s.capacity,
         s.notes,
         COALESCE(SUM(CASE WHEN sg.status IN ('confirmed', 'checked_in') THEN 1 ELSE 0 END), 0) AS confirmed_count,
         COALESCE(SUM(CASE WHEN sg.status = 'checked_in' THEN 1 ELSE 0 END), 0) AS checked_in_count,
         COALESCE(SUM(CASE WHEN sg.status = 'waitlisted' THEN 1 ELSE 0 END), 0) AS waitlisted_count,
         e.slug AS event_slug,
         e.title AS event_title,
         e.status AS event_status
       FROM shifts s
       JOIN events e ON e.id = s.event_id
       LEFT JOIN signups sg ON sg.shift_id = s.id
       WHERE s.id = ?
       GROUP BY s.id`,
    )
    .get(shiftId);

  if (!row) {
    return null;
  }

  return {
    shift: toCoordinatorShiftView(row),
    event: {
      id: row.event_id,
      slug: row.event_slug,
      title: row.event_title,
      status: row.event_status,
    },
  };
}

export function createEvent(db: Database, input: CreateEventInput): { id: number; slug: string } {
  const fields = validateEventTextFields(input);
  const rawSlug = (input.slug ?? "").trim().toLowerCase();
  const slug = rawSlug.length > 0 ? rawSlug : slugifyTitle(fields.title);

  if (slug.length < 3 || slug.length > 80 || !SLUG_RE.test(slug)) {
    throw new RosterError(
      "VALIDATION_ERROR",
      400,
      "URL slug must be 3–80 lowercase letters, numbers, or hyphens (e.g. penang-food-drive).",
    );
  }

  const tx = db.transaction((): { id: number; slug: string } => {
    const existing = db
      .query<{ id: number }, [string]>("SELECT id FROM events WHERE slug = ?")
      .get(slug);
    if (existing) {
      throw new RosterError(
        "DUPLICATE_SLUG",
        409,
        `An event with URL slug "${slug}" already exists. Please choose a different slug.`,
      );
    }

    const now = new Date().toISOString();
    const inserted = db
      .query<{ id: number; slug: string }, [string, string, string, string, string, string]>(
        `INSERT INTO events (slug, title, organiser, location, summary, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'published', ?)
         RETURNING id, slug`,
      )
      .get(slug, fields.title, fields.organiser, fields.location, fields.summary, now);

    if (!inserted) {
      throw new Error("Failed to insert event");
    }
    return inserted;
  });

  return tx.immediate();
}

export function updateEvent(db: Database, eventId: number, input: UpdateEventInput): void {
  if (!Number.isInteger(eventId) || eventId <= 0) {
    throw new RosterError("EVENT_NOT_FOUND", 404, "Event not found.");
  }
  const fields = validateEventTextFields(input);
  if (input.status !== "published" && input.status !== "cancelled") {
    throw new RosterError("VALIDATION_ERROR", 400, "Event status must be published or cancelled.");
  }

  const tx = db.transaction(() => {
    const existing = db
      .query<{ id: number }, [number]>("SELECT id FROM events WHERE id = ?")
      .get(eventId);
    if (!existing) {
      throw new RosterError("EVENT_NOT_FOUND", 404, "Event not found.");
    }

    db.query(
      `UPDATE events
       SET title = ?, organiser = ?, location = ?, summary = ?, status = ?
       WHERE id = ?`,
    ).run(fields.title, fields.organiser, fields.location, fields.summary, input.status, eventId);
  });

  tx.immediate();
}

export function setEventStatus(
  db: Database,
  eventId: number,
  status: "published" | "cancelled",
): void {
  if (!Number.isInteger(eventId) || eventId <= 0) {
    throw new RosterError("EVENT_NOT_FOUND", 404, "Event not found.");
  }
  if (status !== "published" && status !== "cancelled") {
    throw new RosterError("VALIDATION_ERROR", 400, "Event status must be published or cancelled.");
  }

  const tx = db.transaction(() => {
    const res = db.query("UPDATE events SET status = ? WHERE id = ?").run(status, eventId);
    if (res.changes === 0) {
      throw new RosterError("EVENT_NOT_FOUND", 404, "Event not found.");
    }
  });

  tx.immediate();
}

export function createShift(db: Database, eventId: number, input: ShiftInput): { id: number } {
  if (!Number.isInteger(eventId) || eventId <= 0) {
    throw new RosterError("EVENT_NOT_FOUND", 404, "Event not found.");
  }
  const fields = validateShiftFields(input);

  const tx = db.transaction((): { id: number } => {
    const ev = db
      .query<{ id: number }, [number]>("SELECT id FROM events WHERE id = ?")
      .get(eventId);
    if (!ev) {
      throw new RosterError("EVENT_NOT_FOUND", 404, "Event not found.");
    }

    const inserted = db
      .query<{ id: number }, [number, string, string, string, number, string]>(
        `INSERT INTO shifts (event_id, role_name, start_at, end_at, capacity, notes)
         VALUES (?, ?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .get(eventId, fields.roleName, fields.startAt, fields.endAt, fields.capacity, fields.notes);

    if (!inserted) {
      throw new Error("Failed to insert shift");
    }
    return inserted;
  });

  return tx.immediate();
}

export function updateShift(db: Database, shiftId: number, input: ShiftInput): UpdateShiftResult {
  if (!Number.isInteger(shiftId) || shiftId <= 0) {
    throw new RosterError("SHIFT_NOT_FOUND", 404, "Shift not found.");
  }
  const fields = validateShiftFields(input);

  const tx = db.transaction((): UpdateShiftResult => {
    const existing = db
      .query<
        { id: number; event_id: number; start_at: string; end_at: string; capacity: number },
        [number]
      >("SELECT id, event_id, start_at, end_at, capacity FROM shifts WHERE id = ?")
      .get(shiftId);

    if (!existing) {
      throw new RosterError("SHIFT_NOT_FOUND", 404, "Shift not found.");
    }

    const activeVolunteers = db
      .query<{ volunteer_id: number; full_name: string }, [number]>(
        `SELECT v.id AS volunteer_id, v.full_name
         FROM signups sg
         JOIN volunteers v ON v.id = sg.volunteer_id
         WHERE sg.shift_id = ? AND sg.status IN ('confirmed', 'checked_in')`,
      )
      .all(shiftId);

    if (fields.capacity < activeVolunteers.length) {
      throw new RosterError(
        "CAPACITY_TOO_LOW",
        409,
        `Capacity cannot be reduced below the current ${activeVolunteers.length} confirmed volunteer${activeVolunteers.length === 1 ? "" : "s"}.`,
      );
    }

    if (fields.startAt !== existing.start_at || fields.endAt !== existing.end_at) {
      for (const vol of activeVolunteers) {
        const overlap = findOverlappingConfirmedShift(
          db,
          vol.volunteer_id,
          fields.startAt,
          fields.endAt,
          shiftId,
        );
        if (overlap) {
          const when = `${formatShiftDate(overlap.start_at)} ${formatShiftTimeRange(overlap.start_at, overlap.end_at)}`;
          throw new RosterError(
            "SHIFT_OVERLAP",
            409,
            `New time window conflicts with ${vol.full_name}'s confirmed ${overlap.role_name} shift at ${overlap.event_title} (${when}).`,
          );
        }
      }
    }

    db.query(
      `UPDATE shifts
       SET role_name = ?, start_at = ?, end_at = ?, capacity = ?, notes = ?
       WHERE id = ?`,
    ).run(fields.roleName, fields.startAt, fields.endAt, fields.capacity, fields.notes, shiftId);

    let promoted: PromotedSignup[] = [];
    if (fields.capacity > existing.capacity) {
      const now = new Date().toISOString();
      const promoResult = promoteWaitlistForShift(
        db,
        shiftId,
        fields.startAt,
        fields.endAt,
        fields.capacity,
        now,
      );
      promoted = promoResult.promoted;
    }

    return {
      shiftId,
      eventId: existing.event_id,
      promoted,
    };
  });

  return tx.immediate();
}

export function deleteShift(db: Database, shiftId: number): { eventId: number } {
  if (!Number.isInteger(shiftId) || shiftId <= 0) {
    throw new RosterError("SHIFT_NOT_FOUND", 404, "Shift not found.");
  }

  const tx = db.transaction((): { eventId: number } => {
    const existing = db
      .query<{ id: number; event_id: number }, [number]>(
        "SELECT id, event_id FROM shifts WHERE id = ?",
      )
      .get(shiftId);
    if (!existing) {
      throw new RosterError("SHIFT_NOT_FOUND", 404, "Shift not found.");
    }

    const activeRow = db
      .query<{ cnt: number }, [number]>(
        `SELECT COUNT(*) AS cnt
         FROM signups
         WHERE shift_id = ? AND status IN ('confirmed', 'checked_in', 'waitlisted')`,
      )
      .get(shiftId);
    const activeCount = activeRow?.cnt ?? 0;

    if (activeCount > 0) {
      throw new RosterError(
        "SHIFT_HAS_SIGNUPS",
        409,
        `Cannot delete a shift that still has ${activeCount} active or waitlisted signup${activeCount === 1 ? "" : "s"}.`,
      );
    }

    db.query("DELETE FROM shifts WHERE id = ?").run(shiftId);
    return { eventId: existing.event_id };
  });

  return tx.immediate();
}
