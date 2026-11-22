import { CIVIC_RANGE, JAIL_BOXES, MAP_COLLIDERS, SPAR_RANGE, WORLD_SHOP_BY_ID, civicLineOfSight, constructionObstacles, inOutlawWard, isCastleGuardian, withinMeleeArc } from "@clash/shared";
import type { WorldSnapshot } from "@clash/shared/multiplayer";

export function nearbyCivicTarget(snapshot: WorldSnapshot | null, userId: string, forAttack = false, yaw?: number, range = CIVIC_RANGE, challengeable = false, minimumDot?: number) {
  if (!snapshot?.civic) return null;
  const { self, civic } = snapshot;
  const pit = civic.blackglass?.pit;
  if (pit?.status === "fighting" && !forAttack) return null;
  if (civic.arena?.player === "fighting") {
    const npc = civic.npcs.find((n) => n.id === civic.arena?.opponentId);
    if (!forAttack || civic.arena.phase !== "fighting" || !npc || (yaw !== undefined && !withinMeleeArc(self, npc, yaw, SPAR_RANGE))) return null;
    const distance = Math.hypot(npc.x - self.x, npc.z - self.z);
    return distance <= SPAR_RANGE ? { id: npc.id, name: npc.name, x: npc.x, z: npc.z, y: 1.1, npc, wantedStars: 0, agreed: true, distance } : null;
  }
  // arena regulars and spectators can only be challenged, never traded with or attacked
  const npcs = civic.npcs.filter((n) => n.health > 0 && (!n.arenaActivity || (challengeable && (n.arenaActivity === "waiting" || n.arenaActivity === "spectator")))).map((n) => {
    const counter = !forAttack && !challengeable && civic.shops?.[n.id] ? WORLD_SHOP_BY_ID.get(n.id) : undefined;
    return { id: n.id, name: n.name, x: counter?.x ?? n.x, z: counter?.z ?? n.z, y: 1.1 + (n.elevation ?? 0), npc: n, wantedStars: 0 };
  });
  const players = snapshot.players.filter((p) => p.id !== userId && p.connected && !p.inDuel).map((p) => ({ id: p.id, name: p.username, x: p.x, z: p.z, y: p.y, npc: null, wantedStars: p.wantedStars ?? 0 }));
  const boxes = civic.zone === "jail" ? JAIL_BOXES : MAP_COLLIDERS;
  const projects = civic.construction ? constructionObstacles(civic.construction) : [];
  return [...npcs, ...players]
    .filter((target) => pit?.status !== "fighting" || target.id === pit.opponentId)
    .filter((target) => !challengeable || (civic.outlawWard ? inOutlawWard(target) && !["warrior", "magician"].includes(target.npc?.job ?? "") : !!target.npc))
    .map((target) => ({ ...target, distance: Math.hypot(self.x - target.x, self.z - target.z), agreed: civic.attackTargets.includes(target.id) }))
    .filter((target) => !forAttack || yaw === undefined || withinMeleeArc(self, target, yaw, range, minimumDot))
    .filter((target) => target.distance <= range && Math.abs(target.y - self.y) < 2 && civicLineOfSight(self, target, boxes) && civicLineOfSight(self, target, projects) && (!forAttack || civic.zone === "jail" || target.agreed || isCastleGuardian(target.id) || civic.stars > 0 || target.wantedStars >= 2 || (civic.outlawWard && inOutlawWard(target))))
    .sort((a, b) => (forAttack ? Number(b.agreed) - Number(a.agreed) : 0) || a.distance - b.distance)[0] ?? null;
}
