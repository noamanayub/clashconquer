import { CIVIC_RANGE, JAIL_BOXES, MAP_COLLIDERS, civicLineOfSight, isCastleGuardian, withinMeleeArc } from "@clash/shared";
import type { WorldSnapshot } from "@clash/shared/multiplayer";

export function nearbyCivicTarget(snapshot: WorldSnapshot | null, userId: string, forAttack = false, yaw?: number, range = CIVIC_RANGE) {
  if (!snapshot?.civic) return null;
  const { self, civic } = snapshot;
  const npcs = civic.npcs.filter((n) => n.health > 0).map((n) => ({ id: n.id, name: n.name, x: n.x, z: n.z, y: 1.1, npc: n, wantedStars: 0 }));
  const players = snapshot.players.filter((p) => p.id !== userId && p.connected && !p.inDuel).map((p) => ({ id: p.id, name: p.username, x: p.x, z: p.z, y: p.y, npc: null, wantedStars: p.wantedStars ?? 0 }));
  return [...npcs, ...players]
    .map((target) => ({ ...target, distance: Math.hypot(self.x - target.x, self.z - target.z), agreed: civic.attackTargets.includes(target.id) }))
    .filter((target) => !forAttack || yaw === undefined || withinMeleeArc(self, target, yaw, range))
    .filter((target) => target.distance <= range && Math.abs(target.y - self.y) < 2 && civicLineOfSight(self, target, civic.zone === "jail" ? JAIL_BOXES : MAP_COLLIDERS) && (!forAttack || civic.zone === "jail" || target.agreed || isCastleGuardian(target.id) || civic.stars > 0 || target.wantedStars >= 2))
    .sort((a, b) => (forAttack ? Number(b.agreed) - Number(a.agreed) : 0) || a.distance - b.distance)[0] ?? null;
}
