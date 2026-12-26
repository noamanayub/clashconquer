// One animal in the world: a shared skin on bones of its own, simpler the further away it is.
import { Group, SkinnedMesh } from "three";
import { bigness, BLEND, coatOf, HAIRY, layerCount, NEAR, reach } from "./coat";
import { animalNow, type AnimalModel } from "./models";
import { AnimalRig, type Drive } from "./rig";
import { SHAPES, type Kind } from "./shapes";

export class Beast {
  readonly body = new Group();
  rig: AnimalRig | null = null;
  private skin: SkinnedMesh | null = null; private simple: SkinnedMesh | null = null; private hair: SkinnedMesh | null = null; private strands: SkinnedMesh | null = null; private skipped = 0; private owed = 0; private half: number; private big: number;
  constructor(readonly kind: Kind, private nth: number) { this.body.visible = false; this.body.rotation.order = "YXZ"; this.body.name = kind; this.big = bigness(kind); const { size, trunk } = SHAPES[kind]; this.half = Math.max(...trunk.map((ring) => ring[3]!)) * size; }

  /** false until it has been sculpted */
  private ready() {
    if (this.skin) return true;
    const model = animalNow(this.kind);
    if (!model) return false;
    const rig = (this.rig = new AnimalRig(this.kind)), coat = coatOf(this.kind, this.nth), make = (g: AnimalModel["near"], m: typeof coat.skin) => { const mesh = new SkinnedMesh(g, m); mesh.boundingSphere = model.near.boundingSphere!; mesh.receiveShadow = true; this.body.add(mesh); mesh.bind(rig.skeleton); return mesh; };
    this.body.add(rig.bones[0]!);
    this.body.updateMatrixWorld(true);
    this.skin = make(model.near, coat.skin); this.simple = make(model.far, coat.far); this.hair = make(model.hair, coat.shell); this.strands = make(model.strands, coat.strand);
    return true;
  }
  /** stands it at its place and moves it on; `away` is the distance to the camera */
  update(drive: Drive, away: number) {
    const { body } = this;
    if (!this.ready()) { body.visible = false; return; }
    body.visible = true;
    body.position.x = drive.x; body.position.z = drive.z; body.rotation.y = drive.yaw; body.scale.setScalar(drive.scale);
    // between the two skins lies a stretch where the shader mixes them, so both are drawn there
    const { big } = this, skin = this.skin!, simple = this.simple!, change = NEAR * big * reach.value;
    skin.visible = away < change + 0.4; simple.visible = away > change - BLEND * big - 0.4;
    this.strands!.visible = layerCount.value > 0 && away < HAIRY * big * reach.value;
    // feathers lie too close to stand off
    this.hair!.visible = this.strands!.visible && this.kind !== "penguin";
    skin.castShadow = away < change; simple.castShadow = away >= change && away < 45;
    // far away nobody sees whether it moves thirty times a second or ten
    this.owed += drive.dt;
    if (away > 40 && ++this.skipped % 3) return;
    drive.dt = this.owed; this.owed = 0;
    this.rig!.update(drive);
    // it lies down on its side; nothing more
    const down = this.rig!.down;
    body.rotation.z = down * 1.5;
    body.position.y = Math.sin(body.rotation.z) * this.half * drive.scale;
  }
  dispose() { this.body.removeFromParent(); this.rig?.skeleton.dispose(); }
}
