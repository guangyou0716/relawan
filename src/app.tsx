import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import {
  getBoardSummary,
  getEventDetail,
  listDistinctRoles,
  listEventsWithShifts,
} from "./domain/roster.ts";
import { BoardPage, EventDetailPage, NotFoundPage } from "./ui/pages.tsx";
import { APP_CSS } from "./ui/styles.ts";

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
    return c.html(<EventDetailPage event={event} />);
  });

  app.notFound((c) => {
    return c.html(<NotFoundPage />, 404);
  });

  return app;
}
