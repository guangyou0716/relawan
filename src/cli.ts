import { createApp } from "./app.tsx";
import { openDatabase } from "./db/schema.ts";
import { seedDatabase } from "./db/seed.ts";

export interface CliOptions {
  command: "serve" | "healthcheck";
  dbPath: string;
  host: string;
  port: number;
  seed: boolean;
  healthUrl: string;
}

export function parseArgs(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): CliOptions {
  const args = [...argv];
  let command: "serve" | "healthcheck" = "serve";
  if (args[0] === "healthcheck") {
    command = "healthcheck";
    args.shift();
  }

  let dbPath = env.RELAWAN_DB || "relawan.db";
  let host = env.RELAWAN_HOST || "127.0.0.1";
  let port = Number.parseInt(env.RELAWAN_PORT || "3000", 10);
  if (Number.isNaN(port) || port <= 0 || port > 65535) {
    port = 3000;
  }
  let seed = false;
  let healthUrl = "";

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--seed") {
      seed = true;
    } else if (arg === "--db" && args[i + 1]) {
      dbPath = args[++i] as string;
    } else if (arg === "--host" && args[i + 1]) {
      host = args[++i] as string;
    } else if (arg === "--port" && args[i + 1]) {
      const parsed = Number.parseInt(args[++i] as string, 10);
      if (!Number.isNaN(parsed) && parsed > 0 && parsed <= 65535) {
        port = parsed;
      }
    } else if (arg === "--url" && args[i + 1]) {
      healthUrl = args[++i] as string;
    }
  }

  if (!healthUrl) {
    healthUrl = `http://${host}:${port}/healthz`;
  }

  return { command, dbPath, host, port, seed, healthUrl };
}

async function runHealthcheck(url: string): Promise<number> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) {
      console.error(`healthcheck failed: HTTP ${res.status}`);
      return 1;
    }
    const body = (await res.json()) as { status?: string };
    if (body.status !== "ok") {
      console.error("healthcheck failed: unexpected body");
      return 1;
    }
    return 0;
  } catch (err) {
    console.error(`healthcheck error: ${String(err)}`);
    return 1;
  }
}

if (import.meta.main) {
  const opts = parseArgs(Bun.argv.slice(2));
  if (opts.command === "healthcheck") {
    const code = await runHealthcheck(opts.healthUrl);
    process.exit(code);
  }

  const db = openDatabase(opts.dbPath);
  if (opts.seed) {
    const seeded = seedDatabase(db);
    if (seeded) {
      console.log("Seeded synthetic volunteer events and shifts.");
    }
  }

  const app = createApp(db);
  const server = Bun.serve({
    hostname: opts.host,
    port: opts.port,
    fetch: app.fetch,
  });

  console.log(`Relawan listening on http://${server.hostname}:${server.port}`);

  const shutdown = () => {
    server.stop();
    db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
