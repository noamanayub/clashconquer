import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PREFERENCES } from "@clash/shared";
import { bindExplorationControls, requestGamePointer } from "./controls.ts";

class Canvas extends EventTarget {
  tabIndex = -1;
  focused = 0;
  focus() { this.focused++; }
}
class Pointer extends EventTarget { pointerLockElement: EventTarget | null = null; }
function send(target: EventTarget, type: string, data: Record<string, unknown> = {}) {
  const event = new Event(type, { cancelable: true });
  for (const [key, value] of Object.entries(data)) Object.defineProperty(event, key, { value });
  target.dispatchEvent(event);
  return event;
}
function fixture() {
  const keyboard = new EventTarget(), pointer = new Pointer(), canvas = new Canvas();
  const keys = new Set<string>(), look = { yaw: 0, pitch: 0 }, captures: boolean[] = [];
  let blocked = false, movement = 0;
  const stop = bindExplorationControls({ keyboard, pointer, canvas, keys, look,
    bindings: DEFAULT_PREFERENCES.bindings, sensitivity: 1,
    blocked: () => blocked, firstPerson: () => false,
    onCapture: (value) => captures.push(value), onMovementKey: () => movement++, onClear: () => {},
  });
  return { keyboard, pointer, canvas, keys, look, captures, stop,
    block: (value: boolean) => { blocked = value; }, moved: () => movement };
}
test("WASD reaches movement state, releases correctly, and Escape remains available to the menu", () => {
  const f = fixture();
  try {
    for (const code of ["KeyW", "KeyA", "KeyS", "KeyD"]) {
      assert.ok(send(f.keyboard, "keydown", { code }).defaultPrevented);
      assert.ok(f.keys.has(code));
      send(f.keyboard, "keyup", { code });
      assert.ok(!f.keys.has(code));
    }
    assert.equal(f.moved(), 4);
    assert.equal(send(f.keyboard, "keydown", { code: "Escape" }).defaultPrevented, false);
    send(f.keyboard, "keydown", { code: "KeyW", target: { tagName: "INPUT" } });
    assert.equal(f.keys.size, 0);
    f.block(true);
    send(f.keyboard, "keydown", { code: "KeyW" });
    assert.equal(f.keys.size, 0);
    f.block(false);
    send(f.keyboard, "keydown", { code: "KeyW" });
    assert.ok(f.keys.has("KeyW"));
    send(f.keyboard, "blur");
    assert.equal(f.keys.size, 0);
  } finally { f.stop(); }
  send(f.keyboard, "keydown", { code: "KeyW" });
  assert.equal(f.keys.size, 0);
});
test("captured mouse movement rotates the camera and acquiring capture does not discard held movement", () => {
  const f = fixture();
  try {
    send(f.keyboard, "keydown", { code: "KeyW" });
    f.pointer.pointerLockElement = f.canvas;
    send(f.pointer, "pointerlockchange");
    assert.ok(f.keys.has("KeyW"));
    assert.equal(f.canvas.tabIndex, 0);
    assert.equal(f.canvas.focused, 1);
    send(f.pointer, "mousemove", { movementX: 50, movementY: 10, clientX: 0, clientY: 0 });
    assert.equal(f.look.yaw, -0.1);
    assert.equal(f.look.pitch, 0.02);
    f.pointer.pointerLockElement = null;
    send(f.pointer, "pointerlockchange");
    assert.deepEqual(f.captures, [true, false]);
    assert.equal(f.keys.size, 0);
  } finally { f.stop(); }
});
test("drag-to-look works without pointer lock and stops on mouse release", () => {
  const f = fixture();
  try {
    send(f.canvas, "mousedown", { button: 0, clientX: 100, clientY: 100 });
    send(f.pointer, "mousemove", { clientX: 150, clientY: 125 });
    assert.equal(f.look.yaw, -0.1);
    assert.equal(f.look.pitch, 0.05);
    send(f.pointer, "mouseup");
    send(f.pointer, "mousemove", { clientX: 250, clientY: 225 });
    assert.equal(f.look.yaw, -0.1);
  } finally { f.stop(); }
});
test("canvas activation focuses keyboard input with promise, legacy, rejected, or unsupported pointer lock", async () => {
  for (const behavior of ["promise", "legacy", "rejected", "unsupported"]) {
    const canvas = new Canvas();
    const requestPointerLock = behavior === "unsupported" ? undefined :
      behavior === "promise" ? async () => {} : behavior === "legacy" ? () => {} : async () => { throw new Error("denied"); };
    const result = await requestGamePointer(Object.assign(canvas, { requestPointerLock }));
    assert.equal(result, behavior === "promise" || behavior === "legacy");
    assert.equal(canvas.tabIndex, 0);
    assert.equal(canvas.focused, 1);
  }
});
