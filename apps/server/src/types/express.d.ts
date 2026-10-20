import type { Role } from "./auth.js";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        role: Role;
      };
      superadmin?: boolean;
      rawBody?: Buffer;
    }
  }
}

export {};
