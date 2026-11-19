import {
  JAIL_RESOURCE_NODES,
  RESOURCE_COOLDOWN_STEPS,
  RESOURCE_NODES,
  computeResourceCooldownMs,
  type ResourceNodeDef,
  type WorldNodeState,
} from "@clash/shared";
import { HttpError } from "../http-error.js";

export interface PlayerCooldownState {
  count: number;
  readyAt: number;
}

export interface LiveNodeState {
  def: ResourceNodeDef;
  available: boolean;
  respawnAt: number | null;
  claimEpoch: number;
  reservedBy: string | null;
  claimedBy: Set<string>;
  playerCooldowns: Map<string, PlayerCooldownState>;
}

export function createLiveNodes(): Map<string, LiveNodeState> {
  const nodes = new Map<string, LiveNodeState>();
  for (const def of [...RESOURCE_NODES, ...JAIL_RESOURCE_NODES]) {
    nodes.set(def.id, {
      def,
      available: true,
      respawnAt: null,
      claimEpoch: 1,
      reservedBy: null,
      claimedBy: new Set(),
      playerCooldowns: new Map(),
    });
  }
  return nodes;
}

export function validateAndReserveNode(
  nodeState: LiveNodeState,
  userId: string,
  now: number,
): void {
  if (nodeState.reservedBy !== null) {
    throw new HttpError(
      409,
      "NODE_UNAVAILABLE",
      "That resource is currently being gathered.",
    );
  }
  if (nodeState.def.infinite) {
    const cd = nodeState.playerCooldowns.get(userId);
    if (cd && now < cd.readyAt) {
      const remainingSec = Math.max(1, Math.ceil((cd.readyAt - now) / 1000));
      throw new HttpError(
        409,
        "NODE_COOLDOWN",
        `Resource regenerating. Ready in ${remainingSec}s.`,
      );
    }
    nodeState.reservedBy = userId;
    return;
  }

  const maxClaims = nodeState.def.maxClaims ?? 1;
  if (nodeState.claimedBy.has(userId)) {
    throw new HttpError(
      409,
      "ALREADY_CLAIMED",
      "You have already claimed this treasure box.",
    );
  }
  if (!nodeState.available || nodeState.claimedBy.size >= maxClaims) {
    throw new HttpError(
      409,
      "NODE_UNAVAILABLE",
      "This treasure box is already empty.",
    );
  }
  nodeState.reservedBy = userId;
}

export function commitNodeGather(
  nodeState: LiveNodeState,
  userId: string,
  now: number,
): void {
  nodeState.reservedBy = null;
  nodeState.claimEpoch += 1;
  if (nodeState.def.infinite) {
    const prevCount = nodeState.playerCooldowns.get(userId)?.count ?? 0;
    const cooldownMs = computeResourceCooldownMs(prevCount);
    nodeState.playerCooldowns.set(userId, {
      count: (prevCount + 1) % RESOURCE_COOLDOWN_STEPS,
      readyAt: now + cooldownMs,
    });
    nodeState.available = true;
    nodeState.respawnAt = null;
    return;
  }

  nodeState.claimedBy.add(userId);
  const maxClaims = nodeState.def.maxClaims ?? 1;
  nodeState.available = nodeState.claimedBy.size < maxClaims;
  nodeState.respawnAt = null;
}

export function projectNodesForPlayer(
  nodes: Iterable<LiveNodeState>,
  userId: string | null,
  now: number,
): WorldNodeState[] {
  const result: WorldNodeState[] = [];
  for (const n of nodes) {
    if (n.def.infinite) {
      const cd = userId ? n.playerCooldowns.get(userId) : undefined;
      const onCooldown = Boolean(cd && now < cd.readyAt);
      result.push({
        ...n.def,
        available: !onCooldown,
        respawnAt: null,
        opened: false,
        cooldownUntil: onCooldown ? cd!.readyAt : null,
        gatherCount: cd?.count ?? 0,
      });
      continue;
    }

    const maxClaims = n.def.maxClaims ?? 1;
    const remainingClaims = Math.max(0, maxClaims - n.claimedBy.size);
    const claimedByUser = userId ? n.claimedBy.has(userId) : false;
    result.push({
      ...n.def,
      available: remainingClaims > 0 && !claimedByUser,
      respawnAt: null,
      opened: remainingClaims === 0,
      remainingClaims,
      maxClaims,
      cooldownUntil: null,
    });
  }
  return result;
}
