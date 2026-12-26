// What someone drinks or eats, drawn alike in the first-person hand and in the avatar's.
import { BackSide, Group, Mesh, type BufferGeometry, type Material, type Quaternion } from "three";
import { ELEMENT_COLORS, ITEM_DEFINITIONS, type ItemId } from "@clash/shared";
import { gearMats, tonicMaterial } from "./avatar-gear";
import type { V3 } from "./avatar-geo";
import { BOTTLE_FILL, BOWL, BOWL_FILL, LOAF_TOP, STEW, bottle, bowl, crumbs, loaf } from "./held-gear";
import { MOUTHFULS, usingKind, usingPose } from "./using";

let farGlass: Material | undefined;
/** how long a pinch of crumbs falls, as a part of the use */
const CRUMBS_FALL = 0.13;

/** stands in the space of a fist, see held-gear. Everything is there from the start, so nothing is compiled when a meal begins. */
export class UsedItem {
  readonly root = new Group();
  readonly cork: Mesh;
  private readonly tonic = tonicMaterial("#be343b", BOTTLE_FILL);
  private readonly stew = tonicMaterial(STEW, BOWL_FILL, true);
  private readonly flask = new Group();
  private readonly dish = new Group();
  private readonly loaves: Mesh[] = [];
  private readonly crumbs?: Mesh;
  private item: ItemId | null = null;

  /** where the fist holds something as thick as a bottle, and as thin as a bowl's handle; `food` can be left out */
  constructor(thick: V3, thin: V3, rotation: Quaternion, food = true) {
    const mats = gearMats(), part = (parent: Group, geometry: BufferGeometry, material: Material, order = 0) => {
      const mesh = new Mesh(geometry, material);
      mesh.renderOrder = order;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const { glass, potion, cork, tag } = bottle();
    // the far wall, seen through the near one, is what makes the glass look thick
    if (!farGlass) {
      farGlass = mats.glass.clone();
      farGlass.side = BackSide;
      farGlass.opacity = 0.6;
    }
    part(this.flask, potion, this.tonic);
    part(this.flask, tag, mats.cork);
    part(this.flask, glass, farGlass, 1);
    part(this.flask, glass, mats.glass, 2);
    this.cork = part(this.flask, cork, mats.cork);
    this.flask.position.set(...thick);
    this.dish.position.set(...thin);
    for (const held of [this.flask, this.dish]) {
      held.quaternion.copy(rotation);
      held.visible = false;
      this.root.add(held);
    }
    if (!food) return;
    const { wood, stew } = bowl();
    part(this.dish, wood, mats.timber);
    part(this.dish, stew, this.stew).position.x = BOWL.out;
    const bread = new Group();
    bread.position.copy(this.flask.position);
    bread.quaternion.copy(rotation);
    this.root.add(bread);
    this.loaves = loaf().map((geometry) => part(bread, geometry, mats.crust));
    this.crumbs = part(bread, crumbs(), mats.crust);
    for (const mesh of [...this.loaves, this.crumbs]) mesh.visible = false;
  }

  /** puts `item`, or nothing, in the hand; `u` is how far its use has come (see usingPose), 0 when it is only held */
  show(item: ItemId | null, u = 0) {
    const kind = item && usingKind(item);
    if (item !== this.item) {
      this.item = item;
      const element = item && ITEM_DEFINITIONS[item].element;
      this.tonic.color.set(element ? ELEMENT_COLORS[element] : "#be343b");
      this.tonic.emissive.copy(this.tonic.color);
    }
    this.flask.visible = kind === "drink";
    this.dish.visible = kind === "sup";
    let bites = 0;
    if (kind) {
      const { left, cork } = usingPose(kind, u);
      this.tonic.userData.left.value = this.stew.userData.left.value = left;
      this.cork.visible = cork === 0;
      for (const at of MOUTHFULS[kind]) if (u >= at) bites++;
    }
    for (let i = 0; i < this.loaves.length; i++) this.loaves[i]!.visible = kind === "eat" && i === bites;
    if (!this.crumbs) return;
    const age = kind === "eat" && bites ? u - MOUTHFULS.eat[bites - 1]! : 1;
    this.crumbs.visible = age < CRUMBS_FALL;
    if (!this.crumbs.visible) return;
    // straight down, whichever way the loaf points
    const e = this.crumbs.parent!.matrixWorld.elements, t = age / CRUMBS_FALL, drop = 0.03 + 0.45 * t * t;
    this.crumbs.position.set(-e[1]! * drop, LOAF_TOP[bites]! - e[5]! * drop, -e[9]! * drop);
    this.crumbs.scale.setScalar(0.6 + t);
  }

  dispose() {
    this.tonic.dispose();
    this.stew.dispose();
  }
}
