import type { Appearance } from "./index.ts";
import {
  ABILITY_DEFINITIONS,
  type AbilityId,
  type ArenaStatusKind,
} from "./expansion.ts";
import { loadoutVitalLimits, type LoadoutStats, type PublicEquippedItems } from "./inventory.ts";
import { isShield } from "./elements.ts";

export const ARENA_HZ = 60;
export const ARENA_DT = 1 / ARENA_HZ;
export const ARENA_ROUND_SECONDS = 60;
export const ARENA_ROUND_FRAMES = ARENA_ROUND_SECONDS * ARENA_HZ;
export const ARENA_SUDDEN_DEATH_SECONDS = 15;
export const ARENA_SUDDEN_DEATH_FRAMES = ARENA_SUDDEN_DEATH_SECONDS * ARENA_HZ;
export const ARENA_BOUNDS = 7.2;
export const ARENA_START_X = 2.6;
export const ARENA_MIN_SEPARATION = 0.72;
export const ARENA_MOVE_SPEED = 4.6;
export const ARENA_DODGE_SPEED = 7.6;
export const ARENA_JUMP_VELOCITY = 8.4;
export const ARENA_GRAVITY = -24;

export const CHALLENGE_RANGE = 6.5;
export const CHALLENGE_EXPIRY_MS = 15_000;
export const PREPARE_DEADLINE_MS = 10_000;
export const ARENA_RECONNECT_SECONDS = 10;
export const RETURN_IMMUNITY_MS = 3_000;

export const DUEL_WIN_XP = 10;
export const DAILY_PAIR_XP_CAP = 3;

export type DuelLocationState =
  | "WORLD"
  | "RESERVED"
  | "TRANSFERRING"
  | "ARENA"
  | "RESULT_PENDING"
  | "RETURNING";

export type CombatMoveId =
  | "none"
  | "punch"
  | "punch2"
  | "kick"
  | "combo_kick"
  | "dodge";

export type FighterActionPhase =
  | "idle"
  | "move"
  | "jump"
  | "block"
  | "startup"
  | "active"
  | "recovery"
  | "dodge"
  | "hit"
  | "guard_break"
  | "ko"
  | "victory";

export type DuelOutcomeReason =
  | "ko"
  | "timeout"
  | "sudden_death"
  | "forfeit"
  | "tiebreak"
  | "no_contest";

export interface MoveFrameDef {
  id: Exclude<CombatMoveId, "none">;
  startup: number;
  active: number;
  recovery: number;
  total: number;
  damage: number;
  reach: number;
  hitStun: number;
  staminaCost: number;
  invulnStart: number;
  invulnEnd: number;
  cancelStart: number;
  cancelEnd: number;
}

export const MOVE_FRAME_DATA: Record<
  Exclude<CombatMoveId, "none">,
  MoveFrameDef
> = {
  punch: {
    id: "punch",
    startup: 6,
    active: 3,
    recovery: 12,
    total: 21,
    damage: 6,
    reach: 1.65,
    hitStun: 10,
    staminaCost: 0,
    invulnStart: 0,
    invulnEnd: 0,
    cancelStart: 7,
    cancelEnd: 18,
  },
  punch2: {
    id: "punch2",
    startup: 5,
    active: 3,
    recovery: 11,
    total: 19,
    damage: 7,
    reach: 1.7,
    hitStun: 11,
    staminaCost: 0,
    invulnStart: 0,
    invulnEnd: 0,
    cancelStart: 6,
    cancelEnd: 16,
  },
  kick: {
    id: "kick",
    startup: 12,
    active: 4,
    recovery: 18,
    total: 34,
    damage: 10,
    reach: 1.95,
    hitStun: 14,
    staminaCost: 0,
    invulnStart: 0,
    invulnEnd: 0,
    cancelStart: 0,
    cancelEnd: 0,
  },
  combo_kick: {
    id: "combo_kick",
    startup: 9,
    active: 4,
    recovery: 16,
    total: 29,
    damage: 12,
    reach: 2.05,
    hitStun: 16,
    staminaCost: 0,
    invulnStart: 0,
    invulnEnd: 0,
    cancelStart: 0,
    cancelEnd: 0,
  },
  dodge: {
    id: "dodge",
    startup: 4,
    active: 8,
    recovery: 12,
    total: 24,
    damage: 0,
    reach: 0,
    hitStun: 0,
    staminaCost: 20,
    invulnStart: 5,
    invulnEnd: 12,
    cancelStart: 0,
    cancelEnd: 0,
  },
};

export const GUARD_BREAK_STUN_FRAMES = 30;
export const COMBO_BUFFER_FRAMES = 6;

export interface ArenaControlInput {
  horizontalAxis: number; // -1, 0, 1
  jump: boolean;
  punch: boolean;
  kick: boolean;
  block: boolean;
  dodge: boolean;
  abilityId?: AbilityId | null;
}

export const NEUTRAL_ARENA_INPUT: ArenaControlInput = {
  horizontalAxis: 0,
  jump: false,
  punch: false,
  kick: false,
  block: false,
  dodge: false,
  abilityId: null,
};

export interface ArenaActiveStatus {
  kind: ArenaStatusKind;
  stacks: number;
  expiresFrame: number;
}

export interface ArenaFighterState {
  userId: string;
  username: string;
  appearance: Appearance;
  equipment: PublicEquippedItems;
  stats: LoadoutStats;
  connected: boolean;
  reconnectUntil: number | null;
  x: number;
  y: number;
  vy: number;
  grounded: boolean;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  energy: number;
  maxEnergy: number;
  damageDealt: number;
  comboHits: number;
  moveId: CombatMoveId;
  moveFrame: number;
  moveInstanceId: number;
  moveHitConfirmed: boolean;
  lastStruckInstanceId: number;
  dodgeDir: 1 | -1;
  stunFrames: number;
  guardBroken: boolean;
  blocking: boolean;
  invulnerable: boolean;
  spentStaminaFrame: number;
  bufferedAction: "punch" | "kick" | null;
  bufferedFramesLeft: number;
  punchHeld: boolean;
  kickHeld: boolean;
  jumpHeld: boolean;
  dodgeHeld: boolean;
  phase: FighterActionPhase;
  lastProcessedInputSeq: number;
  allowedAbilities?: AbilityId[];
  slotQ?: AbilityId | null;
  slotR?: AbilityId | null;
  cooldowns?: Partial<Record<AbilityId, number>>;
  statuses?: ArenaActiveStatus[];
  lastCastAbilityId?: AbilityId | null;
  lastCastFrame?: number;
  stunImmunityUntilFrame?: number;
}

export interface ArenaHitEvent {
  frame: number;
  attackerId: string;
  targetId: string;
  moveId: Exclude<CombatMoveId, "none" | "dodge"> | AbilityId;
  damage: number;
  blocked: boolean;
  guardBroken: boolean;
}

export interface ArenaSimState {
  duelId: string;
  frame: number;
  remainingFrames: number;
  suddenDeath: boolean;
  status: "fighting" | "finished";
  winnerId: string | null;
  loserId: string | null;
  reason: DuelOutcomeReason | null;
  tieBreakWinnerId: string;
  seedCommitment: string;
  fighters: [ArenaFighterState, ArenaFighterState];
  lastHits: ArenaHitEvent[];
}

export function createInitialFighter(params: {
  userId: string;
  username: string;
  appearance: Appearance;
  equipment: PublicEquippedItems;
  stats: LoadoutStats;
  side: "left" | "right";
  allowedAbilities?: AbilityId[];
  slotQ?: AbilityId | null;
  slotR?: AbilityId | null;
}): ArenaFighterState {
  return {
    userId: params.userId,
    username: params.username,
    appearance: params.appearance,
    equipment: params.equipment,
    stats: params.stats,
    connected: true,
    reconnectUntil: null,
    x: params.side === "left" ? -ARENA_START_X : ARENA_START_X,
    y: 0,
    vy: 0,
    grounded: true,
    facing: params.side === "left" ? 1 : -1,
    hp: loadoutVitalLimits(params.stats).maxHp,
    maxHp: loadoutVitalLimits(params.stats).maxHp,
    stamina: loadoutVitalLimits(params.stats).maxStamina,
    maxStamina: loadoutVitalLimits(params.stats).maxStamina,
    energy: 100,
    maxEnergy: 100,
    damageDealt: 0,
    comboHits: 0,
    moveId: "none",
    moveFrame: 0,
    moveInstanceId: 0,
    moveHitConfirmed: false,
    lastStruckInstanceId: -1,
    dodgeDir: params.side === "left" ? -1 : 1,
    stunFrames: 0,
    guardBroken: false,
    blocking: false,
    invulnerable: false,
    spentStaminaFrame: -100,
    bufferedAction: null,
    bufferedFramesLeft: 0,
    punchHeld: false,
    kickHeld: false,
    jumpHeld: false,
    dodgeHeld: false,
    phase: "idle",
    lastProcessedInputSeq: 0,
    allowedAbilities: params.allowedAbilities ?? [],
    slotQ: params.slotQ ?? null,
    slotR: params.slotR ?? null,
    cooldowns: {},
    statuses: [],
    lastCastAbilityId: null,
    lastCastFrame: -1000,
    stunImmunityUntilFrame: 0,
  };
}

export function createInitialArenaState(params: {
  duelId: string;
  fighterA: Omit<Parameters<typeof createInitialFighter>[0], "side">;
  fighterB: Omit<Parameters<typeof createInitialFighter>[0], "side">;
  tieBreakWinnerId: string;
  seedCommitment: string;
}): ArenaSimState {
  return {
    duelId: params.duelId,
    frame: 0,
    remainingFrames: ARENA_ROUND_FRAMES,
    suddenDeath: false,
    status: "fighting",
    winnerId: null,
    loserId: null,
    reason: null,
    tieBreakWinnerId: params.tieBreakWinnerId,
    seedCommitment: params.seedCommitment,
    fighters: [
      createInitialFighter({ ...params.fighterA, side: "left" }),
      createInitialFighter({ ...params.fighterB, side: "right" }),
    ],
    lastHits: [],
  };
}

/**
 * Validated loadout modifier calculation within data-defined caps (D07).
 * Base attack is 10; sword (+12 attack) increases strike damage; chest armor (+15 defense) reduces incoming damage.
 */
export function computeCombatDamage(
  baseDamage: number,
  attackerAttack: number,
  defenderDefense: number,
): number {
  const clampedAtk = Math.max(10, Math.min(30, attackerAttack));
  const clampedDef = Math.max(0, Math.min(30, defenderDefense));
  const raw =
    baseDamage * (1 + (clampedAtk - 10) / 40) * (1 - clampedDef / 75);
  return Math.max(1, Math.round(raw));
}

function isMoveActive(fighter: ArenaFighterState): boolean {
  if (fighter.moveId === "none" || fighter.moveId === "dodge") return false;
  const def = MOVE_FRAME_DATA[fighter.moveId];
  return (
    fighter.moveFrame > def.startup &&
    fighter.moveFrame <= def.startup + def.active
  );
}

function computePhase(fighter: ArenaFighterState): FighterActionPhase {
  if (fighter.hp <= 0) return "ko";
  if (fighter.stunFrames > 0)
    return fighter.guardBroken ? "guard_break" : "hit";
  if (fighter.moveId === "dodge") return "dodge";
  if (fighter.moveId !== "none") {
    const def = MOVE_FRAME_DATA[fighter.moveId];
    if (fighter.moveFrame <= def.startup) return "startup";
    if (fighter.moveFrame <= def.startup + def.active) return "active";
    return "recovery";
  }
  if (fighter.blocking) return "block";
  if (!fighter.grounded) return "jump";
  return "idle";
}

function advanceFighterPreHit(
  fighter: ArenaFighterState,
  opponentX: number,
  input: ArenaControlInput,
  frame: number,
  nextInstanceBase: number,
): ArenaFighterState {
  const f: ArenaFighterState = { ...fighter };
  const axis = Math.max(-1, Math.min(1, Math.trunc(input.horizontalAxis)));
  const punchEdge = input.punch && !f.punchHeld;
  const kickEdge = input.kick && !f.kickHeld;
  const jumpEdge = input.jump && !f.jumpHeld;
  const dodgeEdge = input.dodge && !f.dodgeHeld;
  f.punchHeld = input.punch;
  f.kickHeld = input.kick;
  f.jumpHeld = input.jump;
  f.dodgeHeld = input.dodge;

  // Buffer punch/kick inputs for COMBO_BUFFER_FRAMES (6 frames)
  const shieldHeld = input.block && f.grounded && f.stamina > 0 && isShield(f.equipment.offhand);
  if (shieldHeld) {
    f.bufferedAction = null;
    f.bufferedFramesLeft = 0;
  } else if (punchEdge) {
    f.bufferedAction = "punch";
    f.bufferedFramesLeft = COMBO_BUFFER_FRAMES;
  } else if (kickEdge) {
    f.bufferedAction = "kick";
    f.bufferedFramesLeft = COMBO_BUFFER_FRAMES;
  } else if (f.bufferedFramesLeft > 0) {
    f.bufferedFramesLeft--;
    if (f.bufferedFramesLeft === 0) f.bufferedAction = null;
  }

  // Face opponent when not locked in a move or stun
  if (f.moveId === "none" && f.stunFrames === 0) {
    if (Math.abs(opponentX - f.x) > 0.01) {
      f.facing = opponentX >= f.x ? 1 : -1;
    }
  }

  // Advance stun timer
  if (f.stunFrames > 0) {
    f.stunFrames--;
    f.blocking = false;
    f.invulnerable = false;
    f.moveId = "none";
    f.moveFrame = 0;
    if (f.stunFrames === 0) f.guardBroken = false;
  } else {
    // Check combo cancel windows for punch -> punch2 -> combo_kick
    if (
      (f.moveId === "punch" || f.moveId === "punch2") &&
      f.bufferedAction !== null
    ) {
      const curDef = MOVE_FRAME_DATA[f.moveId];
      if (
        f.moveFrame >= curDef.cancelStart &&
        f.moveFrame <= curDef.cancelEnd
      ) {
        if (f.moveId === "punch" && f.bufferedAction === "punch") {
          f.moveId = "punch2";
          f.moveFrame = 0;
          f.moveInstanceId = nextInstanceBase;
          f.moveHitConfirmed = false;
          f.bufferedAction = null;
          f.bufferedFramesLeft = 0;
        } else if (f.moveId === "punch2" && f.bufferedAction === "kick") {
          f.moveId = "combo_kick";
          f.moveFrame = 0;
          f.moveInstanceId = nextInstanceBase;
          f.moveHitConfirmed = false;
          f.bufferedAction = null;
          f.bufferedFramesLeft = 0;
        }
      }
    }

    // Start a new move from neutral
    if (f.moveId === "none") {
      if (dodgeEdge && !shieldHeld && f.grounded && f.stamina >= MOVE_FRAME_DATA.dodge.staminaCost) {
        f.moveId = "dodge";
        f.moveFrame = 0;
        f.moveInstanceId = nextInstanceBase;
        f.moveHitConfirmed = false;
        f.dodgeDir = axis !== 0 ? (axis > 0 ? 1 : -1) : (-f.facing as 1 | -1);
        f.stamina = Math.max(0, f.stamina - MOVE_FRAME_DATA.dodge.staminaCost);
        f.spentStaminaFrame = frame;
        f.blocking = false;
      } else if (f.bufferedAction === "punch") {
        f.moveId = "punch";
        f.moveFrame = 0;
        f.moveInstanceId = nextInstanceBase;
        f.moveHitConfirmed = false;
        f.bufferedAction = null;
        f.bufferedFramesLeft = 0;
        f.blocking = false;
        f.comboHits = 0;
      } else if (f.bufferedAction === "kick") {
        f.moveId = "kick";
        f.moveFrame = 0;
        f.moveInstanceId = nextInstanceBase;
        f.moveHitConfirmed = false;
        f.bufferedAction = null;
        f.bufferedFramesLeft = 0;
        f.blocking = false;
        f.comboHits = 0;
      }
    }

    // Step active move frame
    if (f.moveId !== "none") {
      f.moveFrame++;
      const def = MOVE_FRAME_DATA[f.moveId];
      f.invulnerable =
        f.moveId === "dodge" &&
        f.moveFrame >= def.invulnStart &&
        f.moveFrame <= def.invulnEnd;
      f.blocking = false;
      if (f.moveId === "dodge" && f.moveFrame <= def.startup + def.active) {
        f.x += f.dodgeDir * ARENA_DODGE_SPEED * ARENA_DT;
      }
      if (f.moveFrame >= def.total) {
        f.moveId = "none";
        f.moveFrame = 0;
        f.invulnerable = false;
      }
    } else {
      f.invulnerable = false;
      f.blocking = input.block && f.grounded && f.stamina > 0;
      if (!f.blocking) {
        if (jumpEdge && f.grounded) {
          f.vy = ARENA_JUMP_VELOCITY;
          f.grounded = false;
        }
        if (axis !== 0) {
          const slowStacks =
            f.statuses?.find((s) => s.kind === "slow" && s.expiresFrame > frame)
              ?.stacks ?? 0;
          const speedMult = Math.max(0.6, 1 - slowStacks * 0.2);
          f.x += axis * ARENA_MOVE_SPEED * speedMult * ARENA_DT;
        }
      }
    }
  }

  // Vertical physics
  if (!f.grounded || f.vy !== 0) {
    f.y += f.vy * ARENA_DT;
    f.vy += ARENA_GRAVITY * ARENA_DT;
    if (f.y <= 0) {
      f.y = 0;
      f.vy = 0;
      f.grounded = true;
    }
  }

  // Stamina recovery: 10/s after 1s (60 frames) idle without spending stamina (D25)
  if (
    f.moveId !== "dodge" &&
    !f.blocking &&
    frame - f.spentStaminaFrame >= ARENA_HZ
  ) {
    f.stamina = Math.min(f.maxStamina, f.stamina + 10 * ARENA_DT);
  }

  f.x = Math.max(-ARENA_BOUNDS, Math.min(ARENA_BOUNDS, f.x));
  f.phase = computePhase(f);
  if (
    f.phase === "idle" &&
    f.grounded &&
    axis !== 0 &&
    !f.blocking &&
    f.moveId === "none" &&
    f.stunFrames === 0
  ) {
    f.phase = "move";
  }
  return f;
}

export function stepArenaState(
  previous: ArenaSimState,
  inputA: ArenaControlInput,
  inputB: ArenaControlInput,
): ArenaSimState {
  if (previous.status === "finished") return previous;

  const frame = previous.frame + 1;
  const prevA = previous.fighters[0];
  const prevB = previous.fighters[1];

  const a = advanceFighterPreHit(
    prevA,
    prevB.x,
    inputA,
    frame,
    frame * 2,
  );
  const b = advanceFighterPreHit(
    prevB,
    prevA.x,
    inputB,
    frame,
    frame * 2 + 1,
  );

  // Maintain horizontal capsule separation on the combat plane
  const dx = b.x - a.x;
  const dist = Math.abs(dx);
  if (dist < ARENA_MIN_SEPARATION && Math.abs(a.y - b.y) < 1.1) {
    const push = (ARENA_MIN_SEPARATION - dist) / 2;
    const dir = dx >= 0 ? 1 : -1;
    a.x = Math.max(-ARENA_BOUNDS, Math.min(ARENA_BOUNDS, a.x - dir * push));
    b.x = Math.max(-ARENA_BOUNDS, Math.min(ARENA_BOUNDS, b.x + dir * push));
  }

  // Evaluate both fighters' active hitboxes against pre-resolution hurtboxes from this same tick
  interface PendingHit {
    attackerIdx: 0 | 1;
    targetIdx: 0 | 1;
    moveDef: MoveFrameDef;
  }
  const batch: PendingHit[] = [];
  const checkAttack = (
    attacker: ArenaFighterState,
    defender: ArenaFighterState,
    attackerIdx: 0 | 1,
    targetIdx: 0 | 1,
  ) => {
    if (!isMoveActive(attacker)) return;
    if (defender.lastStruckInstanceId === attacker.moveInstanceId) return;
    if (defender.invulnerable) return;
    const def =
      MOVE_FRAME_DATA[attacker.moveId as Exclude<CombatMoveId, "none">];
    const deltaX = defender.x - attacker.x;
    const inFront = deltaX * attacker.facing >= -0.15;
    const withinReach = Math.abs(deltaX) <= def.reach;
    const verticalOverlap = Math.abs(defender.y - attacker.y) <= 1.25;
    if (inFront && withinReach && verticalOverlap) {
      batch.push({ attackerIdx, targetIdx, moveDef: def });
    }
  };

  checkAttack(a, b, 0, 1);
  checkAttack(b, a, 1, 0);

  const fighters: [ArenaFighterState, ArenaFighterState] = [a, b];
  const lastHits: ArenaHitEvent[] = [];

  // Tick statuses & process elemental ability casts (Phase 6 Task 1)
  for (let idx = 0; idx < 2; idx++) {
    const self = fighters[idx as 0 | 1];
    const opp = fighters[(1 - idx) as 0 | 1];
    const activeStatuses = (self.statuses ?? []).filter(
      (s) => s.expiresFrame > frame,
    );
    self.statuses = activeStatuses;
    const burnStatus = activeStatuses.find((s) => s.kind === "burn");
    if (burnStatus && frame % ARENA_HZ === 0) {
      const burnDmg = Math.min(4, burnStatus.stacks * 2);
      self.hp = Math.max(1, self.hp - burnDmg);
      opp.damageDealt += burnDmg;
    }
  }

  const processAbilityCast = (
    casterIdx: 0 | 1,
    targetIdx: 0 | 1,
    requestedAbility: AbilityId | null | undefined,
  ) => {
    if (!requestedAbility) return;
    const caster = fighters[casterIdx];
    const target = fighters[targetIdx];
    const def = ABILITY_DEFINITIONS[requestedAbility];
    if (!def) return;
    // Cannot cast while stunned, mid-move, without ownership, without energy, or before cooldown
    if (caster.stunFrames > 0 || caster.moveId !== "none" || caster.hp <= 0)
      return;
    const allowed = caster.allowedAbilities ?? [];
    const inSlots =
      caster.slotQ === requestedAbility || caster.slotR === requestedAbility;
    if (!allowed.includes(requestedAbility) && !inSlots) return;
    if (allowed.length > 0 && !allowed.includes(requestedAbility)) return;
    const readyFrame = caster.cooldowns?.[requestedAbility] ?? 0;
    if (frame < readyFrame) return;
    if (caster.energy < def.energyCost) return;

    caster.energy = Math.max(0, caster.energy - def.energyCost);
    caster.cooldowns = {
      ...(caster.cooldowns ?? {}),
      [requestedAbility]: frame + def.cooldownFrames,
    };
    caster.lastCastAbilityId = requestedAbility;
    caster.lastCastFrame = frame;
    caster.blocking = false;

    if (target.invulnerable) return;
    const deltaX = target.x - caster.x;
    const inFront = deltaX * caster.facing >= -0.25;
    const withinReach = Math.abs(deltaX) <= def.reach;
    const verticalOverlap = Math.abs(target.y - caster.y) <= 1.6;
    if (!inFront || !withinReach || !verticalOverlap) return;

    const attackerRelativeDir = caster.x >= target.x ? 1 : -1;
    const facingAttacker = target.facing === attackerRelativeDir;
    const blocked =
      target.blocking && target.stunFrames === 0 && facingAttacker;
    const rawDamage = computeCombatDamage(
      def.damage,
      caster.stats.attack,
      target.stats.defense,
    );
    const finalDamage = blocked ? Math.max(1, Math.floor(rawDamage * 0.25)) : rawDamage;

    target.hp = Math.max(0, target.hp - finalDamage);
    caster.damageDealt += finalDamage;

    if (!blocked) {
      if (def.statusEffect === "knockback") {
        target.x = Math.max(
          -ARENA_BOUNDS,
          Math.min(ARENA_BOUNDS, target.x + caster.facing * 1.4),
        );
      } else if (def.statusEffect === "stun") {
        // Stun has a strict cap and post-stun immunity window so opponents can never be permanently locked
        if (frame >= (target.stunImmunityUntilFrame ?? 0)) {
          target.stunFrames = Math.max(
            target.stunFrames,
            Math.min(24, def.statusDurationFrames),
          );
          target.stunImmunityUntilFrame =
            frame + def.statusDurationFrames + 90;
          target.moveId = "none";
          target.moveFrame = 0;
          target.blocking = false;
        }
      } else {
        const list = [...(target.statuses ?? [])];
        const existing = list.find((s) => s.kind === def.statusEffect);
        if (existing) {
          existing.stacks = Math.min(
            def.statusMaxStacks,
            existing.stacks + 1,
          );
          existing.expiresFrame = Math.max(
            existing.expiresFrame,
            frame + def.statusDurationFrames,
          );
        } else {
          list.push({
            kind: def.statusEffect,
            stacks: 1,
            expiresFrame: frame + def.statusDurationFrames,
          });
        }
        target.statuses = list;
      }
    }

    lastHits.push({
      frame,
      attackerId: caster.userId,
      targetId: target.userId,
      moveId: requestedAbility,
      damage: finalDamage,
      blocked,
      guardBroken: false,
    });
  };

  processAbilityCast(0, 1, inputA.abilityId);
  processAbilityCast(1, 0, inputB.abilityId);

  // Apply simultaneous hit batch
  for (const hit of batch) {
    const attacker = fighters[hit.attackerIdx];
    const target = fighters[hit.targetIdx];
    target.lastStruckInstanceId = attacker.moveInstanceId;

    const attackerRelativeDir = attacker.x >= target.x ? 1 : -1;
    const facingAttacker = target.facing === attackerRelativeDir;
    const blocked =
      target.blocking && target.stunFrames === 0 && facingAttacker;

    const mitigatedDamage = computeCombatDamage(
      hit.moveDef.damage,
      attacker.stats.attack,
      target.stats.defense,
    );

    if (blocked) {
      // Block absorbs frontal high/mid attack with 0 chip damage; costs stamina equal to pre-mitigation damage (D25)
      const staminaCost = hit.moveDef.damage;
      target.stamina = Math.max(0, target.stamina - staminaCost);
      target.spentStaminaFrame = frame;
      let guardBroken = false;
      if (target.stamina <= 0) {
        guardBroken = true;
        target.blocking = false;
        target.guardBroken = true;
        target.stunFrames = GUARD_BREAK_STUN_FRAMES;
        target.moveId = "none";
        target.moveFrame = 0;
      }
      lastHits.push({
        frame,
        attackerId: attacker.userId,
        targetId: target.userId,
        moveId: hit.moveDef.id as Exclude<CombatMoveId, "none" | "dodge">,
        damage: 0,
        blocked: true,
        guardBroken,
      });
    } else {
      target.hp = Math.max(0, target.hp - mitigatedDamage);
      attacker.damageDealt += mitigatedDamage;
      attacker.moveHitConfirmed = true;
      attacker.comboHits += 1;
      target.comboHits = 0;
      target.blocking = false;
      target.guardBroken = false;
      target.stunFrames = hit.moveDef.hitStun;
      target.moveId = "none";
      target.moveFrame = 0;
      lastHits.push({
        frame,
        attackerId: attacker.userId,
        targetId: target.userId,
        moveId: hit.moveDef.id as Exclude<CombatMoveId, "none" | "dodge">,
        damage: mitigatedDamage,
        blocked: false,
        guardBroken: false,
      });
    }
  }

  let remainingFrames = Math.max(0, previous.remainingFrames - 1);
  let suddenDeath = previous.suddenDeath;
  let status: ArenaSimState["status"] = "fighting";
  let winnerId: string | null = null;
  let loserId: string | null = null;
  let reason: DuelOutcomeReason | null = null;

  const resolveByTieRules = (
    timeoutReason: DuelOutcomeReason,
    allowSuddenDeath: boolean,
  ) => {
    if (fighters[0].hp !== fighters[1].hp) {
      const winIdx = fighters[0].hp > fighters[1].hp ? 0 : 1;
      winnerId = fighters[winIdx].userId;
      loserId = fighters[1 - winIdx].userId;
      reason = timeoutReason;
      status = "finished";
    } else if (fighters[0].damageDealt !== fighters[1].damageDealt) {
      const winIdx =
        fighters[0].damageDealt > fighters[1].damageDealt ? 0 : 1;
      winnerId = fighters[winIdx].userId;
      loserId = fighters[1 - winIdx].userId;
      reason = timeoutReason;
      status = "finished";
    } else if (allowSuddenDeath) {
      suddenDeath = true;
      remainingFrames = ARENA_SUDDEN_DEATH_FRAMES;
    } else {
      winnerId = previous.tieBreakWinnerId;
      loserId =
        fighters[0].userId === winnerId
          ? fighters[1].userId
          : fighters[0].userId;
      reason = "tiebreak";
      status = "finished";
    }
  };

  // Check KO or sudden-death hit resolution
  if (fighters[0].hp <= 0 && fighters[1].hp <= 0) {
    // Simultaneous KO: compare damageDealt, then precommitted server tie-break (D08)
    resolveByTieRules("tiebreak", false);
  } else if (fighters[0].hp <= 0 || fighters[1].hp <= 0) {
    const winIdx = fighters[0].hp > 0 ? 0 : 1;
    winnerId = fighters[winIdx].userId;
    loserId = fighters[1 - winIdx].userId;
    reason = suddenDeath ? "sudden_death" : "ko";
    status = "finished";
  } else if (
    suddenDeath &&
    lastHits.some((h) => !h.blocked && h.damage > 0)
  ) {
    // In sudden death, next valid damaging hit wins (D08)
    resolveByTieRules("sudden_death", false);
  } else if (remainingFrames <= 0) {
    if (!suddenDeath) {
      resolveByTieRules("timeout", true);
    } else {
      resolveByTieRules("tiebreak", false);
    }
  }

  for (const f of fighters) {
    if (status === "finished") {
      f.phase = f.userId === winnerId ? "victory" : "ko";
    } else {
      f.phase = computePhase(f);
    }
  }

  return {
    ...previous,
    frame,
    remainingFrames,
    suddenDeath,
    status,
    winnerId,
    loserId,
    reason,
    fighters,
    lastHits,
  };
}
