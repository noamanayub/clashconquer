import { test } from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Points, Raycaster, Scene, Sprite, SpriteMaterial, Vector3 } from "three";
import { cameraBlocker, cameraCollisionTargets } from "./camera-collision.ts";

test("loading a campsite with glow sprites and sparks cannot crash the camera collision raycast", () => {
  const scene = new Scene(), camp = new Group(); camp.userData.cameraRoot = true;
  const glow = new Sprite(new SpriteMaterial({ transparent: true }));
  const sparks = new Points();
  // These effects must never be asked to perform camera collision work.
  glow.raycast = () => { throw new Error("glow raycast must be excluded"); };
  sparks.raycast = () => { throw new Error("sparks raycast must be excluded"); };
  camp.add(glow, sparks); scene.add(camp); scene.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(0, 1, 5), new Vector3(0, 0, -1), 0, 8);
  const camera = new PerspectiveCamera();
  assert.equal(cameraBlocker(scene.children, ray, camera), undefined);
  assert.equal(ray.camera, camera);
});

test("camera collision keeps opaque tent walls while ignoring flames and hidden detail or proxies", () => {
  const scene = new Scene(), camp = new Group(); camp.userData.cameraRoot = true;
  const tent = new Group(); tent.userData.cameraObstacle = true;
  const wall = new Mesh(new BoxGeometry(4, 4, 0.2), new MeshBasicMaterial());
  const flames = new Mesh(new BoxGeometry(2, 3, 1), new MeshBasicMaterial({ transparent: true }));
  const hidden = new Group(); hidden.visible = false;
  hidden.add(new Mesh(new BoxGeometry(10, 10, 1), new MeshBasicMaterial()));
  tent.add(wall, flames, hidden); camp.add(tent); scene.add(camp); scene.updateMatrixWorld(true);
  const targets: Mesh[] = [];
  assert.deepEqual(cameraCollisionTargets(scene.children, targets), [wall]);
  const ray = new Raycaster(new Vector3(0, 1, 5), new Vector3(0, 0, -1), 0, 8);
  assert.equal(cameraBlocker(scene.children, ray, new PerspectiveCamera(), targets)?.object, wall);
  camp.visible = false;
  assert.equal(cameraBlocker(scene.children, ray, new PerspectiveCamera(), targets), undefined);
  assert.equal(targets.length, 0);
  wall.geometry.dispose(); wall.material.dispose(); flames.geometry.dispose(); flames.material.dispose();
});

test("camera update stays valid across repeated campsite detail mount and unmount transitions", () => {
  const scene = new Scene(), camp = new Group(); camp.userData.cameraRoot = true;
  const fire = new Sprite(new SpriteMaterial({ transparent: true }));
  const ray = new Raycaster(new Vector3(0, 1, 5), new Vector3(0, 0, -1), 0, 8);
  const camera = new PerspectiveCamera(), targets: Mesh[] = [];
  for (let frame = 0; frame < 180; frame++) {
    if (frame % 30 === 0) { camp.add(fire); scene.add(camp); }
    if (frame % 30 === 15) scene.remove(camp);
    scene.updateMatrixWorld(true);
    assert.equal(cameraBlocker(scene.children, ray, camera, targets), undefined);
  }
  fire.material.dispose();
});
