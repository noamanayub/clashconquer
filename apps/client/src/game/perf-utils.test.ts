import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BoxGeometry,
  Float32BufferAttribute,
  PerspectiveCamera,
  Uint32BufferAttribute,
} from "three";
import { ObjectPool, isSphereVisible, quantizeGeometry, syncFrustum } from "./perf-utils.ts";

test("ObjectPool prewarms, reuses items, resets on release, and honors maxSize", () => {
  let created = 0;
  let resets = 0;
  const pool = new ObjectPool(
    () => ({ id: ++created, value: 1 }),
    (item) => {
      item.value = 0;
      resets++;
    },
    2,
  );
  pool.prewarm(3);
  assert.equal(pool.size, 2);
  assert.equal(created, 2);

  const a = pool.acquire();
  const b = pool.acquire();
  const c = pool.acquire();
  assert.equal(created, 3);
  assert.equal(pool.size, 0);

  pool.release(a);
  pool.release(b);
  pool.release(c);
  assert.equal(resets, 3);
  assert.equal(pool.size, 2);
  assert.equal(a.value, 0);
});

test("quantizeGeometry shrinks normals, colors, UVs, and index accurately", () => {
  const geo = new BoxGeometry(1, 1, 1);
  const posCount = geo.getAttribute("position").count;
  const colors = new Float32Array(posCount * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors[i] = 0.25;
    colors[i + 1] = 0.5;
    colors[i + 2] = 0.75;
  }
  geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
  const idx = geo.getIndex()!;
  geo.setIndex(new Uint32BufferAttribute(Array.from(idx.array), 1));

  const bytesBefore =
    geo.getAttribute("normal").array.byteLength +
    geo.getAttribute("color").array.byteLength +
    geo.getAttribute("uv").array.byteLength +
    geo.getIndex()!.array.byteLength;

  quantizeGeometry(geo);

  const nrm = geo.getAttribute("normal");
  const col = geo.getAttribute("color");
  const uv = geo.getAttribute("uv");
  const qIdx = geo.getIndex()!;
  assert.ok(nrm.array instanceof Int8Array && nrm.normalized);
  assert.ok(col.array instanceof Uint8Array && col.normalized);
  assert.ok(uv.array instanceof Uint16Array && uv.normalized);
  assert.ok(qIdx.array instanceof Uint16Array);

  const bytesAfter =
    nrm.array.byteLength +
    col.array.byteLength +
    uv.array.byteLength +
    qIdx.array.byteLength;
  assert.ok(bytesAfter < bytesBefore * 0.45, `expected strong shrink: ${bytesAfter} vs ${bytesBefore}`);

  for (let i = 0; i < posCount; i++) {
    const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
    assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 0.02);
  }
});

test("quantizeGeometry preserves HDR colors > 1 and tiling UVs outside [0, 1]", () => {
  const geo = new BoxGeometry(1, 1, 1);
  const count = geo.getAttribute("position").count;
  const hdr = new Float32Array(count * 3).fill(1.8);
  const tilingUv = new Float32Array(count * 2).fill(2.5);
  geo.setAttribute("color", new Float32BufferAttribute(hdr, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(tilingUv, 2));

  quantizeGeometry(geo);

  assert.ok(geo.getAttribute("color").array instanceof Float32Array);
  assert.ok(geo.getAttribute("uv").array instanceof Float32Array);
  assert.ok(geo.getAttribute("normal").array instanceof Int8Array);
});

test("syncFrustum and isSphereVisible accurately cull behind and off-axis spheres", () => {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 200);
  camera.position.set(0, 2, 10);
  camera.lookAt(0, 2, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  syncFrustum(camera, true);

  assert.equal(isSphereVisible(0, 2, -10, 2), true);
  assert.equal(isSphereVisible(0, 2, 40, 2), false);
  assert.equal(isSphereVisible(120, 2, 0, 2), false);
  assert.equal(isSphereVisible(0, 2, -260, 5), false);
});
