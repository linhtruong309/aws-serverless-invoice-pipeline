import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

const STORAGE_KEY = "icheck.reviewerKey";

/**
 * The reviewer key lives in sessionStorage, so it is forgotten when the tab closes.
 * Storage can be unavailable (private mode, sandboxed frames), so every access is guarded.
 */
export function readStoredKey(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function storeKey(key: string | null) {
  try {
    if (key) sessionStorage.setItem(STORAGE_KEY, key);
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Without storage the key only lasts until the page reloads, which is fine
  }
}

interface ReviewerKeyState {
  reviewerKey: string | null;
  setReviewerKey: (key: string | null) => void;
}

const ReviewerKeyContext = createContext<ReviewerKeyState | null>(null);

interface ProviderProps {
  children: ReactNode;
  initialKey: string | null;
  /** Called after the key changes, e.g. to refetch data with the new permissions. */
  onChange?: (key: string | null) => void;
}

export function ReviewerKeyProvider({ children, initialKey, onChange }: ProviderProps) {
  const [reviewerKey, setKeyState] = useState<string | null>(initialKey);
  const setReviewerKey = useCallback(
    (key: string | null) => {
      storeKey(key);
      setKeyState(key);
      onChange?.(key);
    },
    [onChange],
  );
  const value = useMemo(() => ({ reviewerKey, setReviewerKey }), [reviewerKey, setReviewerKey]);
  return <ReviewerKeyContext.Provider value={value}>{children}</ReviewerKeyContext.Provider>;
}

export function useReviewerKey(): ReviewerKeyState {
  const state = useContext(ReviewerKeyContext);
  if (!state) throw new Error("useReviewerKey must be used inside ReviewerKeyProvider");
  return state;
}
