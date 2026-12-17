import { LIMITS, PERSONA_COLORS, type PersonaFields } from "@ai/shared";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "../components/Button";
import { askConfirm } from "../components/ConfirmDialog";
import { SettingsSummary } from "../components/HostSettings";
import { PlayerPill } from "../components/PlayerPill";
import { ProfileCard } from "../components/ProfileCard";
import { uploadPersonaAvatar } from "../lib/api";
import { prepareAvatar } from "../lib/image";
import { useRoom, useSelf } from "../lib/roomStore";
import styles from "./Setup.module.css";

type Form = Omit<PersonaFields, "color"> & { color: (typeof PERSONA_COLORS)[number] };

const TEXT_FIELDS = [
  { key: "pronouns", label: "Pronouns", placeholder: "she/her, they/them, it…" },
  { key: "age", label: "Age", placeholder: "34, ancient, unknown…" },
  { key: "profession", label: "Profession", placeholder: "Side table" },
  { key: "location", label: "Location", placeholder: "Behind you" },
] as const;

function formOf(draft: PersonaFields | null, fallbackColor: Form["color"]): Form {
  return {
    name: draft?.name ?? "",
    color: (draft?.color as Form["color"] | undefined) ?? fallbackColor,
    pronouns: draft?.pronouns ?? "",
    age: draft?.age ?? "",
    profession: draft?.profession ?? "",
    location: draft?.location ?? "",
    bio: draft?.bio ?? "",
  };
}

function sameAs(form: Form, draft: PersonaFields | null): boolean {
  if (!draft) return false;
  return (Object.keys(form) as (keyof Form)[]).every((k) => form[k].trim() === draft[k].trim());
}

/**
 * Setup: everyone builds their secret persona. Other players only see whether
 * you're ready, never your draft (the server never sends it to them).
 */
export function Setup() {
  const room = useRoom((s) => s.room);
  const code = useRoom((s) => s.code) as string;
  const selfId = useRoom((s) => s.selfId);
  const draft = useRoom((s) => s.draft);
  const send = useRoom((s) => s.send);
  const lastError = useRoom((s) => s.lastError);
  const self = useSelf();

  // A random starting color, so the defaults don't hint at anything (like join order).
  const [initialColor] = useState(
    () => PERSONA_COLORS[Math.floor(Math.random() * PERSONA_COLORS.length)] as Form["color"],
  );
  const [form, setForm] = useState<Form>(() => formOf(draft, initialColor));
  const [savingSince, setSavingSince] = useState<number | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const saved = sameAs(form, draft);

  // The server confirmed the save (our draft now matches the form).
  useEffect(() => {
    if (savingSince !== null && saved) setSavingSince(null);
  }, [saved, savingSince]);

  // A server error after we submitted cancels the pending save.
  useEffect(() => {
    if (savingSince !== null && lastError && lastError.at >= savingSince) {
      setError(lastError.message);
      setSavingSince(null);
    }
  }, [lastError, savingSince]);

  if (!room || !self) return null;
  const isHost = self.isHost;
  const allReady = room.players.every((p) => p.ready);
  const readyCount = room.players.filter((p) => p.ready).length;

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setError(null);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setError("Give your persona a name.");
      return;
    }
    setError(null);
    setSavingSince(Date.now());
    send({ type: "savePersona", persona: form });
  }

  async function onPickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      await uploadPersonaAvatar(code, await prepareAvatar(file));
    } catch {
      setError("That image couldn't be used. Try a JPEG or PNG photo.");
    } finally {
      setPhotoBusy(false);
    }
  }

  function removePhoto() {
    if (!form.name.trim()) {
      setError("Name your persona before removing the photo.");
      return;
    }
    setSavingSince(Date.now());
    send({ type: "savePersona", persona: form, clearAvatar: true });
  }

  async function kick(playerId: string, name: string) {
    const ok = await askConfirm({
      title: "Remove player",
      message: `Remove ${name} from the room? They won't be able to rejoin.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (ok) send({ type: "kick", playerId });
  }

  return (
    <div className={styles.layout}>
      <header className={styles.intro}>
        <p className={styles.eyebrow}>Room {room.code} · Setup</p>
        <h1 className={styles.title}>Create your persona</h1>
        <p className={styles.dim}>
          Nobody will know this is you. Everyone sees every persona at the same time once the game begins.
        </p>
      </header>

      <form className={styles.builder} onSubmit={onSubmit}>
        <div className={styles.photoRow}>
          <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={photoBusy}>
            {photoBusy ? "Uploading…" : draft?.avatarUrl ? "Change photo" : "Add a photo"}
          </Button>
          {draft?.avatarUrl && (
            <Button variant="ghost" onClick={removePhoto}>
              Remove photo
            </Button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            hidden
            onChange={onPickPhoto}
            data-testid="persona-photo-input"
          />
        </div>

        <label className={styles.field}>
          <span className={styles.label}>Persona name</span>
          <input
            className={styles.input}
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            maxLength={LIMITS.personaNameMaxLength}
            placeholder="The Landlord"
            autoComplete="off"
          />
        </label>

        <fieldset className={styles.colors}>
          <legend className={styles.label}>Color</legend>
          {PERSONA_COLORS.map((c) => (
            <label key={c} className={styles.swatch} style={{ background: c }}>
              <input
                type="radio"
                name="color"
                value={c}
                checked={form.color === c}
                onChange={() => set("color", c)}
                aria-label={`Color ${c}`}
              />
            </label>
          ))}
        </fieldset>

        <div className={styles.grid}>
          {TEXT_FIELDS.map((f) => (
            <label key={f.key} className={styles.field}>
              <span className={styles.label}>{f.label}</span>
              <input
                className={styles.input}
                value={form[f.key]}
                onChange={(e) => set(f.key, e.target.value)}
                maxLength={LIMITS.personaFieldMaxLength}
                placeholder={f.placeholder}
                autoComplete="off"
              />
            </label>
          ))}
        </div>

        <label className={styles.field}>
          <span className={styles.label}>
            Bio{" "}
            <span className={styles.counter}>
              {form.bio.length}/{LIMITS.personaBioMaxLength}
            </span>
          </span>
          <textarea
            className={`${styles.input} ${styles.textarea}`}
            value={form.bio}
            onChange={(e) => set("bio", e.target.value)}
            maxLength={LIMITS.personaBioMaxLength}
            rows={3}
            placeholder="A few words, in character."
          />
        </label>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.actions}>
          <Button type="submit" disabled={saved || savingSince !== null}>
            {savingSince !== null ? "Saving…" : saved ? "Saved" : "Save persona"}
          </Button>
          <Button
            variant={self.ready ? "secondary" : "primary"}
            size="lg"
            disabled={!saved || !draft?.name}
            onClick={() => send({ type: "setReady", ready: !self.ready })}
          >
            {self.ready ? "Not ready" : "I'm ready"}
          </Button>
        </div>
        <p className={styles.hint}>
          {self.ready
            ? "You're ready. Editing your persona will un-ready you."
            : saved
              ? "Happy with it? Mark yourself ready."
              : "Save your persona, then mark yourself ready."}
        </p>
      </form>

      <aside className={styles.side}>
        <p className={styles.sectionLabel}>Preview</p>
        <ProfileCard
          persona={form}
          avatarUrl={draft?.avatarUrl ?? null}
          seed={draft?.id ?? "draft"}
          serial={null}
          compact
        />

        <p className={styles.sectionLabel}>
          Players{" "}
          <span className={styles.count}>
            {readyCount}/{room.players.length} ready
          </span>
        </p>
        <ul className={styles.list}>
          {room.players.map((p) => (
            <PlayerPill
              key={p.id}
              player={p}
              isSelf={p.id === selfId}
              action={
                isHost && p.id !== selfId ? (
                  <button
                    type="button"
                    className={styles.kick}
                    onClick={() => kick(p.id, p.name)}
                    aria-label={`Remove ${p.name}`}
                  >
                    ✕
                  </button>
                ) : undefined
              }
            />
          ))}
        </ul>

        <div className={styles.hostPanel}>
          <p className={styles.sectionLabel}>{isHost ? "Host controls" : "Room settings"}</p>
          <SettingsSummary settings={room.settings} editable={isHost} />
          {isHost && (
            <>
              <Button size="lg" disabled={!allReady} onClick={() => send({ type: "beginGame" })}>
                Begin game
              </Button>
              <p className={styles.hint}>
                {allReady ? "Everyone's ready." : "Waiting for everyone to be ready."}
              </p>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
