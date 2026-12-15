/**
 * Duplicate connection ids. The client picks a connection id per socket; a device
 * that reconnects under an id whose old socket is still half-open on the server
 * produces two sockets with one id. Pure so it can be unit-tested.
 */

/**
 * A new socket arrived with an id that open sockets already use.
 * "replace": they all belong to the same device, so close the old ones.
 * "refuse": another device (or one not yet identified) holds the id, so close the new one.
 */
export function settleDuplicate(tokenHash: string, others: Array<string | null>): "replace" | "refuse" {
  return others.every((t) => t === tokenHash) ? "replace" : "refuse";
}
