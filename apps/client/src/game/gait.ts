const TAU = Math.PI * 2;

export function gaitDimensions(speed: number) {
  const run = Math.max(0, Math.min(1, (speed - 3.6) / 4.4));
  return { run, reach: 0.39 + run * 0.09, stance: 0.64 - run * 0.21 };
}

export function gaitPhaseDistance(distance: number, speed: number) {
  const { reach, stance } = gaitDimensions(speed);
  return distance * Math.PI * stance / reach;
}

export function gaitLeg(phase: number, speed: number) {
  const { run, reach, stance } = gaitDimensions(speed);
  const cycle = ((phase / TAU) % 1 + 1) % 1;
  let z: number, lift = 0;
  if (cycle < stance) {
    // The planted foot travels backward at the same speed as the body moves forward.
    z = reach * (1 - 2 * cycle / stance);
  } else {
    const swing = (cycle - stance) / (1 - stance);
    // Match the stance velocity at lift-off and landing rather than stopping the foot.
    const tangent = -2 * reach * (1 - stance) / stance;
    z = reach * (2 * swing * swing * (3 - 2 * swing) - 1)
      + tangent * (2 * swing ** 3 - 3 * swing ** 2 + swing);
    lift = Math.sin(swing * Math.PI) ** 2 * (0.065 + run * 0.18);
  }
  const down = 0.74 - run * 0.09 - lift;
  const upper = 0.43, lower = 0.42;
  const length = Math.min(upper + lower - 0.001, Math.hypot(down, z));
  const thigh = Math.atan2(-z, down) - Math.acos(Math.max(-1, Math.min(1, (upper ** 2 + length ** 2 - lower ** 2) / (2 * upper * length))));
  const knee = Math.acos(Math.max(-1, Math.min(1, (length ** 2 - upper ** 2 - lower ** 2) / (2 * upper * lower))));
  return { thigh, knee, foot: cycle < stance ? 0 : Math.sin((cycle - stance) / (1 - stance) * TAU) * 0.18 };
}
