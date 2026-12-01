/// <reference types="vitest/config" />
import { createReadStream, existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const here = fileURLToPath(new URL(".", import.meta.url));

/**
 * Local development only: the local GraphQL server links each invoice to /sample-pdfs/<file>,
 * and this serves those files from ../sample_invoices. In AWS the link is a signed S3 URL.
 */
function samplePdfs(): Plugin {
  return {
    name: "sample-pdfs",
    configureServer(server) {
      server.middlewares.use("/sample-pdfs", (req, res, next) => {
        const name = basename(decodeURIComponent((req.url ?? "").split("?")[0] ?? ""));
        const file = resolve(here, "../sample_invoices", name);
        if (!name.endsWith(".pdf") || !existsSync(file)) return next();
        res.setHeader("Content-Type", "application/pdf");
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  // GitHub Pages serves the site from /<repo name>/; set by the deploy workflow
  base: process.env.VITE_BASE_PATH ?? "/",
  plugins: [react(), samplePdfs()],
  resolve: {
    alias: { "@shared": resolve(here, "../graphql/src") },
  },
  server: {
    // Lets the dashboard import the validation rules from ../graphql/src
    fs: { allow: [resolve(here, "..")] },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    include: ["src/**/*.test.tsx", "src/**/*.test.ts"],
  },
});
