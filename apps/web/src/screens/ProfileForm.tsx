import { LIMITS, sanitizeDisplayName } from "@ai/shared";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { uploadAvatar } from "../lib/api";
import { prepareAvatar } from "../lib/image";
import { useRoom, useSelf } from "../lib/roomStore";
import styles from "./ProfileForm.module.css";

interface Props {
  mode: "join" | "edit";
  onDone?: () => void;
  onCancel?: () => void;
}

/**
 * Real-identity profile: the name and photo everyone sees in the lobby and on
 * the vote screen. Used both for joining and for editing.
 */
export function ProfileForm({ mode, onDone, onCancel }: Props) {
  const code = useRoom((s) => s.code) as string;
  const send = useRoom((s) => s.send);
  const join = useRoom((s) => s.join);
  const lastError = useRoom((s) => s.lastError);
  const self = useSelf();

  const [name, setName] = useState(self?.name ?? "");
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ name: string; since: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Revoke object URLs we created.
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.preview);
    },
    [photo],
  );

  // A server error that arrived after we submitted cancels the pending save.
  useEffect(() => {
    if (pending && lastError && lastError.at >= pending.since) {
      setError(lastError.message);
      setPending(null);
    }
  }, [lastError, pending]);

  // Edit mode: the server confirmed the rename, so apply photo changes and close.
  // (Join mode is finished by the store; this component unmounts on join.)
  useEffect(() => {
    if (mode !== "edit" || !pending || !self || self.name !== pending.name) return;
    setPending(null);
    void (async () => {
      try {
        if (photo) await uploadAvatar(code, photo.blob);
        else if (removePhoto && self.avatarUrl) send({ type: "updateProfile", clearAvatar: true });
        onDone?.();
      } catch {
        setError("Your name was saved, but the photo upload failed. Try another photo.");
      }
    })();
  }, [mode, pending, self, photo, removePhoto, code, send, onDone]);

  async function onPickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const blob = await prepareAvatar(file);
      setPhoto({ blob, preview: URL.createObjectURL(blob) });
      setRemovePhoto(false);
      setError(null);
    } catch {
      setError("That image couldn't be used. Try a JPEG or PNG photo.");
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = sanitizeDisplayName(name);
    if (!clean) {
      setError(`Enter a name (up to ${LIMITS.nameMaxLength} characters).`);
      return;
    }
    setError(null);
    setPending({ name: clean, since: Date.now() });
    if (mode === "join") join(clean, photo?.blob ?? null);
    else send({ type: "updateProfile", name: clean });
  }

  const previewUrl = photo?.preview ?? (removePhoto ? null : (self?.avatarUrl ?? null));
  const busy = pending !== null;

  return (
    <form className={styles.form} onSubmit={onSubmit}>
      <div className={styles.header}>
        <p className={styles.eyebrow}>{mode === "join" ? `Room ${code}` : "Your profile"}</p>
        <h1 className={styles.title}>{mode === "join" ? "Who are you, really?" : "Edit your profile"}</h1>
        <p className={styles.sub}>
          Your name and photo, or anything the others will recognize you by. You'll create your secret
          identity once the game starts.
        </p>
      </div>

      <div className={styles.photoRow}>
        <button
          type="button"
          className={styles.photoButton}
          onClick={() => fileInput.current?.click()}
          aria-label={previewUrl ? "Change photo" : "Add a photo"}
        >
          {/* Before you've joined there's no id to color by: stay neutral rather than recoloring per keystroke (#18). */}
          <Avatar
            name={name || "?"}
            url={previewUrl}
            seed={self?.id ?? ""}
            color={self ? undefined : "var(--surface-2)"}
            size={128}
          />
          <span className={styles.photoHint}>{previewUrl ? "Change" : "Add photo"}</span>
        </button>
        {previewUrl && (
          <Button
            variant="ghost"
            onClick={() => {
              setPhoto(null);
              setRemovePhoto(true);
            }}
          >
            Remove photo
          </Button>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={onPickPhoto}
          data-testid="photo-input"
        />
      </div>

      <label className={styles.field}>
        <span className={styles.label}>Name</span>
        <input
          className={styles.input}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={LIMITS.nameMaxLength}
          placeholder="What your friends call you"
          autoComplete="nickname"
          // biome-ignore lint/a11y/noAutofocus: the name field is the whole point of this screen
          autoFocus
        />
      </label>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <div className={styles.actions}>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? "Saving…" : mode === "join" ? "Join room" : "Save"}
        </Button>
      </div>
    </form>
  );
}
