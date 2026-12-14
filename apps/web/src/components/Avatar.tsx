import styles from "./Avatar.module.css";

/** Background colors for generated (initials) avatars. */
const PALETTE = ["#d9a43a", "#1f7f7a", "#c2476b", "#5b7fd1", "#7aa64a", "#d9673a", "#8a5bd1", "#3aa0d9"];

function colorFor(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length] as string;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + second).toUpperCase();
}

interface Props {
  name: string;
  url: string | null;
  /** Stable seed for the generated color (e.g. player id). */
  seed: string;
  size?: number;
  dim?: boolean;
  /** Background color (personas pick theirs); defaults to one derived from `seed`. */
  color?: string;
  /** Persona profile cards use a rounded square. */
  shape?: "circle" | "rounded";
}

export function Avatar({ name, url, seed, size = 48, dim = false, color, shape = "circle" }: Props) {
  const background = color ?? colorFor(seed);
  const style = { width: size, height: size, fontSize: size * 0.38, background };
  const cls = `${styles.avatar} ${shape === "rounded" ? styles.rounded : ""} ${dim ? styles.dim : ""}`;
  return (
    <span className={cls} style={style} aria-hidden="true">
      {url ? (
        <img src={url} alt="" className={styles.img} />
      ) : (
        <span className={styles.initials}>{initials(name)}</span>
      )}
    </span>
  );
}
