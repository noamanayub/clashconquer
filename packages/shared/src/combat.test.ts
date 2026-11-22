import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ARENA_ROUND_FRAMES,
  ARENA_SUDDEN_DEATH_FRAMES,
  DEFAULT_APPEARANCE,
  EMPTY_PUBLIC_EQUIPMENT,
  GUARD_BREAK_STUN_FRAMES,
  MOVE_FRAME_DATA,
  NEUTRAL_ARENA_INPUT,
  createInitialArenaState,
  stepArenaState,
  type ArenaControlInput,
  type ArenaSimState,
} from "./index.ts";

function makeDuel(
  statsA = { attack: 10, defense: 0 },
  statsB = { attack: 10, defense: 0 },
  tieBreakWinnerId = "player-a",
): ArenaSimState {
  const state = createInitialArenaState({
    duelId: "duel-test-1",
    fighterA: {
      userId: "player-a",
      username: "alice",
      appearance: DEFAULT_APPEARANCE,
      equipment: EMPTY_PUBLIC_EQUIPMENT,
      stats: statsA,
    },
    fighterB: {
      userId: "player-b",
      username: "bob",
      appearance: DEFAULT_APPEARANCE,
      equipment: EMPTY_PUBLIC_EQUIPMENT,
      stats: statsB,
    },
    tieBreakWinnerId,
    seedCommitment: "a".repeat(64),
  });
  // Place fighters within punch reach (1.2m apart)
  state.fighters[0].x = -0.6;
  state.fighters[1].x = 0.6;
  return state;
}

function stepFrames(
  state: ArenaSimState,
  count: number,
  inputA: ArenaControlInput = NEUTRAL_ARENA_INPUT,
  inputB: ArenaControlInput = NEUTRAL_ARENA_INPUT,
): ArenaSimState {
  let cur = state;
  for (let i = 0; i < count; i++) {
    cur = stepArenaState(cur, inputA, inputB);
  }
  return cur;
}

test("an equipped arena shield takes priority over movement and attacks while held", () => {
  const state = makeDuel();
  state.fighters[0].equipment = { ...EMPTY_PUBLIC_EQUIPMENT, offhand: "fire_shield" };
  const input = { ...NEUTRAL_ARENA_INPUT, block: true, horizontalAxis: -1, jump: true, dodge: true, punch: true };
  const guarding = stepFrames(state, 10, input);
  assert.equal(guarding.fighters[0].blocking, true);
  assert.equal(guarding.fighters[0].moveId, "none");
  assert.equal(guarding.fighters[0].grounded, true);
  assert.equal(guarding.fighters[0].x, state.fighters[0].x);

  const released = stepFrames(guarding, 1, { ...input, block: false });
  assert.equal(released.fighters[0].blocking, false);
  assert.equal(released.fighters[0].moveId, "none");
  assert.ok(released.fighters[0].x < guarding.fighters[0].x);
});

test("punch and kick follow exact startup/active/recovery frames and deduplicate active-frame hits", () => {
  let state = makeDuel();
  // Frame 1: press punch
  state = stepArenaState(
    state,
    { ...NEUTRAL_ARENA_INPUT, punch: true },
    NEUTRAL_ARENA_INPUT,
  );
  // Frames 2..6: startup (5 more frames = frame 6) -> still no damage
  state = stepFrames(state, MOVE_FRAME_DATA.punch.startup - 1);
  assert.equal(state.fighters[1].hp, 100);
  assert.equal(state.fighters[0].phase, "startup");

  // Frame 7 (first active frame): hit lands once for 6 damage
  state = stepArenaState(state, NEUTRAL_ARENA_INPUT, NEUTRAL_ARENA_INPUT);
  assert.equal(state.fighters[1].hp, 100 - MOVE_FRAME_DATA.punch.damage);
  assert.equal(state.fighters[0].phase, "active");

  // Frames 8..9 (remaining 2 active frames of punch): must NOT damage a second time
  state = stepFrames(state, MOVE_FRAME_DATA.punch.active - 1);
  assert.equal(
    state.fighters[1].hp,
    100 - MOVE_FRAME_DATA.punch.damage,
    "Repeated active frames of the same move instance must not deal extra damage",
  );

  // Frames 10..21: recovery finishes
  state = stepFrames(state, MOVE_FRAME_DATA.punch.recovery);
  assert.equal(state.fighters[0].moveId, "none");
});

test("buffered punch -> punch -> kick combo cancels through all three hits", () => {
  let state = makeDuel();
  // 1st punch at frame 1
  state = stepArenaState(
    state,
    { ...NEUTRAL_ARENA_INPUT, punch: true },
    NEUTRAL_ARENA_INPUT,
  );
  // Step to active frame 7
  state = stepFrames(state, 6);
  assert.equal(state.fighters[0].moveId, "punch");
  assert.equal(state.fighters[1].hp, 94);

  // Press 2nd punch inside cancel window (frame 8)
  state = stepArenaState(
    state,
    { ...NEUTRAL_ARENA_INPUT, punch: true },
    NEUTRAL_ARENA_INPUT,
  );
  assert.equal(state.fighters[0].moveId, "punch2");

  // Step through punch2 startup (5 frames) + 1 active frame = 6 frames
  state = stepFrames(state, 5);
  assert.equal(state.fighters[1].hp, 94 - MOVE_FRAME_DATA.punch2.damage);

  // Press kick inside punch2 cancel window
  state = stepArenaState(
    state,
    { ...NEUTRAL_ARENA_INPUT, kick: true },
    NEUTRAL_ARENA_INPUT,
  );
  assert.equal(state.fighters[0].moveId, "combo_kick");

  // Step through combo_kick startup (9 frames) + 1 active frame
  state = stepFrames(state, 9);
  assert.equal(
    state.fighters[1].hp,
    94 - MOVE_FRAME_DATA.punch2.damage - MOVE_FRAME_DATA.combo_kick.damage,
  );
  assert.equal(state.fighters[0].comboHits, 3);
});

test("frontal block absorbs damage with zero chip, drains stamina, and guard-breaks at zero stamina", () => {
  let state = makeDuel();
  state.fighters[1].stamina = 8; // One kick (10 pre-mitigation damage) will break guard!

  // Fighter A kicks while Fighter B holds block
  state = stepArenaState(
    state,
    { ...NEUTRAL_ARENA_INPUT, kick: true },
    { ...NEUTRAL_ARENA_INPUT, block: true },
  );
  state = stepFrames(
    state,
    MOVE_FRAME_DATA.kick.startup,
    NEUTRAL_ARENA_INPUT,
    { ...NEUTRAL_ARENA_INPUT, block: true },
  );

  // Kick connects on frame 13 against blocking Fighter B
  assert.equal(state.fighters[1].hp, 100, "Block must take zero chip damage");
  assert.equal(state.fighters[1].stamina, 0);
  assert.equal(state.fighters[1].guardBroken, true);
  assert.equal(state.fighters[1].stunFrames, GUARD_BREAK_STUN_FRAMES);
  assert.equal(state.fighters[1].phase, "guard_break");
});

test("dodge costs 20 stamina and grants invulnerability during frames 5..12", () => {
  let state = makeDuel();
  // Fighter A starts punch (hits on frame 7)
  // Fighter B starts dodge on frame 1 (invulnerable on frames 5..12)
  state = stepArenaState(
    state,
    { ...NEUTRAL_ARENA_INPUT, punch: true },
    { ...NEUTRAL_ARENA_INPUT, dodge: true },
  );
  assert.equal(state.fighters[1].stamina, 80);

  state = stepFrames(state, 6);
  assert.equal(state.fighters[1].invulnerable, true);
  assert.equal(
    state.fighters[1].hp,
    100,
    "Dodge i-frames must evade active attack",
  );
});

test("simultaneous hits batch without message-order bias and ties enter sudden death then precommitted tie-break", () => {
  let state = makeDuel();
  // Both fighters punch on frame 1 simultaneously
  state = stepArenaState(
    state,
    { ...NEUTRAL_ARENA_INPUT, punch: true },
    { ...NEUTRAL_ARENA_INPUT, punch: true },
  );
  state = stepFrames(state, MOVE_FRAME_DATA.punch.startup);
  assert.equal(state.fighters[0].hp, 94);
  assert.equal(state.fighters[1].hp, 94);

  // Fast-forward to end of 60-second round with equal HP and equal damage dealt
  state.remainingFrames = 1;
  state = stepArenaState(state, NEUTRAL_ARENA_INPUT, NEUTRAL_ARENA_INPUT);
  assert.equal(state.status, "fighting");
  assert.equal(state.suddenDeath, true);
  assert.equal(state.remainingFrames, ARENA_SUDDEN_DEATH_FRAMES);

  // If sudden death expires with no further hit, precommitted tieBreakWinnerId resolves winner
  state.remainingFrames = 1;
  state = stepArenaState(state, NEUTRAL_ARENA_INPUT, NEUTRAL_ARENA_INPUT);
  assert.equal(state.status, "finished");
  assert.equal(state.reason, "tiebreak");
  assert.equal(state.winnerId, "player-a");
  assert.equal(state.loserId, "player-b");
  assert.ok(ARENA_ROUND_FRAMES === 3600);
});
