import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { SetContextLink } from "@apollo/client/link/context";

export const GRAPHQL_URL: string = import.meta.env.VITE_GRAPHQL_URL ?? "http://localhost:4000/";

export function createCache() {
  return new InMemoryCache({
    typePolicies: {
      // An invoice is identified by its S3 key, so a review result updates every view of it
      Invoice: { keyFields: ["sourceKey"] },
    },
  });
}

/** getReviewerKey is read on every request, so signing in or out takes effect immediately. */
export function createApolloClient(getReviewerKey: () => string | null) {
  const withReviewerKey = new SetContextLink((prev) => {
    const key = getReviewerKey();
    return key ? { headers: { ...prev.headers, "x-reviewer-key": key } } : {};
  });
  return new ApolloClient({
    link: withReviewerKey.concat(new HttpLink({ uri: GRAPHQL_URL })),
    cache: createCache(),
  });
}
