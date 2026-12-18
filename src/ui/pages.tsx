import {
  type BoardFilter,
  type BoardSummary,
  type EventView,
  type ShiftView,
  formatShiftDate,
  formatShiftTimeRange,
} from "../domain/roster.ts";
import { Layout } from "./layout.tsx";

function AvailabilityBadge({ shift }: { shift: ShiftView }) {
  if (shift.availability === "waitlist") {
    return <span class="badge badge-full">Full · {shift.waitlistedCount} waitlisted</span>;
  }
  if (shift.availability === "almost_full") {
    return (
      <span class="badge badge-warn">
        {shift.spotsLeft} {shift.spotsLeft === 1 ? "spot" : "spots"} left
      </span>
    );
  }
  return (
    <span class="badge badge-open">
      {shift.spotsLeft} {shift.spotsLeft === 1 ? "spot" : "spots"} open
    </span>
  );
}

interface BoardPageProps {
  summary: BoardSummary;
  events: EventView[];
  roles: string[];
  filter: BoardFilter;
}

export function BoardPage({ summary, events, roles, filter }: BoardPageProps) {
  const q = filter.q ?? "";
  const selectedRole = filter.role ?? "";
  const openOnly = Boolean(filter.openOnly);
  const hasFilters = q !== "" || selectedRole !== "" || openOnly;

  return (
    <Layout title="Open Volunteer Shifts">
      <section class="hero">
        <h1>Open Volunteer Shifts</h1>
        <p>
          Browse upcoming community and NGO shifts across Penang. Each shift enforces a strict
          headcount cap and tracks waitlists transparently.
        </p>
      </section>

      <section class="kpi-grid" aria-label="Roster summary">
        <div class="kpi-card">
          <span class="kpi-label">Published events</span>
          <span class="kpi-value">{summary.eventCount}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Scheduled shifts</span>
          <span class="kpi-value">{summary.shiftCount}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Open spots</span>
          <span class="kpi-value">{summary.openSpots}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Confirmed / Waitlist</span>
          <span class="kpi-value">
            {summary.confirmedCount} / {summary.waitlistedCount}
          </span>
        </div>
      </section>

      <section class="filter-panel" aria-label="Filter shifts">
        <form class="filter-form" method="get" action="/">
          <div class="field">
            <label for="filter-q">Search events, locations, or roles</label>
            <input
              id="filter-q"
              name="q"
              type="search"
              value={q}
              placeholder="e.g. Penang, cleanup, marshal"
            />
          </div>
          <div class="field">
            <label for="filter-role">Role</label>
            <select id="filter-role" name="role">
              <option value="">All roles</option>
              {roles.map((r) => (
                <option key={r} value={r} selected={r === selectedRole}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <label class="checkbox-label" for="filter-open">
            <input id="filter-open" name="open" type="checkbox" value="1" checked={openOnly} />
            <span>Open spots only</span>
          </label>
          <div class="filter-actions">
            <button class="btn btn-primary" type="submit">
              Apply
            </button>
            {hasFilters ? (
              <a class="btn btn-secondary" href="/">
                Reset
              </a>
            ) : null}
          </div>
        </form>
      </section>

      {events.length === 0 ? (
        <section class="empty-state">
          <h2>No matching shifts found</h2>
          <p>Try clearing your search or unchecking &ldquo;Open spots only&rdquo;.</p>
          <a class="btn btn-secondary" href="/">
            Show all shifts
          </a>
        </section>
      ) : (
        <section class="event-list" aria-label="Events">
          {events.map((ev) => (
            <article key={ev.id} class="event-card">
              <div class="event-header">
                <div>
                  <h2 class="event-title">
                    <a href={`/events/${ev.slug}`}>{ev.title}</a>
                  </h2>
                  <div class="event-meta">
                    <span>{ev.organiser}</span>
                    <span>{ev.location}</span>
                  </div>
                </div>
                <a class="btn btn-secondary" href={`/events/${ev.slug}`}>
                  View event
                </a>
              </div>
              <p class="event-summary">{ev.summary}</p>
              <div class="shift-list">
                {ev.shifts.map((sh) => (
                  <div key={sh.id} class="shift-row">
                    <div class="shift-role">{sh.roleName}</div>
                    <div class="shift-time">
                      {formatShiftDate(sh.startAt)} · {formatShiftTimeRange(sh.startAt, sh.endAt)} (
                      {sh.durationHours}h)
                    </div>
                    <div class="shift-capacity">
                      <span>
                        {sh.confirmedCount} / {sh.capacity} confirmed
                      </span>
                      <progress
                        class="shift-meter"
                        value={sh.confirmedCount}
                        max={sh.capacity}
                        aria-label={`${sh.roleName} capacity: ${sh.confirmedCount} of ${sh.capacity} confirmed`}
                      />
                    </div>
                    <div>
                      <AvailabilityBadge shift={sh} />
                    </div>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </section>
      )}
    </Layout>
  );
}

export function EventDetailPage({ event }: { event: EventView }) {
  return (
    <Layout title={event.title}>
      <a class="back-link" href="/">
        &larr; Back to all shifts
      </a>
      <article class="event-card">
        <div class="event-header">
          <div>
            <h1>{event.title}</h1>
            <div class="event-meta">
              <span>Organiser: {event.organiser}</span>
              <span>Location: {event.location}</span>
              <span>
                Total roster: {event.totalConfirmed} / {event.totalCapacity} confirmed
                {event.totalWaitlisted > 0 ? ` (${event.totalWaitlisted} waitlisted)` : ""}
              </span>
            </div>
          </div>
        </div>
        <p class="event-summary">{event.summary}</p>

        <h2>Shift Schedule ({event.shifts.length})</h2>
        <div class="detail-shift-grid">
          {event.shifts.map((sh) => (
            <section key={sh.id} class="detail-shift-card">
              <div class="detail-shift-top">
                <h3>{sh.roleName}</h3>
                <AvailabilityBadge shift={sh} />
              </div>
              <div class="shift-time">
                {formatShiftDate(sh.startAt)} · {formatShiftTimeRange(sh.startAt, sh.endAt)} (
                {sh.durationHours}h)
              </div>
              <div class="shift-capacity">
                <span>
                  {sh.confirmedCount} / {sh.capacity} confirmed
                  {sh.waitlistedCount > 0 ? ` · ${sh.waitlistedCount} on waitlist` : ""}
                </span>
                <progress
                  class="shift-meter"
                  value={sh.confirmedCount}
                  max={sh.capacity}
                  aria-label={`${sh.roleName} capacity: ${sh.confirmedCount} of ${sh.capacity} confirmed`}
                />
              </div>
              {sh.notes ? <p class="shift-notes">{sh.notes}</p> : null}
            </section>
          ))}
        </div>
      </article>
    </Layout>
  );
}

export function NotFoundPage() {
  return (
    <Layout title="Not Found">
      <section class="empty-state">
        <h1>Event not found</h1>
        <p>The event you requested does not exist or is no longer published.</p>
        <a class="btn btn-primary" href="/">
          Return to open shifts
        </a>
      </section>
    </Layout>
  );
}
