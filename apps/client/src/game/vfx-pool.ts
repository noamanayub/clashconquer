import { BufferGeometry, CustomBlending, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Color } from "three";
import { noiseTexture } from "./wind";

// Effekseer's model in one draw call: an effect is a list of nodes, a node spawns particles from ranges, and each
// particle's whole life is solved in the vertex shader from its birth values, so living particles cost no CPU.
type Range = readonly [number, number];
interface Node {
  count: number;
  life: Range;
  /** metres per second along the effect's direction, and the random share added on every axis */
  speed: Range; spread: number;
  gravity: number; drag: number;
  size: readonly [start: number, end: number];
  /** seconds of travel each particle is stretched over; 0 keeps it round */
  streak?: number;
  /** adds light when true, covers what is behind it when false */
  glow?: boolean;
  color?: string; opacity?: number;
  /** birth offset radius */
  area?: number;
}
export const EFFECTS = {
  hit: [
    { count: 1, life: [0.1, 0.12], speed: [0, 0], spread: 0, gravity: 0, drag: 0, size: [0.16, 0.5], glow: true, color: "#ffe2b0", opacity: 0.55 },
    { count: 12, life: [0.2, 0.42], speed: [1.5, 4], spread: 3.2, gravity: -9, drag: 2, size: [0.035, 0.012], streak: 0.035, glow: true, color: "#ffc070" },
    { count: 4, life: [0.35, 0.6], speed: [0.3, 1], spread: 0.8, gravity: 0.4, drag: 3, size: [0.12, 0.5], color: "#b8a48c", opacity: 0.35 },
  ],
  spell: [
    { count: 1, life: [0.18, 0.22], speed: [0, 0], spread: 0, gravity: 0, drag: 0, size: [0.3, 1.1], glow: true, opacity: 0.5 },
    { count: 18, life: [0.3, 0.7], speed: [0, 1], spread: 3.4, gravity: -2, drag: 3.5, size: [0.07, 0.01], streak: 0.05, glow: true },
  ],
  trail: [{ count: 1, life: [0.25, 0.45], speed: [0, 0.2], spread: 0.35, gravity: 0.5, drag: 1, size: [0.13, 0.02], glow: true, opacity: 0.8, area: 0.05 }],
  fire: [
    { count: 2, life: [0.35, 0.7], speed: [0, 0], spread: 0.35, gravity: 3.6, drag: 0.6, size: [0.2, 0.03], glow: true, color: "#ff8a2e", opacity: 0.75, area: 0.28 },
    { count: 1, life: [0.6, 1.1], speed: [0, 0], spread: 0.6, gravity: 2.6, drag: 0.5, size: [0.02, 0.008], streak: 0.03, glow: true, color: "#ffd27a", area: 0.3 },
  ],
  lightning: [{ count: 4, life: [0.05, 0.13], speed: [0, 0], spread: 3.6, gravity: 0, drag: 5, size: [0.013, 0.005], streak: 0.06, glow: true, color: "#a9dcff", area: 0.35 }],
  poison: [{ count: 1, life: [0.7, 1.2], speed: [0, 0], spread: 0.25, gravity: 0.9, drag: 1, size: [0.05, 0.14], color: "#7fbf4d", opacity: 0.5, area: 0.32 }],
  step: [{ count: 3, life: [0.35, 0.7], speed: [0.2, 0.7], spread: 0.45, gravity: 0.35, drag: 3, size: [0.07, 0.34], color: "#a8957a", opacity: 0.26, area: 0.08 }],
  land: [{ count: 14, life: [0.4, 0.8], speed: [0, 0.2], spread: 2, gravity: 0.3, drag: 4, size: [0.1, 0.45], color: "#a8957a", opacity: 0.3, area: 0.15 }],
  // the opening story's weather and wonders
  ember: [{ count: 1, life: [2.2, 4], speed: [0, 0], spread: 0.7, gravity: 0.12, drag: 0.2, size: [0.03, 0.012], streak: 0.02, glow: true, color: "#ff5a24", opacity: 0.9, area: 7 }],
  mote: [{ count: 1, life: [3, 5], speed: [0, 0], spread: 0.16, gravity: 0, drag: 0, size: [0.016, 0.016], glow: true, color: "#ffd9a0", opacity: 0.35, area: 5 }],
  firefly: [{ count: 1, life: [2, 3.6], speed: [0, 0], spread: 0.4, gravity: 0.03, drag: 0.4, size: [0.03, 0.008], glow: true, color: "#c8ff7a", opacity: 0.8, area: 6 }],
  pull: [{ count: 2, life: [0.7, 1.1], speed: [14, 24], spread: 1.2, gravity: 0, drag: 0, size: [0.022, 0.01], streak: 0.045, glow: true, color: "#7af0ff", area: 3.2 }],
  rubble: [
    { count: 16, life: [0.9, 1.7], speed: [0.5, 3], spread: 2.4, gravity: -9.8, drag: 0.1, size: [0.09, 0.07], color: "#6d675e", opacity: 1, area: 0.7 },
    { count: 8, life: [0.8, 1.5], speed: [0, 1], spread: 1.3, gravity: 0.2, drag: 2.5, size: [0.3, 1.2], color: "#a59a86", opacity: 0.3, area: 0.8 },
  ],
  splash: [
    { count: 60, life: [0.9, 1.9], speed: [5, 15], spread: 3.4, gravity: -9.8, drag: 0.3, size: [0.12, 0.05], streak: 0.03, color: "#dfeef2", opacity: 0.8, area: 1.1 },
    { count: 22, life: [1, 2.2], speed: [2, 7], spread: 2.6, gravity: -4, drag: 1, size: [0.6, 2.4], color: "#cfe0e6", opacity: 0.32, area: 1.2 },
  ],
  spray: [{ count: 1, life: [1.4, 2.4], speed: [1, 3.4], spread: 0.9, gravity: -0.7, drag: 0.7, size: [0.4, 1.7], color: "#bfd2da", opacity: 0.1, area: 4 }],
} as const satisfies Record<string, readonly Node[]>;
export type EffectName = keyof typeof EFFECTS;

export const VFX_CAPACITY = 640;
const ATTRIBUTES = ["aFrom", "aPush", "aLook", "aTint"] as const;

export class VfxPool {
  /** per particle: birth place + time, velocity + life, sizes + gravity + drag, colour(packed) + opacity + streak + glow */
  readonly data = ATTRIBUTES.map(() => new Float32Array(VFX_CAPACITY * 4));
  private next = 0;
  private readonly tint = new Color();
  private readonly random: () => number;
  dirty = false;
  constructor(random: () => number = Math.random) {
    this.random = random;
    this.data[1]!.fill(0);
  }
  emit(name: EffectName, now: number, x: number, y: number, z: number, dx = 0, dy = 0, dz = 0, color?: string) {
    const pick = ([a, b]: Range) => a + (b - a) * this.random(), wide = (r: number) => (this.random() * 2 - 1) * r;
    const [from, push, look, tint] = this.data as [Float32Array, Float32Array, Float32Array, Float32Array];
    for (const node of EFFECTS[name] as readonly Node[]) for (let i = 0; i < node.count; i++) {
      // the oldest particle gives up its place
      const at = this.next * 4, speed = pick(node.speed), area = node.area ?? 0;
      this.next = (this.next + 1) % VFX_CAPACITY;
      from.set([x + wide(area), y + wide(area), z + wide(area), now], at);
      push.set([dx * speed + wide(node.spread), dy * speed + wide(node.spread), dz * speed + wide(node.spread), pick(node.life)], at);
      look.set([node.size[0], node.size[1], node.gravity, node.drag], at);
      const hex = this.tint.set(color && !node.color ? color : node.color ?? "#ffffff").getHex();
      tint.set([hex, node.opacity ?? 1, node.streak ?? 0, node.glow ? 1 : 0], at);
    }
    this.dirty = true;
  }
}

/** one quad per particle; upload with `flush` after emitting */
export function vfxGeometry(pool: VfxPool) {
  const quad = new InstancedBufferGeometry();
  quad.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  quad.instanceCount = VFX_CAPACITY;
  ATTRIBUTES.forEach((name, i) => quad.setAttribute(name, new InstancedBufferAttribute(pool.data[i]!, 4).setUsage(DynamicDrawUsage)));
  return quad;
}
export function flush(pool: VfxPool, geometry: BufferGeometry) {
  if (!pool.dirty) return;
  pool.dirty = false;
  for (const name of ATTRIBUTES) geometry.getAttribute(name).needsUpdate = true;
}

export function vfxMaterial() {
  return new ShaderMaterial({
    transparent: true, depthWrite: false,
    // premultiplied: alpha 0 adds light, alpha 1 covers, so sparks and dust share one draw
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    uniforms: { uTime: { value: 0 }, uLight: { value: 1 }, uNoise: { value: noiseTexture() } },
    vertexShader: `uniform float uTime; attribute vec4 aFrom, aPush, aLook, aTint;
      varying vec2 vAt; varying vec4 vTint; varying float vGlow, vSeed;
      void main(){
        float age = uTime - aFrom.w, t = age / max(aPush.w, 1e-4);
        if (aPush.w <= 0.0 || t < 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        float slow = exp(-aLook.w * age), run = aLook.w > 0.0 ? (1.0 - slow) / aLook.w : age;
        vec3 centre = aFrom.xyz + aPush.xyz * run + vec3(0.0, 0.5 * aLook.z * age * age, 0.0);
        centre.y = max(centre.y, min(aFrom.y, 0.02));
        vec3 speed = aPush.xyz * slow + vec3(0.0, aLook.z * age, 0.0);
        vec4 view = viewMatrix * vec4(centre, 1.0);
        vec2 heading = (viewMatrix * vec4(speed, 0.0)).xy;
        float size = mix(aLook.x, aLook.y, t), along = length(heading) * aTint.z;
        vec2 dir = along > 1e-4 ? normalize(heading) : vec2(0.0, 1.0);
        view.xy += vec2(dir.y, -dir.x) * position.x * size + dir * position.y * (size + along);
        vAt = position.xy; vGlow = aTint.w; vSeed = fract(aFrom.w * 7.13 + aFrom.x);
        vec3 c = vec3(floor(aTint.x / 65536.0), mod(floor(aTint.x / 256.0), 256.0), mod(aTint.x, 256.0)) / 255.0;
        vTint = vec4(c * c, aTint.y * (1.0 - t * t) * smoothstep(0.0, 0.08, t + aTint.w));
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `uniform float uLight; uniform sampler2D uNoise; varying vec2 vAt; varying vec4 vTint; varying float vGlow, vSeed;
      void main(){
        float r = length(vAt); if (r >= 1.0) discard;
        float body = 1.0 - r;
        // dust is ragged, light is smooth with a hot centre
        float wisp = smoothstep(0.25, 0.7, texture2D(uNoise, vAt * 0.16 + vSeed).r + body * 0.35);
        float a = vTint.a * mix(body * wisp, body * body, vGlow);
        vec3 c = vTint.rgb * mix(uLight, 2.6 + 3.0 * body * body, vGlow);
        gl_FragColor = vec4(c * a, a * (1.0 - vGlow));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
