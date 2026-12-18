import type { Database } from "bun:sqlite";

export interface ShiftView {
  id: number;
  eventId: number;
  roleName: string;
  startAt: string;
  endAt: string;
  capacity: number;
  notes: string;
  confirmedCount: number;
  waitlistedCount: number;
  spotsLeft: number;
  durationHours: number;
  availability: "open" | "almost_full" | "waitlist";
}

export interface EventView {
  id: number;
  slug: string;
  title: string;
  organiser: string;
  location: string;
  summary: string;
  status: "published" | "cancelled";
  shifts: ShiftView[];
  totalCapacity: number;
  totalConfirmed: number;
  totalSpotsLeft: number;
  totalWaitlisted: number;
}

export interface BoardFilter {
  q?: string;
  role?: string;
  openOnly?: boolean;
}

export interface BoardSummary {
  eventCount: number;
  shiftCount: number;
  openSpots: number;
  confirmedCount: number;
  waitlistedCount: number;
}

interface RawEventRow {
  id: number;
  slug: string;
  title: string;
  organiser: string;
  location: string;
  summary: string;
  status: "published" | "cancelled";
}

interface RawShiftRow {
  id: number;
  event_id: number;
  role_name: string;
  start_at: string;
  end_at: string;
  capacity: number;
  notes: string;
  confirmed_count: number;
  waitlisted_count: number;
}

export function shiftDurationHours(startAt: string, endAt: string): number {
  const startMs = Date.parse(startAt);
  const endMs = Date.parse(endAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return 0;
  }
  return Math.round(((endMs - startMs) / 3_600_000) * 10) / 10;
}

export function formatShiftDate(iso: string): string {
  const datePart = iso.slice(0, 10);
  const parsed = new Date(`${datePart}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return datePart;
  }
  return new Intl.DateTimeFormat("en-MY", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

export function formatShiftTimeRange(startAt: string, endAt: string): string {
  const startHm = startAt.slice(11, 16);
  const endHm = endAt.slice(11, 16);
  return `${startHm}–${endHm} MYT`;
}

function toShiftView(row: RawShiftRow): ShiftView {
  const spotsLeft = Math.max(0, row.capacity - row.confirmed_count);
  let availability: ShiftView["availability"] = "open";
  if (spotsLeft === 0) {
    availability = "waitlist";
  } else if (spotsLeft <= 2 && row.capacity >= 3) {
    availability = "almost_full";
  }

  return {
    id: row.id,
    eventId: row.event_id,
    roleName: row.role_name,
    startAt: row.start_at,
    endAt: row.end_at,
    capacity: row.capacity,
    notes: row.notes,
    confirmedCount: row.confirmed_count,
    waitlistedCount: row.waitlisted_count,
    spotsLeft,
    durationHours: shiftDurationHours(row.start_at, row.end_at),
    availability,
  };
}

export function listDistinctRoles(db: Database): string[] {
  const rows = db
    .query<{ role_name: string }, []>(
      `SELECT DISTINCT s.role_name
       FROM shifts s
       JOIN events e ON e.id = s.event_id
       WHERE e.status = 'published'
       ORDER BY s.role_name ASC`,
    )
    .all();
  return rows.map((r) => r.role_name);
}

export function getBoardSummary(db: Database): BoardSummary {
  const evRow = db
    .query<{ cnt: number }, []>("SELECT COUNT(*) AS cnt FROM events WHERE status = 'published'")
    .get();
  const shiftRows = db
    .query<{ capacity: number; confirmed_count: number; waitlisted_count: number }, []>(
      `SELECT
         s.capacity,
         COALESCE(SUM(CASE WHEN sg.status IN ('confirmed', 'checked_in') THEN 1 ELSE 0 END), 0) AS confirmed_count,
         COALESCE(SUM(CASE WHEN sg.status = 'waitlisted' THEN 1 ELSE 0 END), 0) AS waitlisted_count
       FROM shifts s
       JOIN events e ON e.id = s.event_id
       LEFT JOIN signups sg ON sg.shift_id = s.id
       WHERE e.status = 'published'
       GROUP BY s.id`,
    )
    .all();

  let openSpots = 0;
  let confirmedCount = 0;
  let waitlistedCount = 0;
  for (const r of shiftRows) {
    confirmedCount += r.confirmed_count;
    waitlistedCount += r.waitlisted_count;
    openSpots += Math.max(0, r.capacity - r.confirmed_count);
  }

  return {
    eventCount: evRow?.cnt ?? 0,
    shiftCount: shiftRows.length,
    openSpots,
    confirmedCount,
    waitlistedCount,
  };
}

export function listEventsWithShifts(db: Database, filter: BoardFilter = {}): EventView[] {
  const q = filter.q?.trim().toLowerCase() ?? "";
  const role = filter.role?.trim() ?? "";
  const openOnly = Boolean(filter.openOnly);

  const eventRows = db
    .query<RawEventRow, []>(
      `SELECT id, slug, title, organiser, location, summary, status
       FROM events
       WHERE status = 'published'
       ORDER BY id ASC`,
    )
    .all();

  const shiftRows = db
    .query<RawShiftRow, []>(
      `SELECT
         s.id,
         s.event_id,
         s.role_name,
         s.start_at,
         s.end_at,
         s.capacity,
         s.notes,
         COALESCE(SUM(CASE WHEN sg.status IN ('confirmed', 'checked_in') THEN 1 ELSE 0 END), 0) AS confirmed_count,
         COALESCE(SUM(CASE WHEN sg.status = 'waitlisted' THEN 1 ELSE 0 END), 0) AS waitlisted_count
       FROM shifts s
       JOIN events e ON e.id = s.event_id
       LEFT JOIN signups sg ON sg.shift_id = s.id
       WHERE e.status = 'published'
       GROUP BY s.id
       ORDER BY s.start_at ASC, s.id ASC`,
    )
    .all();

  const shiftsByEvent = new Map<number, ShiftView[]>();
  for (const row of shiftRows) {
    const sv = toShiftView(row);
    const list = shiftsByEvent.get(row.event_id) ?? [];
    list.push(sv);
    shiftsByEvent.set(row.event_id, list);
  }

  const result: EventView[] = [];
  for (const ev of eventRows) {
    const allShifts = shiftsByEvent.get(ev.id) ?? [];

    const eventTextMatch =
      q === "" ||
      ev.title.toLowerCase().includes(q) ||
      ev.organiser.toLowerCase().includes(q) ||
      ev.location.toLowerCase().includes(q) ||
      ev.summary.toLowerCase().includes(q);

    const matchingShifts = allShifts.filter((sh) => {
      if (role !== "" && sh.roleName !== role) {
        return false;
      }
      if (openOnly && sh.spotsLeft === 0) {
        return false;
      }
      if (q !== "" && !eventTextMatch) {
        return sh.roleName.toLowerCase().includes(q) || sh.notes.toLowerCase().includes(q);
      }
      return true;
    });

    if (matchingShifts.length === 0) {
      continue;
    }

    const totalCapacity = matchingShifts.reduce((acc, s) => acc + s.capacity, 0);
    const totalConfirmed = matchingShifts.reduce((acc, s) => acc + s.confirmedCount, 0);
    const totalSpotsLeft = matchingShifts.reduce((acc, s) => acc + s.spotsLeft, 0);
    const totalWaitlisted = matchingShifts.reduce((acc, s) => acc + s.waitlistedCount, 0);

    result.push({
      id: ev.id,
      slug: ev.slug,
      title: ev.title,
      organiser: ev.organiser,
      location: ev.location,
      summary: ev.summary,
      status: ev.status,
      shifts: matchingShifts,
      totalCapacity,
      totalConfirmed,
      totalSpotsLeft,
      totalWaitlisted,
    });
  }

  return result;
}

export function getEventDetail(db: Database, slug: string): EventView | null {
  const ev = db
    .query<RawEventRow, [string]>(
      `SELECT id, slug, title, organiser, location, summary, status
       FROM events
       WHERE slug = ? AND status = 'published'`,
    )
    .get(slug);

  if (!ev) {
    return null;
  }

  const shiftRows = db
    .query<RawShiftRow, [number]>(
      `SELECT
         s.id,
         s.event_id,
         s.role_name,
         s.start_at,
         s.end_at,
         s.capacity,
         s.notes,
         COALESCE(SUM(CASE WHEN sg.status IN ('confirmed', 'checked_in') THEN 1 ELSE 0 END), 0) AS confirmed_count,
         COALESCE(SUM(CASE WHEN sg.status = 'waitlisted' THEN 1 ELSE 0 END), 0) AS waitlisted_count
       FROM shifts s
       LEFT JOIN signups sg ON sg.shift_id = s.id
       WHERE s.event_id = ?
       GROUP BY s.id
       ORDER BY s.start_at ASC, s.id ASC`,
    )
    .all(ev.id);

  const shifts = shiftRows.map(toShiftView);
  return {
    id: ev.id,
    slug: ev.slug,
    title: ev.title,
    organiser: ev.organiser,
    location: ev.location,
    summary: ev.summary,
    status: ev.status,
    shifts,
    totalCapacity: shifts.reduce((acc, s) => acc + s.capacity, 0),
    totalConfirmed: shifts.reduce((acc, s) => acc + s.confirmedCount, 0),
    totalSpotsLeft: shifts.reduce((acc, s) => acc + s.spotsLeft, 0),
    totalWaitlisted: shifts.reduce((acc, s) => acc + s.waitlistedCount, 0),
  };
}
