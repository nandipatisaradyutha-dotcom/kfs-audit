/**
 * Server entry point for KFS Audit.
 * Serves Express API routes and mounts Vite middleware in dev (or static dist/ in prod).
 */

import dotenv from "dotenv";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { createServer as createViteServer } from "vite";
import { createApp } from "./server/app.ts";
import { getConfig } from "./server/config.ts";

dotenv.config();

async function startServer(): Promise<void> {
  const config = getConfig();
  const app = createApp({ config });
  const port = Number.parseInt(process.env.PORT ?? "3000", 10);

  if (!config.isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`KFS Audit server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err instanceof Error ? err.message : "unknown error");
  process.exit(1);
});
