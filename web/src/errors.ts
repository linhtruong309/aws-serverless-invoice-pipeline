import { CombinedGraphQLErrors } from "@apollo/client/errors";

export interface ApiProblem {
  message: string;
  code: string | null;
  issues: string[];
}

/** Turns an Apollo error into what the page shows: the server's message, code and issue list. */
export function describeError(error: unknown): ApiProblem {
  if (CombinedGraphQLErrors.is(error)) {
    const first = error.errors[0];
    const ext = first?.extensions ?? {};
    return {
      message: first?.message ?? error.message,
      code: typeof ext.code === "string" ? ext.code : null,
      issues: Array.isArray(ext.issues) ? ext.issues.filter((i): i is string => typeof i === "string") : [],
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { message: `Could not reach the invoice API (${message}).`, code: null, issues: [] };
}
