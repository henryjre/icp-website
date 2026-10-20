import type { NextFunction, Request, Response } from "express";
import { verifySuperadminToken } from "./superadminAuth.js";

export function superadminGuard(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Missing bearer token" });
  }

  const token = header.slice("Bearer ".length);

  try {
    verifySuperadminToken(token);
    req.superadmin = true;
    return next();
  } catch {
    return res.status(401).json({ message: "Invalid or expired superadmin token" });
  }
}
