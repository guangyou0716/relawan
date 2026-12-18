import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE_NAME = "relawan_session";
const SCRYPT_KEYLEN = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };
const DEFAULT_SESSION_TTL_SECONDS = 8 * 60 * 60;

export interface CoordinatorSession {
  role: "coordinator";
  iat: number;
  exp: number;
  csrf: string;
}

export interface CoordinatorAuthOptions {
  adminPasswordHash?: string;
  adminPassword?: string;
  sessionSecret?: string;
  cookieSecure?: boolean;
}

export interface ResolvedCoordinatorAuth {
  enabled: boolean;
  passwordHash: string | null;
  sessionSecret: string;
  cookieSecure: boolean;
}

export function hashCoordinatorPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN, SCRYPT_OPTIONS).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function isValidScryptHashFormat(value: string): boolean {
  const parts = value.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const salt = parts[1] ?? "";
  const hashHex = parts[2] ?? "";
  return /^[0-9a-f]{16,128}$/i.test(salt) && /^[0-9a-f]{128}$/i.test(hashHex);
}

export function verifyCoordinatorPassword(password: string, storedHash: string): boolean {
  if (!password || !isValidScryptHashFormat(storedHash)) {
    return false;
  }
  const parts = storedHash.split("$");
  const salt = parts[1] as string;
  const expectedHex = parts[2] as string;
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = scryptSync(password, salt, expectedBuf.length, SCRYPT_OPTIONS);
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function resolveCoordinatorAuth(
  options: CoordinatorAuthOptions = {},
  env: Record<string, string | undefined> = process.env,
): ResolvedCoordinatorAuth {
  const rawHash = (options.adminPasswordHash ?? env.RELAWAN_ADMIN_PASSWORD_HASH ?? "").trim();
  const rawPlain = options.adminPassword ?? env.RELAWAN_ADMIN_PASSWORD ?? "";

  let passwordHash: string | null = null;
  if (rawHash && isValidScryptHashFormat(rawHash)) {
    passwordHash = rawHash;
  } else if (rawPlain.length > 0) {
    passwordHash = hashCoordinatorPassword(rawPlain);
  }

  const envSecret = (options.sessionSecret ?? env.RELAWAN_SESSION_SECRET ?? "").trim();
  const sessionSecret = envSecret.length >= 16 ? envSecret : randomBytes(32).toString("hex");
  const cookieSecure = options.cookieSecure ?? env.RELAWAN_COOKIE_SECURE === "1";

  return {
    enabled: passwordHash !== null,
    passwordHash,
    sessionSecret,
    cookieSecure,
  };
}

function signPayload(payloadB64: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

export function createSessionCookieValue(
  secret: string,
  ttlSeconds: number = DEFAULT_SESSION_TTL_SECONDS,
  nowSec: number = Math.floor(Date.now() / 1000),
): { value: string; session: CoordinatorSession } {
  const session: CoordinatorSession = {
    role: "coordinator",
    iat: nowSec,
    exp: nowSec + ttlSeconds,
    csrf: randomBytes(32).toString("hex"),
  };
  const payloadB64 = Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  const sig = signPayload(payloadB64, secret);
  return {
    value: `${payloadB64}.${sig}`,
    session,
  };
}

export function verifySessionCookieValue(
  cookieValue: string | undefined,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): CoordinatorSession | null {
  if (!cookieValue) {
    return null;
  }
  const dotIdx = cookieValue.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== cookieValue.lastIndexOf(".")) {
    return null;
  }
  const payloadB64 = cookieValue.slice(0, dotIdx);
  const sigB64 = cookieValue.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) {
    return null;
  }

  const expectedSig = signPayload(payloadB64, secret);
  const actualBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as Partial<CoordinatorSession>;
    if (
      parsed.role !== "coordinator" ||
      typeof parsed.iat !== "number" ||
      typeof parsed.exp !== "number" ||
      typeof parsed.csrf !== "string" ||
      parsed.csrf.length < 32
    ) {
      return null;
    }
    if (parsed.exp <= nowSec) {
      return null;
    }
    return {
      role: "coordinator",
      iat: parsed.iat,
      exp: parsed.exp,
      csrf: parsed.csrf,
    };
  } catch {
    return null;
  }
}

export function verifyCsrfToken(session: CoordinatorSession, submitted: string): boolean {
  if (!submitted || submitted.length !== session.csrf.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(submitted, "utf8"), Buffer.from(session.csrf, "utf8"));
}

export function parseCookieHeader(cookieHeader: string | null, name: string): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq <= 0) {
      continue;
    }
    const key = part.slice(0, eq).trim();
    if (key === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return undefined;
}

export function buildSessionSetCookie(
  value: string,
  secure: boolean,
  maxAgeSeconds: number = DEFAULT_SESSION_TTL_SECONDS,
): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) {
    attrs.push("Secure");
  }
  return attrs.join("; ");
}

export function buildClearSessionCookie(secure: boolean): string {
  const attrs = [`${SESSION_COOKIE_NAME}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) {
    attrs.push("Secure");
  }
  return attrs.join("; ");
}
