import express from "express";
import cors from "cors";
import { requestLogger } from "./middleware/requestLogger.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { apiRouter } from "./routes.js";
import { shortLinksRouter } from "./modules/elements/shortLinks.js";
import { prisma } from "./lib/prisma.js";

export function createApp() {
  const app = express();
  // nginx sits in front: take the client IP from its X-Forwarded-For, so rate limits apply per visitor, not to everyone at once.
  app.set("trust proxy", 1);

  // Trust the first proxy hop (nginx). Without this, req.ip (and thus
  // express-rate-limit's default IP-based keying) always resolves to
  // nginx's own loopback address, bucketing every client into a single
  // shared rate-limit counter instead of one per real client IP.
  app.set("trust proxy", 1);

  app.use(cors());
  app.use(
    express.json({
      limit: "10mb",
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(requestLogger);

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/health/ready", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  // Public short QR links: /e/:token
  app.use("/e", shortLinksRouter);
  app.use("/api", apiRouter);

  app.use((req, res) => {
    res.status(404).json({ message: "That page or resource could not be found." });
  });

  app.use(errorHandler);

  return app;
}
