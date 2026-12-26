import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  ACESFilmicToneMapping, BackSide, Color, Fog, MeshStandardMaterial, PCFShadowMap, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Mesh, Vector2, Vector3,
  type DirectionalLight, type Group, type HemisphereLight, type PerspectiveCamera, type PointLight, type Texture,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { SkipForward, Volume2, VolumeX } from "lucide-react";
import { EMPTY_PUBLIC_EQUIPMENT, NPC_ROSTER, type Appearance, type NpcState, type PublicEquippedItems } from "@clash/shared";
import { Spinner } from "../../components/ui";
import { cinematicFor, cinematicLook, cinematicSky, resetCinematicLook } from "../cinematic";
import type { RenderQuality } from "../lod-policy";
import { getNpcProfile } from "../npc-gear";
import { waveHeight } from "../ocean-material";
import { playerDress } from "../player-look";
import Vfx, { emitVfx } from "../Vfx";
import { foliageWindTime, noiseTexture } from "../wind";
import { Person, newActor, shalwarKameez, type Actor } from "./actors";
import { Deo, type DeoMood } from "./deo";
import { Market } from "./market";
import { Streamers, Tunnel, Vortex } from "./portal";
import { HOUSE_TABLE, Hill, House, groundY } from "./ruin";
import { Bazaar, Jungle, SEA_LEVEL, Village, windowParts } from "./sets";
import { StorySound } from "./sound";
import { ACTS, LINES, MOODS, SHOTS, STORY_LENGTH, type Act, type Mood, type Shot } from "./story";
import { shotAt, valueAt, vectorAt } from "./timeline";

// ---------------------------------------------- sky ----------------------------------------------
const skyMaterial = () => new ShaderMaterial({
  side: BackSide, depthWrite: false, fog: false,
  uniforms: { uTop: { value: new Color() }, uHorizon: { value: new Color() }, uGlow: { value: new Color() }, uSun: { value: new Vector3(0, 1, 0) }, uTime: { value: 0 }, uStars: { value: 0 }, uStorm: { value: 0 }, uNoise: { value: noiseTexture() } },
  vertexShader: "varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform vec3 uTop, uHorizon, uGlow, uSun; uniform float uTime, uStars, uStorm; uniform sampler2D uNoise; varying vec3 vDir;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      vec3 d = normalize(vDir); float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
      vec3 c = mix(uHorizon, uTop, smoothstep(0.0, 0.62, pow(h, 0.7)));
      vec2 p = d.xz / (h + 0.16);
      // the storm winds in around the place where the window will open
      vec2 eye = p - vec2(0.0, -2.1); float r = length(eye), a = uStorm * (2.6 / (0.6 + r) + uTime * 0.05), sa = sin(a), ca = cos(a);
      vec2 q = mix(p, vec2(0.0, -2.1) + mat2(ca, -sa, sa, ca) * eye, uStorm);
      float bank = texture2D(uNoise, q * 0.05 + uTime * 0.0022).r * 0.62 + texture2D(uNoise, q * 0.13 - uTime * 0.0031).g * 0.38;
      float cloud = smoothstep(mix(0.52, 0.36, uStorm), 0.78, bank) * smoothstep(0.1, 0.34, h);
      vec3 lit = mix(uTop * 0.55, uGlow, 0.22 + 0.5 * pow(s, 2.0) + 0.28 * (1.0 - smoothstep(0.0, 0.5, h)));
      c = mix(c, lit, cloud * mix(0.62, 0.9, uStorm));
      c += uGlow * uStorm * exp(-r * r * 0.5) * 0.4 * step(0.02, h);
      vec2 g = floor(p * 95.0); vec2 f = fract(p * 95.0) - 0.5;
      float star = step(0.985, hash(g)) * smoothstep(0.24, 0.0, length(f)) * (0.6 + 0.4 * sin(uTime * 1.6 + hash(g + 4.0) * 40.0));
      c += vec3(0.8, 0.9, 1.0) * star * uStars * (1.0 - cloud) * smoothstep(0.04, 0.3, h);
      // sun or moon: a disc with a soft crown
      c += uGlow * (smoothstep(0.99945, 0.99975, s) * 3.0 + pow(s, 60.0) * 0.32 + pow(s, 7.0) * 0.16) * (1.0 - uStorm);
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
function paintSky(material: ShaderMaterial, a: Mood, b: Mood, k: number) {
  const u = material.uniforms;
  u.uTop!.value.set(a.top).lerp(scratch.set(b.top), k);
  u.uHorizon!.value.set(a.horizon).lerp(scratch.set(b.horizon), k);
  u.uGlow!.value.set(a.glow).lerp(scratch.set(b.glow), k);
  u.uSun!.value.set(...a.sun).lerp(ahead.set(...b.sun), k).normalize();
  u.uStars!.value = a.stars + (b.stars - a.stars) * k;
  u.uStorm!.value = a.storm + (b.storm - a.storm) * k;
}
const scratch = new Color(), ahead = new Vector3(), aim = new Vector3(), at3 = [0, 0, 0], at2 = [0, 0], next2 = [0, 0];

// ---------------------------------------------- cast ----------------------------------------------
/** a tied plastic shopping bag, from its base up to the knot in the hand */
const BAG = ([[0, 0], [0.09, 0], [0.12, 0.04], [0.128, 0.12], [0.1, 0.2], [0.045, 0.27], [0.018, 0.32], [0.014, 0.36]] as const).map(([x, y]) => new Vector2(x, y));
/** the clothes chosen with the face, folded: legs, shirt, what goes over it, and the belt round them */
const FOLDED = [["trousers", 0.4, 0.06, 0.28, 0.03, 0], ["shirt", 0.38, 0.05, 0.27, 0.085, 0], ["jerkin", 0.36, 0.06, 0.26, 0.14, 0], ["strap", 0.05, 0.19, 0.29, 0.092, 0.1]] as const;
/** what everybody starts with */
const CARRIED: PublicEquippedItems = { ...EMPTY_PUBLIC_EQUIPMENT, back: "wooden_sword" };
const FOLDS = FOLDED.map(([, w, h, d]) => new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * 0.42));
const HERO_CLOTH = shalwarKameez("#d9d2c0"), EXTRA_CLOTH = [
  shalwarKameez("#5f7a8c", undefined, { vest: "#2b2622", cap: { kind: "topi", color: "#efe9dc" } }), shalwarKameez("#8c2f39", "#2f3d55", { long: 0.24 }),
  shalwarKameez("#e8e4d8", "#d8d2c2", { shawl: "#6b4632", cap: { kind: "pakol", color: "#a58d68" } }), shalwarKameez("#c08a2e", "#ece6d8", { long: 0.42 }), shalwarKameez("#cfd8de", "#2a2c31", { long: 0.24, vest: "#4b5a45" }),
  shalwarKameez("#4a6b4f", "#dcd5c3", { vest: "#6a3b2a" }), shalwarKameez("#b9785a", "#4a4038", { long: 0.42, cap: { kind: "topi", color: "#2f3a35" } }),
];
const STREET = [
  { at: [-7.2, 7.75, -1.9], skin: "#a8744c", hair: "onyx" }, { at: [-3.3, 3.4, 1.1], skin: "#b98258", hair: "onyx" }, { at: [-3.5, 0.2, 0.5], skin: "#96643f", hair: "silver" }, { at: [-2.6, 0.9, 3.9], skin: "#a06c45", hair: "onyx" },
  { at: [1.9, 15.5, -2.4], skin: "#b07a50", hair: "onyx" }, { at: [1.1, 14.2, 0.5], skin: "#8f5e3c", hair: "ember" },
] as const;
const WINDOW_AT = [-0.7, 9.4, -36] as const;
/** traders and shoppers of the game, in the clothes the game gives them; the last one walks */
const TOWNSFOLK = ([["market-mira", [-4.5, 4.7, 1.57]], ["farm-tomas", [4.5, 3.8, -1.57]], ["tailor-idris", [4.5, -0.9, -1.57]], ["farm-adela", [-2.5, 5.3, -1.7]], ["builder-gareth", [2.45, -0.6, 1.4]], ["wood-iona", [1.5, -13, 0]]] as const).map(([id, at]) => ({ at, ...getNpcProfile(NPC_ROSTER.find((npc) => npc.id === id) as unknown as NpcState) }));

export interface StoryClock { time: number; /** freezes the story, for previews */ hold?: boolean }
/** when the shopping falls, when the bar on the window starts to fill, and when the sword is the hero's */
const startOf = (id: string) => SHOTS.slice(0, SHOTS.findIndex((shot) => shot.id === id)).reduce((sum, shot) => sum + shot.length, 0);
const DROP = SHOTS.find((shot) => shot.id === "redsky")!.beats!.find(([, beat]) => beat === "bag")![0], BAR_FROM = startOf("window") + 1.6, BAR_TO = startOf("found") + 2.8, ALARM = startOf("redsky"), SWORD = SHOTS.findIndex((shot) => shot.sword), MARKET = startOf("gate");
interface Stage { onEnd: () => void; onReady: () => void; veil: RefObject<HTMLDivElement | null>; sound: RefObject<StorySound | null>; /** the voices are here */ heard: RefObject<boolean>; clock: StoryClock }

function Director({ quality, appearance, reduced, stage }: { quality: RenderQuality; appearance: Appearance; reduced: boolean; stage: Stage }) {
  const { gl, scene } = useThree();
  const [act, setAct] = useState<Act>("bazaar");
  const acts = { bazaar: useRef<Group>(null), tunnel: useRef<Group>(null), jungle: useRef<Group>(null), house: useRef<Group>(null), market: useRef<Group>(null), village: useRef<Group>(null) };
  const sun = useRef<DirectionalLight>(null), sky = useRef<Mesh>(null), fill = useRef<HemisphereLight>(null), lamps = [useRef<PointLight>(null), useRef<PointLight>(null), useRef<PointLight>(null)];
  const portal = useRef<Group>(null), bar = useRef<Mesh>(null), bag = useRef<Mesh>(null), passer = useRef<Group>(null), bundle = useRef<Group>(null);
  const cast = useMemo(() => ({ hero: newActor(), dressed: newActor(), street: STREET.map(newActor), passer: newActor(), townsfolk: TOWNSFOLK.map(newActor) }), []);
  const deo = useMemo(() => new Deo(), []), dome = useMemo(skyMaterial, []), screen = useMemo(windowParts, []), lights = useMemo(() => ({ power: 1 }), []), house = useMemo(() => ({ door: 0, drape: 0, sword: true }), []);
  const vortex = useMemo(() => ({ open: 0, pull: 0, past: 0 }), []), passage = useMemo(() => ({ on: 0, speed: 0, arrive: 0 }), []), threads = useMemo(() => ({ amount: 0 }), []), chest = useMemo(() => new Vector3(), []), hole = useMemo(() => new Vector3(...WINDOW_AT).add(ahead.set(...ACTS.bazaar)).add(ahead.set(0, 0, -5)), []);
  const plastic = useMemo(() => new MeshStandardMaterial({ color: "#e9eef0", roughness: 0.35, transparent: true, opacity: 0.86 }), []);
  const state = useRef({ warm: 0, shot: -1, bed: "", beat: 0, spoken: false, yaw: 0, deoYaw: 0, air: 0, stomp: 0, foot: 0, swing: 0, anim: "" as string, ended: false });
  const skies = useRef(new Map<string, Texture>());

  useEffect(() => {
    // light every PBR surface from the sky it stands under: one small environment per mood
    const pmrem = new PMREMGenerator(gl), box = new Scene(), ball = new SphereGeometry(10, 24, 14), targets = Object.entries(MOODS).map(([name, mood]) => {
      box.add(new Mesh(ball, dome));
      paintSky(dome, mood, mood, 0);
      const target = pmrem.fromScene(box, 0.04);
      skies.current.set(name, target.texture);
      box.clear();
      return target;
    });
    pmrem.dispose(); ball.dispose();
    const before = [gl.toneMapping, gl.toneMappingExposure, gl.shadowMap.type] as const;
    gl.toneMapping = ACESFilmicToneMapping; gl.shadowMap.type = PCFShadowMap;
    cinematicSky.outdoors = 1;
    scene.fog = new Fog("#000", 10, 100);
    return () => {
      for (const target of targets) target.dispose();
      [gl.toneMapping, gl.toneMappingExposure, gl.shadowMap.type] = before;
      cinematicSky.outdoors = 0; cinematicSky.daylight = 1;
      resetCinematicLook();
      scene.environment = null; scene.fog = null;
      deo.dispose(); dome.dispose(); plastic.dispose(); screen.screen.dispose(); screen.edge.dispose(); screen.face.dispose(); screen.bar.dispose(); screen.frame.dispose();
    };
  }, [gl, scene, dome, deo, plastic, screen]);

  const stand = (actor: Actor, [x, z, yaw]: readonly [number, number, number]) => { actor.group?.position.set(x, 0, z); if (actor.group) actor.group.rotation.y = yaw; };

  useFrame(({ camera: anyCamera, clock }, frame) => {
    const camera = anyCamera as PerspectiveCamera, s = state.current, dt = Math.min(frame, 0.1), warming = s.warm < SHOTS.length + 2;
    if (!stage.clock.hold && !warming) stage.clock.time += dt;
    // behind the loading screen every shot is drawn once, so no cut has to wait for a shader or a texture
    if (warming && (s.warm <= SHOTS.length || stage.heard.current) && ++s.warm === SHOTS.length + 2) stage.onReady();
    if (s.warm === 8 && warming) {
      // people a warm-up frame does not happen to show still need their shaders
      gl.setRenderTarget(cinematicFor(gl, quality === "low" ? "medium" : quality).scene);
      gl.compile(scene, camera);
      gl.setRenderTarget(null);
    }
    let time = stage.clock.time;
    if (warming) time = SHOTS.slice(0, Math.min(SHOTS.length - 1, s.warm - 1)).reduce((sum, shot) => sum + shot.length, 0) + 0.01;
    const { index, t } = shotAt(SHOTS, time), shot: Shot = SHOTS[index]!, air = shot.bed ?? shot.act, cut = index !== s.shot;
    if (time >= STORY_LENGTH && !s.ended) { s.ended = true; stage.onEnd(); }
    if (cut) {
      s.shot = index;
      s.beat = shot.beats?.findIndex(([when]) => when >= t - 0.15) ?? 0; // the first frame of a shot is already a little way in
      if (s.beat < 0) s.beat = Infinity;
      s.spoken = !!shot.voice && t > shot.voice[1] + 0.3;
      if (!warming && s.bed !== air) { s.bed = air; stage.sound.current?.setAct(air); }
      if (shot.act !== act) setAct(shot.act);
    }
    for (const [name, ref] of Object.entries(acts)) if (ref.current) ref.current.visible = name === shot.act;
    if (!reduced) foliageWindTime.value += dt * (shot.mood === "red" ? 2.4 : 1);
    const [ox, oy, oz] = ACTS[shot.act], now = clock.elapsedTime;

    // ---- hero ----
    const h = shot.hero, wearing = h.dressed !== undefined && t >= h.dressed, hero = wearing ? cast.dressed : cast.hero;
    vectorAt(h.path, t, at2); vectorAt(h.path, Math.min(shot.length, t + 0.06), next2);
    const hx = at2[0]!, hz = at2[1]!, rise = (z: number) => shot.act === "house" ? groundY(hx, z) : 0, lift = rise(hz) + (h.lift ? valueAt(h.lift, t) : 0), going = Math.hypot(next2[0]! - hx, next2[1]! - hz) > 0.01;
    const facing = h.face ? valueAt(h.face, t) : going ? Math.atan2(next2[0]! - hx, next2[1]! - hz) : s.yaw, turn = facing - s.yaw;
    s.yaw = cut || h.face ? facing : s.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 9));
    const pose = h.poses?.find(({ from = 0, to = Infinity }) => t >= from && t < to), amount = pose ? valueAt(pose.t, t) : 0;
    // on the way down the body lies along the slope
    const tilt = pose?.name === "slide" ? Math.atan2(rise(hz + 0.3) - rise(hz - 0.3), 0.6) * Math.min(1, amount * 3) : 0;
    for (const actor of [cast.hero, cast.dressed]) {
      const g = actor.group;
      if (!g) continue;
      g.visible = actor === hero;
      g.position.set(ox + hx, oy + lift, oz + hz);
      g.rotation.set(tilt, s.yaw, 0, "YXZ");
    }
    let anim = h.anim[0]![1];
    for (const [when, name] of h.anim) if (t >= when) anim = name;
    const cue = `${index}:${anim}:${wearing}`;
    if (cue !== s.anim) { s.anim = cue; hero.play(anim); }
    hero.pose = pose?.name ?? null; hero.t = amount; hero.side = pose?.side ?? 1;
    const [lifted, home] = shot.sword ?? (index < SWORD ? [Infinity, Infinity] : [0, 0]);
    hero.sword = t < lifted ? "none" : t < home ? "hand" : "back"; house.sword = t < lifted;
    const gaze = h.gaze ? vectorAt(h.gaze, t, at2) : [0, 0];
    hero.gaze[0] = gaze[0]!; hero.gaze[1] = gaze[1]!;
    if (shot.act === "house") {
      house.door = shot.door ? valueAt(shot.door, t) : 1;
      house.drape = h.dressed === undefined ? 0 : Math.max(0, Math.min(1, (t - h.dressed + 0.9) / 0.3 + (h.dressed ? 0 : 9)));
    }
    if (bundle.current) {
      const [taken, worn] = shot.bundle ?? [0, 0], [left, right] = [hero.bones[5], hero.bones[8]], pile = bundle.current;
      pile.visible = shot.act === "house" && t < worn;
      if (t >= taken && left && right) {
        // held from both sides
        left.getWorldPosition(pile.position).add(right.getWorldPosition(aim)).multiplyScalar(0.5);
        pile.position.x += Math.sin(s.yaw) * 0.09; pile.position.z += Math.cos(s.yaw) * 0.09; pile.position.y -= 0.085;
        pile.rotation.y = s.yaw + Math.PI;
      } else pile.rotation.y = 0;
      // the hands close on it before it leaves the table
      const loose = shot.id === "pick" ? 1 - Math.max(0, Math.min(1, (t - taken) / 0.2)) : 0;
      if (loose) pile.position.lerp(aim.set(ox + HOUSE_TABLE[0], HOUSE_TABLE[1], oz + HOUSE_TABLE[2] + 0.18), loose);
    }

    // ---- the Deo ----
    deo.root.visible = !!shot.deo;
    if (shot.deo) {
      const d = shot.deo;
      vectorAt(d.path, t, at2); vectorAt(d.path, Math.min(shot.length, t + 0.06), next2);
      const speed = Math.hypot(next2[0]! - at2[0]!, next2[1]! - at2[1]!) / 0.06, y = d.y ? valueAt(d.y, t) : 0;
      let mood: DeoMood = d.mood[0]![1];
      for (const [when, name] of d.mood) if (t >= when) mood = name;
      if (d.face !== undefined) s.deoYaw = d.face; else if (speed > 0.1) s.deoYaw = Math.atan2(next2[0]! - at2[0]!, next2[1]! - at2[1]!);
      deo.root.position.set(ox + at2[0]!, oy + y, oz + at2[1]!);
      deo.root.rotation.set(mood === "fall" ? Math.max(-1.9, y * 0.11) * -1 : 0, s.deoYaw, 0, "YXZ");
      deo.update(warming || cut ? 1 : dt, now, mood, speed, d.lit ? valueAt(d.lit, t) : 1);
      if (deo.footfalls !== s.stomp) { s.stomp = deo.footfalls; if (!warming && !cut) { stage.sound.current?.play("step", shot.act); emitVfx("land", deo.root.position.x, 0.1, deo.root.position.z); } }
    }

    // ---- light, sky and grade ----
    const from: Mood = MOODS[shot.mood], to: Mood = MOODS[shot.to ?? shot.mood], [begin, end] = shot.turn ?? [0, 1];
    const k = shot.to ? Math.max(0, Math.min(1, (t - begin) / (end - begin))) : 0, mixed = k * k * (3 - 2 * k), blend = (key: { [K in keyof Mood]: Mood[K] extends number ? K : never }[keyof Mood]) => from[key] + (to[key] - from[key]) * mixed;
    paintSky(dome, from, to, mixed);
    dome.uniforms.uTime!.value += dt;
    scene.environment = skies.current.get(mixed > 0.5 ? shot.to! : shot.mood) ?? null;
    scene.environmentIntensity = blend("ambient");
    const fog = scene.fog as Fog | null;
    if (fog) { fog.color.set(from.fog).lerp(scratch.set(to.fog), mixed); fog.near = blend("near"); fog.far = blend("far"); }
    gl.toneMappingExposure = blend("exposure");
    cinematicSky.daylight = blend("daylight");
    cinematicSky.sun.copy(dome.uniforms.uSun!.value);
    const look = cinematicLook;
    look.bloom = blend("bloom"); look.contrast = blend("contrast"); look.saturation = blend("saturation"); look.vignette = blend("vignette");
    look.shadows.set(...from.shadows).lerp(ahead.set(...to.shadows), mixed); look.lights.set(...from.lights).lerp(ahead.set(...to.lights), mixed);
    fill.current?.color.set(from.skyFill).lerp(scratch.set(to.skyFill), mixed); fill.current?.groundColor.set(from.groundFill).lerp(scratch.set(to.groundFill), mixed);
    if (fill.current) fill.current.intensity = blend("fill");

    // ---- camera: keyframed eye and aim, thirds by shifting the lens, focus on the subject ----
    const shotTime = reduced && !shot.follow ? shot.still ?? shot.length : t, [bx, by, bz] = shot.follow ? [ox + hx, oy, oz + hz] : [ox, oy, oz];
    vectorAt(shot.eye, shotTime, at3); camera.position.set(bx + at3[0]!, by + at3[1]!, bz + at3[2]!);
    vectorAt(shot.aim, shotTime, at3); aim.set(bx + at3[0]!, by + at3[1]!, bz + at3[2]!);
    const shake = shot.shake && !reduced ? valueAt(shot.shake, t) : 0;
    if (shake) { camera.position.x += Math.sin(now * 37) * shake * 0.5 + Math.sin(now * 23.7) * shake * 0.5; camera.position.y += Math.sin(now * 41.3) * shake * 0.6; }
    camera.lookAt(aim);
    camera.fov = shot.fov;
    camera.filmOffset = -(shot.third ?? 0) * 35 * Math.tan(shot.fov * Math.PI / 360) * camera.aspect / 3;
    camera.updateProjectionMatrix();
    look.aperture = shot.aperture ?? 0;
    if (shot.focus === "deo") aim.copy(deo.root.position).y += 3; else if (shot.focus !== "aim") aim.set(ox + hx, oy + lift + 1.4, oz + hz);
    look.focus = aim.distanceTo(camera.position);
    sky.current?.position.copy(camera.position);
    if (sun.current) {
      const light = sun.current, dir = dome.uniforms.uSun!.value as Vector3, centre = shot.act === "jungle" && shot.deo ? deo.root.position : aim.set(ox + hx, oy, oz + hz), texel = 44 / light.shadow.mapSize.x;
      const cx = Math.round(centre.x / texel) * texel, cz = Math.round(centre.z / texel) * texel;
      light.color.set(from.light).lerp(scratch.set(to.light), mixed);
      light.intensity = blend("power");
      light.target.position.set(cx, oy, cz); light.target.updateMatrixWorld();
      light.position.copy(light.target.position).addScaledVector(dir, 60);
    }

    // ---- the street, the window and the three practical lamps ----
    lights.power = shot.power ? valueAt(shot.power, t) : 1;
    const open = shot.window ? valueAt(shot.window, t) : 0, [one, two, three] = lamps.map((lamp) => lamp.current);
    if (portal.current && bar.current) {
      portal.current.visible = open > 0.001 && (!shot.pull || valueAt(shot.pull, t) < 0.98);
      // a line of light first, then the picture opens out of it
      portal.current.scale.set(0.62 * Math.max(0.001, Math.min(1.05, open * 1.8)), 0.62 * Math.max(0.008, Math.min(1.05, open * 2 - 0.95)), 1);
      bar.current.scale.x = Math.max(0.01, Math.min(1, (time - BAR_FROM) / (BAR_TO - BAR_FROM)));
    }
    vortex.open = open; vortex.pull = shot.pull ? valueAt(shot.pull, t) : 0; vortex.past = shot.beyond ? valueAt(shot.beyond, t) : 0;
    threads.amount = shot.threads ? valueAt(shot.threads, t) : 0;
    if (threads.amount) void (hero.bones[1]?.getWorldPosition(chest) ?? chest.set(ox + hx, oy + lift + 1.3, oz + hz));
    passage.on = +!!shot.tunnel; passage.speed = shot.tunnel ? valueAt(shot.tunnel.speed, t) : 0; passage.arrive = shot.tunnel ? valueAt(shot.tunnel.arrive, t) : 0;
    screen.edge.emissiveIntensity = 5 + Math.sin(now * 5) * 0.8;
    if (one && two && three) {
      if (shot.act === "bazaar") {
        one.color.set("#ffc27a"); one.position.set(ox - 6.4, 2.6, oz + 6); one.intensity = 7 * lights.power; one.distance = 9;
        two.color.set("#6be9ff"); two.position.set(ox, 8, oz - 27); two.intensity = 520 * Math.max(0, open) * (shot.beyond ? 0.07 : Math.max(0.07, Math.min(1, (hz + 24) / 14))); two.distance = 60;
        three.color.set("#ffb765"); three.position.set(ox + 0.5, 3.6, oz - 2.5); three.intensity = 16 * lights.power; three.distance = 13;
      } else if (shot.act === "tunnel") {
        // the light at the end, and warm windows going by on both sides
        one.color.set("#ff9d4d"); one.position.set(ox + 2.4, oy + 1, oz + 1.2); one.intensity = 9 + Math.sin(now * 9) * 5; one.distance = 8;
        two.color.set("#8feaff"); two.position.set(ox - 0.4, oy + 0.6, oz - 4); two.intensity = 26 + passage.arrive * 130; two.distance = 16;
        three.color.set("#4fd8ff"); three.position.set(ox - 2.4, oy + 0.2, oz + 0.8); three.intensity = 9 + Math.sin(now * 9 + 2) * 5; three.distance = 8;
      } else if (shot.act === "jungle") {
        one.color.set("#ff5a1f"); one.position.copy(deo.root.position); one.position.y += 3.1; one.intensity = shot.deo ? 13 * (shot.deo.lit ? valueAt(shot.deo.lit, t) * 0.6 : 1) : 0; one.distance = 9;
        two.color.set("#8fc6ff"); two.position.set(ox + hx - 1.5, 3, oz + hz - 1.5); two.intensity = 5; two.distance = 7;
        three.intensity = 0;
      } else {
        const indoors = +(shot.act === "house");
        // what the sunlit floor throws back into the room
        one.color.set("#fff0dc"); one.position.set(ox + 2.5, 1.2, oz - 2.1); one.intensity = indoors * 3; one.distance = 6;
        // daylight coming through the window and the doorway
        two.color.set("#cfe0ff"); two.position.set(ox + 2.8, 1.7, oz + 0.55); two.intensity = indoors * 9; two.distance = 7;
        three.color.set("#ffe2b8"); three.position.set(ox - 1.2, 1.5, oz + 2.4); three.intensity = indoors * house.door * 3; three.distance = 5;
      }
    }

    // ---- extras ----
    const alarm = shot.act === "bazaar" && (shot.mood === "red" || shot.to === "red");
    if (shot.act === "bazaar") {
      cast.street.forEach((actor, i) => { stand(actor, [ox + STREET[i]!.at[0], oz + STREET[i]!.at[1], alarm && i ? Math.PI : STREET[i]!.at[2]]); actor.gaze[1] = alarm && i ? 0.5 : 0; });
      const walked = Math.min(time, ALARM) * 2.2;
      stand(cast.passer, [ox - 2.1, oz - 40 + walked, alarm ? Math.PI : 0]);
      const cueName = alarm || time >= ALARM ? "Idle" : "Walk";
      if (passer.current?.userData.cue !== cueName && passer.current) { passer.current.userData.cue = cueName; cast.passer.play(cueName); }
      cast.passer.gaze[1] = alarm ? 0.5 : 0;
    } else if (shot.act === "market") cast.townsfolk.forEach((actor, i, all) => {
      const [x, z, yaw] = TOWNSFOLK[i]!.at, walks = i === all.length - 1;
      stand(actor, [ox + x, oz + z + (walks ? (time - MARKET) * 1.3 : 0), yaw]);
      if (walks && cut) actor.play("Walk");
    });
    // the shopping: carried until the sky turns, then forgotten on the road
    if (bag.current) {
      const dropAt = SHOTS.findIndex((x) => x.id === "redsky"), held = index < dropAt || (index === dropAt && t < DROP), fell = index === dropAt ? Math.min(1, (t - DROP) / 0.36) : 1, hand = cast.hero.bones[5];
      bag.current.visible = shot.act === "bazaar" && index > 0;
      if (held && hand) hand.getWorldPosition(bag.current.position).y -= 0.42;
      else if (cut || !fell) bag.current.position.set(ox - 0.9, 0.36, oz - 4.6);
      bag.current.position.y = Math.max(0.01, held ? bag.current.position.y : 0.36 * (1 - fell * fell));
    }

    // ---- particles and sound ----
    if (warming) return;
    if (shot.voice && !s.spoken && t >= shot.voice[1]) { s.spoken = true; stage.sound.current?.say(shot.voice[0]); }
    // a foot lands just after the legs are furthest apart
    if (hero.bones.length && !hero.pose && going) {
      const swing = hero.bones[9]!.rotation.x - hero.bones[12]!.rotation.x, foot = Math.sign(swing);
      if (Math.abs(swing) > 0.25 && foot !== s.foot && (swing - s.swing) * foot < 0) { s.foot = foot; stage.sound.current?.play(anim === "Run" ? "run" : "footstep", air); }
      s.swing = swing;
    }
    for (const beats = shot.beats ?? []; s.beat < beats.length && beats[s.beat]![0] <= t; s.beat++) {
      const beat = beats[s.beat]![1], p = deo.root.position;
      stage.sound.current?.play(beat, shot.act);
      if (beat === "splash") for (let i = 0; i < 3; i++) emitVfx("splash", p.x, SEA_LEVEL + waveHeight(p.x, p.z, now) + 0.4, p.z, 0, 1, 0);
      if (beat === "crack" && shot.id === "slip") emitVfx("rubble", ox + hx, lift - 0.2, oz + hz - 0.7, 0, 0.3, -1);
      if (beat === "land" && shot.id === "slip") emitVfx("land", ox + hx, 0.1, oz + hz);
      if (beat === "crack" && (shot.id === "cliff" || shot.id === "dodge")) for (let i = -1; i <= 1; i++) emitVfx("rubble", ox + 42, 0.15, oz + i * 0.9, 0.5, 0.5, 0);
      if (beat === "bag") emitVfx("land", ox - 0.9, 0.08, oz - 4.6);
    }
    s.air += dt;
    if (s.air < 0.045) return;
    s.air = 0;
    camera.getWorldDirection(ahead);
    const ax = camera.position.x + ahead.x * 7, az = camera.position.z + ahead.z * 7;
    for (const kind of shot.air ?? []) {
      if (kind === "dust") emitVfx("mote", ax, 2.4, az);
      else if (kind === "embers") { emitVfx("ember", ax, 2.6, az); emitVfx("ember", ax + ahead.x * 6, 5, az + ahead.z * 6); }
      else if (kind === "fireflies") emitVfx("firefly", ax, 1.4, az);
      else if (kind === "spray") emitVfx("spray", ox + 45, SEA_LEVEL + 1.5, oz + (Math.random() - 0.5) * 34, 0, 1, 0);
      else if (kind === "pull") { const px = ox + hx, py = lift + 1, pz = oz + hz + 5; aim.set(ox - px, 9.4 - py, oz - 36 - pz).normalize(); for (let i = 0; i < 4; i++) emitVfx("pull", px, py, pz, aim.x, aim.y, aim.z); }
    }
  }, -60);
  useFrame(({ gl: renderer, scene: view, camera }, delta) => {
    const t = shotAt(SHOTS, stage.clock.time), veil = SHOTS[t.index]!.veil;
    if (stage.veil.current) { stage.veil.current.style.opacity = String(veil ? valueAt(veil.opacity, t.t) : 0); stage.veil.current.style.background = reduced ? "#000" : veil?.color ?? "#000"; }
    cinematicFor(renderer, quality === "low" ? "medium" : quality).render(renderer, view, camera as PerspectiveCamera, delta);
  }, 1);

  const clothes = playerDress(appearance).outfit!;
  const map = quality === "high" ? 2048 : 1024;
  return <>
    <mesh ref={sky} material={dome} frustumCulled={false} renderOrder={-1}><sphereGeometry args={[420, 32, 20]} /></mesh>
    <hemisphereLight ref={fill} />
    <directionalLight ref={sun} castShadow shadow-mapSize={[map, map]} shadow-camera-left={-22} shadow-camera-right={22} shadow-camera-top={22} shadow-camera-bottom={-22} shadow-camera-far={130} shadow-normalBias={0.03} shadow-bias={-0.0002} />
    {lamps.map((lamp, i) => <pointLight key={i} ref={lamp} intensity={0} />)}
    <group ref={acts.bazaar} position={ACTS.bazaar}>
      <Bazaar lights={lights} />
      <group position={WINDOW_AT}><Vortex state={vortex} reduced={reduced} /></group>
      <group ref={portal} position={WINDOW_AT}>
        <mesh geometry={screen.face} material={screen.screen} /><mesh geometry={screen.frame} material={screen.edge} />
        <group position={screen.barAt}><mesh ref={bar} geometry={screen.bar} material={screen.edge} /></group>
      </group>
    </group>
    <group ref={acts.tunnel} position={ACTS.tunnel}><Tunnel state={passage} reduced={reduced} /></group>
    <Streamers state={threads} from={chest} to={hole} reduced={reduced} />
    <group ref={acts.jungle} position={ACTS.jungle}><Jungle reducedMotion={reduced} /></group>
    <group ref={acts.village}><Village quality={quality} reducedMotion={reduced} /></group>
    <group ref={acts.house} position={ACTS.house}><Hill /><House state={house} sun={MOODS.indoors.sun} /></group>
    <group ref={acts.market} position={ACTS.market}><Market reducedMotion={reduced} /></group>
    <group ref={bundle}>{FOLDED.map(([slot, , , , y, x], i) => <mesh key={i} position={[x, y, 0]} castShadow receiveShadow><primitive object={FOLDS[i]!} attach="geometry" /><meshStandardMaterial color={clothes[slot]} roughness={0.88} /></mesh>)}</group>
    <primitive object={deo.root} />
    <Person actor={cast.hero} appearance={appearance} dress={HERO_CLOTH} awake />
    <Person actor={cast.dressed} appearance={appearance} equipment={CARRIED} awake={act === "village" || act === "market" || act === "house"} />
    <mesh ref={bag} material={plastic} castShadow scale={[1, 1, 0.66]}><latheGeometry args={[BAG, 16]} /></mesh>
    <group visible={act === "bazaar"}>
      {STREET.map((p, i) => <Person key={i} actor={cast.street[i]!} appearance={{ cape: "crimson", hair: p.hair, skin: "umber" }} skin={p.skin} dress={EXTRA_CLOTH[i < 4 ? i : i + 1]} awake={act === "bazaar"} />)}
      <group ref={passer}><Person actor={cast.passer} appearance={{ cape: "crimson", hair: "onyx", skin: "umber" }} skin="#8f5e3c" dress={EXTRA_CLOTH[4]} awake={act === "bazaar"} /></group>
    </group>
    <group visible={act === "market"}>
      {TOWNSFOLK.map((p, i) => <Person key={i} actor={cast.townsfolk[i]!} appearance={p.appearance} equipment={p.equipment} gear={p.roleGear} awake={act === "market"} />)}
    </group>
    <Vfx reduced={reduced} />
  </>;
}

export default function Intro({ appearance, quality, volume, reducedMotion, onDone, clock }: {
  appearance: Appearance; quality: RenderQuality; volume: number; reducedMotion: boolean; onDone: () => void; clock?: StoryClock;
}) {
  const woman = appearance.body === "woman", [ready, setReady] = useState(false), [title, setTitle] = useState(false), [caption, setCaption] = useState(""), [muted, setMuted] = useState(false);
  const veil = useRef<HTMLDivElement>(null), sound = useRef<StorySound | null>(null), heard = useRef(false), done = useRef(false), own = useRef<StoryClock>({ time: 0 }), time = clock ?? own.current;
  const finish = useCallback(() => { if (done.current) return; done.current = true; onDone(); }, [onDone]);
  const reduced = reducedMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    const made = new StorySound(woman), here = () => { heard.current ||= sound.current === made; };
    sound.current = made;
    void made.ready.then(here);
    // a slow line must not keep anyone from the story: after a while it starts with whatever has arrived
    const patience = setTimeout(here, 12_000);
    return () => { clearTimeout(patience); sound.current = null; made.dispose(); };
  }, [woman]);
  useEffect(() => sound.current?.setVolume(muted || !ready ? 0 : volume), [muted, ready, volume]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.code === "Escape") { event.preventDefault(); finish(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finish]);
  // captions follow the story's own clock, so a slow machine never loses a line
  useEffect(() => {
    if (!ready) return;
    let raf = 0, lastTitle = false, lastCaption = "";
    const sync = () => {
      const { index, t } = shotAt(SHOTS, time.time), line = LINES.find(({ from, to }) => time.time >= from && time.time < to);
      const nextTitle = !!SHOTS[index]!.title && t > 4.1;
      const nextCaption = line && line.id !== "title" ? line.caption : "";
      if (nextTitle !== lastTitle) { lastTitle = nextTitle; setTitle(nextTitle); }
      if (nextCaption !== lastCaption) { lastCaption = nextCaption; setCaption(nextCaption); }
      raf = requestAnimationFrame(sync);
    };
    sync();
    return () => cancelAnimationFrame(raf);
  }, [ready, time]);
  const stage = useMemo<Stage>(() => ({ onEnd: finish, onReady: () => setReady(true), veil, sound, heard, clock: time }), [finish, time]);
  return <main className="story" aria-label="Opening story">
    <Canvas shadows="percentage" dpr={quality === "low" ? 0.85 : [1, quality === "high" ? 1.25 : 1]} camera={{ fov: 40, near: 0.1, far: 900 }} gl={{ antialias: false, powerPreference: "high-performance" }}
      onCreated={({ gl }) => { gl.debug.checkShaderErrors = import.meta.env.DEV; gl.domElement.addEventListener("webglcontextlost", finish); }} aria-hidden>
      <Suspense fallback={null}><Director quality={quality} appearance={appearance} reduced={reduced} stage={stage} /></Suspense>
    </Canvas>
    <div ref={veil} className="story-veil" aria-hidden />
    <div className="story-bars" aria-hidden />
    <p className="story-caption" aria-live="polite">{caption && <span key={caption}>{caption}</span>}</p>
    {title && <div className="story-title"><strong>Clash <i>&</i> Conquer</strong><span>Your story starts here</span></div>}
    {!ready && <Spinner label="Once, in Lahore..." />}
    <div className="story-controls">
      <button type="button" className="icon-button" onClick={() => setMuted((m) => !m)} aria-label={muted ? "Turn story sound on" : "Mute story"}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
      <button type="button" className="button button-quiet" onClick={finish}>Skip story <kbd>Esc</kbd><SkipForward size={15} /></button>
    </div>
  </main>;
}
