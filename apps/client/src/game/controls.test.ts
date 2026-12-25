import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PREFERENCES } from "@clash/shared";
import { bindPauseMenu, bindExplorationCombat, bindExplorationControls, requestGamePointer } from "./controls.ts";

class Canvas extends EventTarget {
  tabIndex = -1;
  focused = 0;
  focus() { this.focused++; }
}
class Pointer extends EventTarget { pointerLockElement: EventTarget | null = null; }
test("unlocked combat accepts a left click or right click on the canvas and leaves dragging for camera look", () => {
  const pointer = new Pointer(), canvas = new Canvas();
  let attacks = 0, offhand = 0, blocked = false;
  const dispose = bindExplorationCombat({ pointer, canvas, blocked: () => blocked,
    onMainAttack: () => attacks++, onOffhandUse: () => offhand++, onOffhandRelease: () => {} });
  const click = { button: 0, target: canvas, clientX: 50, clientY: 85 };
  send(pointer, "mousedown", click);
  assert.equal(attacks, 0);
  send(pointer, "mouseup", click);
  assert.equal(attacks, 1);
  send(pointer, "mousedown", click);
  send(pointer, "mousemove", { clientX: 80, clientY: 85 });
  send(pointer, "mouseup", click);
  assert.equal(attacks, 1, "a drag that returns to its start still turns the camera");
  send(pointer, "mousedown", click);
  send(pointer, "mouseup", { ...click, target: new EventTarget() });
  assert.equal(attacks, 1);
  send(pointer, "mousedown", { button: 2, target: new EventTarget() });
  assert.equal(offhand, 0);
  assert.ok(send(pointer, "mousedown", { button: 2, target: canvas }).defaultPrevented);
  assert.equal(offhand, 1);
  blocked = true;
  send(pointer, "mousedown", click);
  send(pointer, "mouseup", click);
  assert.equal(attacks, 1);
  dispose();
  blocked = false;
  send(pointer, "mousedown", { button: 2, target: canvas });
  assert.equal(offhand, 1);
});
function send(target: EventTarget, type: string, data: Record<string, unknown> = {}) {
  const event = new Event(type, { cancelable: true });
  for (const [key, value] of Object.entries(data)) Object.defineProperty(event, key, { value });
  target.dispatchEvent(event);
  return event;
}
test("captured left click attacks with the right hand and right click controls the left hand", () => {
  const pointer = new Pointer(), canvas = new Canvas(); pointer.pointerLockElement = canvas;
  let left = 0, right = 0, guarding = false;
  const dispose = bindExplorationCombat({ pointer, canvas, blocked: () => false,
    onMainAttack: () => right++, onOffhandRelease: () => { guarding = false; },
    onOffhandUse: () => { left++; guarding = true; } });
  send(pointer, "mousedown", { button: 0 });
  assert.equal(right, 1); assert.equal(left, 0); assert.equal(guarding, false);
  send(pointer, "mousedown", { button: 2 });
  assert.equal(left, 1); assert.equal(guarding, true);
  send(pointer, "mouseup", { button: 0 }); assert.equal(guarding, true);
  send(pointer, "mouseup", { button: 2 }); assert.equal(guarding, false);
  dispose();
});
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
    send(f.pointer, "mouseup", { button: 2 });
    send(f.pointer, "mousemove", { clientX: 155, clientY: 125 });
    assert.equal(f.look.yaw, -0.11);
    send(f.pointer, "mouseup", { button: 0 });
    send(f.pointer, "mousemove", { clientX: 250, clientY: 225 });
    assert.equal(f.look.yaw, -0.11);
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

test("Escape pauses and resumes once per press, whichever way the browser reports it", () => {
  const keyboard = new EventTarget(), pointer = Object.assign(new EventTarget(), { pointerLockElement: null as EventTarget | null });
  let paused = false, panel = false, blocked = false, time = 1000;
  const dispose = bindPauseMenu({
    keyboard, pointer, now: () => time, paused: () => paused, blocked: () => blocked, panelOpen: () => panel,
    closePanel: () => { panel = false; }, onPause: () => { paused = true; }, onResume: () => { paused = false; },
  });
  const escape = (extra = {}) => { const e = Object.assign(new Event("keydown", { cancelable: true }), { code: "Escape", ...extra }); keyboard.dispatchEvent(e); time += 1000; return e; };
  const lock = (held: boolean) => { pointer.pointerLockElement = held ? pointer : null; pointer.dispatchEvent(new Event("pointerlockchange")); };
  escape(); assert.equal(paused, true, "free mouse: pauses");
  escape({ repeat: true }); assert.equal(paused, true, "holding the key does not flicker");
  escape(); assert.equal(paused, false, "resumes");
  lock(true); lock(false); time += 1000; assert.equal(paused, true, "captured mouse, no key event");
  escape(); assert.equal(paused, false);
  lock(true); lock(false); time += 10; escape(); assert.equal(paused, true, "release reported before the key");
  escape(); assert.equal(paused, false);
  lock(true); escape(); lock(false); assert.equal(paused, true, "key reported before the release");
  escape();
  panel = true; escape(); assert.deepEqual([panel, paused], [false, false], "closes the map first");
  blocked = true; assert.equal(escape().defaultPrevented, false, "an open dialog closes itself"); lock(true); lock(false);
  assert.equal(paused, false);
  keyboard.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { code: "F5" }));
  dispose(); blocked = false; escape(); assert.equal(paused, false);
});
