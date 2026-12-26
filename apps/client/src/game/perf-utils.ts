// Shared performance utilities: camera frustum culling, generic object pooling, and mesh attribute quantization.
import {
  Frustum,
  Int8BufferAttribute,
  Matrix4,
  Sphere,
  Uint16BufferAttribute,
  Uint8BufferAttribute,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type Camera,
} from "three";

// ---- Camera frustum culling (zero per-frame allocations) ----
const _projScreenMatrix = new Matrix4();
const _frustum = new Frustum();
const _center = new Vector3();
const _sphere = new Sphere();
let _lastCamId = -1;
let _lastFrameStamp = -1;
let _lastM0 = 0;
let _lastM12 = 0;
let _lastM13 = 0;
let _lastM14 = 0;
let _lastP0 = 0;
let _lastP5 = 0;

/**
 * Updates the shared frustum from `camera` once per distinct camera transform/projection.
 * Safe to call from multiple systems inside `useFrame` with near-zero cost.
 */
export function syncFrustum(camera: Camera, force = false): Frustum {
  const mw = camera.matrixWorldInverse.elements;
  const pm = camera.projectionMatrix.elements;
  const stamp = typeof performance !== "undefined" ? Math.floor(performance.now() * 0.25) : 0;
  if (
    !force &&
    camera.id === _lastCamId &&
    stamp === _lastFrameStamp &&
    mw[0] === _lastM0 &&
    mw[12] === _lastM12 &&
    mw[13] === _lastM13 &&
    mw[14] === _lastM14 &&
    pm[0] === _lastP0 &&
    pm[5] === _lastP5
  ) {
    return _frustum;
  }
  _lastCamId = camera.id;
  _lastFrameStamp = stamp;
  _lastM0 = mw[0];
  _lastM12 = mw[12];
  _lastM13 = mw[13];
  _lastM14 = mw[14];
  _lastP0 = pm[0];
  _lastP5 = pm[5];
  _projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_projScreenMatrix);
  return _frustum;
}

/** Tests whether a world-space bounding sphere intersects the active shared camera frustum. */
export function isSphereVisible(x: number, y: number, z: number, radius: number): boolean {
  _center.set(x, y, z);
  _sphere.set(_center, radius);
  return _frustum.intersectsSphere(_sphere);
}

// ---- Generic Object Pool ----
export class ObjectPool<T> {
  private readonly items: T[] = [];
  private readonly factory: () => T;
  private readonly reset?: (item: T) => void;
  private readonly maxSize: number;

  constructor(factory: () => T, reset?: (item: T) => void, maxSize = 256) {
    this.factory = factory;
    this.reset = reset;
    this.maxSize = maxSize;
  }

  get size(): number {
    return this.items.length;
  }

  prewarm(count: number): void {
    const target = Math.min(this.maxSize, this.items.length + Math.max(0, count));
    while (this.items.length < target) {
      this.items.push(this.factory());
    }
  }

  acquire(): T {
    return this.items.length > 0 ? this.items.pop()! : this.factory();
  }

  release(item: T): void {
    if (this.reset) this.reset(item);
    if (this.items.length < this.maxSize) {
      this.items.push(item);
    }
  }
}

// ---- Mesh Attribute Quantization ----
function isStandardFloatAttr(attr: unknown): attr is BufferAttribute {
  if (!attr || typeof attr !== "object") return false;
  const candidate = attr as BufferAttribute;
  return (
    !("isInterleavedBufferAttribute" in candidate) &&
    candidate.array instanceof Float32Array &&
    candidate.count > 0
  );
}

/**
 * Compacts static geometry attributes in-place to reduce VRAM and GPU vertex bandwidth:
 * - normals: Float32 -> normalized Int8 (4x smaller)
 * - vertex colors in [0, 1.001]: Float32 -> normalized Uint8 (4x smaller)
 * - UVs in [0, 1]: Float32 -> normalized Uint16 (2x smaller)
 * - Uint32 index for <= 65535 vertices -> Uint16 index (2x smaller)
 */
export function quantizeGeometry<T extends BufferGeometry>(geo: T): T {
  const normal = geo.getAttribute("normal");
  if (isStandardFloatAttr(normal) && normal.itemSize === 3) {
    const src = normal.array as Float32Array;
    const dst = new Int8Array(src.length);
    for (let i = 0; i < src.length; i++) {
      const v = src[i]!;
      dst[i] = v <= -1 ? -127 : v >= 1 ? 127 : Math.round(v * 127);
    }
    geo.setAttribute("normal", new Int8BufferAttribute(dst, 3, true));
  }

  const color = geo.getAttribute("color");
  if (isStandardFloatAttr(color) && color.itemSize === 3) {
    const src = color.array as Float32Array;
    let inUnitRange = true;
    for (let i = 0; i < src.length; i++) {
      const v = src[i]!;
      if (v < -0.001 || v > 1.001 || Number.isNaN(v)) {
        inUnitRange = false;
        break;
      }
    }
    if (inUnitRange) {
      const dst = new Uint8Array(src.length);
      for (let i = 0; i < src.length; i++) {
        const v = src[i]!;
        dst[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
      }
      geo.setAttribute("color", new Uint8BufferAttribute(dst, 3, true));
    }
  }

  const uv = geo.getAttribute("uv");
  if (isStandardFloatAttr(uv) && uv.itemSize === 2) {
    const src = uv.array as Float32Array;
    let inUnitRange = true;
    for (let i = 0; i < src.length; i++) {
      const v = src[i]!;
      if (v < 0 || v > 1 || Number.isNaN(v)) {
        inUnitRange = false;
        break;
      }
    }
    if (inUnitRange) {
      const dst = new Uint16Array(src.length);
      for (let i = 0; i < src.length; i++) {
        dst[i] = Math.round(src[i]! * 65535);
      }
      geo.setAttribute("uv", new Uint16BufferAttribute(dst, 2, true));
    }
  }

  const index = geo.getIndex();
  const pos = geo.getAttribute("position");
  if (index && index.array instanceof Uint32Array && pos && pos.count <= 65535) {
    const src = index.array;
    const dst = new Uint16Array(src.length);
    for (let i = 0; i < src.length; i++) {
      dst[i] = src[i]!;
    }
    geo.setIndex(new Uint16BufferAttribute(dst, 1));
  }

  return geo;
}
