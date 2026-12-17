import {
  DEFAULT_SETTINGS,
  DRAWING_OPTIONS,
  type DrawingRound,
  LIMITS,
  type RoomSettings,
  TIMER_OPTIONS,
} from "@ai/shared";
import { useState } from "react";
import { useRoom } from "../lib/roomStore";
import { Button } from "./Button";
import styles from "./HostSettings.module.css";
import { Modal } from "./Modal";
import { Toggle } from "./Toggle";

const ROUNDS = Array.from(
  { length: LIMITS.maxRounds - LIMITS.minRounds + 1 },
  (_, i) => LIMITS.minRounds + i,
);

/**
 * The settings as one short card (ADR 0008 §8), so they don't crowd the lobby and setup screens.
 * "Change settings" (host) or "See settings" (everyone else) opens the full list in a dialog.
 */
export function SettingsSummary({ settings, editable }: { settings: RoomSettings; editable: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.summary}>
      <ul className={styles.summaryList} aria-label="Game settings" data-testid="settings-summary">
        {summarize(settings).map((line) => (
          <li key={line} className={styles.summaryItem}>
            {line}
          </li>
        ))}
      </ul>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {editable ? "Change settings" : "See settings"}
      </Button>
      {open && (
        <Modal title="Game settings" onClose={() => setOpen(false)} wide>
          <div className={styles.dialogBody}>
            <HostSettings settings={settings} editable={editable} />
            <Button onClick={() => setOpen(false)}>Done</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** The settings in a few words each. Toggles show only when they differ from the default. */
export function summarize(s: RoomSettings): string[] {
  const lines = [
    `${s.rounds} ${s.rounds === 1 ? "round" : "rounds"}`,
    s.roundTimerMinutes === null ? "Host opens each vote" : `${s.roundTimerMinutes} min chat`,
    s.voteTimerMinutes === null ? "Host closes each vote" : `${s.voteTimerMinutes} min vote`,
  ];
  if (s.autoPromptMinutes !== null) lines.push(`Prompts every ${s.autoPromptMinutes} min`);
  const drawing = drawingRoundsOf(s);
  lines.push(drawing.length === 0 ? "No drawing rounds" : `Drawing: ${drawing.join(", ")}`);
  if (s.publicResults !== DEFAULT_SETTINGS.publicResults)
    lines.push(s.publicResults ? "Results shown to everyone" : "Results private");
  if (s.typingIndicators !== DEFAULT_SETTINGS.typingIndicators)
    lines.push(s.typingIndicators ? "Typing indicators" : "No typing indicators");
  if (s.allowKickInGame !== DEFAULT_SETTINGS.allowKickInGame)
    lines.push(s.allowKickInGame ? "Host can remove players" : "No removals mid-game");
  return lines;
}

/** The scheduled drawing rounds that will actually happen, in order ("round 1", "final round"). */
function drawingRoundsOf(s: RoomSettings): string[] {
  const rounds = s.drawingRounds
    .filter((r): r is number => typeof r === "number" && r < s.rounds)
    .sort((a, b) => a - b)
    .map((r) => `round ${r}`);
  return s.drawingRounds.includes("final") ? [...rounds, "final round"] : rounds;
}

/** Room settings. Everyone sees them; only the host can change them, and not once play begins. */
export function HostSettings({ settings, editable }: { settings: RoomSettings; editable: boolean }) {
  const send = useRoom((s) => s.send);
  return (
    <>
      <div className={styles.grid}>
        <Choice
          label="Rounds"
          hint="Each round ends with a vote. The last vote counts double."
          value={settings.rounds}
          options={ROUNDS.map((n) => [n, String(n)])}
          disabled={!editable}
          onChange={(v) => send({ type: "updateSettings", rounds: v as number })}
        />
        <Choice
          label="Round timer"
          hint="Chat time before the vote opens."
          value={settings.roundTimerMinutes}
          options={TIMER_OPTIONS.roundTimerMinutes.map((m) => [m, minutes(m, "Host decides")])}
          disabled={!editable}
          onChange={(v) => send({ type: "updateSettings", roundTimerMinutes: v })}
        />
        <Choice
          label="Vote timer"
          hint="Time to vote before it closes."
          value={settings.voteTimerMinutes}
          options={TIMER_OPTIONS.voteTimerMinutes.map((m) => [m, minutes(m, "Host decides")])}
          disabled={!editable}
          onChange={(v) => send({ type: "updateSettings", voteTimerMinutes: v })}
        />
        <Choice
          label="Automatic prompts"
          hint="A random prompt in General while chatting."
          value={settings.autoPromptMinutes}
          options={TIMER_OPTIONS.autoPromptMinutes.map((m) => [m, m === null ? "Off" : `Every ${m} min`])}
          disabled={!editable}
          onChange={(v) => send({ type: "updateSettings", autoPromptMinutes: v })}
        />
      </div>
      <DrawingSchedule settings={settings} editable={editable} />
      <Toggle
        label="Show vote results to everyone"
        hint="After each vote, post how many people identified each persona (never who voted for whom). Off: everyone only sees their own score."
        checked={settings.publicResults}
        disabled={!editable}
        onChange={(v) => send({ type: "updateSettings", publicResults: v })}
      />
      <Toggle
        label="Typing indicators"
        hint="Show when a persona is typing. Turn off if you're all in the same room."
        checked={settings.typingIndicators}
        disabled={!editable}
        onChange={(v) => send({ type: "updateSettings", typingIndicators: v })}
      />
      <Toggle
        label="Host can remove players mid-game"
        hint="Removing someone reveals who they were playing to everyone."
        checked={settings.allowKickInGame}
        disabled={!editable}
        onChange={(v) => send({ type: "updateSettings", allowKickInGame: v })}
      />
    </>
  );
}

function minutes(m: number | null, none: string): string {
  return m === null ? none : `${m} min`;
}

interface ChoiceProps {
  label: string;
  hint: string;
  value: number | null;
  options: Array<[number | null, string]>;
  disabled: boolean;
  onChange: (value: number | null) => void;
}

/** A labelled <select> over numbers (null = "off"). */
function Choice({ label, hint, value, options, disabled, onChange }: ChoiceProps) {
  return (
    <label className={styles.choice}>
      <span className={styles.label}>{label}</span>
      <select
        className={styles.select}
        value={value === null ? "" : String(value)}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
      >
        {options.map(([v, text]) => (
          <option key={text} value={v === null ? "" : String(v)}>
            {text}
          </option>
        ))}
      </select>
      <span className={styles.hint}>{hint}</span>
    </label>
  );
}

/**
 * Which rounds get a drawing round by themselves, when, and for how long (ADR 0007 §1a).
 * Chips for each round before the last, plus "Final" (which follows the round that's actually final).
 */
function DrawingSchedule({ settings, editable }: { settings: RoomSettings; editable: boolean }) {
  const send = useRoom((s) => s.send);
  const chosen = settings.drawingRounds;
  const chips: DrawingRound[] = [
    ...Array.from({ length: Math.max(0, settings.rounds - 1) }, (_, i) => i + 1),
    "final",
  ];
  const toggle = (r: DrawingRound) =>
    send({
      type: "updateSettings",
      drawingRounds: chosen.includes(r) ? chosen.filter((x) => x !== r) : [...chosen, r],
    });
  const active = chips.some((r) => chosen.includes(r));

  return (
    <fieldset className={styles.schedule} disabled={!editable}>
      <legend className={styles.label}>Drawing rounds</legend>
      <span className={styles.hint}>
        Everyone draws for a prompt; the drawings go up in General together. The host can also start one any
        time.
      </span>
      <div className={styles.chips}>
        {chips.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={chosen.includes(r)}
            className={`${styles.chip} ${chosen.includes(r) ? styles.chipOn : ""}`}
            onClick={() => toggle(r)}
          >
            {r === "final" ? "Final round" : `Round ${r}`}
          </button>
        ))}
      </div>
      {active && (
        <div className={styles.grid}>
          <Choice
            label="Starts"
            hint="Minutes into the round's chat."
            value={settings.drawingStartMinutes}
            options={DRAWING_OPTIONS.startMinutes.map((m) => [m, `After ${m} min`])}
            disabled={!editable}
            onChange={(v) => v !== null && send({ type: "updateSettings", drawingStartMinutes: v })}
          />
          <Choice
            label="Time to draw"
            hint="How long everyone gets."
            value={settings.drawingSeconds}
            options={DRAWING_OPTIONS.seconds.map((s) => [s, `${s} seconds`])}
            disabled={!editable}
            onChange={(v) => v !== null && send({ type: "updateSettings", drawingSeconds: v })}
          />
        </div>
      )}
    </fieldset>
  );
}
