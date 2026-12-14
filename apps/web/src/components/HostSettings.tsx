import type { RoomSettings } from "@ai/shared";
import { useRoom } from "../lib/roomStore";
import { Toggle } from "./Toggle";

/** Room settings. Everyone sees them; only the host can change them, and not once play begins. */
export function HostSettings({ settings, editable }: { settings: RoomSettings; editable: boolean }) {
  const send = useRoom((s) => s.send);
  return (
    <>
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
