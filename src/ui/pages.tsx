import {
  type BoardFilter,
  type BoardSummary,
  type EventView,
  type ShiftView,
  formatShiftDate,
  formatShiftTimeRange,
} from "../domain/roster.ts";
import type { VolunteerProfile, VolunteerSignupView } from "../domain/signups.ts";
import { Layout } from "./layout.tsx";

export interface FlashBanner {
  kind: "success" | "info" | "error";
  message: string;
}

export interface ShiftFormError {
  shiftId: number;
  message: string;
  fullName: string;
  email: string;
  skills: string;
}

function Banner({ flash }: { flash?: FlashBanner }) {
  if (!flash) {
    return null;
  }
  const role = flash.kind === "error" ? "alert" : "status";
  return (
    <div class={`banner banner-${flash.kind}`} role={role}>
      {flash.message}
    </div>
  );
}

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

function SignupStatusBadge({ signup }: { signup: VolunteerSignupView }) {
  if (signup.status === "confirmed") {
    return <span class="badge badge-open">Confirmed</span>;
  }
  if (signup.status === "checked_in") {
    return <span class="badge badge-open">Checked in</span>;
  }
  if (signup.status === "waitlisted") {
    return (
      <span class="badge badge-warn">
        Waitlisted{signup.waitlistPosition ? ` (#${signup.waitlistPosition})` : ""}
      </span>
    );
  }
  if (signup.status === "no_show") {
    return <span class="badge badge-full">No-show</span>;
  }
  return <span class="badge badge-muted">Cancelled</span>;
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
    <Layout title="Open Volunteer Shifts" activeNav="board">
      <section class="hero">
        <h1>Open Volunteer Shifts</h1>
        <p>
          Browse upcoming community and NGO shifts across Penang. Each shift enforces a strict
          headcount cap, prevents overlapping sign-ups, and promotes waitlisted volunteers
          automatically.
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
                  View &amp; sign up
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

interface EventDetailPageProps {
  event: EventView;
  flash?: FlashBanner;
  formError?: ShiftFormError;
}

export function EventDetailPage({ event, flash, formError }: EventDetailPageProps) {
  return (
    <Layout title={event.title}>
      <a class="back-link" href="/">
        &larr; Back to all shifts
      </a>
      <Banner flash={flash} />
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
          <a class="btn btn-secondary" href="/my-shifts">
            Manage my shifts
          </a>
        </div>
        <p class="event-summary">{event.summary}</p>

        <h2>Shift Schedule ({event.shifts.length})</h2>
        <div class="detail-shift-grid">
          {event.shifts.map((sh) => {
            const err = formError && formError.shiftId === sh.id ? formError : undefined;
            const actionLabel = sh.spotsLeft > 0 ? "Sign up for shift" : "Join waitlist";
            return (
              <section key={sh.id} class="detail-shift-card" id={`shift-${sh.id}`}>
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

                <details class="signup-details" open={Boolean(err)}>
                  <summary class={sh.spotsLeft > 0 ? "btn btn-primary" : "btn btn-secondary"}>
                    {actionLabel}
                  </summary>
                  <form class="signup-form" method="post" action={`/shifts/${sh.id}/signup`}>
                    {err ? (
                      <p class="form-error" role="alert">
                        {err.message}
                      </p>
                    ) : null}
                    <div class="field">
                      <label for={`name-${sh.id}`}>Full name</label>
                      <input
                        id={`name-${sh.id}`}
                        name="full_name"
                        type="text"
                        required
                        minlength={2}
                        maxlength={120}
                        value={err?.fullName ?? ""}
                        placeholder="e.g. Siti Aminah"
                      />
                    </div>
                    <div class="field">
                      <label for={`email-${sh.id}`}>Email address</label>
                      <input
                        id={`email-${sh.id}`}
                        name="email"
                        type="email"
                        required
                        maxlength={254}
                        value={err?.email ?? ""}
                        placeholder="e.g. siti.aminah@example.test"
                      />
                    </div>
                    <div class="field">
                      <label for={`skills-${sh.id}`}>Skills or notes (optional)</label>
                      <input
                        id={`skills-${sh.id}`}
                        name="skills"
                        type="text"
                        maxlength={240}
                        value={err?.skills ?? ""}
                        placeholder="e.g. First aid, Bahasa Melayu, driving"
                      />
                    </div>
                    <button class="btn btn-primary" type="submit">
                      Confirm {sh.spotsLeft > 0 ? "sign-up" : "waitlist entry"}
                    </button>
                  </form>
                </details>
              </section>
            );
          })}
        </div>
      </article>
    </Layout>
  );
}

interface MyShiftsPageProps {
  queryEmail: string;
  searched: boolean;
  volunteer: VolunteerProfile | null;
  signups: VolunteerSignupView[];
  verifiedHours?: { verifiedHours: number; checkedInCount: number };
  flash?: FlashBanner;
}

export function MyShiftsPage({
  queryEmail,
  searched,
  volunteer,
  signups,
  verifiedHours,
  flash,
}: MyShiftsPageProps) {
  return (
    <Layout title="My Shifts" activeNav="my-shifts">
      <section class="hero">
        <h1>My Volunteer Shifts</h1>
        <p>
          Look up your confirmed shifts and waitlist positions by email, or cancel a shift if your
          plans change. Cancelling a confirmed shift automatically promotes the next eligible
          waitlisted volunteer.
        </p>
      </section>

      <Banner flash={flash} />

      <section class="filter-panel" aria-label="Look up shifts by email">
        <form class="lookup-form" method="get" action="/my-shifts">
          <div class="field">
            <label for="lookup-email">Volunteer email address</label>
            <input
              id="lookup-email"
              name="email"
              type="email"
              required
              value={queryEmail}
              placeholder="e.g. aisyah.rahman@example.test"
            />
          </div>
          <button class="btn btn-primary" type="submit">
            Look up shifts
          </button>
        </form>
        <p class="lookup-hint">
          Try a synthetic sample volunteer: <code>aisyah.rahman@example.test</code> or{" "}
          <code>nurul.huda@example.test</code>.
        </p>
      </section>

      {searched && !volunteer ? (
        <section class="empty-state">
          <h2>No sign-ups found for {queryEmail}</h2>
          <p>Check the spelling or browse open shifts to sign up for an upcoming event.</p>
          <a class="btn btn-primary" href="/">
            Browse open shifts
          </a>
        </section>
      ) : null}

      {volunteer ? (
        <section aria-label="Volunteer signups">
          <div class="my-shifts-header">
            <div>
              <h2>
                {volunteer.fullName} ({volunteer.email})
              </h2>
              {volunteer.skills ? <span class="shift-time">Skills: {volunteer.skills}</span> : null}
            </div>
            {verifiedHours && verifiedHours.checkedInCount > 0 ? (
              <span class="badge badge-checked">
                Verified hours: {verifiedHours.verifiedHours}h ({verifiedHours.checkedInCount}{" "}
                checked-in shift{verifiedHours.checkedInCount === 1 ? "" : "s"})
              </span>
            ) : null}
          </div>

          {signups.length === 0 ? (
            <section class="empty-state">
              <h3>No shifts on record yet</h3>
              <p>Browse the open shifts board to join an upcoming community event.</p>
              <a class="btn btn-primary" href="/">
                Browse open shifts
              </a>
            </section>
          ) : (
            <div class="my-shifts-list">
              {signups.map((sg) => {
                const canCancel = sg.status === "confirmed" || sg.status === "waitlisted";
                return (
                  <article key={sg.id} class="my-shift-card">
                    <div class="my-shift-info">
                      <div class="my-shift-top">
                        <a class="my-shift-event" href={`/events/${sg.eventSlug}`}>
                          {sg.eventTitle}
                        </a>
                        <SignupStatusBadge signup={sg} />
                      </div>
                      <div class="shift-role">{sg.roleName}</div>
                      <div class="shift-time">
                        {formatShiftDate(sg.startAt)} · {formatShiftTimeRange(sg.startAt, sg.endAt)}{" "}
                        ({sg.durationHours}h) · {sg.eventLocation}
                      </div>
                    </div>
                    <div class="my-shift-actions">
                      {canCancel ? (
                        <form method="post" action={`/signups/${sg.id}/cancel`}>
                          <input type="hidden" name="email" value={volunteer.email} />
                          <button class="btn btn-danger" type="submit">
                            Cancel signup
                          </button>
                        </form>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}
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
