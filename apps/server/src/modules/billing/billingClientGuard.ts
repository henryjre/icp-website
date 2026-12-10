import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "../../lib/jwt.js";
import { verifySuperadminToken } from "./superadminAuth.js";

// The billing site is for the paying client: ICP site accounts with the admin role. The superadmin is let in too,
// since the admin dashboard reads the same overview and invoice routes.
export function billingClientGuard(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Sign in to view billing." });
  }
  const token = header.slice("Bearer ".length);

  try {
    verifySuperadminToken(token);
    req.superadmin = true;
    return next();
  } catch {
    // Not the superadmin; try an ICP site account below.
  }

  try {
    const claims = verifyAccessToken(token);
    if (claims.role !== "admin") {
      return res.status(403).json({ message: "This account doesn't have access to billing." });
    }
    req.user = { id: claims.sub, email: claims.email, role: claims.role };
    return next();
  } catch {
    return res.status(401).json({ message: "Your session expired. Sign in again." });
  }
}
