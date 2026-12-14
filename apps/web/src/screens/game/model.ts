/** Small derived-data helpers for the game screen (no state of their own). */
import type { Channel, PublicPersona, PublicRoom } from "@ai/shared";

export function personaMap(room: PublicRoom): Map<string, PublicPersona> {
  return new Map(room.personas.map((p) => [p.id, p]));
}

/** "General chat", or the other members' names for a side chat. */
export function channelTitle(
  channel: Channel,
  personas: Map<string, PublicPersona>,
  selfPersonaId: string | null,
): string {
  if (channel.kind === "general") return "General chat";
  const names = channel.memberPersonaIds
    .filter((id) => id !== selfPersonaId)
    .map((id) => personas.get(id)?.name ?? "Unknown");
  return names.join(", ");
}

/** Personas shown in a channel's roster: everyone for general, members for side chats. */
export function channelMembers(channel: Channel, room: PublicRoom): PublicPersona[] {
  if (channel.kind === "general") return room.personas;
  return room.personas.filter((p) => channel.memberPersonaIds.includes(p.id));
}

export function formatTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
