/**
 * Run the GraphQL API on your laptop, no AWS needed: `npm run dev`.
 *
 * Storage is in memory, seeded with the real pipeline output for the sample PDFs
 * (dev/seed.json), so restarting the server resets every review. The dashboard's dev server
 * serves the PDFs themselves at /sample-pdfs/.
 */
import { startStandaloneServer } from "@apollo/server/standalone";
import { REVIEWER_KEY_HEADER, isReviewer } from "../src/auth.js";
import { InMemoryInvoiceRepository } from "../src/repository.js";
import type { Context } from "../src/resolvers.js";
import { createServer } from "../src/server.js";
import type { InvoiceRecord } from "../src/types.js";
import seed from "./seed.json" with { type: "json" };

const reviewerKey = process.env.REVIEWER_KEY ?? "local-dev-key";
const port = Number(process.env.PORT ?? 4000);
const repo = new InMemoryInvoiceRepository(seed as InvoiceRecord[]);

const { url } = await startStandaloneServer(createServer({ includeStacktrace: true }), {
  listen: { port },
  context: async ({ req }): Promise<Context> => {
    const header = req.headers[REVIEWER_KEY_HEADER];
    return {
      repo,
      pdfLink: async (r) => `/sample-pdfs/${encodeURIComponent(r.source_key)}`,
      canReview: isReviewer(Array.isArray(header) ? header[0] : header, reviewerKey),
      now: () => new Date(),
    };
  },
});

console.log(`GraphQL API ready at ${url} (reviewer key: ${reviewerKey})`);
