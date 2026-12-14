import type { RoomServer } from "./room/RoomServer";

export interface Env {
  Room: DurableObjectNamespace<RoomServer>;
  MEDIA: R2Bucket;
}
