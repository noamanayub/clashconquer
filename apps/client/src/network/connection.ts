import { Client, type SeatReservation, type Room } from "@colyseus/sdk";
import {
  BASE_INVENTORY_SLOTS,
  CONTENT_VERSION,
  DOOR_WORD_COUNT,
  EMPTY_EQUIPPED_ITEMS,
  EMPTY_PUBLIC_EQUIPMENT,
  INITIAL_VITALS,
  PROTOCOL_VERSION,
  type ArenaControlInput,
  type DuelLocationState,
  type EquipmentSlotName,
  type GameInput,
  type GroundDropView,
  type InventorySnapshot,
  type ItemId,
  type PlayerProgression,
  type PlayerVitals,
  type WorldNodeState,
} from "@clash/shared";
import type {
  ArenaInputCommand,
  ArenaResultEvent,
  ArenaSnapshot,
  ChatMessageEvent,
  CommandAck,
  CommandError,
  CurrentSession,
  DuelOfferedEvent,
  DuelPrepareEvent,
  EmotePlayEvent,
  LobbySnapshot,
  LocationChangedEvent,
  MatchResultEvent,
  PlayerChallengeView,
  PublicPlayer,
  PublicWorldMotion,
  RoomSnapshot,
  SpectatorProjection,
  SurvivalState,
  TDMState,
  WorldInput,
  WorldSnapshot,
} from "@clash/shared/multiplayer";
import { api, errorMessage } from "../api";

export interface Admission {
  reservation: SeatReservation;
  roomId: string;
  mode: "public" | "lobby" | "tdm";
  locationRevision: string;
}
interface ResumeRecord {
  userId: string;
  roomId: string;
  mode: "public" | "lobby" | "tdm";
  token: string;
}
export interface InventoryNotice {
  kind: "error" | "success" | "info";
  text: string;
  at: number;
}
export interface ConnectionView {
  civic: import("@clash/shared").CivicSnapshot | null;
  tradeTarget: string | null;
  civicNotice: string;
  status: "joining" | "connected" | "reconnecting" | "left" | "error";
  message: string;
  population: number;
  capacity: number;
  players: PublicPlayer[];
  vitals: PlayerVitals;
  inventory: InventorySnapshot;
  storage: InventorySnapshot | null;
  progression: PlayerProgression;
  challenges: PlayerChallengeView[];
  chatHistory: ChatMessageEvent[];
  recentEmotes: EmotePlayEvent[];
  dayTimeRatio: number;
  locationState: DuelLocationState;
  penaltyUntil: number | null;
  activeChallenge: DuelOfferedEvent | null;
  prepare: DuelPrepareEvent | null;
  arena: ArenaSnapshot | null;
  arenaResult: ArenaResultEvent | null;
  returnImmuneUntil: number | null;
  survival: SurvivalState | null;
  tdm: TDMState | null;
  spectatorProjection: SpectatorProjection | null;
  matchResult: MatchResultEvent | null;
  nodes: WorldNodeState[];
  groundDrops: GroundDropView[];
  pendingRequestId: string | null;
  inventoryNotice: InventoryNotice | null;
  lobby: LobbySnapshot | null;
  rtt: number | null;
}
export interface RemoteFrame {
  receivedAt: number;
  snapshot: WorldSnapshot;
}
const EMPTY_INVENTORY: InventorySnapshot = {
  containerId: "",
  scope: "PUBLIC",
  scopeId: "public",
  revision: 0,
  capacity: BASE_INVENTORY_SLOTS,
  locked: false,
  items: [],
  equipment: { ...EMPTY_EQUIPPED_ITEMS },
  publicEquipment: { ...EMPTY_PUBLIC_EQUIPMENT },
  stats: { attack: 10, defense: 0 },
};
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
  private npcs = new Map<string, NonNullable<WorldSnapshot["civic"]>["npcs"][number]>();
  npcById(id: string) { return this.npcs.get(id); }
  frames: RemoteFrame[] = [];
  nextInputSeq = 1;
  nextArenaInputSeq = 1;
  private listeners = new Set<() => void>();
  private active = true;
  private timer?: ReturnType<typeof setInterval>;
  private fingerprint = "";
  private nodeSignature = "";
  private publicMotionRequested = false;
  private epoch = "";
  private readySentForDuelId = "";
  private stalledInputSince = 0;
  private lastInventoryRev = -1;
  private lastEquipmentKey = "";
  private lastCivicSig = "";
  private view: ConnectionView = {
    civic: null,
    tradeTarget: null,
    civicNotice: "",
    status: "joining",
    message: "Opening the realm…",
    population: 0,
    capacity: 10,
    players: [],
    vitals: { ...INITIAL_VITALS },
    inventory: EMPTY_INVENTORY,
    storage: null,
    progression: { xp: 0, level: 1, skillPoints: 0, revision: 0 },
    challenges: [],
    chatHistory: [],
    recentEmotes: [],
    dayTimeRatio: 0.35,
    locationState: "WORLD",
    activeChallenge: null,
    prepare: null,
    arena: null,
    arenaResult: null,
    returnImmuneUntil: null,
    penaltyUntil: null,
    survival: null,
    tdm: null,
    spectatorProjection: null,
    matchResult: null,
    nodes: [],
    groundDrops: [],
    pendingRequestId: null,
    inventoryNotice: null,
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
  clearInventoryNotice = () => {
    if (this.view.inventoryNotice) this.update({ inventoryNotice: null });
  };
  dismissArenaResult = () => {
    if (this.view.arenaResult) this.update({ arenaResult: null });
  };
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
      let room: Room<unknown, unknown> | null = null;
      const cached = pendingAdmission;
      const matchesMode = (m: "public" | "lobby" | "tdm") =>
        m === this.mode || (this.mode === "lobby" && m === "tdm");
      if (
        cached &&
        matchesMode(cached.mode) &&
        (!this.roomId || cached.roomId === this.roomId)
      ) {
        pendingAdmission = null;
        room = await this.client.consumeSeatReservation<unknown>(
          cached.reservation,
        );
      } else if (
        current &&
        matchesMode(current.mode) &&
        (!this.roomId || current.roomId === this.roomId) &&
        stored?.userId === this.userId &&
        stored.roomId === current.roomId
      ) {
        let resumed: Room<unknown, unknown> | null = null;
        for (let i = 0; i < 3 && this.active; i++) {
          try {
            resumed = await this.client.reconnect<unknown>(stored.token);
            break;
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
        }
        if (resumed) {
          room = resumed;
        } else {
          // Stale or expired reconnection token (e.g. after server restart): clear & re-admit cleanly.
          sessionStorage.removeItem(storageKey);
          await api("/sessions/leave", { method: "POST" }).catch(() => {});
        }
      } else if (current) {
        throw new Error(
          "You already have a session in another tab. Leave it before opening another.",
        );
      }
      if (!room) {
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
      this.publicMotionRequested = false;
      room.reconnection.maxRetries = 20;
      room.reconnection.minDelay = 250;
      room.reconnection.maxDelay = 1500;
      room.reconnection.minUptime = 0;
      room.reconnection.maxEnqueuedMessages = 0;
      this.store();
      room.onMessage("snapshot", (value: RoomSnapshot) => this.receive(value));
      room.onMessage("world.motion", (value: PublicWorldMotion) => this.receiveWorldMotion(value));
      room.onMessage("net.pong", (sent: number) => {
        if (typeof sent === "number")
          this.update({
            rtt: Math.max(0, Math.round(performance.now() - sent)),
          });
      });
      room.onMessage("command.error", (value: CommandError) =>
        this.update({
          pendingRequestId:
            !value.requestId || value.requestId === this.view.pendingRequestId
              ? null
              : this.view.pendingRequestId,
          message: value.message ?? "That action could not be completed.",
          inventoryNotice: {
            kind: "error",
            text: value.message ?? "That action could not be completed.",
            at: Date.now(),
          },
        }),
      );
      room.onMessage("command.ack", (value: CommandAck) =>
        this.update({
          pendingRequestId:
            !value?.requestId || value.requestId === this.view.pendingRequestId
              ? null
              : this.view.pendingRequestId,
          message: "",
        }),
      );
      room.onMessage("duel.offered", (value: DuelOfferedEvent) => {
        this.update({ activeChallenge: value });
      });
      room.onMessage("civic.trade", (value: { targetId: string }) => this.update({ tradeTarget: value.targetId, civicNotice: "" }));
      room.onMessage("civic.notice", (value: string) => this.update({ civicNotice: value }));
      room.onMessage(
        "duel.declined",
        (value: { challengeId: string; byUsername: string }) => {
          this.update({
            activeChallenge: null,
            inventoryNotice: {
              kind: "info",
              text: `${value.byUsername} declined the duel challenge.`,
              at: Date.now(),
            },
          });
        },
      );
      room.onMessage("duel.prepare", (value: DuelPrepareEvent) => {
        this.update({
          activeChallenge: null,
          prepare: value,
          locationState: "TRANSFERRING",
        });
        this.confirmArenaReady(value.duelId);
      });
      room.onMessage(
        "duel.aborted",
        (value: { duelId: string; reason: string }) => {
          this.readySentForDuelId = "";
          this.update({
            prepare: null,
            arena: null,
            locationState: "WORLD",
            inventoryNotice: {
              kind: "error",
              text: value.reason,
              at: Date.now(),
            },
          });
        },
      );
      room.onMessage("location.changed", (value: LocationChangedEvent) => {
        this.epoch = value.locationRevision;
        if (value.mode === "arena") {
          this.nextArenaInputSeq = 1;
          this.update({
            locationState: "ARENA",
            prepare: null,
            activeChallenge: null,
          });
        } else {
          this.readySentForDuelId = "";
          this.frames = [];
          this.update({
            locationState: "WORLD",
            arena: null,
            prepare: null,
          });
        }
      });
      room.onMessage("arena.result", (value: ArenaResultEvent) => {
        this.update({
          arenaResult: value,
          arena: null,
          prepare: null,
        });
      });
      room.onMessage("match.result", (value: MatchResultEvent) => {
        this.update({
          matchResult: value,
          arena: null,
          prepare: null,
        });
      });
      room.onMessage("chat.message", (value: ChatMessageEvent) => {
        const next = [...this.view.chatHistory, value].slice(-25);
        this.update({ chatHistory: next });
      });
      room.onMessage("emote.played", (value: EmotePlayEvent) => {
        const next = [...this.view.recentEmotes, value].slice(-15);
        this.update({ recentEmotes: next });
      });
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
          pendingRequestId: null,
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
          pendingRequestId: null,
          message: "Restoring the latest server state…",
        });
      });
      room.onLeave(() => {
        if (this.active) {
          sessionStorage.removeItem(storageKey);
          this.update({
            status: "left",
            pendingRequestId: null,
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
  private receiveWorldMotion(movement: PublicWorldMotion) {
    const previous = this.latest;
    if (!this.active || !previous || this.view.status !== "connected" || this.view.locationState !== "WORLD" ||
        movement.locationRevision !== this.epoch || movement.locationRevision !== previous.locationRevision ||
        movement.serverTime <= previous.serverTime) return;
    const peers = new Map(previous.players.map((player) => [player.id, player]));
    const players: PublicPlayer[] = [];
    for (const [id, x, y, z, facing, animation] of movement.players) {
      const player = peers.get(id);
      if (player) players.push({ ...player, x, y, z, facing, animation });
    }
    const currentResidents = new Map(movement.residents.map(([id, x, z, facing]) => [id, { x, z, facing }]));
    const civic = previous.civic && {
      ...previous.civic,
      npcs: previous.civic.npcs.map((npc) => {
        const pose = currentResidents.get(npc.id);
        return pose ? { ...npc, ...pose } : npc;
      }),
    };
    this.recordWorldFrame({
      ...previous, civic, players, self: movement.self, serverTime: movement.serverTime,
      serverTick: movement.serverTick, lastProcessedInputSeq: movement.lastProcessedInputSeq,
    });
  }
  private recordWorldFrame(snapshot: WorldSnapshot) {
    this.latest = snapshot;
    this.npcs.clear();
    for (const npc of snapshot.civic?.npcs ?? []) this.npcs.set(npc.id, npc);
    this.frames.push({ receivedAt: performance.now(), snapshot });
    if (this.frames.length > 8) this.frames.shift();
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
      if (this.mode === "public" && !this.publicMotionRequested) {
        this.publicMotionRequested = true;
        this.room?.send("net.public-motion", snapshot.locationRevision);
      }
      if (this.epoch !== snapshot.locationRevision || this.latest?.civic?.zone !== snapshot.civic?.zone) {
        this.epoch = snapshot.locationRevision;
        this.frames = [];
        this.nextInputSeq = snapshot.lastProcessedInputSeq + 1;
      }
      this.recordWorldFrame(snapshot);
      const playerSig = snapshot.players
        .map(
          (p) =>
            `${p.id}:${p.connected}:${Object.values(p.appearance).join()}:${p.hp}:${p.wantedStars ?? 0}:${p.equipment?.weapon ?? ""}:${p.equipment?.offhand ?? ""}:${p.equipment?.chest ?? ""}:${p.equipment?.outfit ?? ""}:${p.restingBedId ?? ""}`,
        )
        .join("|");
      const nodeSig = JSON.stringify(snapshot.nodes);
      const nodes = nodeSig === this.nodeSignature ? this.view.nodes : snapshot.nodes ?? [];
      this.nodeSignature = nodeSig;
      const invRevision = snapshot.inventory?.revision ?? 0;
      const progRevision = snapshot.progression?.revision ?? 0;
      const challengeSig = snapshot.activeChallenge?.challengeId ?? "";
      const prepSig = snapshot.prepare?.duelId ?? "";
      const locState = snapshot.locationState ?? "WORLD";
      const survivalSig = snapshot.survival
        ? `${snapshot.survival.status}:${snapshot.survival.aliveCount}:${snapshot.survival.activeArenaCount}:${snapshot.survival.role}:${snapshot.survival.spectatingTargetId ?? ""}:${snapshot.survival.matchResult?.matchId ?? ""}`
        : "";
      const tdmSig = snapshot.tdm
        ? `${snapshot.tdm.status}:${snapshot.tdm.scores.alpha}:${snapshot.tdm.scores.bravo}:${snapshot.tdm.selfTeam}:${snapshot.tdm.selfRespawnAt ?? ""}:${snapshot.tdm.selfSpawnProtectedUntil ?? ""}:${snapshot.tdm.matchResult?.matchId ?? ""}`
        : "";
      const specSig = snapshot.spectatorProjection
        ? `${snapshot.spectatorProjection.mode}:${snapshot.spectatorProjection.targetId ?? ""}:${snapshot.spectatorProjection.arenaState?.frame ?? 0}`
        : "";
      const vitalsSig = `${snapshot.vitals?.hp ?? 100}:${snapshot.vitals?.energy ?? 100}`;
      const civic = snapshot.civic;
      if (civic && this.view.civic?.zone === civic.zone) {
        if (JSON.stringify(civic.crops) === JSON.stringify(this.view.civic.crops)) civic.crops = this.view.civic.crops;
        if (JSON.stringify(civic.construction) === JSON.stringify(this.view.civic.construction)) civic.construction = this.view.civic.construction;
        if (JSON.stringify(civic.legendaryChests) === JSON.stringify(this.view.civic.legendaryChests)) civic.legendaryChests = this.view.civic.legendaryChests;
      }
      // Fast lightweight civic signature instead of full JSON.stringify of 70 NPC objects every 200ms
      const civicSig = civic
        ? `${civic.zone}|${civic.stars}|${civic.kills}|${civic.outlawWard}|${civic.jailAlert}|${civic.settlement?.minute ?? ""}|${civic.settlement?.stage ?? ""}|${civic.arena?.player ?? ""}|${civic.arena?.opponentId ?? ""}|${civic.hold?.targetId ?? ""}|${civic.pendingFight?.initiatorId ?? ""}:${civic.pendingFight?.targetId ?? ""}:${civic.pendingFight?.expiresAt ?? 0}|${civic.effects?.length ?? 0}|${civic.projectiles?.length ?? 0}|${civic.performances?.length ?? 0}|${civic.npcs.length}|${civic.npcs.map((n) => `${n.id}:${n.health}:${n.pose ?? ""}:${n.activity ?? ""}:${n.fightingPlayer ? 1 : 0}:${n.attack?.startedAt ?? 0}`).join(",")}|${JSON.stringify(civic.blackglass)}|${JSON.stringify(civic.shops)}`
        : "";
      const invObj = snapshot.inventory ?? EMPTY_INVENTORY;
      const eqKey = `${invObj.publicEquipment.weapon ?? ""}|${invObj.publicEquipment.offhand ?? ""}|${invObj.publicEquipment.back ?? ""}|${invObj.publicEquipment.helmet ?? ""}|${invObj.publicEquipment.chest ?? ""}|${invObj.publicEquipment.pants ?? ""}`;
      const stableInventory =
        invRevision === this.lastInventoryRev && eqKey === this.lastEquipmentKey
          ? this.view.inventory
          : invObj;
      this.lastInventoryRev = invRevision;
      this.lastEquipmentKey = eqKey;
      const stableCivic =
        civic && civicSig === this.lastCivicSig && this.view.civic?.zone === civic.zone
          ? this.view.civic
          : (civic ?? null);
      this.lastCivicSig = civicSig;
      const dropsSig = snapshot.groundDrops?.length
        ? snapshot.groundDrops.map((d) => `${d.id}:${d.quantity}`).join("|")
        : "";
      const signature = `${playerSig}#${nodeSig}#${invRevision}#${eqKey}#${progRevision}#${challengeSig}#${prepSig}#${locState}#${survivalSig}#${tdmSig}#${specSig}#${vitalsSig}#${civicSig}#${dropsSig}`;
      if (snapshot.prepare && this.readySentForDuelId !== snapshot.prepare.duelId) {
        this.confirmArenaReady(snapshot.prepare.duelId);
      }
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
          capacity: snapshot.capacity ?? 10,
          players: snapshot.players,
          vitals: snapshot.vitals ?? { ...INITIAL_VITALS },
          inventory: stableInventory,
          storage: snapshot.storage ?? this.view.storage,
          progression: snapshot.progression ?? this.view.progression,
          challenges: snapshot.challenges ?? this.view.challenges,
          chatHistory: snapshot.chatHistory ?? this.view.chatHistory,
          recentEmotes: snapshot.recentEmotes ?? this.view.recentEmotes,
          dayTimeRatio: snapshot.dayTimeRatio ?? this.view.dayTimeRatio,
          locationState: locState,
          activeChallenge: snapshot.activeChallenge ?? null,
          prepare: snapshot.prepare ?? null,
          arena: locState === "WORLD" ? null : this.view.arena,
          returnImmuneUntil: snapshot.returnImmuneUntil ?? null,
          penaltyUntil: snapshot.penaltyUntil ?? null,
          survival: snapshot.survival ?? null,
          tdm: snapshot.tdm ?? null,
          spectatorProjection: snapshot.spectatorProjection ?? null,
          matchResult:
            snapshot.survival?.matchResult ??
            snapshot.tdm?.matchResult ??
            this.view.matchResult,
          nodes,
          groundDrops: snapshot.groundDrops ?? [],
          civic: stableCivic,
          ...(this.view.civic?.zone !== snapshot.civic?.zone ? { tradeTarget: null } : {}),
        });
      }
    } else if (snapshot.kind === "arena") {
      if (this.epoch !== snapshot.locationRevision) {
        this.epoch = snapshot.locationRevision;
        const selfFighter = snapshot.state.fighters.find(
          (f) => f.userId === this.userId,
        );
        this.nextArenaInputSeq = (selfFighter?.lastProcessedInputSeq ?? 0) + 1;
      }
      this.update({
        status: "connected",
        message: "",
        locationState: "ARENA",
        prepare: null,
        activeChallenge: null,
        arena: snapshot,
      });
    } else if (snapshot.kind === "lobby") {
      this.epoch = snapshot.locationRevision;
      this.update({
        status: "connected",
        population: snapshot.members.length,
        lobby: snapshot,
        tdm: snapshot.tdm ?? null,
        matchResult: snapshot.matchResult ?? null,
        ...(snapshot.matchStatus === "LOBBY"
          ? {
              survival: null,
              spectatorProjection: null,
              arena: null,
              arenaResult: null,
            }
          : {}),
      });
    }
  }
  sendInput(input: GameInput): WorldInput | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    // Generous prediction window so minor latency jitter never freezes local movement;
    // paired with server-side adaptive queue draining so lead stays ~1-3 ticks in steady state.
    const lead = this.nextInputSeq - this.latest.lastProcessedInputSeq;
    if (lead > 36) {
      const now = performance.now();
      if (!this.stalledInputSince) this.stalledInputSince = now;
      if (now - this.stalledInputSince > 1500) {
        // Only resync if server genuinely stalled for >1.5s; keep sequence strictly monotonic
        this.stalledInputSince = 0;
      } else {
        return null;
      }
    } else {
      this.stalledInputSince = 0;
    }
    const sanitizedYaw = Number.isFinite(input.yaw) ? input.yaw : 0;
    const sanitizedForward = Math.max(-1, Math.min(1, Math.round(Number(input.forward) || 0)));
    const sanitizedRight = Math.max(-1, Math.min(1, Math.round(Number(input.right) || 0)));
    const cleanWord = (word: number) => Number.isFinite(word) ? Math.max(0, Math.min(2147483647, Math.trunc(word))) : 0;
    const sanitizedDoors = typeof input.doors === "number" ? cleanWord(input.doors)
      : input.doors?.length ? input.doors.slice(0, DOOR_WORD_COUNT).map(cleanWord) : 0;

    const command: WorldInput = {
      protocolVersion: PROTOCOL_VERSION,
      locationRevision: this.latest.locationRevision,
      inputSeq: Math.max(1, Math.min(2147483647, Math.round(this.nextInputSeq++) || 1)),
      input: {
        forward: sanitizedForward,
        right: sanitizedRight,
        yaw: sanitizedYaw,
        sprint: Boolean(input.sprint),
        jump: Boolean(input.jump),
        dodge: Boolean(input.dodge),
        walk: Boolean(input.walk),
        block: Boolean(input.block),
        doors: sanitizedDoors,
      },
    };
    this.room.send("world.input", command);
    return command;
  }
  sendTdmAction(action: { punch?: boolean; kick?: boolean; block?: boolean }) {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    ) {
      return;
    }
    this.room.send("tdm.input", {
      protocolVersion: PROTOCOL_VERSION,
      locationRevision: this.latest.locationRevision,
      inputSeq: Math.max(
        1,
        Math.min(2147483647, Math.round(this.nextInputSeq++) || 1),
      ),
      input: {
        forward: 0,
        right: 0,
        yaw: this.latest.self.facing,
        punch: Boolean(action.punch),
        kick: Boolean(action.kick),
        block: Boolean(action.block),
      },
    });
  }
  civicCommand(action: import("@clash/shared").CivicCommand["action"], targetId: string, phase: import("@clash/shared").CivicCommand["phase"] = "complete", requestId = crypto.randomUUID(), offerId?: import("@clash/shared").CivicCommand["offerId"], hand?: "weapon" | "offhand", shopItem?: import("@clash/shared").ItemId) {
    if (!this.room || this.view.status !== "connected" || !this.latest) return;
    this.room.send("civic.command", { action, targetId, phase, requestId, ...(offerId ? { offerId } : {}), ...(hand ? { hand } : {}), ...(shopItem ? { shopItem } : {}), locationRevision: this.latest.locationRevision });
  }
  shopOrder(shopId: string, item: import("@clash/shared").ItemId, buy: boolean) {
    this.civicCommand(buy ? "shop_buy" : "shop_sell", shopId, "complete", crypto.randomUUID(), undefined, undefined, item);
  }
  closeTrade = () => this.update({ tradeTarget: null });
  clearCivicNotice = () => this.update({ civicNotice: "" });
  interact(entityId: string): string | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.update({ pendingRequestId: requestId, inventoryNotice: null });
    this.room.send("world.interact", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: this.latest.locationRevision,
      entityId,
      expectedInventoryRevision: this.view.inventory.revision,
    });
    return requestId;
  }
  moveInventoryItem(
    fromSlot: number,
    toSlot: number,
    quantity: number,
  ): string | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.update({ pendingRequestId: requestId, inventoryNotice: null });
    this.room.send("inventory.move", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: this.latest.locationRevision,
      fromSlot,
      toSlot,
      quantity,
      expectedRevision: this.view.inventory.revision,
    });
    return requestId;
  }
  setEquipment(
    equipmentSlot: EquipmentSlotName,
    itemInstanceId: string | null,
  ): string | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.update({ pendingRequestId: requestId, inventoryNotice: null });
    this.room.send("equipment.set", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: this.latest.locationRevision,
      equipmentSlot,
      itemInstanceId,
      expectedRevision: this.view.inventory.revision,
    });
    return requestId;
  }
  craftItems(cells: readonly (ItemId | null)[]): string | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.update({ pendingRequestId: requestId, inventoryNotice: null });
    this.room.send("inventory.craft", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: this.latest.locationRevision,
      cells: [...cells],
      expectedRevision: this.view.inventory.revision,
    });
    return requestId;
  }
  combineItems(targetStackId: string, sourceStackId: string): string | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.update({ pendingRequestId: requestId, inventoryNotice: null });
    this.room.send("inventory.combine", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: this.latest.locationRevision,
      targetStackId,
      sourceStackId,
      expectedRevision: this.view.inventory.revision,
    });
    return requestId;
  }
  dropItem(stackId: string, quantity: number): string | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.update({ pendingRequestId: requestId, inventoryNotice: null });
    this.room.send("inventory.drop", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: this.latest.locationRevision,
      stackId,
      quantity,
      expectedRevision: this.view.inventory.revision,
    });
    return requestId;
  }
  pickupGroundDrop(dropId: string): string | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.update({ pendingRequestId: requestId, inventoryNotice: null });
    this.room.send("ground.pickup", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: this.latest.locationRevision,
      dropId,
    });
    return requestId;
  }
  consumeItem(stackId: string): string | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.update({ pendingRequestId: requestId, inventoryNotice: null });
    this.room.send("item.consume", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: this.latest.locationRevision,
      stackId,
      expectedRevision: this.view.inventory.revision,
    });
    return requestId;
  }
  challengePlayer(targetUserId: string): string | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.update({ pendingRequestId: requestId, inventoryNotice: null });
    this.room.send("duel.challenge", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: this.latest.locationRevision,
      targetUserId,
    });
    return requestId;
  }
  respondChallenge(challengeId: string, accept: boolean): string | null {
    if (
      this.view.status !== "connected" ||
      !this.latest ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.update({ pendingRequestId: requestId, inventoryNotice: null });
    this.room.send("duel.respond", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: this.latest.locationRevision,
      challengeId,
      accept,
    });
    return requestId;
  }
  confirmArenaReady(duelId: string): string | null {
    const rev = this.epoch || this.latest?.locationRevision;
    if (!rev || !this.room || !this.room.connection.isOpen) return null;
    this.readySentForDuelId = duelId;
    const requestId = crypto.randomUUID();
    this.room.send("arena.ready", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: rev,
      duelId,
      contentVersion: CONTENT_VERSION,
    });
    return requestId;
  }
  sendArenaInput(
    duelId: string,
    input: ArenaControlInput,
  ): ArenaInputCommand | null {
    const arena = this.view.arena;
    if (
      this.view.status !== "connected" ||
      !arena ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const selfFighter = arena.state.fighters.find(
      (f) => f.userId === this.userId,
    );
    if (
      selfFighter &&
      this.nextArenaInputSeq - selfFighter.lastProcessedInputSeq > 24
    )
      return null;
    const command: ArenaInputCommand = {
      protocolVersion: PROTOCOL_VERSION,
      locationRevision: arena.locationRevision,
      duelId,
      inputSeq: this.nextArenaInputSeq++,
      input,
    };
    this.room.send("arena.input", command);
    return command;
  }
  selectSpectateTarget(participantId: string): string | null {
    const rev = this.epoch || this.latest?.locationRevision;
    if (
      this.view.status !== "connected" ||
      !rev ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.room.send("spectate.select", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: rev,
      participantId,
    });
    return requestId;
  }
  unlockSkill(skillId: import("@clash/shared").SkillId): string | null {
    const rev = this.epoch || this.latest?.locationRevision;
    if (
      this.view.status !== "connected" ||
      !rev ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.room.send("skill.unlock", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: rev,
      skillId,
      expectedProgressionRevision: this.view.progression.revision,
    });
    return requestId;
  }
  equipAbility(
    slot: "Q" | "R",
    abilityId: import("@clash/shared").AbilityId | null,
  ): string | null {
    const rev = this.epoch || this.latest?.locationRevision;
    if (
      this.view.status !== "connected" ||
      !rev ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.room.send("ability.equip", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: rev,
      slot,
      abilityId,
      expectedProgressionRevision: this.view.progression.revision,
    });
    return requestId;
  }
  sendChat(text: string, channel: "room" | "spectator" = "room"): string | null {
    const rev =
      this.epoch ||
      this.view.lobby?.locationRevision ||
      this.latest?.locationRevision;
    if (
      this.view.status !== "connected" ||
      !rev ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.room.send("chat.send", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: rev,
      text,
      channel,
    });
    return requestId;
  }
  playEmote(emoteId: import("@clash/shared").EmoteId): string | null {
    const rev =
      this.epoch ||
      this.view.lobby?.locationRevision ||
      this.latest?.locationRevision;
    if (
      this.view.status !== "connected" ||
      !rev ||
      !this.room ||
      !this.room.connection.isOpen
    )
      return null;
    const requestId = crypto.randomUUID();
    this.room.send("emote.play", {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      locationRevision: rev,
      emoteId,
    });
    return requestId;
  }
  command(
    type:
      | "lobby.ready"
      | "lobby.configure"
      | "lobby.start"
      | "lobby.reset"
      | "tdm.ready"
      | "tdm.team"
      | "tdm.start",
    payload: Record<string, unknown> = {},
  ) {
    const rev =
      this.epoch ||
      this.view.lobby?.locationRevision ||
      this.latest?.locationRevision;
    if (this.view.status !== "connected" || !rev) return;
    this.update({ message: "" });
    this.room?.send(type, {
      ...payload,
      requestId: crypto.randomUUID(),
      locationRevision: rev,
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
