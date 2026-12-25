import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry, BufferGeometry, CustomBlending, DoubleSide, Float32BufferAttribute, FrontSide, InstancedBufferAttribute, InstancedBufferGeometry, OneFactor, OneMinusSrcAlphaFactor,
  ShaderMaterial, SRGBColorSpace, TextureLoader, Vector3, type IUniform, type Mesh, type Side,
} from "three";
import { noiseTexture } from "../wind";

// The way out of Lahore: a window that turns into a whirlpool, the threads that catch the hero, and the passage behind it.
// All of it is solved in shaders from a few numbers the director turns; nothing here is a light, and nothing flashes.

/** a sheet of `across` x `rings` cells whose position is (0..1 around, row, layer); rows are drawn in the order given */
function sheet(across: number, layers: readonly (readonly number[])[]) {
  const at: number[] = [], index: number[] = [];
  layers.forEach((rows, layer) => rows.forEach((row, r) => {
    for (let i = 0; i <= across; i++) {
      if (r && i < across) { const b = at.length / 3, a = b - across - 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
      at.push(i / across, row, layer);
    }
  }));
  return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(at, 3)).setIndex(index);
}
const span = (n: number, from: number, to: number) => Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n);

/** premultiplied, so one draw can both cover what is behind it and add light */
const glow = (uniforms: Record<string, IUniform>, vertexShader: string, fragmentShader: string, side: Side, depthWrite: boolean) => new ShaderMaterial({
  uniforms, side, depthWrite, transparent: true, fog: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  vertexShader: `${HASH}${vertexShader}`, fragmentShader: `${HASH}${fragmentShader.replace("#END", "#include <tonemapping_fragment>\n#include <colorspace_fragment>")}`,
});
const HASH = "float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n";
const useDispose = (...things: readonly { dispose: () => void }[]) => useEffect(() => () => { for (const thing of things) thing.dispose(); }, things);

// ------------------------------------------------ the whirlpool ------------------------------------------------
export interface VortexState {
  /** 0..1, how much of it is there */ open: number;
  /** 0..1, how far the picture has given way */ pull: number;
  /** metres past the window at which he can still be seen inside the hole (up to 40). Hide the window mesh before raising it. */ past?: number;
}
const LIP = 0.3;
const FUNNEL = `uniform float uTime, uPull, uPast; uniform vec3 uEye;
  float mouth(){ return 5.1 * pow(uPull, 0.75); }
  float deep(){ return 52.0 * uPull; }
  // the throat leans away from the viewer, so a street far below still looks down into it
  vec3 throat(float t){
    float z = -deep() * t; vec2 lean = clamp(-uEye.xy / max(uEye.z, 4.0), -0.9, 0.9) * -z * 0.86;
    return vec3(lean + vec2(sin(t * 5.0 + uTime * 0.7), cos(t * 4.0 + uTime * 0.6) - 1.0) * t * t * 1.7 * uPull, z);
  }
  float bore(float t){ return mouth() * (0.1 + 0.9 * pow(1.0 - t, 2.4)); }
  // everything beyond the window is drawn at the depth of the window itself, so neither it nor the street behind can cover the hole
  vec4 through(vec3 p, float plane){
    plane -= uPast;
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    if (p.z < plane && uEye.z > plane) { vec4 q = projectionMatrix * modelViewMatrix * vec4(mix(uEye, p, (uEye.z - plane) / (uEye.z - p.z)), 1.0); clip.z = q.z / q.w * clip.w; }
    return clip;
  }`;
const WHIRL_VERTEX = `${FUNNEL} varying vec2 vAt; varying vec3 vPos;
  void main(){
    float a = position.x * 6.2831853, s = position.y, t = max(0.0, (s - ${LIP}) / ${1 - LIP});
    float r = s < ${LIP} ? mix(mouth() * 1.3 + 9.0 * uPull, mouth(), 1.0 - pow(1.0 - s / ${LIP}, 1.6)) : bore(t) * step(s, 0.999);
    vPos = throat(t) + vec3(cos(a) * r, sin(a) * r, 0.2);
    vAt = position.xy; gl_Position = through(vPos, 0.15);
  }`;
const WHIRL_FRAGMENT = `${FUNNEL.slice(0, FUNNEL.indexOf("// everything"))} uniform float uOpen; uniform sampler2D uNoise; varying vec2 vAt; varying vec3 vPos;
  void main(){
    float s = vAt.y, t = max(0.0, (s - ${LIP}) / ${1 - LIP}), e = min(1.0, s / ${LIP}), d = e * 0.9 + t * 2.6;
    float turn = vAt.x + d * 0.42 + uTime * 0.05;
    vec3 ray = normalize(vPos - uEye);
    // storm, long threads of light, and a second layer floating off the wall that slides as the eye moves
    vec2 storm = texture2D(uNoise, vec2(turn * 2.0, d * 0.5 - uTime * 0.07)).rg;
    float arms = texture2D(uNoise, vec2(turn * 5.0, d * 0.16 - uTime * 0.09)).r;
    float a = vAt.x * 6.2831853, slide = dot(ray.xy, vec2(-sin(a), cos(a)));
    float veins = texture2D(uNoise, vec2((turn + slide * 0.35 + d * 0.16) * 7.0 + 0.4, d * 0.2 - uTime * 0.17)).r;
    arms = smoothstep(0.42, 0.72, arms + (storm.r - 0.5) * 0.5); veins = pow(smoothstep(0.46, 0.8, veins), 2.0);

    // outside the lip: a skirt of black cloud, lit red from within and cyan by the hole
    vec3 cloud = mix(vec3(0.012, 0.001, 0.003), vec3(0.75, 0.05, 0.015), arms * arms * (0.35 + 0.65 * storm.g) * (1.0 - e * e * 0.92));
    cloud += vec3(0.02, 0.3, 0.48) * pow(e, 7.0) * (0.15 + arms);
    float cover = smoothstep(0.12, 0.62, e + (storm.r - 0.5) * 0.75);
    // inside: walls falling to black, threads running down them
    vec3 wall = mix(vec3(0.008, 0.075, 0.13), vec3(0.001, 0.003, 0.01), smoothstep(0.0, 0.3, t)) * (0.3 + storm.g);
    wall += vec3(0.5, 0.02, 0.01) * exp(-t * 40.0) * storm.g * (1.0 - arms);
    wall += vec3(0.006, 0.17, 0.36) * arms * arms * mix(0.7, 0.03, smoothstep(0.0, 0.22, t)) + vec3(0.06, 0.7, 1.0) * veins * veins * mix(0.8, 0.3, smoothstep(0.0, 0.2, t));
    float inside = step(${LIP}, s);
    vec3 color = mix(cloud * cover, wall, inside); float alpha = mix(cover, 1.0, inside);
    // the lip splits white light like the edge of a lens
    float lip = (s - ${LIP}) + (storm.r - 0.5) * 0.05;
    vec3 split = (vec3(lip) + vec3(0.011, 0.0, -0.01)) / 0.007;
    color += exp(-split * split) * vec3(1.3, 0.8, 1.5) * (0.2 + arms * 0.8);
    // the light at the far end, and the haze it hangs in the throat
    vec3 end = normalize(throat(1.0) - uEye);
    float off = acos(clamp(dot(ray, end), -1.0, 1.0)) * max(14.0, length(uEye)) / max(mouth(), 0.01);
    color += vec3(0.55, 0.95, 1.0) * (exp(-off * off * 150.0) * 7.0 + exp(-off * 7.0) * 0.45 * inside) * smoothstep(0.0, 0.5, uPull);
    float there = uOpen * smoothstep(0.0, 0.12, uPull);
    if (alpha * there < 0.02) discard;
    gl_FragColor = vec4(color, alpha) * there;
    #END
  }`;
// What the storm has torn loose: rubble, squares of the picture and arcs of light, each bent along its own way in.
const SHARDS = 110;
const SHARD_VERTEX = `${FUNNEL} attribute vec4 aSeed; varying vec3 vColor;
  vec3 path(float k){
    k = clamp(k, 0.0, 1.0);
    float r = mix(6.0 + 7.0 * aSeed.y, 0.25, pow(k, 0.8)), into = smoothstep(0.35, 1.0, k), a = aSeed.x * 6.2831853 - k * k * 7.0 - k * 2.0;
    r *= mix(1.0, bore(into * into) / max(mouth(), 0.01), into);
    return throat(into * into) + vec3(cos(a) * r, sin(a) * r, 0.4 + (1.0 - into) * 3.5 * aSeed.z);
  }
  void main(){
    float k = fract(aSeed.w + uTime * (0.09 + 0.05 * aSeed.z)), kind = fract(aSeed.w * 37.7);
    float arc = step(0.72, kind), rock = step(kind, 0.34);
    float size = mix(mix(0.1 + 0.16 * aSeed.y, 0.16 + 0.42 * aSeed.y * aSeed.y, rock), 0.035, arc) * smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.9, 1.0, k)) * smoothstep(aSeed.z * 0.7, aSeed.z * 0.7 + 0.2, uPull);
    float along = mix(0.0, 0.09, arc);
    vec3 p = path(k + position.z * along), ahead = normalize(path(k + 0.01) - path(k - 0.01));
    float w = uTime * (1.0 + aSeed.y * 2.0) * (1.0 - arc) + aSeed.x * 40.0, c = cos(w), n = sin(w);
    vec3 q = position * vec3(1.0, mix(1.0, 0.75, rock), mix(mix(0.12, 0.8, rock), 0.0, arc)), face = normal;
    q.yz = mat2(c, n, -n, c) * q.yz; q.xy = mat2(c, -n, n, c) * q.xy; face.yz = mat2(c, n, -n, c) * face.yz; face.xy = mat2(c, -n, n, c) * face.xy;
    vec3 sideways = normalize(cross(ahead, vec3(0.0, 0.0, 1.0)) + 1e-4), lift = cross(sideways, ahead);
    p += (arc > 0.5 ? sideways * position.x + lift * position.y : q) * size;
    // rubble is black against the hole and catches its light on one side
    float lit = max(0.0, dot(face, normalize(vec3(-p.xy, -3.0))));
    vColor = mix(vec3(0.12, 1.0, 1.3) * (0.7 + 0.9 * aSeed.y), vec3(0.018, 0.012, 0.014) + vec3(0.08, 0.6, 0.75) * lit * lit * 0.7, rock);
    vColor = mix(vColor, mix(vec3(0.5, 2.2, 2.6), vec3(2.6, 0.35, 0.12), step(0.5, aSeed.z)), arc);
    gl_Position = through(p, 0.3);
  }`;

/** Local origin is the middle of the window, facing +z. Mount it beside the window, not inside the group that scales it. */
export function Vortex({ state, reduced }: { state: VortexState; reduced: boolean }) {
  const whirl = useRef<Mesh>(null), shards = useRef<Mesh>(null);
  const made = useMemo(() => {
    const uniforms = { uTime: { value: 7 }, uPull: { value: 0 }, uOpen: { value: 0 }, uPast: { value: 0 }, uEye: { value: new Vector3() }, uNoise: { value: noiseTexture() } };
    const box = new BoxGeometry(1, 1, 1, 1, 1, 7), debris = new InstancedBufferGeometry();
    debris.setIndex(box.index); debris.setAttribute("position", box.getAttribute("position")); debris.setAttribute("normal", box.getAttribute("normal"));
    debris.setAttribute("aSeed", new InstancedBufferAttribute(Float32Array.from({ length: SHARDS * 4 }, (_, i) => (Math.sin(i * 127.1 + 3.7) * 43758.5453 % 1 + 1) % 1), 4));
    debris.instanceCount = SHARDS;
    return {
      uniforms, debris,
      // from the throat outward, so the near lip is painted over what lies behind it
      funnel: sheet(96, [[1, ...span(36, 0.998, LIP), ...span(12, LIP, 0).slice(1)]]),
      whirl: glow(uniforms, WHIRL_VERTEX, WHIRL_FRAGMENT, DoubleSide, true),
      shard: glow(uniforms, SHARD_VERTEX, "varying vec3 vColor; void main(){ gl_FragColor = vec4(vColor, 1.0);\n#END\n}", FrontSide, true),
    };
  }, []);
  useDispose(made.funnel, made.debris, made.whirl, made.shard);
  useFrame(({ camera }, delta) => {
    if (!whirl.current || !shards.current) return;
    const { open, pull, past = 0 } = state, u = made.uniforms;
    whirl.current.visible = shards.current.visible = open > 0.001 && pull > 0.001;
    u.uOpen.value = open; u.uPull.value = pull; u.uPast.value = past;
    if (!reduced) u.uTime.value += Math.min(delta, 0.1) * (0.6 + pull * 1.2);
    whirl.current.worldToLocal(u.uEye.value.copy(camera.position));
  });
  return <>
    <mesh ref={whirl} geometry={made.funnel} material={made.whirl} frustumCulled={false} renderOrder={1} />
    <mesh ref={shards} geometry={made.debris} material={made.shard} frustumCulled={false} renderOrder={2} />
  </>;
}

// ------------------------------------------------ the passage ------------------------------------------------
export interface TunnelState {
  /** 0..1, fades the whole passage in */ on: number;
  /** 0 drifts past lit windows, 1 stretches them into lines */ speed: number;
  /** 0..1, the light at the end comes to meet the camera until it fills the picture */ arrive?: number;
}
const TUNNEL_VERTEX = `uniform float uTime, uArrive; varying vec3 vPos; varying vec2 vAt; varying float vShell;
  vec3 axis(float z){ float k = z / 90.0; k *= k * (1.0 - uArrive * 0.7); return vec3(sin(uTime * 0.5 - z * 0.03) * 9.0 * k, cos(uTime * 0.37 - z * 0.024) * 7.0 * k, z); }
  void main(){
    float a = position.x * 6.2831853, z = 24.0 - 114.0 * min(position.y, 0.999);
    vShell = position.z; vAt = vec2(position.x, z);
    vPos = axis(z) + vec3(cos(a), sin(a), 0.0) * mix(5.0, 2.9, vShell) * step(abs(position.y - 0.5), 0.4995);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vPos, 1.0);
  }`;
const TUNNEL_FRAGMENT = `uniform float uTime, uArrive, uOn, uSpeed, uGo; uniform vec3 uEye; uniform sampler2D uNoise, uArt; varying vec3 vPos; varying vec2 vAt; varying float vShell;
  vec3 lamp(float h){ return h < 0.4 ? vec3(0.1, 0.8, 1.1) : h < 0.52 ? vec3(0.9, 1.05, 1.1) : h < 0.9 ? vec3(1.3, 0.52, 0.12) : vec3(1.2, 0.07, 0.04); }
  // lamps dim as they pass the camera, so the picture never flickers however fast they go
  float near;
  // one lamp per lane and stretch of road; speed pulls it out into a line
  vec3 lights(float lanes, float stride, float u, float z, float pace){
    float lane = floor(u * lanes), f = fract(u * lanes) - 0.5, h = hash(vec2(lane, lanes));
    float y = (z - uGo * pace * (0.75 + 0.5 * h)) / stride + h * 19.0, cell = floor(y), q = fract(y), pick = hash(vec2(lane, cell));
    float size = mix(0.09, 0.44, uSpeed), body = 1.0 - smoothstep(size * mix(0.85, 0.15, uSpeed), size, abs(q - 0.5));
    float wide = mix(0.3, 0.1 + 0.12 * h, uSpeed);
    return lamp(hash(vec2(cell, lane + 3.0))) * body * (1.0 - smoothstep(wide * 0.55, wide, abs(f))) * step(0.5, pick) * (0.5 + pick) * near;
  }
  void main(){
    float z = vAt.y, u = fract(vAt.x + z * 0.0018 + uTime * 0.012), ahead = clamp(-z / 90.0, 0.0, 1.0);
    near = 1.0 - 0.6 * smoothstep(-15.0, 2.0, z);
    vec3 color; float cover = uOn, far = 1.0 - vShell;
    if (vShell > 0.5) {
      color = lights(22.0, 26.0, u, z, 1.35) * 1.5 * (1.0 - smoothstep(-4.0, 8.0, z)); cover = 0.0;
    } else {
      vec2 mist = texture2D(uNoise, vec2((vAt.x + z * 0.0018 + uTime * 0.012) * 2.0, (z - uGo * 0.55) * 0.012)).rg;
      color = mix(vec3(0.003, 0.008, 0.024), mix(vec3(0.02, 0.16, 0.3), vec3(0.17, 0.012, 0.05), smoothstep(0.5, 0.85, mist.g)), smoothstep(0.35, 0.85, mist.r));
      color += lights(46.0, 15.0, u, z, 1.0) * 1.7 + lights(17.0, 34.0, u + 0.013, z, 0.8) * 0.9;
      // glimpses of the world he is falling toward, broken into squares at their edges
      vec2 g = vec2(u * 6.0, (z - uGo * 0.8) / 11.0), id = floor(g), c = fract(g); float pick = hash(id + 5.0);
      if (pick > 0.45) {
        vec2 tile = floor(c * vec2(26.0, 20.0)) / vec2(26.0, 20.0), rim = min(tile, 0.96 - tile);
        float body = smoothstep(0.02, 0.3, min(rim.x, rim.y) + (hash(tile + id) - 0.5) * 0.2);
        vec2 from = pick > 0.86 ? vec2(0.08, 0.2) : pick > 0.72 ? vec2(0.66, 0.6) : pick > 0.58 ? vec2(0.42, 0.52) : vec2(0.6, 0.05);
        vec3 art = textureLod(uArt, from + c * vec2(0.32, 0.38), 1.0 + ahead * 4.0).rgb;
        color = mix(color, art * vec3(0.95, 1.45, 1.8) + vec3(0.0, 0.03, 0.05), body * 0.85 * (1.0 - ahead) * (1.0 - 0.6 * smoothstep(-12.0, 2.0, z)));
      }
    }
    float back = max(0.0, normalize(vPos - uEye).z);
    color = mix(color, vec3(1.6, 0.09, 0.03) * pow(back, 90.0) * far, smoothstep(2.0, 19.0, z)); // behind him, the last of the red sky
    // the way out: haze around it, then the light itself, then nothing else
    vec3 light = vec3(0.62, 0.96, 1.0), end = vec3(sin(uTime * 0.5 + 2.7), cos(uTime * 0.37 + 2.16), 0.0) * vec3(9.0, 7.0, 0.0) * (1.0 - uArrive * 0.7) - vec3(0.0, 0.0, 90.0);
    float off = acos(clamp(dot(normalize(vPos - uEye), normalize(end - uEye)), -1.0, 1.0));
    color += light * far * (exp(-off * mix(9.0, 1.6, uArrive)) * mix(0.75, 2.2, uArrive) + smoothstep(0.72, 1.0, ahead) * 3.0);
    color = mix(color, vec3(0.42, 0.88, 1.0) * 1.3 * far, smoothstep(-40.0, 40.0, -z - 90.0 + uArrive * 120.0) * uArrive);
    gl_FragColor = vec4(color * uOn, cover);
    #END
  }`;

/** The hero floats at the local origin and flies toward -z; the camera stays within about 2 m of the axis. */
export function Tunnel({ state, reduced }: { state: TunnelState; reduced: boolean }) {
  const mesh = useRef<Mesh>(null);
  const made = useMemo(() => {
    const art = new TextureLoader().load("/art/greenvalley.webp");
    art.colorSpace = SRGBColorSpace;
    const uniforms = { uTime: { value: 0 }, uGo: { value: 0 }, uOn: { value: 0 }, uSpeed: { value: 0 }, uArrive: { value: 0 }, uEye: { value: new Vector3() }, uNoise: { value: noiseTexture() }, uArt: { value: art } };
    const rows = [0, ...span(56, 0.001, 0.999), 1]; // both ends are closed
    return { art, uniforms, tube: sheet(56, [rows, rows]), wall: glow(uniforms, TUNNEL_VERTEX, TUNNEL_FRAGMENT, DoubleSide, true) };
  }, []);
  useDispose(made.art, made.tube, made.wall);
  useFrame(({ camera }, delta) => {
    if (!mesh.current) return;
    const { on, speed, arrive = 0 } = state, u = made.uniforms, dt = Math.min(delta, 0.1);
    mesh.current.visible = on > 0.001;
    u.uOn.value = on; u.uSpeed.value = speed; u.uArrive.value = arrive;
    if (!reduced) u.uTime.value += dt;
    u.uGo.value += dt * (reduced ? 2 : 6 + speed * 54);
    mesh.current.worldToLocal(u.uEye.value.copy(camera.position));
  });
  return <mesh ref={mesh} geometry={made.tube} material={made.wall} frustumCulled={false} renderOrder={1} />;
}

// ------------------------------------------------ the threads ------------------------------------------------
const THREADS = 14;
const THREAD_VERTEX = `uniform float uTime, uAmount; uniform vec3 uFrom, uTo; varying vec2 vAt; varying float vSeed, vPulse;
  vec3 way(float t){
    float id = position.z, h = hash(vec2(id, 1.0)), g = hash(vec2(id, 2.0));
    vec3 body = uFrom + vec3(h - 0.5, (g - 0.5) * 2.2, hash(vec2(id, 3.0)) - 0.5) * vec3(0.55, 0.62, 0.35), way = normalize(uTo - uFrom);
    vec3 x = normalize(cross(way, vec3(0.0, 1.0, 0.0)) + 1e-4), y = cross(x, way);
    float a = h * 6.2831853 + t * (1.5 + 2.5 * g) - uTime * 0.7, r = sin(3.1415927 * pow(t, 0.7)) * (0.12 + 0.6 * g) * min(1.0, distance(uTo, uFrom) / 26.0) * (1.0 - t * 0.6);
    return mix(body, uTo, t) + (x * cos(a) + y * sin(a)) * r;
  }
  void main(){
    // they come out of the hole and find him
    float t = 1.0 - (1.0 - pow(position.x, 1.6)) * smoothstep(0.0, 0.55 + 0.25 * hash(vec2(position.z, 4.0)), uAmount);
    vec4 here = viewMatrix * vec4(way(t), 1.0), next = viewMatrix * vec4(way(t + 0.01), 1.0);
    vec2 run = normalize(next.xy / next.z - here.xy / here.z + 1e-6);
    vSeed = hash(vec2(position.z, 5.0)); vAt = vec2(t, position.y * 2.0 - 1.0);
    vPulse = 0.5 + 0.5 * sin(sqrt(t) * 15.0 - uTime * 5.0 + vSeed * 30.0);
    here.xy += vec2(-run.y, run.x) * vAt.y * (max(0.008, -here.z * 0.0014) * (0.6 + vSeed));
    gl_Position = projectionMatrix * here;
  }`;

/** Light threads between two world points, read every frame: `from` at his chest, `to` the middle of the hole. */
export function Streamers({ state, from, to, reduced = false }: { state: { amount: number }; from: Vector3; to: Vector3; reduced?: boolean }) {
  const mesh = useRef<Mesh>(null);
  const made = useMemo(() => {
    const uniforms = { uTime: { value: 0 }, uAmount: { value: 0 }, uFrom: { value: from }, uTo: { value: to } };
    // each thread is a strip two points wide; the sheet's rows run along it
    const threads = sheet(48, Array.from({ length: THREADS }, () => [0, 1]));
    return { uniforms, threads, light: glow(uniforms, THREAD_VERTEX, `uniform float uAmount; varying vec2 vAt; varying float vSeed, vPulse;
      void main(){
        float core = 1.0 - abs(vAt.y);
        vec3 color = mix(vec3(0.08, 0.75, 1.0), vec3(1.0), core * core * vPulse) * (0.35 + 2.4 * vPulse * vPulse) * core * mix(1.0, 0.12, vAt.x);
        gl_FragColor = vec4(color * min(1.0, uAmount * 1.6) * smoothstep(0.0, 0.02, vAt.x), 0.0);
        #END
      }`, DoubleSide, false) };
  }, [from, to]);
  useDispose(made.threads, made.light);
  useFrame((_, delta) => {
    if (mesh.current) mesh.current.visible = state.amount > 0.001;
    made.uniforms.uAmount.value = state.amount;
    if (!reduced) made.uniforms.uTime.value += Math.min(delta, 0.1);
  });
  return <mesh ref={mesh} geometry={made.threads} material={made.light} frustumCulled={false} renderOrder={3} />;
}
