import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import { verifyPassword } from "../../lib/password.js";

interface SuperadminClaims {
  role: "superadmin";
}

export async function verifySuperadminCredentials(email: string, password: string): Promise<boolean> {
  if (email.toLowerCase() !== env.SUPERADMIN_EMAIL.toLowerCase()) {
    return false;
  }

  return verifyPassword(password, env.SUPERADMIN_PASSWORD_HASH);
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
