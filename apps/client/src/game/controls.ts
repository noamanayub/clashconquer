import type { Preferences } from "@clash/shared";

type FocusCanvas = EventTarget & { tabIndex: number; focus: (options?: FocusOptions) => void };
type PointerHost = EventTarget & { pointerLockElement: EventTarget | null };
export function bindExplorationCombat(options: {
  pointer: PointerHost; canvas: EventTarget; blocked: () => boolean;
  onMainAttack: () => void;
  onOffhandUse: () => void;
  onOffhandRelease: () => void;
}) {
  let clickStart: { x: number; y: number } | null = null;
  const clearClick = () => { clickStart = null; };
  const moved = (mouse: MouseEvent) => clickStart &&
    Math.hypot(mouse.clientX - clickStart.x, mouse.clientY - clickStart.y) > 5;
  const press = (event: Event) => {
    const mouse = event as MouseEvent;
    if (options.blocked()) return;
    const captured = options.pointer.pointerLockElement === options.canvas;
    if (!captured && mouse.target !== options.canvas) return;
    if (mouse.button === 0) {
      if (captured) options.onMainAttack();
      else clickStart = { x: mouse.clientX, y: mouse.clientY };
    } else if (mouse.button === 2) {
      mouse.preventDefault();
      options.onOffhandUse();
    }
  };
  const move = (event: Event) => { if (moved(event as MouseEvent)) clearClick(); };
  const release = (event: Event) => {
    const mouse = event as MouseEvent;
    if (mouse.button === 2) options.onOffhandRelease();
    if (mouse.button === 0) {
      // A click can still attack without pointer lock. Dragging the canvas turns the camera.
      const attack = clickStart && !moved(mouse) && mouse.target === options.canvas && !options.blocked();
      clearClick();
      if (attack) options.onMainAttack();
    }
  };
  const noMenu = (event: Event) => event.preventDefault();
  options.pointer.addEventListener("mousedown", press);
  options.pointer.addEventListener("mousemove", move);
  options.pointer.addEventListener("mouseup", release);
  options.pointer.addEventListener("pointerlockchange", clearClick);
  options.pointer.addEventListener("visibilitychange", clearClick);
  options.canvas.addEventListener("contextmenu", noMenu);
  return () => {
    options.pointer.removeEventListener("mousedown", press);
    options.pointer.removeEventListener("mousemove", move);
    options.pointer.removeEventListener("mouseup", release);
    options.pointer.removeEventListener("pointerlockchange", clearClick);
    options.pointer.removeEventListener("visibilitychange", clearClick);
    options.canvas.removeEventListener("contextmenu", noMenu);
    options.onOffhandRelease();
  };
}
/**
 * Escape: closes the open panel, else pauses, else resumes. While the mouse is captured most browsers
 * keep the key press to themselves and only release the mouse, so losing the capture pauses too; some
 * report both, in either order, and that must still count as one press.
 */
export function bindPauseMenu(options: {
  keyboard: EventTarget; pointer: PointerHost;
  paused: () => boolean; blocked: () => boolean; panelOpen: () => boolean;
  closePanel: () => void; onPause: () => void; onResume: () => void;
  now?: () => number;
}) {
  const { keyboard, pointer, now = () => performance.now() } = options;
  let captured = !!pointer.pointerLockElement, releasedAt = -Infinity;
  const key = (event: Event) => {
    const { code, repeat } = event as KeyboardEvent;
    if (code !== "Escape" || repeat || event.defaultPrevented || options.blocked()) return;
    event.preventDefault();
    if (now() - releasedAt < 300) return;
    if (options.panelOpen()) options.closePanel();
    else if (options.paused()) options.onResume();
    else options.onPause();
  };
  const lock = () => {
    const released = captured && !pointer.pointerLockElement;
    captured = !!pointer.pointerLockElement;
    if (!released || options.blocked() || options.panelOpen() || options.paused()) return;
    releasedAt = now();
    options.onPause();
  };
  keyboard.addEventListener("keydown", key);
  pointer.addEventListener("pointerlockchange", lock);
  return () => {
    keyboard.removeEventListener("keydown", key);
    pointer.removeEventListener("pointerlockchange", lock);
  };
}
export function focusGameCanvas(canvas: FocusCanvas) {
  canvas.tabIndex = 0;
  canvas.focus({ preventScroll: true });
}
export async function requestGamePointer(canvas: FocusCanvas & { requestPointerLock?: () => Promise<void> | void }) {
  focusGameCanvas(canvas);
  try {
    if (!canvas.requestPointerLock) return false;
    await canvas.requestPointerLock();
    return true;
  } catch { return false; }
}
function typingTarget(target: EventTarget | null) {
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  return !!element?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element?.tagName ?? "");
}
export function bindExplorationControls(options: {
  keyboard: EventTarget;
  pointer: PointerHost;
  canvas: FocusCanvas;
  keys: Set<string>;
  bindings: Preferences["bindings"];
  sensitivity: number;
  look: { yaw: number; pitch: number };
  blocked: () => boolean;
  firstPerson: () => boolean;
  onCapture: (locked: boolean) => void;
  onMovementKey: () => void;
  onClear: () => void;
}) {
  const { keyboard, pointer, canvas, keys, bindings, sensitivity, look } = options;
  const boundKeys = new Set(Object.values(bindings));
  const movementKeys = new Set([bindings.forward, bindings.backward, bindings.left, bindings.right, bindings.jump, bindings.dodge]);
  let dragging = false, lastX = 0, lastY = 0;
  const setLooking = (active: boolean) => {
    if (typeof document !== "undefined") document.body.classList.toggle("is-looking", active);
  };
  const clear = () => { keys.clear(); dragging = false; setLooking(false); options.onClear(); };
  const down = (event: Event) => {
    const key = event as KeyboardEvent;
    if (options.blocked() || typingTarget(key.target) || !boundKeys.has(key.code)) return;
    key.preventDefault();
    if (movementKeys.has(key.code)) options.onMovementKey();
    keys.add(key.code);
  };
  const up = (event: Event) => { keys.delete((event as KeyboardEvent).code); };
  const drag = (event: Event) => {
    const mouse = event as MouseEvent;
    if (mouse.button !== 0 || options.blocked() || pointer.pointerLockElement === canvas) return;
    focusGameCanvas(canvas);
    dragging = true; lastX = mouse.clientX; lastY = mouse.clientY;
    setLooking(true);
    mouse.preventDefault();
  };
  const release = (event: Event) => { if ((event as MouseEvent).button === 0) { dragging = false; setLooking(false); } };
  const move = (event: Event) => {
    if (options.blocked()) return;
    const mouse = event as MouseEvent, captured = pointer.pointerLockElement === canvas;
    if (!captured && !dragging) return;
    const dx = captured ? mouse.movementX : mouse.clientX - lastX;
    const dy = captured ? mouse.movementY : mouse.clientY - lastY;
    lastX = mouse.clientX; lastY = mouse.clientY;
    look.yaw -= dx * 0.002 * sensitivity;
    const min = options.firstPerson() ? -1.4 : -0.18, max = options.firstPerson() ? 1.4 : 0.9;
    look.pitch = Math.max(min, Math.min(max, look.pitch + dy * 0.002 * sensitivity));
  };
  const lock = () => {
    const captured = pointer.pointerLockElement === canvas;
    if (captured) { focusGameCanvas(canvas); dragging = false; setLooking(false); }
    else clear();
    options.onCapture(captured);
  };
  keyboard.addEventListener("keydown", down);
  keyboard.addEventListener("keyup", up);
  keyboard.addEventListener("blur", clear);
  pointer.addEventListener("visibilitychange", clear);
  pointer.addEventListener("mousemove", move);
  pointer.addEventListener("mouseup", release);
  pointer.addEventListener("pointerlockchange", lock);
  canvas.addEventListener("mousedown", drag);
  return () => {
    clear();
    keyboard.removeEventListener("keydown", down);
    keyboard.removeEventListener("keyup", up);
    keyboard.removeEventListener("blur", clear);
    pointer.removeEventListener("visibilitychange", clear);
    pointer.removeEventListener("mousemove", move);
    pointer.removeEventListener("mouseup", release);
    pointer.removeEventListener("pointerlockchange", lock);
    canvas.removeEventListener("mousedown", drag);
  };
}
