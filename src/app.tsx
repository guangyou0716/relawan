import type { Database } from "bun:sqlite";
import { type Context, Hono } from "hono";
import {
  type CoordinatorAuthOptions,
  type CoordinatorSession,
  SESSION_COOKIE_NAME,
  buildClearSessionCookie,
  buildSessionSetCookie,
  createSessionCookieValue,
  parseCookieHeader,
  resolveCoordinatorAuth,
  verifyCoordinatorPassword,
  verifyCsrfToken,
  verifySessionCookieValue,
} from "./auth/coordinator.ts";
import {
  createEvent,
  createShift,
  deleteShift,
  getCoordinatorEventById,
  getCoordinatorShiftById,
  listCoordinatorEvents,
  setEventStatus,
  updateEvent,
  updateShift,
} from "./domain/admin.ts";
import {
  getEventCheckInDesk,
  getEventIdForSignup,
  getVerifiedHoursLog,
  getVolunteerVerifiedHours,
  parseAttendanceStatus,
  recordAttendance,
} from "./domain/attendance.ts";
import {
  getBoardSummary,
  getEventDetail,
  listDistinctRoles,
  listEventsWithShifts,
} from "./domain/roster.ts";
import {
  RosterError,
  cancelSignup,
  listVolunteerSignups,
  signUpForShift,
} from "./domain/signups.ts";
import {
  CoordinatorCheckInPage,
  CoordinatorDashboardPage,
  CoordinatorEditShiftPage,
  CoordinatorEventManagePage,
  CoordinatorHoursLogPage,
  CoordinatorLoginPage,
  CoordinatorNewEventPage,
  type EventFormValues,
  type ShiftFormValues,
} from "./ui/coordinator.tsx";
import {
  BoardPage,
  EventDetailPage,
  type FlashBanner,
  MyShiftsPage,
  NotFoundPage,
} from "./ui/pages.tsx";
import { APP_CSS } from "./ui/styles.ts";

export interface AppOptions {
  auth?: CoordinatorAuthOptions;
  env?: Record<string, string | undefined>;
}

function isSameOriginPost(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) {
    return true;
  }
  try {
    const reqUrl = new URL(req.url);
    const originUrl = new URL(origin);
    return originUrl.host === reqUrl.host;
  } catch {
    return false;
  }
}

function isHttpsRequest(req: Request): boolean {
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

function getEventSlugForShift(db: Database, shiftId: number): string | null {
  const row = db
    .query<{ slug: string }, [number]>(
      `SELECT e.slug
       FROM shifts s
       JOIN events e ON e.id = s.event_id
       WHERE s.id = ?`,
    )
    .get(shiftId);
  return row?.slug ?? null;
}

function bodyStr(body: Record<string, string | File>, key: string): string {
  const val = body[key];
  return typeof val === "string" ? val : "";
}

export function createApp(db: Database, options: AppOptions = {}): Hono {
  const app = new Hono();
  const auth = resolveCoordinatorAuth(options.auth, options.env);

  function getSession(c: Context): CoordinatorSession | null {
    const raw = parseCookieHeader(c.req.header("cookie") ?? null, SESSION_COOKIE_NAME);
    return verifySessionCookieValue(raw, auth.sessionSecret);
  }

  function requireCoordinator(c: Context): CoordinatorSession | Response {
    const session = getSession(c);
    if (!session) {
      return c.redirect("/coordinator/login", 303);
    }
    return session;
  }

  async function requireCoordinatorPost(
    c: Context,
  ): Promise<{ session: CoordinatorSession; body: Record<string, string | File> } | Response> {
    if (!isSameOriginPost(c.req.raw)) {
      return c.text("Forbidden: cross-origin form submission rejected.", 403);
    }
    const session = getSession(c);
    if (!session) {
      return c.redirect("/coordinator/login", 303);
    }
    const body = (await c.req.parseBody()) as Record<string, string | File>;
    const submittedCsrf = bodyStr(body, "_csrf");
    if (!verifyCsrfToken(session, submittedCsrf)) {
      return c.text("Forbidden: invalid or missing CSRF token.", 403);
    }
    return { session, body };
  }

  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "same-origin");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self'; img-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
  });

  app.use("/coordinator/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  app.use("/coordinator", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  app.get("/static/app.css", (c) => {
    c.header("Content-Type", "text/css; charset=utf-8");
    c.header("Cache-Control", "public, max-age=300");
    return c.body(APP_CSS);
  });

  app.get("/healthz", (c) => {
    const summary = getBoardSummary(db);
    return c.json({
      status: "ok",
      events: summary.eventCount,
      shifts: summary.shiftCount,
    });
  });

  app.get("/", (c) => {
    const q = c.req.query("q") ?? "";
    const role = c.req.query("role") ?? "";
    const openOnly = c.req.query("open") === "1";

    const filter = { q, role, openOnly };
    const summary = getBoardSummary(db);
    const roles = listDistinctRoles(db);
    const events = listEventsWithShifts(db, filter);

    return c.html(<BoardPage summary={summary} events={events} roles={roles} filter={filter} />);
  });

  app.get("/events/:slug", (c) => {
    const slug = c.req.param("slug");
    const event = getEventDetail(db, slug);
    if (!event) {
      return c.html(<NotFoundPage />, 404);
    }

    const msg = c.req.query("msg");
    const pos = c.req.query("pos");
    let flash: FlashBanner | undefined;
    if (msg === "confirmed") {
      flash = {
        kind: "success",
        message: "Sign-up confirmed! You can review or cancel your shifts anytime on My shifts.",
      };
    } else if (msg === "waitlisted") {
      const posLabel = pos && /^\d+$/.test(pos) ? ` (position #${pos})` : "";
      flash = {
        kind: "info",
        message: `This shift is currently full. You have been added to the FIFO waitlist${posLabel}.`,
      };
    }

    return c.html(<EventDetailPage event={event} flash={flash} />);
  });

  app.post("/shifts/:id/signup", async (c) => {
    if (!isSameOriginPost(c.req.raw)) {
      return c.text("Forbidden: cross-origin form submission rejected.", 403);
    }

    const shiftId = Number(c.req.param("id"));
    if (!Number.isInteger(shiftId) || shiftId <= 0) {
      return c.html(<NotFoundPage />, 404);
    }

    const body = (await c.req.parseBody()) as Record<string, string | File>;
    const fullName = bodyStr(body, "full_name");
    const email = bodyStr(body, "email");
    const skills = bodyStr(body, "skills");

    try {
      const result = signUpForShift(db, { shiftId, fullName, email, skills });
      const params = new URLSearchParams({ msg: result.status });
      if (result.waitlistPosition !== null) {
        params.set("pos", String(result.waitlistPosition));
      }
      return c.redirect(`/events/${result.eventSlug}?${params.toString()}`, 303);
    } catch (err) {
      if (err instanceof RosterError) {
        const slug = getEventSlugForShift(db, shiftId);
        if (!slug) {
          return c.html(<NotFoundPage />, 404);
        }
        const event = getEventDetail(db, slug);
        if (!event) {
          return c.html(<NotFoundPage />, 404);
        }
        return c.html(
          <EventDetailPage
            event={event}
            flash={{ kind: "error", message: err.message }}
            formError={{
              shiftId,
              message: err.message,
              fullName,
              email,
              skills,
            }}
          />,
          err.httpStatus,
        );
      }
      throw err;
    }
  });

  app.get("/my-shifts", (c) => {
    c.header("Cache-Control", "no-store");
    const rawEmail = (c.req.query("email") ?? "").trim();
    const msg = c.req.query("msg");
    const promoted = c.req.query("promoted") === "1";

    let flash: FlashBanner | undefined;
    if (msg === "cancelled") {
      flash = {
        kind: "success",
        message: promoted
          ? "Your signup was cancelled, and the next eligible waitlisted volunteer has been promoted."
          : "Your signup was cancelled.",
      };
    }

    if (!rawEmail) {
      return c.html(
        <MyShiftsPage queryEmail="" searched={false} volunteer={null} signups={[]} flash={flash} />,
      );
    }

    try {
      const result = listVolunteerSignups(db, rawEmail);
      const verifiedHours = result.volunteer
        ? getVolunteerVerifiedHours(db, result.volunteer.id)
        : undefined;
      return c.html(
        <MyShiftsPage
          queryEmail={rawEmail}
          searched={true}
          volunteer={result.volunteer}
          signups={result.signups}
          verifiedHours={verifiedHours}
          flash={flash}
        />,
      );
    } catch (err) {
      if (err instanceof RosterError) {
        return c.html(
          <MyShiftsPage
            queryEmail={rawEmail}
            searched={false}
            volunteer={null}
            signups={[]}
            flash={{ kind: "error", message: err.message }}
          />,
          err.httpStatus,
        );
      }
      throw err;
    }
  });

  app.post("/signups/:id/cancel", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!isSameOriginPost(c.req.raw)) {
      return c.text("Forbidden: cross-origin form submission rejected.", 403);
    }

    const signupId = Number(c.req.param("id"));
    const body = (await c.req.parseBody()) as Record<string, string | File>;
    const rawEmail = bodyStr(body, "email").trim();

    try {
      const result = cancelSignup(db, { signupId, email: rawEmail });
      const params = new URLSearchParams({
        email: rawEmail.toLowerCase(),
        msg: "cancelled",
      });
      if (result.promoted) {
        params.set("promoted", "1");
      }
      return c.redirect(`/my-shifts?${params.toString()}`, 303);
    } catch (err) {
      if (err instanceof RosterError) {
        let volunteer = null;
        let signups: ReturnType<typeof listVolunteerSignups>["signups"] = [];
        let searched = false;
        if (rawEmail) {
          try {
            const listed = listVolunteerSignups(db, rawEmail);
            volunteer = listed.volunteer;
            signups = listed.signups;
            searched = true;
          } catch {
            // Invalid email already reported via err.message
          }
        }
        const verifiedHours = volunteer ? getVolunteerVerifiedHours(db, volunteer.id) : undefined;
        return c.html(
          <MyShiftsPage
            queryEmail={rawEmail}
            searched={searched}
            volunteer={volunteer}
            signups={signups}
            verifiedHours={verifiedHours}
            flash={{ kind: "error", message: err.message }}
          />,
          err.httpStatus,
        );
      }
      throw err;
    }
  });

  // --- Coordinator Auth & Event/Shift CRUD ---

  app.get("/coordinator/login", (c) => {
    if (getSession(c)) {
      return c.redirect("/coordinator", 303);
    }
    const msg = c.req.query("msg");
    const flash: FlashBanner | undefined =
      msg === "signed_out" ? { kind: "info", message: "You have been signed out." } : undefined;
    return c.html(<CoordinatorLoginPage authEnabled={auth.enabled} flash={flash} />);
  });

  app.post("/coordinator/login", async (c) => {
    if (!isSameOriginPost(c.req.raw)) {
      return c.text("Forbidden: cross-origin form submission rejected.", 403);
    }
    if (!auth.enabled || !auth.passwordHash) {
      return c.html(
        <CoordinatorLoginPage
          authEnabled={false}
          flash={{ kind: "error", message: "Coordinator sign-in is not configured." }}
        />,
        503,
      );
    }

    const body = (await c.req.parseBody()) as Record<string, string | File>;
    const password = bodyStr(body, "password");
    if (!verifyCoordinatorPassword(password, auth.passwordHash)) {
      return c.html(
        <CoordinatorLoginPage
          authEnabled={true}
          flash={{ kind: "error", message: "Invalid coordinator password." }}
        />,
        401,
      );
    }

    const { value } = createSessionCookieValue(auth.sessionSecret);
    const secure = auth.cookieSecure || isHttpsRequest(c.req.raw);
    c.header("Set-Cookie", buildSessionSetCookie(value, secure));
    return c.redirect("/coordinator", 303);
  });

  app.post("/coordinator/logout", async (c) => {
    const authRes = await requireCoordinatorPost(c);
    if (authRes instanceof Response) {
      return authRes;
    }
    const secure = auth.cookieSecure || isHttpsRequest(c.req.raw);
    c.header("Set-Cookie", buildClearSessionCookie(secure));
    return c.redirect("/coordinator/login?msg=signed_out", 303);
  });

  app.get("/coordinator", (c) => {
    const sessionOrRes = requireCoordinator(c);
    if (sessionOrRes instanceof Response) {
      return sessionOrRes;
    }
    const events = listCoordinatorEvents(db);
    return c.html(<CoordinatorDashboardPage events={events} csrfToken={sessionOrRes.csrf} />);
  });

  app.get("/coordinator/events/new", (c) => {
    const sessionOrRes = requireCoordinator(c);
    if (sessionOrRes instanceof Response) {
      return sessionOrRes;
    }
    return c.html(<CoordinatorNewEventPage csrfToken={sessionOrRes.csrf} />);
  });

  app.post("/coordinator/events", async (c) => {
    const authRes = await requireCoordinatorPost(c);
    if (authRes instanceof Response) {
      return authRes;
    }
    const { session, body } = authRes;
    const values: EventFormValues = {
      title: bodyStr(body, "title"),
      slug: bodyStr(body, "slug"),
      organiser: bodyStr(body, "organiser"),
      location: bodyStr(body, "location"),
      summary: bodyStr(body, "summary"),
    };

    try {
      const created = createEvent(db, values);
      return c.redirect(`/coordinator/events/${created.id}?msg=event_created`, 303);
    } catch (err) {
      if (err instanceof RosterError) {
        return c.html(
          <CoordinatorNewEventPage
            csrfToken={session.csrf}
            values={values}
            flash={{ kind: "error", message: err.message }}
          />,
          err.httpStatus,
        );
      }
      throw err;
    }
  });

  app.get("/coordinator/events/:id", (c) => {
    const sessionOrRes = requireCoordinator(c);
    if (sessionOrRes instanceof Response) {
      return sessionOrRes;
    }
    const eventId = Number(c.req.param("id"));
    const event = getCoordinatorEventById(db, eventId);
    if (!event) {
      return c.html(<NotFoundPage />, 404);
    }

    const msg = c.req.query("msg");
    const promoted = Number(c.req.query("promoted") ?? "0");
    let flash: FlashBanner | undefined;
    if (msg === "event_created") {
      flash = { kind: "success", message: "Event created. You can now add shifts below." };
    } else if (msg === "event_updated") {
      flash = { kind: "success", message: "Event details saved." };
    } else if (msg === "status_updated") {
      flash = {
        kind: "info",
        message:
          event.status === "published"
            ? "Event republished and visible on the public board."
            : "Event marked as cancelled and hidden from new sign-ups.",
      };
    } else if (msg === "shift_created") {
      flash = { kind: "success", message: "Shift added to this event." };
    } else if (msg === "shift_updated") {
      flash = {
        kind: "success",
        message:
          promoted > 0
            ? `Shift updated and ${promoted} waitlisted volunteer${promoted === 1 ? "" : "s"} automatically promoted.`
            : "Shift updated.",
      };
    } else if (msg === "shift_deleted") {
      flash = { kind: "info", message: "Shift deleted." };
    }

    return c.html(
      <CoordinatorEventManagePage event={event} csrfToken={sessionOrRes.csrf} flash={flash} />,
    );
  });

  app.post("/coordinator/events/:id/edit", async (c) => {
    const authRes = await requireCoordinatorPost(c);
    if (authRes instanceof Response) {
      return authRes;
    }
    const { session, body } = authRes;
    const eventId = Number(c.req.param("id"));
    const rawStatus = bodyStr(body, "status");
    const status = rawStatus === "cancelled" ? "cancelled" : "published";
    const values: EventFormValues = {
      title: bodyStr(body, "title"),
      organiser: bodyStr(body, "organiser"),
      location: bodyStr(body, "location"),
      summary: bodyStr(body, "summary"),
      status,
    };

    try {
      updateEvent(db, eventId, {
        title: values.title,
        organiser: values.organiser,
        location: values.location,
        summary: values.summary,
        status,
      });
      return c.redirect(`/coordinator/events/${eventId}?msg=event_updated`, 303);
    } catch (err) {
      if (err instanceof RosterError) {
        const event = getCoordinatorEventById(db, eventId);
        if (!event) {
          return c.html(<NotFoundPage />, 404);
        }
        return c.html(
          <CoordinatorEventManagePage
            event={event}
            csrfToken={session.csrf}
            eventFormValues={values}
            flash={{ kind: "error", message: err.message }}
          />,
          err.httpStatus,
        );
      }
      throw err;
    }
  });

  app.post("/coordinator/events/:id/status", async (c) => {
    const authRes = await requireCoordinatorPost(c);
    if (authRes instanceof Response) {
      return authRes;
    }
    const eventId = Number(c.req.param("id"));
    const status = bodyStr(authRes.body, "status") === "cancelled" ? "cancelled" : "published";
    try {
      setEventStatus(db, eventId, status);
      return c.redirect(`/coordinator/events/${eventId}?msg=status_updated`, 303);
    } catch (err) {
      if (err instanceof RosterError && err.httpStatus === 404) {
        return c.html(<NotFoundPage />, 404);
      }
      throw err;
    }
  });

  app.post("/coordinator/events/:id/shifts", async (c) => {
    const authRes = await requireCoordinatorPost(c);
    if (authRes instanceof Response) {
      return authRes;
    }
    const { session, body } = authRes;
    const eventId = Number(c.req.param("id"));
    const shiftValues: ShiftFormValues = {
      roleName: bodyStr(body, "role_name"),
      date: bodyStr(body, "date"),
      startTime: bodyStr(body, "start_time"),
      endTime: bodyStr(body, "end_time"),
      capacity: bodyStr(body, "capacity"),
      notes: bodyStr(body, "notes"),
    };

    try {
      createShift(db, eventId, {
        roleName: shiftValues.roleName,
        date: shiftValues.date,
        startTime: shiftValues.startTime,
        endTime: shiftValues.endTime,
        capacity: Number(shiftValues.capacity.trim()),
        notes: shiftValues.notes,
      });
      return c.redirect(`/coordinator/events/${eventId}?msg=shift_created`, 303);
    } catch (err) {
      if (err instanceof RosterError) {
        const event = getCoordinatorEventById(db, eventId);
        if (!event) {
          return c.html(<NotFoundPage />, 404);
        }
        return c.html(
          <CoordinatorEventManagePage
            event={event}
            csrfToken={session.csrf}
            shiftFormValues={shiftValues}
            flash={{ kind: "error", message: err.message }}
          />,
          err.httpStatus,
        );
      }
      throw err;
    }
  });

  app.get("/coordinator/shifts/:id/edit", (c) => {
    const sessionOrRes = requireCoordinator(c);
    if (sessionOrRes instanceof Response) {
      return sessionOrRes;
    }
    const shiftId = Number(c.req.param("id"));
    const detail = getCoordinatorShiftById(db, shiftId);
    if (!detail) {
      return c.html(<NotFoundPage />, 404);
    }
    return c.html(<CoordinatorEditShiftPage detail={detail} csrfToken={sessionOrRes.csrf} />);
  });

  app.post("/coordinator/shifts/:id/edit", async (c) => {
    const authRes = await requireCoordinatorPost(c);
    if (authRes instanceof Response) {
      return authRes;
    }
    const { session, body } = authRes;
    const shiftId = Number(c.req.param("id"));
    const values: ShiftFormValues = {
      roleName: bodyStr(body, "role_name"),
      date: bodyStr(body, "date"),
      startTime: bodyStr(body, "start_time"),
      endTime: bodyStr(body, "end_time"),
      capacity: bodyStr(body, "capacity"),
      notes: bodyStr(body, "notes"),
    };

    try {
      const result = updateShift(db, shiftId, {
        roleName: values.roleName,
        date: values.date,
        startTime: values.startTime,
        endTime: values.endTime,
        capacity: Number(values.capacity.trim()),
        notes: values.notes,
      });
      const params = new URLSearchParams({ msg: "shift_updated" });
      if (result.promoted.length > 0) {
        params.set("promoted", String(result.promoted.length));
      }
      return c.redirect(`/coordinator/events/${result.eventId}?${params.toString()}`, 303);
    } catch (err) {
      if (err instanceof RosterError) {
        const detail = getCoordinatorShiftById(db, shiftId);
        if (!detail) {
          return c.html(<NotFoundPage />, 404);
        }
        return c.html(
          <CoordinatorEditShiftPage
            detail={detail}
            csrfToken={session.csrf}
            values={values}
            flash={{ kind: "error", message: err.message }}
          />,
          err.httpStatus,
        );
      }
      throw err;
    }
  });

  app.post("/coordinator/shifts/:id/delete", async (c) => {
    const authRes = await requireCoordinatorPost(c);
    if (authRes instanceof Response) {
      return authRes;
    }
    const { session } = authRes;
    const shiftId = Number(c.req.param("id"));
    try {
      const result = deleteShift(db, shiftId);
      return c.redirect(`/coordinator/events/${result.eventId}?msg=shift_deleted`, 303);
    } catch (err) {
      if (err instanceof RosterError) {
        const detail = getCoordinatorShiftById(db, shiftId);
        if (!detail) {
          return c.html(<NotFoundPage />, 404);
        }
        const event = getCoordinatorEventById(db, detail.event.id);
        if (!event) {
          return c.html(<NotFoundPage />, 404);
        }
        return c.html(
          <CoordinatorEventManagePage
            event={event}
            csrfToken={session.csrf}
            flash={{ kind: "error", message: err.message }}
          />,
          err.httpStatus,
        );
      }
      throw err;
    }
  });

  // --- Coordinator Attendance Check-In Desk & Verified Hours Log ---

  app.get("/coordinator/events/:id/checkin", (c) => {
    const sessionOrRes = requireCoordinator(c);
    if (sessionOrRes instanceof Response) {
      return sessionOrRes;
    }
    const eventId = Number(c.req.param("id"));
    const event = getEventCheckInDesk(db, eventId);
    if (!event) {
      return c.html(<NotFoundPage />, 404);
    }

    const msg = c.req.query("msg");
    let flash: FlashBanner | undefined;
    if (msg === "checked_in") {
      flash = { kind: "success", message: "Volunteer checked in and verified hours updated." };
    } else if (msg === "no_show") {
      flash = { kind: "info", message: "Volunteer marked as no-show." };
    } else if (msg === "confirmed") {
      flash = { kind: "info", message: "Attendance reset to confirmed." };
    }

    return c.html(
      <CoordinatorCheckInPage event={event} csrfToken={sessionOrRes.csrf} flash={flash} />,
    );
  });

  app.post("/coordinator/signups/:id/attendance", async (c) => {
    const authRes = await requireCoordinatorPost(c);
    if (authRes instanceof Response) {
      return authRes;
    }
    const { session, body } = authRes;
    const signupId = Number(c.req.param("id"));
    const rawStatus = bodyStr(body, "status");

    try {
      const status = parseAttendanceStatus(rawStatus);
      const result = recordAttendance(db, { signupId, status });
      return c.redirect(`/coordinator/events/${result.eventId}/checkin?msg=${result.status}`, 303);
    } catch (err) {
      if (err instanceof RosterError) {
        const eventId = getEventIdForSignup(db, signupId);
        if (!eventId) {
          return c.html(<NotFoundPage />, 404);
        }
        const event = getEventCheckInDesk(db, eventId);
        if (!event) {
          return c.html(<NotFoundPage />, 404);
        }
        return c.html(
          <CoordinatorCheckInPage
            event={event}
            csrfToken={session.csrf}
            flash={{ kind: "error", message: err.message }}
          />,
          err.httpStatus,
        );
      }
      throw err;
    }
  });

  app.get("/coordinator/hours", (c) => {
    const sessionOrRes = requireCoordinator(c);
    if (sessionOrRes instanceof Response) {
      return sessionOrRes;
    }
    const q = c.req.query("q") ?? "";
    const rawEvent = c.req.query("event") ?? "";
    const parsedEventId = rawEvent && /^\d+$/.test(rawEvent) ? Number(rawEvent) : undefined;
    const filter = { q, eventId: parsedEventId };
    const overview = getVerifiedHoursLog(db, filter);

    return c.html(
      <CoordinatorHoursLogPage overview={overview} filter={filter} csrfToken={sessionOrRes.csrf} />,
    );
  });

  app.notFound((c) => {
    return c.html(<NotFoundPage />, 404);
  });

  return app;
}
