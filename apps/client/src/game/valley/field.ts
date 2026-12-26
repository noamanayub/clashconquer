import { Group, InstancedMesh, Matrix4, Object3D, type BufferGeometry, type Color, type Material, type Vector3 } from "three";

/** where one instance stands */
export interface Spot { x: number; z: number; matrix: Matrix4; color?: Color }
export interface Part { geometry: BufferGeometry; material: Material; shadow?: boolean; }

const dummy = new Object3D();
export function spot(x: number, z: number, turn: number, scale: readonly [number, number, number], color?: Color, y = 0, tilt: readonly [number, number] = [0, 0]): Spot {
  dummy.position.set(x, y, z);
  dummy.rotation.set(tilt[0], turn, tilt[1]);
  dummy.scale.set(...scale);
  dummy.updateMatrix();
  return { x, z, matrix: dummy.matrix.clone(), color: color?.clone() };
}

/** Instances of one thing: whole within `range` of the camera, as `far` parts up to `reach`, and not at all beyond it. */
export class Field {
  readonly group = new Group();
  private readonly sets: [InstancedMesh[], InstancedMesh[]];
  private readonly spots: Spot[];
  private readonly range: number;
  private readonly reach: number;
  private seenX = Infinity;
  private seenZ = Infinity;
  private frame = 0;
  constructor(spots: Spot[], near: Part[], far: Part[], range: number, reach = Infinity) {
    this.spots = spots; this.range = range; this.reach = reach;
    const make = (parts: Part[], close: boolean) => spots.length ? parts.map((part) => {
      const mesh = new InstancedMesh(part.geometry, part.material, spots.length);
      mesh.castShadow = close && part.shadow !== false;
      mesh.receiveShadow = close;
      // created now, so the colour attribute is part of the shader from the first compile
      if (spots[0].color) mesh.setColorAt(0, spots[0].color);
      this.group.add(mesh);
      return mesh;
    }) : [];
    this.sets = [make(near, true), make(far, false)];
  }
  /** cheap to call every frame: sorts again only after the camera has moved 3 m */
  update(camera: Vector3) {
    // the first two frames draw one of everything, wherever it is: shaders are finished behind the loading screen, not on arrival
    if (this.frame < 2) {
      if (!this.frame++) for (const mesh of this.sets.flat()) { mesh.setMatrixAt(0, this.spots[0].matrix); mesh.count = 1; mesh.frustumCulled = false; }
      return;
    }
    if (this.frame++ === 2) for (const mesh of this.sets.flat()) mesh.frustumCulled = true;
    if (Math.hypot(camera.x - this.seenX, camera.z - this.seenZ) < 3) return;
    this.seenX = camera.x; this.seenZ = camera.z;
    const count = [0, 0];
    for (const s of this.spots) {
      const away = Math.hypot(s.x - camera.x, s.z - camera.z);
      if (away > this.reach) continue;
      const set = away < this.range ? 0 : 1, at = count[set]++;
      for (const mesh of this.sets[set]) { mesh.setMatrixAt(at, s.matrix); if (s.color) mesh.setColorAt(at, s.color); }
    }
    this.sets.forEach((meshes, set) => {
      for (const mesh of meshes) {
        const changed = count[set] > 0 || mesh.count > 0;
        mesh.count = count[set];
        mesh.visible = mesh.count > 0;
        if (!changed || !mesh.visible) continue;
        for (const [attribute, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]] as const) {
          if (!attribute) continue;
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, mesh.count * size);
          attribute.needsUpdate = true;
        }
        mesh.computeBoundingSphere();
      }
    });
  }
  /** geometries and materials are shared and stay */
  dispose() { for (const mesh of this.sets.flat()) mesh.dispose(); }
}
