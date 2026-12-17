/**
 * The minigame plug-in point (ADR 0007 §4). RoomCore keeps only "which minigame is
 * running and when it ends" (`game.minigame`); each game's rules live in its own
 * module and reach the room only through this context.
 *
 * Secrecy: a context never exposes players or the persona→player mapping. Minigames
 * store everything under persona IDs, so they can't leak a pairing by construction.
 */
import type { HostTag, Takeover } from "@ai/shared";
import type { MinigameRecord, PersonaRecord } from "../state";

export interface MinigameContext {
  now(): number;
  /** Personas still in the game, alphabetical by name (never join order). */
  activePersonas(): PersonaRecord[];
  /** A Host message in General. */
  hostPost(text: string, tag: HostTag): void;
  /** An image message in General from a persona, with the given timestamp. */
  postImageAs(personaId: string, imageUrl: string, at: number): void;
  /** An automatic text message in General from a persona (`auto: true`), with the given timestamp. */
  postAutoTextAs(personaId: string, text: string, at: number): void;
  /** Public URL of a stored media file. */
  mediaUrl(file: string): string;
  deleteMedia(file: string): void;
  /** Sends an announcement to everyone still playing. */
  announce(takeover: Takeover): void;
}

export interface Minigame<Config, State extends MinigameRecord> {
  kind: State["kind"];
  /** Builds the starting state from already-validated config. */
  start(ctx: MinigameContext, config: Config): State;
  /** Has every player still in the game taken part? (Ends the minigame early.) */
  allDone(ctx: MinigameContext, state: State): boolean;
  /** Time is up, everyone is done, the host ended it, or a vote must start. */
  finish(ctx: MinigameContext, state: State): void;
  /** The host removed this persona's player: drop whatever it had. */
  dropPersona(ctx: MinigameContext, state: State, personaId: string): void;
}
