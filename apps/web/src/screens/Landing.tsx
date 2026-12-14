import { normalizeRoomCode, ROOM_CODE_LENGTH } from "@ai/shared";
import { type FormEvent, useState } from "react";
import { Button } from "../components/Button";
import { createRoom, getRoomInfo } from "../lib/api";
import { navigate } from "../lib/router";
import styles from "./Landing.module.css";

export function Landing() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onCreate() {
    setBusy("create");
    setError(null);
    try {
      const newCode = await createRoom();
      navigate(`/r/${newCode}`);
    } catch {
      setError("Couldn't create a room. Check your connection and try again.");
      setBusy(null);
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
        <div className={styles.mark} aria-hidden="true">
          <span className={styles.markFace} />
          <span className={styles.markQ}>?</span>
        </div>
        <h1 className={styles.title}>Alternate Identities</h1>
        <p className={styles.tagline}>
          Everyone plays someone else. Chat in character, scheme in private, and figure out which of your
          friends is behind each mask.
        </p>
      </header>

      <section className={styles.card}>
        <Button size="lg" onClick={onCreate} disabled={busy !== null}>
          {busy === "create" ? "Creating…" : "Create a room"}
        </Button>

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
            placeholder="CODE"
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
