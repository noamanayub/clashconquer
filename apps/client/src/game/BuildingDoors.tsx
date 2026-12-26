import { memo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { MeshStandardMaterial, type Group, type Mesh } from "three";
import type { DoorDef } from "@clash/shared";
import { doorFrame, doorLeaf, doorLook, gateSurround, leafTop, stepDoor, type DoorLook, type DoorState } from "./door-geometry";
import { isDoorOpen } from "./doors";
import { getTexture, rubbleMaterial } from "./materials";

/** the game sets this from the player's own setting as well */
export const doorMotion = { reduced: typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches };

const NOISE = `
varying vec4 vDoor;
varying vec3 vDoorAt;
float doorHash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float doorNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(doorHash(i), doorHash(i + vec2(1, 0)), f.x), mix(doorHash(i + vec2(0, 1)), doorHash(i + 1.0), f.x), f.y);
}
float doorGrain, doorRough, doorIron, doorBare;`;
const COLOUR = `
  doorIron = step(2.5, vDoor.w);
  float outside = step(0.5, vDoor.w), scraped = step(1.5, vDoor.w) * (1.0 - doorIron);
  vec2 at = vDoorAt.xy;
  vec3 photo = texture2D(map, vMapUv).rgb;
  float ring = dot(photo, vec3(0.3, 0.5, 0.2)) / 0.391, fibre = texture2D(map, vMapUv * vec2(4.7, 0.42) + vec2(0.31, 0.17)).g / 0.371;
  // metres across and along the grain, different on every board
  vec2 along = vMapUv / 0.7;
  float cloud = doorNoise(at * vec2(4.3, 1.6)), fine = doorNoise(along * vec2(47.0, 6.0)), low = 1.0 - smoothstep(0.03, 0.34 + 0.4 * cloud, at.y);
  float hand = exp(-dot(vDoor.xy * vec2(1.0, 0.7), vDoor.xy * vec2(1.0, 0.7)) * 38.0);
  // weathered oak: the photo gives the grain, the piece gives the colour
  vec3 oak = vColor.rgb * pow(ring, 1.7) * pow(fibre, 1.3) * mix(vec3(1.0), photo / (ring * 0.391) * 0.9, 0.12) * (0.8 + 0.4 * cloud);
  float silver = outside * smoothstep(0.35, 0.9, cloud * 0.7 + fine * 0.45);
  oak = mix(oak, vec3(dot(oak, vec3(0.3, 0.55, 0.15))) * vec3(1.16, 1.12, 1.04), silver * 0.55);
  // old paint lets go along the grain, at the foot and where hands go
  vec2 bend = along + vec2(doorNoise(along * 9.0) * 0.022, doorNoise(along * vec2(60.0, 14.0)) * 0.12);
  float hold = doorNoise(bend * vec2(24.0, 4.6)) * 0.42 + doorNoise(bend * vec2(9.0, 2.6) + 5.0) * 0.3 + doorNoise(along * vec2(120.0, 26.0)) * 0.12 + (1.3 - clamp(fibre * ring, 0.85, 1.3)) * 0.16 + low * 0.2 + hand * 0.14 + (0.5 - cloud) * 0.12;
  float chip = smoothstep(0.62, 0.64, hold), rim = smoothstep(0.55, 0.62, hold) * (1.0 - chip);
  vec3 raw = vec3(0.155, 0.125, 0.095) * pow(ring, 1.5) * pow(fibre, 1.4);
  vec3 coat = vColor.rgb * (0.86 + 0.3 * cloud) * mix(1.0, clamp(ring * fibre, 0.6, 1.3), 0.3) * (1.0 - 0.35 * rim);
  float painted = step(0.5, vDoor.z) * (1.0 - doorIron);
  vec3 seen = mix(oak, mix(coat, raw, chip), painted);
  // scrapes from crates and carts
  float cut = smoothstep(0.8, 0.9, doorNoise(vec2(dot(at, vec2(0.96, 0.28)) * 1.5, dot(at, vec2(-0.28, 0.96)) * 85.0 + cloud * 5.0 + doorNoise(at * 7.0) * 2.0))) * smoothstep(0.45, 0.7, doorNoise(at * 2.6 + 9.0)) * smoothstep(1.9, 0.7, at.y);
  seen = mix(seen, seen * 1.35 + 0.008, cut * scraped);
  // splashed, wet foot; hand grease round the lock
  seen *= mix(vec3(1.0), vec3(0.42, 0.38, 0.34), low * outside * 0.85);
  seen = mix(seen, vec3(0.12, 0.096, 0.07), outside * smoothstep(0.5, 0.95, doorNoise(at * 37.0) * 0.3 + doorNoise(at * 90.0) * 0.25 + low * 0.5) * low * 0.6);
  seen *= 1.0 - 0.38 * hand;
  // forged iron: hammered, black in the hollows, rust in patches
  float blot = doorNoise(at * 21.0 + vDoorAt.z * 40.0), speck = doorNoise(at * 95.0 + vDoorAt.z * 70.0), rust = smoothstep(0.56, 0.86, blot * 0.6 + speck * 0.4 + low * 0.2);
  vec3 iron = mix(vColor.rgb * (0.62 + 0.55 * blot), vec3(0.13, 0.062, 0.034) * (0.6 + 0.7 * speck), rust * 0.62);
  diffuseColor.rgb = mix(seen, iron, doorIron);
  doorBare = 1.0 - painted * (1.0 - chip);
  doorGrain = mix((ring * 0.0011 + fibre * 0.0009) * mix(0.4, 1.0, doorBare) - painted * chip * 0.0005 - cut * scraped * 0.0008, blot * 0.0011 + speck * 0.0003, doorIron);
  doorRough = mix(mix(0.62, 0.86, doorBare) - 0.16 * hand - 0.2 * low * outside + 0.08 * (1.0 - ring), 0.46 + 0.4 * rust + 0.14 * speck, doorIron);`;
const RELIEF = `{
  vec2 slope = vec2(dFdx(doorGrain), dFdy(doorGrain));
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), r1 = cross(q1, normal), r2 = cross(normal, q0);
  float det = dot(q0, r1);
  normal = normalize(abs(det) * normal - sign(det) * (slope.x * r1 + slope.y * r2));
}`;
let material: MeshStandardMaterial | undefined;
/** oak, old paint and iron in one shader, so a leaf is a single draw */
function doorMaterial() {
  if (material) return material;
  material = new MeshStandardMaterial({ map: getTexture("oak"), vertexColors: true, metalness: 1 });
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 aDoor;\nvarying vec4 vDoor;\nvarying vec3 vDoorAt;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvDoor = aDoor;\nvDoorAt = position;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>${NOISE}`)
      .replace("#include <map_fragment>", COLOUR).replace("#include <color_fragment>", "")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(doorRough, 0.3, 1.0);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = doorIron * 0.6;")
      .replace("#include <normal_fragment_maps>", RELIEF);
  };
  material.customProgramCacheKey = () => "door-v1";
  return material;
}

function Leaf({ look, width, height, top, side = 1, near, state, swing, heavy }: { look: DoorLook; width: number; height: number; top: (x: number) => number; side?: 1 | -1; near: boolean; state: () => boolean; swing: number; heavy: boolean }) {
  const hinge = useRef<Group>(null), handle = useRef<Mesh>(null), motion = useRef<DoorState | null>(null);
  const { body, handle: grip, grip: at } = doorLeaf(look, width, height, top, near, side < 0);
  useFrame((_, delta) => {
    if (!near || !hinge.current) return;
    const target = state() ? 1 : 0;
    const s = (motion.current ??= { open: 0, speed: 0, turn: 0 });
    if (doorMotion.reduced) { s.open = target; s.speed = s.turn = 0; }
    else if (!stepDoor(s, target, Math.min(delta, 0.05), heavy)) return;
    hinge.current.rotation.y = s.open * swing * side;
    if (handle.current) handle.current.rotation.z = s.turn * (look.kind === "panelled" ? 0.62 : -0.85);
  });
  return <group ref={hinge}>
    <mesh geometry={body} material={doorMaterial()} castShadow receiveShadow />
    {grip && <mesh ref={handle} geometry={grip} material={doorMaterial()} position={[at[0], at[1], 0]} receiveShadow />}
  </group>;
}

/** an iron-bound prison door for an opening `width` wide, hinged at its left edge */
export function CellDoor({ width, height = 4.4, open }: { width: number; height?: number; open: boolean }) {
  return <Leaf look={CELL} width={width} height={height} top={() => height} near state={() => open} swing={Math.PI / 2} heavy />;
}
const CELL: DoorLook = { kind: "jail", wood: "#4d4135", variant: 1 };

export const BuildingDoor = memo(function BuildingDoor({ door, thick, animate = true }: { door: DoorDef; thick: number; animate?: boolean }) {
  const { local } = door, look = doorLook(door);
  const leafDirection = local.alongX ? (local.sign > 0 ? 0 : Math.PI) : -local.sign * Math.PI / 2;
  const split = !!door.archRise && door.w > 3, inset = door.w / 2 - 0.045;
  const width = split ? door.w / 2 - 0.05 : door.w - (door.archRise ? 0.06 : 0.12);
  const leaf = { look, width, height: door.h, top: leafTop(door), near: animate, state: () => isDoorOpen(door.index), swing: door.swing, heavy: !!door.archRise || door.w > 2.1 };
  return <group position={[local.x, local.base, local.z]} rotation={[0, leafDirection, 0]} dispose={null}>
    {door.archRise && <mesh geometry={gateSurround(door, thick)} material={rubbleMaterial()} castShadow receiveShadow />}
    {animate && <mesh geometry={doorFrame(door, thick)} material={doorMaterial()} receiveShadow />}
    <group position={[-inset, 0, 0]}><Leaf {...leaf} /></group>
    {split && <group position={[inset, 0, 0]} rotation={[0, Math.PI, 0]}><Leaf {...leaf} side={-1} /></group>}
  </group>;
});
