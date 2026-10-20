import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import { superadminLoginBodySchema } from "./schemas.js";
import { signSuperadminToken, verifySuperadminCredentials } from "./superadminAuth.js";

export const billingRouter = Router();

const INVALID_CREDENTIALS_MESSAGE = "Invalid credentials";

const superadminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many login attempts. Try again later." },
});

billingRouter.post(
  "/admin/login",
  superadminLoginLimiter,
  validate({ body: superadminLoginBodySchema }),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    const valid = await verifySuperadminCredentials(email, password);
    if (!valid) {
      return res.status(401).json({ message: INVALID_CREDENTIALS_MESSAGE });
    }

    return res.json({ token: signSuperadminToken() });
  }),
);
