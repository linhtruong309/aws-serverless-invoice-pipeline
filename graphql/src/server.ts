import { ApolloServer } from "@apollo/server";
import type { Context } from "./resolvers.js";
import { resolvers } from "./resolvers.js";
import { typeDefs } from "./schema.js";

export interface ServerOptions {
  /**
   * Put stack traces in error responses. Only for the local dev server: in AWS they would
   * show callers file paths and code structure. Apollo would otherwise decide from NODE_ENV,
   * which Lambda does not set, so it is explicit here.
   */
  includeStacktrace?: boolean;
}

export function createServer({ includeStacktrace = false }: ServerOptions = {}): ApolloServer<Context> {
  return new ApolloServer<Context>({
    typeDefs,
    resolvers,
    // The schema is the API's documentation, so leave it browsable
    introspection: true,
    includeStacktraceInErrorResponses: includeStacktrace,
  });
}
