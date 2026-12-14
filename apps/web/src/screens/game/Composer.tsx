import { LIMITS } from "@ai/shared";
import { type ChangeEvent, type FormEvent, type KeyboardEvent, useRef, useState } from "react";
import { uploadChatImage } from "../../lib/api";
import { prepareChatImage } from "../../lib/image";
import { useRoom } from "../../lib/roomStore";
import styles from "./Game.module.css";

/** Text input + image button + send. Enter sends; Shift+Enter adds a line. */
export function Composer({ channelId, placeholder }: { channelId: string; placeholder: string }) {
  const code = useRoom((s) => s.code) as string;
  const sendText = useRoom((s) => s.sendText);
  const notifyTyping = useRoom((s) => s.notifyTyping);
  const [text, setText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    sendText(channelId, clean);
    setText("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  async function onPickImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      await uploadChatImage(code, channelId, await prepareChatImage(file));
    } catch {
      setError("That image couldn't be sent.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <form className={styles.composer} onSubmit={submit}>
      {error && (
        <p className={styles.composerError} role="alert">
          {error}
        </p>
      )}
      <div className={styles.composerRow}>
        <button
          type="button"
          className={styles.iconButton}
          onClick={() => fileInput.current?.click()}
          disabled={uploading}
          aria-label="Send an image"
          title="Send an image"
        >
          {uploading ? "…" : "＋"}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={onPickImage}
          data-testid="chat-image-input"
        />
        <textarea
          className={styles.composerInput}
          value={text}
          rows={1}
          maxLength={LIMITS.messageMaxLength}
          placeholder={placeholder}
          aria-label="Message"
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value) notifyTyping(channelId);
          }}
          onKeyDown={onKeyDown}
        />
        <button type="submit" className={styles.send} disabled={!text.trim()} aria-label="Send">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M3 11.5 21 3l-8.5 18-2.2-7.3L3 11.5Z" fill="currentColor" />
          </svg>
        </button>
      </div>
    </form>
  );
}
