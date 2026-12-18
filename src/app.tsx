import type { Database } from "bun:sqlite";
import { Hono } from "hono";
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
  BoardPage,
  EventDetailPage,
  type FlashBanner,
  MyShiftsPage,
  NotFoundPage,
} from "./ui/pages.tsx";
import { APP_CSS } from "./ui/styles.ts";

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

export function createApp(db: Database): Hono {
  const app = new Hono();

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

    const body = await c.req.parseBody();
    const fullName = typeof body.full_name === "string" ? body.full_name : "";
    const email = typeof body.email === "string" ? body.email : "";
    const skills = typeof body.skills === "string" ? body.skills : "";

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
      return c.html(
        <MyShiftsPage
          queryEmail={rawEmail}
          searched={true}
          volunteer={result.volunteer}
          signups={result.signups}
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
    const body = await c.req.parseBody();
    const rawEmail = typeof body.email === "string" ? body.email.trim() : "";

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
        return c.html(
          <MyShiftsPage
            queryEmail={rawEmail}
            searched={searched}
            volunteer={volunteer}
            signups={signups}
            flash={{ kind: "error", message: err.message }}
          />,
          err.httpStatus,
        );
      }
      throw err;
    }
  });

  app.notFound((c) => {
    return c.html(<NotFoundPage />, 404);
  });

  return app;
}
