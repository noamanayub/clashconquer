import type { Camera, Mesh, Object3D, Raycaster } from "three";

export function cameraCollisionTargets(roots: Object3D[], targets: Mesh[] = []) {
  targets.length = 0;
  for (const root of roots) {
    if (!root.visible || !(root.userData.cameraRoot || root.userData.cameraObstacle)) continue;
    root.traverseVisible((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (!materials.every((material) => material.visible && !material.transparent && material.opacity >= 0.98)) return;
      for (let parent: Object3D | null = mesh; parent; parent = parent.parent) {
        if (parent.userData.cameraObstacle) { targets.push(mesh); break; }
      }
    });
  }
  return targets;
}

export function cameraBlocker(roots: Object3D[], raycaster: Raycaster, camera: Camera, targets: Mesh[] = []) {
  raycaster.camera = camera;
  // Filter before raycasting: sprite raycasts require camera state even when their hits are discarded later.
  return raycaster.intersectObjects(cameraCollisionTargets(roots, targets), false).find((hit) => hit.distance > 0.45);
}
