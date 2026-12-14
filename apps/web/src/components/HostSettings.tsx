import { LIMITS, type RoomSettings, TIMER_OPTIONS } from "@ai/shared";
import { useRoom } from "../lib/roomStore";
import styles from "./HostSettings.module.css";
import { Toggle } from "./Toggle";

const ROUNDS = Array.from(
  { length: LIMITS.maxRounds - LIMITS.minRounds + 1 },
  (_, i) => LIMITS.minRounds + i,
);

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
