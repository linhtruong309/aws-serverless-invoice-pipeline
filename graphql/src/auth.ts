import { createHash, timingSafeEqual } from "node:crypto";

export const REVIEWER_KEY_HEADER = "x-reviewer-key";

/**
 * Demo-grade access control: reading is public (the data is synthetic), but approving or
 * correcting an invoice needs the shared reviewer key. With no key configured, nobody can
 * review. A real deployment would use per-user sign-in (Cognito or a JWT authorizer) so the
 * audit trail could name the reviewer.
 */
export function isReviewer(presented: string | undefined | null, configured: string | undefined): boolean {
  if (!configured || !presented) return false;
  // Hash both sides so the comparison is constant-time even when the lengths differ
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(configured).digest();
  return timingSafeEqual(a, b);
}
