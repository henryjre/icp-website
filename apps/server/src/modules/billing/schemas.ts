import { z } from "zod";

export const superadminLoginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
