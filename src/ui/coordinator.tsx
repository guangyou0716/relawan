import type { CoordinatorEventView, CoordinatorShiftDetail } from "../domain/admin.ts";
import type {
  CheckInEventView,
  CheckInSignupRow,
  HoursLogFilter,
  HoursLogOverview,
} from "../domain/attendance.ts";
import { formatShiftDate, formatShiftTimeRange } from "../domain/roster.ts";
import { Layout } from "./layout.tsx";
import type { FlashBanner } from "./pages.tsx";

function BannerView({ flash }: { flash?: FlashBanner }) {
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

export function CoordinatorLoginPage({
  authEnabled,
  flash,
}: {
  authEnabled: boolean;
  flash?: FlashBanner;
}) {
  return (
    <Layout title="Coordinator Sign-In" activeNav="coordinator">
      <section class="hero">
        <h1>Coordinator sign-in</h1>
        <p>
          Manage community events, shift schedules, and capacities. Coordinator sessions use signed
          HttpOnly cookies and CSRF protection.
        </p>
      </section>

      <BannerView flash={flash} />

      {!authEnabled ? (
        <section class="empty-state">
          <h2>Coordinator sign-in is not configured</h2>
          <p>
            Set <code>RELAWAN_ADMIN_PASSWORD_HASH</code> (generated with{" "}
            <code>bun src/cli.ts hash-password</code>) or <code>RELAWAN_ADMIN_PASSWORD</code> in the
            server environment to enable coordinator access.
          </p>
        </section>
      ) : (
        <section class="admin-card auth-card">
          <form method="post" action="/coordinator/login" class="admin-form">
            <div class="field">
              <label for="coordinator-password">Coordinator password</label>
              <input
                id="coordinator-password"
                name="password"
                type="password"
                required
                autocomplete="current-password"
                placeholder="Enter coordinator password"
              />
            </div>
            <div class="inline-actions">
              <button type="submit" class="btn btn-primary">
                Sign in
              </button>
              <a class="btn btn-secondary" href="/">
                Back to board
              </a>
            </div>
          </form>
        </section>
      )}
    </Layout>
  );
}

export function CoordinatorDashboardPage({
  events,
  csrfToken,
  flash,
}: {
  events: CoordinatorEventView[];
  csrfToken: string;
  flash?: FlashBanner;
}) {
  const publishedCount = events.filter((e) => e.status === "published").length;
  const totalShifts = events.reduce((acc, e) => acc + e.shifts.length, 0);
  const totalConfirmed = events.reduce((acc, e) => acc + e.totalConfirmed, 0);
  const totalWaitlisted = events.reduce((acc, e) => acc + e.totalWaitlisted, 0);

  return (
    <Layout title="Coordinator Dashboard" activeNav="coordinator">
      <div class="coordinator-bar">
        <section class="hero hero-compact">
          <h1>Coordinator dashboard</h1>
          <p>Create and update events, adjust shift capacities, and manage rosters.</p>
        </section>
        <div class="inline-actions">
          <a class="btn btn-primary" href="/coordinator/events/new">
            New event
          </a>
          <a class="btn btn-secondary" href="/coordinator/hours">
            Verified hours
          </a>
          <form method="post" action="/coordinator/logout">
            <input type="hidden" name="_csrf" value={csrfToken} />
            <button type="submit" class="btn btn-secondary">
              Sign out
            </button>
          </form>
        </div>
      </div>

      <BannerView flash={flash} />

      <section class="kpi-grid" aria-label="Coordinator summary">
        <div class="kpi-card">
          <span class="kpi-label">Published events</span>
          <span class="kpi-value">{publishedCount}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Total shifts</span>
          <span class="kpi-value">{totalShifts}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Confirmed volunteers</span>
          <span class="kpi-value">{totalConfirmed}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Waitlisted</span>
          <span class="kpi-value">{totalWaitlisted}</span>
        </div>
      </section>

      {events.length === 0 ? (
        <section class="empty-state">
          <h2>No events yet</h2>
          <p>Create your first volunteer event to start publishing open shifts.</p>
        </section>
      ) : (
        <section class="event-list" aria-label="Managed events">
          {events.map((event) => (
            <article class="event-card" key={event.id}>
              <div class="event-header">
                <div>
                  <div class="my-shift-top">
                    <h2 class="event-title">
                      <a href={`/coordinator/events/${event.id}`}>{event.title}</a>
                    </h2>
                    <span
                      class={
                        event.status === "published" ? "badge badge-open" : "badge badge-muted"
                      }
                    >
                      {event.status === "published" ? "Published" : "Cancelled"}
                    </span>
                  </div>
                  <div class="event-meta">
                    <span>{event.organiser}</span>
                    <span>{event.location}</span>
                    <span>
                      {event.shifts.length} shift{event.shifts.length === 1 ? "" : "s"} ·{" "}
                      {event.totalConfirmed}/{event.totalCapacity} filled
                      {event.totalWaitlisted > 0 ? ` · ${event.totalWaitlisted} waitlisted` : ""}
                    </span>
                  </div>
                </div>
                <div class="inline-actions">
                  <a class="btn btn-primary" href={`/coordinator/events/${event.id}/checkin`}>
                    Check-in desk
                  </a>
                  <a class="btn btn-secondary" href={`/coordinator/events/${event.id}`}>
                    Manage event
                  </a>
                  {event.status === "published" && (
                    <a class="btn btn-secondary" href={`/events/${event.slug}`}>
                      Public view
                    </a>
                  )}
                </div>
              </div>
              <p class="event-summary">{event.summary}</p>
            </article>
          ))}
        </section>
      )}
    </Layout>
  );
}

export interface EventFormValues {
  title: string;
  slug?: string;
  organiser: string;
  location: string;
  summary: string;
  status?: "published" | "cancelled";
}

export function CoordinatorNewEventPage({
  csrfToken,
  values,
  flash,
}: {
  csrfToken: string;
  values?: EventFormValues;
  flash?: FlashBanner;
}) {
  return (
    <Layout title="New Event" activeNav="coordinator">
      <a class="back-link" href="/coordinator">
        ← Back to coordinator dashboard
      </a>

      <section class="hero">
        <h1>Create volunteer event</h1>
        <p>
          Publish a new community event. You can add role shifts immediately on the next screen.
        </p>
      </section>

      <BannerView flash={flash} />

      <section class="admin-card">
        <form method="post" action="/coordinator/events" class="admin-form">
          <input type="hidden" name="_csrf" value={csrfToken} />

          <div class="form-grid">
            <div class="field">
              <label for="event-title">Event title</label>
              <input
                id="event-title"
                name="title"
                type="text"
                required
                minlength={3}
                maxlength={140}
                value={values?.title ?? ""}
                placeholder="e.g. Penang Riverbank Tree Planting"
              />
            </div>

            <div class="field">
              <label for="event-slug">URL slug (optional)</label>
              <input
                id="event-slug"
                name="slug"
                type="text"
                maxlength={80}
                value={values?.slug ?? ""}
                placeholder="auto-generated-from-title"
              />
            </div>

            <div class="field">
              <label for="event-organiser">Organiser</label>
              <input
                id="event-organiser"
                name="organiser"
                type="text"
                required
                minlength={2}
                maxlength={120}
                value={values?.organiser ?? ""}
                placeholder="e.g. Sahabat Sungai Utara (Sample Org)"
              />
            </div>

            <div class="field">
              <label for="event-location">Location</label>
              <input
                id="event-location"
                name="location"
                type="text"
                required
                minlength={2}
                maxlength={140}
                value={values?.location ?? ""}
                placeholder="e.g. Sungai Pinang Park, George Town"
              />
            </div>
          </div>

          <div class="field">
            <label for="event-summary">Event summary</label>
            <textarea
              id="event-summary"
              name="summary"
              rows={3}
              required
              minlength={5}
              maxlength={500}
              placeholder="Brief overview of the activity, meeting point, and provided equipment."
            >
              {values?.summary ?? ""}
            </textarea>
          </div>

          <div class="inline-actions">
            <button type="submit" class="btn btn-primary">
              Create event
            </button>
            <a class="btn btn-secondary" href="/coordinator">
              Cancel
            </a>
          </div>
        </form>
      </section>
    </Layout>
  );
}

export interface ShiftFormValues {
  roleName: string;
  date: string;
  startTime: string;
  endTime: string;
  capacity: string;
  notes: string;
}

export function CoordinatorEventManagePage({
  event,
  csrfToken,
  flash,
  eventFormValues,
  shiftFormValues,
}: {
  event: CoordinatorEventView;
  csrfToken: string;
  flash?: FlashBanner;
  eventFormValues?: EventFormValues;
  shiftFormValues?: ShiftFormValues;
}) {
  const evTitle = eventFormValues?.title ?? event.title;
  const evOrganiser = eventFormValues?.organiser ?? event.organiser;
  const evLocation = eventFormValues?.location ?? event.location;
  const evSummary = eventFormValues?.summary ?? event.summary;
  const evStatus = eventFormValues?.status ?? event.status;

  return (
    <Layout title={`Manage: ${event.title}`} activeNav="coordinator">
      <a class="back-link" href="/coordinator">
        ← Back to coordinator dashboard
      </a>

      <div class="coordinator-bar">
        <section class="hero hero-compact">
          <div class="my-shift-top">
            <h1>{event.title}</h1>
            <span class={event.status === "published" ? "badge badge-open" : "badge badge-muted"}>
              {event.status === "published" ? "Published" : "Cancelled"}
            </span>
          </div>
          <p>
            Slug: <code>{event.slug}</code> · {event.shifts.length} shift
            {event.shifts.length === 1 ? "" : "s"} · {event.totalConfirmed}/{event.totalCapacity}{" "}
            confirmed
          </p>
        </section>
        <div class="inline-actions">
          <a class="btn btn-primary" href={`/coordinator/events/${event.id}/checkin`}>
            Check-in desk
          </a>
          {event.status === "published" && (
            <a class="btn btn-secondary" href={`/events/${event.slug}`}>
              Public page
            </a>
          )}
          <form method="post" action={`/coordinator/events/${event.id}/status`}>
            <input type="hidden" name="_csrf" value={csrfToken} />
            <input
              type="hidden"
              name="status"
              value={event.status === "published" ? "cancelled" : "published"}
            />
            <button
              type="submit"
              class={event.status === "published" ? "btn btn-danger" : "btn btn-primary"}
            >
              {event.status === "published" ? "Cancel event" : "Republish event"}
            </button>
          </form>
        </div>
      </div>

      <BannerView flash={flash} />

      <section class="admin-card" aria-labelledby="edit-event-heading">
        <h2 id="edit-event-heading" class="section-heading">
          Event details
        </h2>
        <form method="post" action={`/coordinator/events/${event.id}/edit`} class="admin-form">
          <input type="hidden" name="_csrf" value={csrfToken} />
          <div class="form-grid">
            <div class="field">
              <label for="edit-event-title">Event title</label>
              <input
                id="edit-event-title"
                name="title"
                type="text"
                required
                minlength={3}
                maxlength={140}
                value={evTitle}
              />
            </div>

            <div class="field">
              <label for="edit-event-status">Status</label>
              <select id="edit-event-status" name="status">
                <option value="published" selected={evStatus === "published"}>
                  Published
                </option>
                <option value="cancelled" selected={evStatus === "cancelled"}>
                  Cancelled
                </option>
              </select>
            </div>

            <div class="field">
              <label for="edit-event-organiser">Organiser</label>
              <input
                id="edit-event-organiser"
                name="organiser"
                type="text"
                required
                minlength={2}
                maxlength={120}
                value={evOrganiser}
              />
            </div>

            <div class="field">
              <label for="edit-event-location">Location</label>
              <input
                id="edit-event-location"
                name="location"
                type="text"
                required
                minlength={2}
                maxlength={140}
                value={evLocation}
              />
            </div>
          </div>

          <div class="field">
            <label for="edit-event-summary">Event summary</label>
            <textarea
              id="edit-event-summary"
              name="summary"
              rows={3}
              required
              minlength={5}
              maxlength={500}
            >
              {evSummary}
            </textarea>
          </div>

          <div class="inline-actions">
            <button type="submit" class="btn btn-primary">
              Save event changes
            </button>
          </div>
        </form>
      </section>

      <section class="admin-card" aria-labelledby="shifts-heading">
        <h2 id="shifts-heading" class="section-heading">
          Shifts ({event.shifts.length})
        </h2>

        {event.shifts.length === 0 ? (
          <p class="muted-note">No shifts added yet. Use the form below to schedule one.</p>
        ) : (
          <div class="shift-list">
            {event.shifts.map((shift) => (
              <div class="admin-shift-row" key={shift.id}>
                <div>
                  <div class="shift-role">{shift.roleName}</div>
                  <div class="shift-time">
                    {formatShiftDate(shift.startAt)} ·{" "}
                    {formatShiftTimeRange(shift.startAt, shift.endAt)} ({shift.durationHours}h)
                  </div>
                  <div class="shift-time">
                    {shift.confirmedCount}/{shift.capacity} confirmed
                    {shift.waitlistedCount > 0 ? ` · ${shift.waitlistedCount} waitlisted` : ""}
                  </div>
                  {shift.notes && <p class="shift-notes">{shift.notes}</p>}
                </div>
                <div class="inline-actions">
                  <a class="btn btn-secondary" href={`/coordinator/shifts/${shift.id}/edit`}>
                    Edit shift
                  </a>
                  {shift.canDelete ? (
                    <form method="post" action={`/coordinator/shifts/${shift.id}/delete`}>
                      <input type="hidden" name="_csrf" value={csrfToken} />
                      <button type="submit" class="btn btn-danger">
                        Delete
                      </button>
                    </form>
                  ) : (
                    <span class="badge badge-muted">Has signups</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section class="admin-card" aria-labelledby="add-shift-heading">
        <h2 id="add-shift-heading" class="section-heading">
          Add shift
        </h2>
        <form method="post" action={`/coordinator/events/${event.id}/shifts`} class="admin-form">
          <input type="hidden" name="_csrf" value={csrfToken} />
          <div class="form-grid">
            <div class="field">
              <label for="shift-role">Role name</label>
              <input
                id="shift-role"
                name="role_name"
                type="text"
                required
                minlength={2}
                maxlength={80}
                value={shiftFormValues?.roleName ?? ""}
                placeholder="e.g. Registration Desk"
              />
            </div>

            <div class="field">
              <label for="shift-capacity">Capacity</label>
              <input
                id="shift-capacity"
                name="capacity"
                type="number"
                required
                min={1}
                max={500}
                value={shiftFormValues?.capacity ?? "6"}
              />
            </div>

            <div class="field">
              <label for="shift-date">Date (MYT)</label>
              <input
                id="shift-date"
                name="date"
                type="date"
                required
                value={shiftFormValues?.date ?? "2027-02-06"}
              />
            </div>

            <div class="field">
              <label for="shift-start">Start time (MYT)</label>
              <input
                id="shift-start"
                name="start_time"
                type="time"
                required
                value={shiftFormValues?.startTime ?? "08:00"}
              />
            </div>

            <div class="field">
              <label for="shift-end">End time (MYT)</label>
              <input
                id="shift-end"
                name="end_time"
                type="time"
                required
                value={shiftFormValues?.endTime ?? "11:00"}
              />
            </div>
          </div>

          <div class="field">
            <label for="shift-notes">Shift notes (optional)</label>
            <input
              id="shift-notes"
              name="notes"
              type="text"
              maxlength={300}
              value={shiftFormValues?.notes ?? ""}
              placeholder="Meeting point, attire, or briefing notes"
            />
          </div>

          <div class="inline-actions">
            <button type="submit" class="btn btn-primary">
              Add shift
            </button>
          </div>
        </form>
      </section>
    </Layout>
  );
}

export function CoordinatorEditShiftPage({
  detail,
  csrfToken,
  values,
  flash,
}: {
  detail: CoordinatorShiftDetail;
  csrfToken: string;
  values?: ShiftFormValues;
  flash?: FlashBanner;
}) {
  const { shift, event } = detail;
  const roleName = values?.roleName ?? shift.roleName;
  const date = values?.date ?? shift.date;
  const startTime = values?.startTime ?? shift.startTime;
  const endTime = values?.endTime ?? shift.endTime;
  const capacity = values?.capacity ?? String(shift.capacity);
  const notes = values?.notes ?? shift.notes;

  return (
    <Layout title={`Edit Shift: ${shift.roleName}`} activeNav="coordinator">
      <a class="back-link" href={`/coordinator/events/${event.id}`}>
        ← Back to {event.title}
      </a>

      <section class="hero">
        <h1>Edit shift</h1>
        <p>
          {event.title} · Currently {shift.confirmedCount} confirmed
          {shift.waitlistedCount > 0 ? ` and ${shift.waitlistedCount} waitlisted` : ""}. Increasing
          capacity automatically promotes eligible waitlisted volunteers in FIFO order.
        </p>
      </section>

      <BannerView flash={flash} />

      <section class="admin-card">
        <form method="post" action={`/coordinator/shifts/${shift.id}/edit`} class="admin-form">
          <input type="hidden" name="_csrf" value={csrfToken} />

          <div class="form-grid">
            <div class="field">
              <label for="edit-shift-role">Role name</label>
              <input
                id="edit-shift-role"
                name="role_name"
                type="text"
                required
                minlength={2}
                maxlength={80}
                value={roleName}
              />
            </div>

            <div class="field">
              <label for="edit-shift-capacity">
                Capacity (min {Math.max(1, shift.confirmedCount)})
              </label>
              <input
                id="edit-shift-capacity"
                name="capacity"
                type="number"
                required
                min={Math.max(1, shift.confirmedCount)}
                max={500}
                value={capacity}
              />
            </div>

            <div class="field">
              <label for="edit-shift-date">Date (MYT)</label>
              <input id="edit-shift-date" name="date" type="date" required value={date} />
            </div>

            <div class="field">
              <label for="edit-shift-start">Start time (MYT)</label>
              <input
                id="edit-shift-start"
                name="start_time"
                type="time"
                required
                value={startTime}
              />
            </div>

            <div class="field">
              <label for="edit-shift-end">End time (MYT)</label>
              <input id="edit-shift-end" name="end_time" type="time" required value={endTime} />
            </div>
          </div>

          <div class="field">
            <label for="edit-shift-notes">Shift notes (optional)</label>
            <input id="edit-shift-notes" name="notes" type="text" maxlength={300} value={notes} />
          </div>

          <div class="inline-actions">
            <button type="submit" class="btn btn-primary">
              Save shift changes
            </button>
            <a class="btn btn-secondary" href={`/coordinator/events/${event.id}`}>
              Cancel
            </a>
          </div>
        </form>
      </section>
    </Layout>
  );
}

function CheckInStatusBadge({ row }: { row: CheckInSignupRow }) {
  if (row.status === "checked_in") {
    return <span class="badge badge-checked">Checked in</span>;
  }
  if (row.status === "no_show") {
    return <span class="badge badge-full">No-show</span>;
  }
  if (row.status === "waitlisted") {
    return (
      <span class="badge badge-warn">
        Waitlist{row.waitlistPosition ? ` #${row.waitlistPosition}` : ""}
      </span>
    );
  }
  return <span class="badge badge-open">Confirmed</span>;
}

export function CoordinatorCheckInPage({
  event,
  csrfToken,
  flash,
}: {
  event: CheckInEventView;
  csrfToken: string;
  flash?: FlashBanner;
}) {
  const isCancelled = event.status === "cancelled";

  return (
    <Layout title={`Check-in: ${event.title}`} activeNav="coordinator">
      <div class="inline-actions">
        <a class="back-link" href="/coordinator">
          ← Back to coordinator dashboard
        </a>
      </div>

      <div class="coordinator-bar">
        <section class="hero hero-compact">
          <div class="my-shift-top">
            <h1>Attendance check-in desk</h1>
            <span class={isCancelled ? "badge badge-muted" : "badge badge-open"}>
              {isCancelled ? "Cancelled" : "Published"}
            </span>
          </div>
          <p>
            {event.title} · {event.organiser} · {event.location}
          </p>
        </section>
        <div class="inline-actions">
          <a class="btn btn-secondary" href={`/coordinator/events/${event.id}`}>
            Manage event
          </a>
          <a class="btn btn-secondary" href="/coordinator/hours">
            Verified hours
          </a>
        </div>
      </div>

      <BannerView flash={flash} />

      {isCancelled ? (
        <BannerView
          flash={{
            kind: "info",
            message:
              "This event is cancelled. Attendance cannot be recorded unless the event is republished.",
          }}
        />
      ) : null}

      <section class="kpi-grid" aria-label="Event attendance summary">
        <div class="kpi-card">
          <span class="kpi-label">Pending check-in</span>
          <span class="kpi-value">{event.totalConfirmed}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Checked in</span>
          <span class="kpi-value">{event.totalCheckedIn}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">No-show</span>
          <span class="kpi-value">{event.totalNoShow}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Verified hours</span>
          <span class="kpi-value">{event.verifiedHours}h</span>
        </div>
      </section>

      {event.shifts.length === 0 ? (
        <section class="empty-state">
          <h2>No shifts scheduled yet</h2>
          <p>Add shifts on the event management page before checking volunteers in.</p>
          <a class="btn btn-primary" href={`/coordinator/events/${event.id}`}>
            Manage shifts
          </a>
        </section>
      ) : (
        <section class="event-list" aria-label="Shift attendance rosters">
          {event.shifts.map((sh) => (
            <article class="admin-card" id={`shift-${sh.id}`} key={sh.id}>
              <div class="event-header">
                <div>
                  <h2 class="section-heading">{sh.roleName}</h2>
                  <div class="event-meta">
                    <span>{formatShiftDate(sh.startAt)}</span>
                    <span>
                      {formatShiftTimeRange(sh.startAt, sh.endAt)} ({sh.durationHours}h)
                    </span>
                    <span>
                      {sh.checkedInCount} checked in · {sh.confirmedCount} pending ·{" "}
                      {sh.noShowCount} no-show
                      {sh.waitlistedCount > 0 ? ` · ${sh.waitlistedCount} waitlisted` : ""}
                    </span>
                  </div>
                </div>
                <span class="badge badge-muted">
                  Capacity {sh.confirmedCount + sh.checkedInCount}/{sh.capacity}
                </span>
              </div>

              {sh.roster.length === 0 ? (
                <p class="muted-note">No volunteers signed up for this shift yet.</p>
              ) : (
                <div class="checkin-roster">
                  {sh.roster.map((row) => (
                    <div class="checkin-row" key={row.id}>
                      <div class="checkin-info">
                        <div class="my-shift-top">
                          <span class="shift-role">{row.volunteerName}</span>
                          <CheckInStatusBadge row={row} />
                        </div>
                        <div class="shift-time">
                          {row.volunteerEmail}
                          {row.volunteerSkills ? ` · ${row.volunteerSkills}` : ""}
                        </div>
                      </div>
                      <div class="checkin-actions">
                        {row.status === "waitlisted" ? (
                          <span class="muted-note">Waitlist only</span>
                        ) : isCancelled ? (
                          <span class="muted-note">Event cancelled</span>
                        ) : row.status === "confirmed" ? (
                          <>
                            <form
                              method="post"
                              action={`/coordinator/signups/${row.id}/attendance`}
                            >
                              <input type="hidden" name="_csrf" value={csrfToken} />
                              <input type="hidden" name="status" value="checked_in" />
                              <button type="submit" class="btn btn-primary">
                                Check in
                              </button>
                            </form>
                            <form
                              method="post"
                              action={`/coordinator/signups/${row.id}/attendance`}
                            >
                              <input type="hidden" name="_csrf" value={csrfToken} />
                              <input type="hidden" name="status" value="no_show" />
                              <button type="submit" class="btn btn-danger">
                                No-show
                              </button>
                            </form>
                          </>
                        ) : row.status === "checked_in" ? (
                          <>
                            <form
                              method="post"
                              action={`/coordinator/signups/${row.id}/attendance`}
                            >
                              <input type="hidden" name="_csrf" value={csrfToken} />
                              <input type="hidden" name="status" value="confirmed" />
                              <button type="submit" class="btn btn-secondary">
                                Undo check-in
                              </button>
                            </form>
                            <form
                              method="post"
                              action={`/coordinator/signups/${row.id}/attendance`}
                            >
                              <input type="hidden" name="_csrf" value={csrfToken} />
                              <input type="hidden" name="status" value="no_show" />
                              <button type="submit" class="btn btn-danger">
                                No-show
                              </button>
                            </form>
                          </>
                        ) : (
                          <>
                            <form
                              method="post"
                              action={`/coordinator/signups/${row.id}/attendance`}
                            >
                              <input type="hidden" name="_csrf" value={csrfToken} />
                              <input type="hidden" name="status" value="checked_in" />
                              <button type="submit" class="btn btn-primary">
                                Check in
                              </button>
                            </form>
                            <form
                              method="post"
                              action={`/coordinator/signups/${row.id}/attendance`}
                            >
                              <input type="hidden" name="_csrf" value={csrfToken} />
                              <input type="hidden" name="status" value="confirmed" />
                              <button type="submit" class="btn btn-secondary">
                                Restore confirmed
                              </button>
                            </form>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}
        </section>
      )}
    </Layout>
  );
}

export function CoordinatorHoursLogPage({
  overview,
  filter,
  csrfToken,
}: {
  overview: HoursLogOverview;
  filter: HoursLogFilter;
  csrfToken: string;
}) {
  const hasFilter = Boolean(filter.q || filter.eventId);

  return (
    <Layout title="Verified Volunteer Hours" activeNav="coordinator">
      <a class="back-link" href="/coordinator">
        ← Back to coordinator dashboard
      </a>

      <div class="coordinator-bar">
        <section class="hero hero-compact">
          <h1>Verified volunteer hours log</h1>
          <p>
            Only coordinator-verified <strong>checked-in</strong> shifts count toward volunteer
            hours. Confirmed, waitlisted, cancelled, and no-show records are excluded.
          </p>
        </section>
        <div class="inline-actions">
          <form method="post" action="/coordinator/logout">
            <input type="hidden" name="_csrf" value={csrfToken} />
            <button type="submit" class="btn btn-secondary">
              Sign out
            </button>
          </form>
        </div>
      </div>

      <section class="kpi-grid kpi-grid-3" aria-label="Verified hours summary">
        <div class="kpi-card">
          <span class="kpi-label">Total verified hours</span>
          <span class="kpi-value">{overview.totalVerifiedHours}h</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Checked-in shifts</span>
          <span class="kpi-value">{overview.totalCheckedInShifts}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Volunteers credited</span>
          <span class="kpi-value">{overview.volunteerCount}</span>
        </div>
      </section>

      <section class="filter-panel" aria-label="Filter verified hours">
        <form class="hours-filter-form" method="get" action="/coordinator/hours">
          <div class="field">
            <label for="hours-q">Search volunteer, event, or role</label>
            <input
              id="hours-q"
              name="q"
              type="search"
              value={filter.q ?? ""}
              placeholder="e.g. Aisyah, Beach Cleanup, Marshal"
            />
          </div>
          <div class="field">
            <label for="hours-event">Event</label>
            <select id="hours-event" name="event">
              <option value="">All events</option>
              {overview.events.map((ev) => (
                <option value={String(ev.id)} selected={filter.eventId === ev.id} key={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
          </div>
          <div class="filter-actions">
            <button type="submit" class="btn btn-primary">
              Filter
            </button>
            {hasFilter ? (
              <a class="btn btn-secondary" href="/coordinator/hours">
                Clear
              </a>
            ) : null}
          </div>
        </form>
      </section>

      {overview.volunteers.length === 0 ? (
        <section class="empty-state">
          <h2>
            {hasFilter
              ? "No verified hours match your filter"
              : "No verified volunteer hours recorded yet"}
          </h2>
          <p>
            {hasFilter
              ? "Try clearing your search or event filter."
              : "Open an event's attendance check-in desk to check volunteers in and record verified hours."}
          </p>
          <a class="btn btn-primary" href="/coordinator">
            Go to coordinator dashboard
          </a>
        </section>
      ) : (
        <section class="hours-list" aria-label="Volunteer verified hours">
          {overview.volunteers.map((v) => (
            <article class="admin-card hours-card" key={v.volunteerId}>
              <div class="event-header">
                <div>
                  <h2 class="section-heading">{v.fullName}</h2>
                  <div class="event-meta">
                    <span>{v.email}</span>
                    {v.skills ? <span>Skills: {v.skills}</span> : null}
                  </div>
                </div>
                <span class="badge badge-checked">
                  {v.verifiedHours}h verified · {v.checkedInShiftCount} shift
                  {v.checkedInShiftCount === 1 ? "" : "s"}
                </span>
              </div>

              <div class="hours-entries">
                {v.entries.map((entry) => (
                  <div class="hours-entry-row" key={entry.signupId}>
                    <div>
                      <a
                        class="hours-entry-link"
                        href={`/coordinator/events/${entry.eventId}/checkin`}
                      >
                        {entry.eventTitle}
                      </a>
                      <div class="shift-time">
                        {entry.roleName} · {formatShiftDate(entry.startAt)} ·{" "}
                        {formatShiftTimeRange(entry.startAt, entry.endAt)}
                      </div>
                    </div>
                    <span class="badge badge-open">{entry.durationHours}h</span>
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
