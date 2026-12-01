import { useQuery } from "@apollo/client/react";
import { useState, type FormEvent } from "react";
import { CAN_REVIEW } from "../graphql";
import { useReviewerKey } from "../reviewerKey";

/** Lets someone with the reviewer key turn on approving and correcting. Browsing needs no key. */
export function ReviewerKeyControl() {
  const { reviewerKey, setReviewerKey } = useReviewerKey();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  // Ask the API whether the key works, so a typo shows up straight away
  const { data, loading } = useQuery(CAN_REVIEW, { skip: !reviewerKey });

  function submit(e: FormEvent) {
    e.preventDefault();
    const key = value.trim();
    if (!key) return;
    setReviewerKey(key);
    setValue("");
    setEditing(false);
  }

  if (reviewerKey) {
    const rejected = !loading && data?.canReview === false;
    return (
      <div className="reviewer">
        <span className={rejected ? "reviewer-status bad" : "reviewer-status ok"} role="status">
          {loading ? "Checking key…" : rejected ? "Reviewer key not accepted" : "Signed in as reviewer"}
        </span>
        <button type="button" className="link-button" onClick={() => setReviewerKey(null)}>
          Sign out
        </button>
      </div>
    );
  }

  if (!editing) {
    return (
      <button type="button" className="button secondary" onClick={() => setEditing(true)}>
        Reviewer sign-in
      </button>
    );
  }

  return (
    <form className="reviewer" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="reviewer-key">
        Reviewer key
      </label>
      <input
        id="reviewer-key"
        type="password"
        autoComplete="off"
        placeholder="Reviewer key"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        autoFocus
      />
      <button type="submit" className="button">
        Sign in
      </button>
      <button type="button" className="link-button" onClick={() => setEditing(false)}>
        Cancel
      </button>
    </form>
  );
}
