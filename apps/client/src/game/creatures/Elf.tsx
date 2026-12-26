import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { type BufferGeometry, type Group, Mesh, MeshStandardMaterial, type Object3D, SkinnedMesh, Vector3 } from "three";
import { EMPTY_PUBLIC_EQUIPMENT, NPC_ROSTER, type PublicEquippedItems } from "@clash/shared";
import Avatar, { avatarMaterials, type AnimationName, type RoleGear } from "../Avatar";
import type { AvatarLook } from "../player-look";
import { clamp, mix, tube, type V3 } from "../avatar-geo";
import { eyeTexture, faceSurface, headParts, headPoint } from "../avatar-head";
import { capeTexture, nrm, tex } from "../avatar-textures";
import { simplified } from "../avatar-lod";
import { bodyShape, fitted } from "../body-shape";
import { faceLook, isWoman, shapeOf, warpHead, type FaceLook, type HairStyle } from "../face-looks";
import { outfitBody, type CutName } from "../outfit-cuts";
import { clothMaterial, type Outfit } from "../outfits";
import { startTopple, topple, type Topple } from "../topple";
import { warmOutfits } from "../outfit-warm";
import { warmFolk } from "./folk-models";
import type { CreatureProps } from "./kit";

// An elf is a person: the body, face, hair, clothes and walk of the townsfolk, with ears of their own.

type Dye = readonly [shirt: string, jerkin: string, trousers: string, mantle: string, strap: string, boot: string];
interface Elf { cut: CutName; dye: Dye; skin: string; hair: string; iris: string; style: HairStyle; nth: number; tool?: RoleGear["tool"]; hand?: Partial<PublicEquippedItems>; cape?: boolean; crown?: boolean; elder?: boolean }
const SILVER = "#c9d2d6", PALE = "#dfe3dc", MIST = "#b4c0bb",
  // few mantles: painting a cape takes a tenth of a second for every colour
  PINE = "#2c5040", FERN = "#5d8274", SAGE = "#a3b3a8";
/** greens of the glade under silver-grey; nobody shares a face, a skin or a head of hair with a neighbour */
// the watch wears the town guard's cut; a strap dyed like the mantle hides the town's badge on it
const ELVES: Record<string, Elf> = {
  "mv-elf-elder": { cut: "magician", dye: [PALE, "#a9b8b4", "#8d9a94", PINE, SILVER, "#5a5148"], skin: "#ecd2bd", hair: "#dcdad2", iris: "#7fa3b8", style: "long", nth: 1, tool: "staff", cape: true, crown: true },
  "mv-elf-warden-1": { cut: "guard", dye: [MIST, "#5a4a34", "#5b5647", PINE, PINE, "#4a3524"], skin: "#d9ad88", hair: "#6b4526", iris: "#6d8a55", style: "long", nth: 2, hand: { weapon: "sword" }, cape: true },
  "mv-elf-warden-2": { cut: "woodcutter", dye: [MIST, "#4c6a48", "#6a6350", PINE, "#7a5a3c", "#5a4029"], skin: "#a8764f", hair: "#2a1d16", iris: "#a08a45", style: "braid", nth: 2, tool: "bow", cape: true },
  "mv-elf-warden-3": { cut: "guard", dye: [PALE, "#7f8d8b", "#4d5a55", FERN, FERN, "#463a30"], skin: "#efd3bf", hair: "#d9c38f", iris: "#6f97b5", style: "long", nth: 6, tool: "spear", hand: { offhand: "iron_shield" }, cape: true },
  "mv-elf-warden-4": { cut: "magician", dye: ["#c4d0c8", "#3f6f60", "#5f6f66", PINE, SILVER, "#3f342b"], skin: "#c89671", hair: "#7a2f1c", iris: "#5f9a72", style: "long", nth: 5, tool: "staff", cape: true, crown: true },
  "mv-elf-villager-1": { cut: "healer", dye: [PALE, "#7f9c82", "#cfd2c4", SAGE, "#8a6a48", "#5e4630"], skin: "#f0d6c4", hair: "#a8763c", iris: "#668f66", style: "long", nth: 0, tool: "healing_staff" },
  "mv-elf-villager-2": { cut: "scholar", dye: [MIST, "#5d7568", "#4a5650", SAGE, "#6e5236", "#46362a"], skin: "#8c5f41", hair: "#1c1613", iris: "#8a6a35", style: "long", nth: 7, tool: "staff" },
  "mv-elf-villager-3": { cut: "kirtle", dye: ["#d8ddd2", "#4f7d68", "#c5cabb", SAGE, "#7a5a3c", "#574230"], skin: "#dcb292", hair: "#c9b27c", iris: "#5f86a0", style: "braid", nth: 7, tool: "healing_staff" },
  "mv-elf-villager-4": { cut: "noble", dye: [PALE, "#6f8a78", "#59645c", SAGE, SILVER, "#4b3c30"], skin: "#e6c4a8", hair: "#bfc0ba", iris: "#8496a0", style: "long", nth: 0, tool: "staff" },
};
const ALL = Object.values(ELVES), LONG = ["torso", "hips", "thighs", "calves", "upperArms", "forearms"] as const;

interface Person { look: FaceLook; gear: RoleGear; hands: PublicEquippedItems; crown: boolean }
const people = new Map<string, Person>();
function person(id: string, name: string): Person {
  const known = people.get(id);
  if (known) return known;
  const elf = ELVES[id] ?? ALL[id.length % ALL.length]!, female = isWoman(name), [shirt, jerkin, trousers, mantle, strap, boot] = elf.dye,
    // no age shows on them: every face is one in its prime, unbearded
    base = faceLook(id, { female, skinHex: elf.skin, hairHex: elf.hair, nth: elf.nth, prime: true }),
    look: FaceLook = { ...base, hair: elf.style, beard: "none", iris: elf.iris, scar: 0, freckles: base.freckles * 0.4, eye: [base.eye[0], 1], key: `elf|${base.key}` },
    silk = elf.cut === "magician" || elf.cut === "noble" || elf.cut === "healer",
    outfit: Outfit = { cut: elf.cut, shirt, jerkin, trousers, mantle, strap, boot, metal: SILVER, covers: LONG, skirt: true, fabrics: { shirt: "linen", jerkin: elf.cut === "guard" ? "leather" : silk ? "silk" : "wool", trousers: "twill", mantle: "wool", strap: strap === SILVER ? "silk" : strap === mantle ? "wool" : "leather", boot: "leather" } },
    made: Person = {
      look, crown: !!elf.crown, hands: { ...EMPTY_PUBLIC_EQUIPMENT, ...elf.hand },
      gear: { skinHex: elf.skin, face: look, outfit, tool: elf.tool, body: { shape: bodyShape("slim", female), height: female ? 1.0 : 1.06 }, showCape: !!elf.cape, showTabard: false, showScabbard: !!elf.hand?.weapon },
    };
  people.set(id, made);
  return made;
}

const ears = new Map<BufferGeometry, BufferGeometry>();
/** human ears drawn out, up and back to a point; what lies behind the eyes in the same mesh stays */
function elven(flesh: BufferGeometry) {
  const known = ears.get(flesh);
  if (known) return known;
  const g = flesh.clone(), p = g.getAttribute("position");
  // the top of the ear moves with the face it belongs to
  let top = -1, bottom = 1, mid = 0, n = 0;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) > 0.062) { top = Math.max(top, p.getY(i)); bottom = Math.min(bottom, p.getY(i)); mid += p.getZ(i); n++; }
  mid /= n;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (Math.abs(x) <= 0.062) continue;
    const t = clamp((y - mix(bottom, top, 0.52)) / ((top - bottom) * 0.48)), up = t * t;
    p.setXYZ(i, x + Math.sign(x) * 0.029 * up, y + 0.056 * up, mix(z, mid - 0.004, 0.62 * up) - 0.04 * up);
  }
  g.computeVertexNormals();
  g.userData.final = true;
  ears.set(flesh, g);
  return g;
}

const crowns = new Map<number, BufferGeometry>();
let silver: MeshStandardMaterial | null = null;
/** a thin silver circlet dipping to a point on the brow */
function crown(look: FaceLook) {
  let g = crowns.get(look.shape);
  if (!g) {
    const at: V3 = [0, 0, 0], path = Array.from({ length: 41 }, (_, i) => {
      const a = (i / 40 - 0.5) * 4.4, y = 0.178 - 0.014 * Math.exp(-((a / 0.2) ** 2)) + 0.01 * (1 - Math.cos(a)), [x, , z] = headPoint(a, y), r = Math.hypot(x, z);
      warpHead(x * (1 + 0.0035 / r), y, z * (1 + 0.0035 / r), shapeOf(look), at);
      return new Vector3(...at);
    });
    crowns.set(look.shape, (g = tube(path, { seg: 6, radius: (t) => 0.0021 + 0.0022 * Math.exp(-(((t - 0.5) / 0.03) ** 2)) })));
  }
  return g;
}

/** the gear below says everything these three would */
const PLAIN: AvatarLook = { skin: "sunlit", hair: "silver", cape: "forest" };

// Nine new faces and seven new cuts at once would stop the game for a second or two, so what the avatar will ask its
// caches for is made here first, one piece at a time with room for a frame in between.
const dressed = new Set<Person>(), jobs: (() => void)[] = [];
function work() {
  const from = performance.now();
  while (jobs.length && performance.now() - from < 6) jobs.shift()!();
  if (jobs.length) setTimeout(work, 34);
}
function dress(p: Person, done: () => void) {
  const outfit = p.gear.outfit as Outfit, idle = !jobs.length;
  jobs.push(
    () => { outfitBody(outfit.cut); },
    ...["shirt", "jerkin", "rest"].map((part) => () => { for (const [slot, g] of Object.entries(outfitBody(outfit.cut))) if ((slot === "shirt" || slot === "jerkin" ? slot : "rest") === part) fitted(simplified(g, true), p.gear.body!.shape); }),
    () => { elven(headParts(p.look, true).flesh); },
    () => { eyeTexture(p.look.iris); },
    () => { faceSurface(p.look, 512); },
    ...(["shirt", "jerkin", "trousers", "mantle", "strap", "boot"] as const).map((slot) => () => { clothMaterial(outfit.fabrics[slot], outfit[slot]); }),
    () => { capeTexture(outfit.mantle); },
    () => { avatarMaterials(PLAIN, p.gear); },
    () => { dressed.add(p); done(); },
  );
  if (idle) setTimeout(work, 0);
}
/** call it when the valley is entered: goblins, orcs and elves are then made before anybody walks up to them */
export function warmValleyFolk() {
  warmFolk();
  warmOutfits();
  for (const { id, name } of NPC_ROSTER) if (id in ELVES && !dressed.has(person(id, name))) dress(person(id, name), () => {});
}

export function ElfCreature({ npc, moving, attacking, hit, dead, reduced }: CreatureProps) {
  const root = useRef<Group>(null), fall = useRef<Topple | null>(null), fist = useRef<Object3D | null>(null), scale = npc.scale ?? 1,
    who = person(npc.id, npc.name), { look, gear, hands, crown: crowned } = who, [ready, setReady] = useState(() => dressed.has(who));

  useEffect(() => {
    if (ready) return;
    let here = true;
    dress(who, () => { if (here) setReady(true); });
    return () => { here = false; };
  }, [who, ready]);

  // the ears are changed on the finished rig, so the head itself stays the townsfolk's
  useEffect(() => {
    const flesh = headParts(look, true).flesh, pointed = elven(flesh);
    let head: Mesh | null = null;
    fist.current = null;
    root.current?.traverse((o) => {
      if (o instanceof SkinnedMesh) fist.current = o.skeleton.bones[8]!; // the hand of the avatar's rig on the +x side
      else if (o instanceof Mesh && (o.geometry === flesh || o.geometry === pointed)) head = o;
    });
    if (!head) return;
    const ear = head as Mesh;
    ear.geometry = pointed;
    if (!crowned || !ear.parent) return;
    silver ??= new MeshStandardMaterial({ color: "#dfe6ea", map: tex("metal"), normalMap: nrm("metal"), roughness: 0.25, metalness: 0.9, vertexColors: true });
    const band = new Mesh(crown(look), silver), on = ear.parent;
    on.add(band);
    return () => { on.remove(band); };
  }, [look, crowned, ready]);

  useFrame((_, delta) => {
    const g = root.current;
    if (!g) return;
    if (dead) topple((fall.current ??= startTopple()), reduced ? 1 : Math.min(delta, 0.05));
    else fall.current = null;
    const angle = fall.current?.angle ?? 0;
    g.rotation.x = -angle;
    g.position.y = Math.sin(angle) * 0.13 * scale;
    // after the avatar has posed itself: the wrist gives, so staff and bow drop flat
    if (dead && fist.current) fist.current.rotation.set(1.3 * Math.sin(angle), 0, 0);
  });

  const animation: AnimationName = dead ? "KO" : hit ? "Hit" : attacking ? "Punch" : moving ? "Walk" : "Idle";
  return <group ref={root} scale={scale}>{ready && <Avatar appearance={PLAIN} equipment={hands} roleGear={gear} animation={animation} reducedMotion={reduced} />}</group>;
}
