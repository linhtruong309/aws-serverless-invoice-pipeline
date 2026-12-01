import type { ApolloClient } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { useCallback, useRef, useState } from "react";
import { HashRouter, Link, Route, Routes } from "react-router-dom";
import { createApolloClient } from "./apollo";
import { ReviewerKeyControl } from "./components/ReviewerKeyControl";
import { InvoiceListPage } from "./pages/InvoiceListPage";
import { ReviewPage } from "./pages/ReviewPage";
import { ReviewerKeyProvider, readStoredKey } from "./reviewerKey";

export function Layout() {
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            ✓
          </span>
          ICheck <span className="brand-sub">invoice review</span>
        </Link>
        <ReviewerKeyControl />
      </header>
      <Routes>
        <Route path="/" element={<InvoiceListPage />} />
        <Route path="/invoices/:sourceKey" element={<ReviewPage />} />
        <Route path="*" element={<InvoiceListPage />} />
      </Routes>
    </>
  );
}

export function App() {
  // The Apollo link reads the key from this ref on every request
  const keyRef = useRef<string | null>(readStoredKey());
  const [client] = useState<ApolloClient>(() => createApolloClient(() => keyRef.current));

  const onKeyChange = useCallback(
    (key: string | null) => {
      keyRef.current = key;
      // Refetch everything on screen with the new permissions
      void client.resetStore();
    },
    [client],
  );

  return (
    <ApolloProvider client={client}>
      <ReviewerKeyProvider initialKey={keyRef.current} onChange={onKeyChange}>
        {/* Hash routing works on any static host (GitHub Pages) without server rewrites */}
        <HashRouter>
          <Layout />
        </HashRouter>
      </ReviewerKeyProvider>
    </ApolloProvider>
  );
}
