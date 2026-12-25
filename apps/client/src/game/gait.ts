// Walk and run cycles for the two-bone legs. Each foot is planted on the ground and slides back
// under the body at exactly the body's speed, so it never skates; the pelvis height comes out of
// the planted legs (it vaults over a straight-ish leg when walking and sinks into a springy knee
// when running), with a short flight between steps at speed.
//
// Units are rig units (the avatar root is scaled by `SCALE`); `foot` is the sole's pitch relative
// to the ground: negative lifts the toes (heel strike), positive points them down (push-off).
const TAU = Math.PI * 2;
const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
};

export const SCALE = 0.97;
const UPPER = 0.43, LOWER = 0.42;
const MAX_LEG = UPPER + LOWER - 0.012;
/** hip joint above the ground when standing */
export const HIP_REST = 0.91;
const SOLE = -0.0635, HEEL = -0.078, TOE = 0.2;

export function gaitDimensions(speed: number) {
  // people break from a walk into a jog a little above 2 m/s
  const jog = smooth((speed - 2.1) / 1.4), sprint = clamp((speed - 5) / 3);
  const run = clamp(jog * 0.55 + sprint * 0.45);
  // half the length of ground the planted foot covers, and the share of the cycle it is down
  const reach = lerp(0.4, 0.42, jog) + sprint * 0.05;
  // Going faster means longer flight between steps, not frantic feet.
  const stance = lerp(0.58, 0.36, jog) - clamp((speed - 3.6) / 1.4) * 0.04 - sprint * 0.07;
  const stride = (2 * reach * SCALE) / stance; // metres travelled per cycle (two steps)
  return { run, jog, reach, stance, stride };
}

/** phase advanced by travelling `distance` metres at `speed` */
export function gaitPhaseDistance(distance: number, speed: number) {
  return (distance / gaitDimensions(speed).stride) * TAU;
}

/** height of the ankle above the ground when the sole touches it at this pitch */
function ankleOnGround(pitch: number) {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  return Math.max(-SOLE * c + HEEL * s, -SOLE * c, -SOLE * c + TOE * s);
}

function legIK(down: number, z: number) {
  const length = Math.min(MAX_LEG, Math.max(0.2, Math.hypot(down, z)));
  const thigh = Math.atan2(-z, down) - Math.acos(clamp((UPPER ** 2 + length ** 2 - LOWER ** 2) / (2 * UPPER * length), -1, 1));
  const knee = Math.acos(clamp((length ** 2 - UPPER ** 2 - LOWER ** 2) / (2 * UPPER * LOWER), -1, 1));
  return { thigh, knee };
}

interface Foot {
  z: number;
  ankle: number;
  pitch: number;
  /** 1 while the foot carries weight */
  contact: number;
  /** progress through the stance (0..1), or -1 in the swing */
  u: number;
}

function foot(cycle: number, d: ReturnType<typeof gaitDimensions>): Foot {
  const { run, reach, stance } = d;
  const strike = -0.3 * (1 - run * 0.45), push = 0.42 + run * 0.28;
  if (cycle < stance) {
    const u = cycle / stance;
    // heel strike, roll flat, then the heel peels up and the toes push
    const pitch = strike * (1 - smooth(u / (0.22 - run * 0.1))) + push * smooth((u - 0.5) / 0.5) ** 1.3;
    const contact = smooth(u / 0.06) * smooth((1 - u) / 0.06);
    return { z: reach * (1 - 2 * u), ankle: ankleOnGround(pitch), pitch, contact, u };
  }
  const w = (cycle - stance) / (1 - stance);
  // leave the ground at the planted foot's speed, decelerate into the reach for the next step
  const tangent = (-2 * reach * (1 - stance)) / stance;
  const z = reach * (2 * w * w * (3 - 2 * w) - 1) + tangent * (2 * w ** 3 - 3 * w * w + w);
  const leaving = 1 - smooth(w / 0.3), arriving = smooth((w - 0.65) / 0.35);
  // toes come up through the swing so they clear the ground
  const pitch = push * leaving + strike * arriving - 0.25 * (1 - leaving) * (1 - arriving);
  // the foot rises steeply after toe-off (the knee folds) and skims in to land
  const lift = Math.sin(Math.PI * w ** 0.8) ** 1.4 * (0.07 + run * 0.2);
  return { z, ankle: ankleOnGround(pitch) + lift, pitch, contact: 0, u: -1 };
}

/** hip height the planted foot allows at this point of its stance */
function hipOver(f: { z: number; ankle: number; u: number }, run: number) {
  // walking: nearly straight leg with a give after heel strike; running: the knee sinks mid-stance
  const give = (1 - run) * 0.022 * Math.sin(Math.PI * clamp(f.u / 0.3)) + run * 0.035 * Math.sin(Math.PI * f.u);
  const leg = MAX_LEG * (1 - give);
  return f.ankle + Math.sqrt(Math.max(0.01, leg * leg - f.z * f.z));
}

export function gait(phase: number, speed: number) {
  const d = gaitDimensions(speed);
  const cycle = (((phase / TAU) % 1) + 1) % 1;
  const feet = [foot(cycle, d), foot((cycle + 0.5) % 1, d)];
  // The lowest hip any planted foot allows; between steps (flight) the hip arcs from take-off to
  // the next touchdown.
  // A foot only takes the weight gradually as it lands and gives it up as it leaves, so the
  // hip eases between the limits each leg sets instead of snapping to the lower one.
  let hip = HIP_REST - 0.008, weight = 0;
  for (const f of feet) {
    if (f.u < 0) continue;
    const w = smooth(f.u / 0.14) * smooth((1 - f.u) / 0.14);
    hip = Math.min(hip, hipOver(f, d.run) + (1 - w) * 0.25);
    weight += w;
  }
  if (weight < 1) {
    // progress through the airborne gap after the latest toe-off; on the ground it holds at the
    // nearer end (1 just after landing, 0 just before take-off)
    const flight = Math.max(0.01, 0.5 - d.stance), local = (((cycle - d.stance) % 0.5) + 0.5) % 0.5;
    const t = local < flight ? local / flight : local - flight < (0.5 - flight) / 2 ? 1 : 0;
    const off = hipOver({ z: -d.reach, ankle: ankleOnGround(0.42 + d.run * 0.28), u: 1 }, d.run);
    const on = hipOver({ z: d.reach, ankle: ankleOnGround(-0.3 * (1 - d.run * 0.45)), u: 0 }, d.run);
    const seconds = (flight * d.stride) / Math.max(speed, 0.1);
    const arc = Math.min(HIP_REST - 0.008, lerp(off, on, t) + 4 * t * (1 - t) * ((9.8 * seconds * seconds) / 8 / SCALE));
    hip = lerp(arc, hip, weight);
  }
  const legs = feet.map((f) => ({ ...legIK(hip - f.ankle, f.z), foot: f.pitch, contact: f.contact }));
  return { left: legs[0], right: legs[1], hip, stance: d.stance, run: d.run };
}
