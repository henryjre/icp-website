import { createHash, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";

interface SuperadminClaims {
  role: "superadmin";
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

export async function verifySuperadminCredentials(email: string, password: string): Promise<boolean> {
  if (email.toLowerCase() !== env.SUPERADMIN_EMAIL.toLowerCase()) {
    return false;
  }

  // Hash both sides so timingSafeEqual gets equal-length buffers and the compare leaks no timing.
  return timingSafeEqual(sha256(password), sha256(env.SUPERADMIN_PASSWORD));
}

export function signSuperadminToken(): string {
  return jwt.sign({ role: "superadmin" } satisfies SuperadminClaims, env.SUPERADMIN_JWT_SECRET, {
    expiresIn: "12h",
  });
}

export function verifySuperadminToken(token: string): SuperadminClaims {
  const payload = jwt.verify(token, env.SUPERADMIN_JWT_SECRET);

  if (typeof payload !== "object" || payload === null || payload.role !== "superadmin") {
    throw new Error("Invalid superadmin token");
  }

  return { role: "superadmin" };
}
