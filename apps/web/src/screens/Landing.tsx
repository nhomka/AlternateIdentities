import { normalizeRoomCode, ROOM_CODE_LENGTH } from "@ai/shared";
import { type FormEvent, useState } from "react";
import { Button } from "../components/Button";
import { ApiError, createRoom, getRoomInfo } from "../lib/api";
import { navigate } from "../lib/router";
import styles from "./Landing.module.css";

/** Remembered on this device so friends only type the room-creation code once. */
const CREATE_CODE_KEY = "ai.createCode";

export function Landing() {
  const [code, setCode] = useState("");
  const [createCode, setCreateCode] = useState(() => localStorage.getItem(CREATE_CODE_KEY) ?? "");
  const [needsCreateCode, setNeedsCreateCode] = useState(false);
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onCreate(e?: FormEvent) {
    e?.preventDefault();
    setBusy("create");
    setError(null);
    try {
      const newCode = await createRoom(createCode.trim() || undefined);
      if (createCode.trim()) localStorage.setItem(CREATE_CODE_KEY, createCode.trim());
      navigate(`/r/${newCode}`);
    } catch (err) {
      setBusy(null);
      if (err instanceof ApiError && err.code.startsWith("create_code_")) {
        setNeedsCreateCode(true);
        if (err.code === "create_code_invalid") {
          localStorage.removeItem(CREATE_CODE_KEY);
          setError("That room-creation code isn't right.");
        }
      } else if (err instanceof ApiError && err.code === "rate_limited") {
        setError("Too many new rooms from this network. Wait a minute and try again.");
      } else {
        setError("Couldn't create a room. Check your connection and try again.");
      }
    }
  }

  async function onJoin(e: FormEvent) {
    e.preventDefault();
    const normalized = normalizeRoomCode(code);
    if (!normalized) {
      setError(`Room codes are ${ROOM_CODE_LENGTH} letters.`);
      return;
    }
    setBusy("join");
    setError(null);
    try {
      const info = await getRoomInfo(normalized);
      if (!info.exists) {
        setError("No room with that code. Double-check it with your host.");
        setBusy(null);
        return;
      }
      navigate(`/r/${normalized}`);
    } catch {
      setError("Couldn't reach the server. Try again.");
      setBusy(null);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        {/* The wordmark (ADR 0006 §3): lowercase "whomst" and a tilted teal question mark. */}
        <h1 className={styles.title}>
          whomst
          <span className={styles.titleQ} aria-hidden="true">
            ?
          </span>
        </h1>
        <p className={styles.slogan}>Everyone's someone else. But whomst?</p>
        <p className={styles.tagline}>
          Chat in character, scheme in private, and figure out which of your friends is behind each persona.
        </p>
      </header>

      <section className={styles.card}>
        {needsCreateCode ? (
          <form className={styles.createCode} onSubmit={onCreate}>
            <label htmlFor="create-code" className={styles.createCodeLabel}>
              Room-creation code
              <span className={styles.createCodeHint}>
                While we playtest, creating a room needs the code from whoever invited you. Joining a room
                never does.
              </span>
            </label>
            <input
              id="create-code"
              className={styles.createCodeInput}
              value={createCode}
              onChange={(e) => setCreateCode(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={64}
              // biome-ignore lint/a11y/noAutofocus: shown only after the user asked to create a room
              autoFocus
            />
            <Button type="submit" size="lg" disabled={busy !== null || !createCode.trim()}>
              {busy === "create" ? "Creating…" : "Create a room"}
            </Button>
          </form>
        ) : (
          <Button size="lg" onClick={() => onCreate()} disabled={busy !== null}>
            {busy === "create" ? "Creating…" : "Create a room"}
          </Button>
        )}

        <div className={styles.divider}>
          <span>or join one</span>
        </div>

        <form className={styles.join} onSubmit={onJoin}>
          <label htmlFor="room-code" className="visually-hidden">
            Room code
          </label>
          <input
            id="room-code"
            className={styles.codeInput}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="Enter room code"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={ROOM_CODE_LENGTH + 4}
          />
          <Button type="submit" variant="secondary" disabled={busy !== null || code.trim().length === 0}>
            {busy === "join" ? "Joining…" : "Join"}
          </Button>
        </form>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
