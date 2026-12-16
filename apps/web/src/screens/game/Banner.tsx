import type { Takeover } from "@ai/shared";
import { useEffect } from "react";
import { useRoom } from "../../lib/roomStore";
import styles from "./Loop.module.css";

const VISIBLE_MS = 10_000;

/**
 * A non-blocking announcement (a prompt, or a new round) under the status bar.
 * It never takes focus, so someone typing in a side chat isn't interrupted
 * (ADR 0004 §5). Tapping a prompt or the gallery opens General, where they're posted.
 */
export function Banner({ onOpenGeneral }: { onOpenGeneral: () => void }) {
  const banner = useRoom((s) => s.banner);
  const dismiss = useRoom((s) => s.dismissBanner);

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(dismiss, VISIBLE_MS);
    return () => clearTimeout(t);
  }, [banner, dismiss]);

  if (!banner) return null;
  const { label, text } = describe(banner.takeover);
  const opensGeneral = banner.takeover.kind === "prompt" || banner.takeover.kind === "gallery";

  return (
    <div className={styles.banner} role="status" data-testid="banner" data-kind={banner.takeover.kind}>
      <button
        type="button"
        className={styles.bannerBody}
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()} // keep focus where it is
        onClick={() => {
          if (opensGeneral) onOpenGeneral();
          dismiss();
        }}
      >
        <span className={styles.bannerLabel}>{label}</span>
        <span className={styles.bannerText}>{text}</span>
      </button>
      <button
        type="button"
        className={styles.bannerClose}
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={dismiss}
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  );
}

function describe(t: Takeover): { label: string; text: string } {
  switch (t.kind) {
    case "prompt":
      return { label: "Prompt", text: t.text };
    case "roundStarted":
      return {
        label: t.final ? "Final round" : `Round ${t.round} of ${t.totalRounds}`,
        text: t.round === 1 ? "Let the chatting begin." : "Chat is open again.",
      };
    case "gallery":
      return {
        label: "Gallery",
        text: `${t.count} ${t.count === 1 ? "drawing is" : "drawings are"} up in General.`,
      };
    default:
      return { label: "Host", text: "" };
  }
}
