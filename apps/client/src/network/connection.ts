import { Client, type SeatReservation, type Room } from "@colyseus/sdk";
import {
  CONTENT_VERSION,
  PROTOCOL_VERSION,
  type GameInput,
} from "@clash/shared";
import type {
  CurrentSession,
  LobbySnapshot,
  PublicPlayer,
  RoomSnapshot,
  WorldInput,
  WorldSnapshot,
} from "@clash/shared/multiplayer";
import { api, errorMessage } from "../api";

export interface Admission {
  reservation: SeatReservation;
  roomId: string;
  mode: "public" | "lobby";
  locationRevision: string;
}
interface ResumeRecord {
  userId: string;
  roomId: string;
  mode: "public" | "lobby";
  token: string;
}
export interface ConnectionView {
  status: "joining" | "connected" | "reconnecting" | "left" | "error";
  message: string;
  population: number;
  players: PublicPlayer[];
  lobby: LobbySnapshot | null;
  rtt: number | null;
}
export interface RemoteFrame {
  receivedAt: number;
  snapshot: WorldSnapshot;
}
const storageKey = "cc_realtime";
let pendingAdmission: Admission | null = null;
export function stashAdmission(admission: Admission) {
  pendingAdmission = admission;
}

export class RealmConnection {
  readonly client = new Client(
    `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/realtime`,
  );
  room: Room<unknown, unknown> | null = null;
  latest: WorldSnapshot | null = null;
  frames: RemoteFrame[] = [];
  nextInputSeq = 1;
  private listeners = new Set<() => void>();
  private active = true;
  private timer?: ReturnType<typeof setInterval>;
  private fingerprint = "";
  private epoch = "";
  private view: ConnectionView = {
    status: "joining",
    message: "Opening the realm…",
    population: 0,
    players: [],
    lobby: null,
    rtt: null,
  };
  constructor(
    readonly userId: string,
    readonly mode: "public" | "lobby",
    readonly roomId?: string,
  ) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getView = () => this.view;
  private update(patch: Partial<ConnectionView>) {
    this.view = { ...this.view, ...patch };
    for (const listener of this.listeners) listener();
  }
  private store() {
    if (!this.room) return;
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({
        userId: this.userId,
        roomId: this.room.roomId,
        mode: this.mode,
        token: this.room.reconnectionToken,
      } satisfies ResumeRecord),
    );
  }
  async connect() {
    try {
      const current = await api<CurrentSession | null>("/sessions/current");
      let stored: ResumeRecord | null = null;
      try {
        stored = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      } catch {
        sessionStorage.removeItem(storageKey);
      }
      let room: Room<unknown, unknown>;
      const cached = pendingAdmission;
      if (
        cached &&
        cached.mode === this.mode &&
        (!this.roomId || cached.roomId === this.roomId)
      ) {
        pendingAdmission = null;
        room = await this.client.consumeSeatReservation<unknown>(
          cached.reservation,
        );
      } else if (
        current &&
        current.mode === this.mode &&
        (!this.roomId || current.roomId === this.roomId) &&
        stored?.userId === this.userId &&
        stored.roomId === current.roomId
      ) {
        let failure: unknown;
        let resumed: Room<unknown, unknown> | null = null;
        for (let i = 0; i < 4 && this.active; i++) {
          try {
            resumed = await this.client.reconnect<unknown>(stored.token);
            break;
          } catch (error) {
            failure = error;
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
        }
        if (!resumed) throw failure ?? new Error("Reconnect failed");
        room = resumed;
      } else {
        if (current)
          throw new Error(
            "You already have a session in another tab. Leave it before opening another.",
          );
        sessionStorage.removeItem(storageKey);
        const admission = await api<Admission>("/sessions/admit", {
          method: "POST",
          body: JSON.stringify({
            mode: this.mode,
            roomId: this.roomId,
            contentVersion: CONTENT_VERSION,
            region: "local",
          }),
        });
        room = await this.client.consumeSeatReservation<unknown>(
          admission.reservation,
        );
      }
      if (!this.active) {
        room.reconnection.enabled = false;
        room.connection.close(4001);
        return;
      }
      this.room = room;
      room.reconnection.maxRetries = 20;
      room.reconnection.minDelay = 250;
      room.reconnection.maxDelay = 1500;
      room.reconnection.minUptime = 0;
      room.reconnection.maxEnqueuedMessages = 0;
      this.store();
      room.onMessage("snapshot", (value: RoomSnapshot) => this.receive(value));
      room.onMessage("net.pong", (sent: number) => {
        if (typeof sent === "number")
          this.update({
            rtt: Math.max(0, Math.round(performance.now() - sent)),
          });
      });
      room.onMessage("command.error", (value: { message?: string }) =>
        this.update({
          message: value.message ?? "That action could not be completed.",
        }),
      );
      room.onMessage("command.ack", () => this.update({ message: "" }));
      room.onMessage("session.revoked", (value: { reason?: string }) => {
        sessionStorage.removeItem(storageKey);
        this.update({
          status: "left",
          message:
            value.reason ?? "Your session ended. Sign in again if needed.",
        });
      });
      room.onDrop(() =>
        this.update({
          status: "reconnecting",
          message: "Connection interrupted. Your seat is held for 30 seconds.",
        }),
      );
      room.onReconnect(() => {
        this.frames = [];
        // The SDK rotates its token immediately after invoking this callback.
        queueMicrotask(() => {
          if (this.active) this.store();
        });
        this.update({
          status: "reconnecting",
          message: "Restoring the latest server state…",
        });
      });
      room.onLeave(() => {
        if (this.active) {
          sessionStorage.removeItem(storageKey);
          this.update({
            status: "left",
            message: "The session ended or your reconnect window expired.",
          });
        }
      });
      room.onError((_code, message) =>
        this.update({
          message: message ?? "The connection encountered an error.",
        }),
      );
      this.timer = setInterval(() => {
        if (this.view.status === "connected")
          room.send("net.ping", performance.now());
      }, 3000);
      // The periodic snapshot also covers any message sent before listeners were attached.
      setTimeout(() => {
        if (this.active && this.view.status === "joining")
          this.update({
            status: "error",
            message: "The realm did not send its state. Please retry.",
          });
      }, 10000);
    } catch (error) {
      if (this.active)
        this.update({
          status: "error",
          message:
            error instanceof Error && !(error instanceof TypeError)
              ? error.message
              : errorMessage(error),
        });
    }
  }
  private receive(snapshot: RoomSnapshot) {
    if (
      !this.active ||
      !snapshot ||
      snapshot.protocolVersion !== PROTOCOL_VERSION ||
      snapshot.userId !== this.userId ||
      snapshot.roomId !== this.room?.roomId
    ) {
      if (snapshot?.protocolVersion !== PROTOCOL_VERSION)
        this.update({
          status: "error",
          message: "Reload the page to update the game protocol.",
        });
      return;
    }
    if (snapshot.kind === "world") {
      if (this.epoch !== snapshot.locationRevision) {
        this.epoch = snapshot.locationRevision;
        this.frames = [];
        this.nextInputSeq = snapshot.lastProcessedInputSeq + 1;
      }
      this.latest = snapshot;
      this.frames.push({ receivedAt: performance.now(), snapshot });
      if (this.frames.length > 8) this.frames.shift();
      const signature = snapshot.players
        .map(
          (p) =>
            `${p.id}:${p.connected}:${p.appearance.cape}:${p.appearance.hair}:${p.appearance.skin}`,
        )
        .join("|");
      if (
        signature !== this.fingerprint ||
        this.view.status !== "connected" ||
        this.view.population !== snapshot.population
      ) {
        this.fingerprint = signature;
        this.update({
          status: "connected",
          message: "",
          population: snapshot.population,
          players: snapshot.players,
        });
      }
    } else if (snapshot.kind === "lobby")
      this.update({
        status: "connected",
        population: snapshot.members.length,
        lobby: snapshot,
      });
  }
  sendInput(input: GameInput): WorldInput | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    // Bound prediction to a small lead even during long frames or delayed snapshots.
    if (this.nextInputSeq - this.latest.lastProcessedInputSeq > 16) return null;
    const command: WorldInput = {
      protocolVersion: PROTOCOL_VERSION,
      locationRevision: this.latest.locationRevision,
      inputSeq: this.nextInputSeq++,
      input: { ...input, walk: input.walk ?? false },
    };
    this.room.send("world.input", command);
    return command;
  }
  command(
    type: "lobby.ready" | "lobby.configure" | "lobby.start",
    payload: Record<string, unknown> = {},
  ) {
    if (this.view.status !== "connected" || !this.view.lobby) return;
    this.update({ message: "" });
    this.room?.send(type, {
      ...payload,
      requestId: crypto.randomUUID(),
      locationRevision: this.view.lobby.locationRevision,
    });
  }
  async leave() {
    if (this.room) this.room.reconnection.enabled = false;
    await api("/sessions/leave", { method: "POST" });
    sessionStorage.removeItem(storageKey);
    await this.room?.leave(true);
    this.update({ status: "left" });
  }
  stop() {
    this.active = false;
    if (this.timer) clearInterval(this.timer);
    if (this.room) {
      this.room.reconnection.enabled = false;
      this.room.connection.close(4001);
    }
    this.listeners.clear();
  }
}
