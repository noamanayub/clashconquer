import { test } from "node:test";
import assert from "node:assert/strict";
import { ShaderLib, type WebGLProgramParametersWithUniforms } from "three";
import { HUB_ROADS, MAP_COLLIDERS } from "@clash/shared";
import { bridgeParts } from "./bridge-layout.ts";
import { timberPartsGeometry } from "./camp-geometry.ts";
import { waterMaterial } from "./water-material.ts";

test("nearby and distant bridges retain the collider deck height, width and clear walkway", () => {
  for (const x of HUB_ROADS) for (const detailed of [true, false]) {
    const parts = bridgeParts(x, detailed), planks = parts.wood.filter(p => p.y === 0.225);
    const collider = MAP_COLLIDERS.find(c => c.id === (x === 0 ? "bridge-deck" : `hub-bridge-${x}`))!;
    assert.ok(planks.length >= 10);
    for (const plank of planks) {
      assert.ok(Math.abs(plank.y + plank.h / 2 - (collider.position[1] + collider.size[1] / 2)) < 0.00001);
      assert.equal(plank.w, collider.size[0]);
    }
    assert.ok(parts.wood.filter(p => p.y !== 0.225).every(p => Math.abs(p.x) - p.w / 2 >= 1.8));
    assert.ok(parts.stone.every(p => p.y + p.h / 2 < 0.305));
    const geometry = timberPartsGeometry(parts.wood, detailed);
    const positions = geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i++) assert.ok(Number.isFinite(positions.getX(i)) && Number.isFinite(positions.getY(i)) && Number.isFinite(positions.getZ(i)));
    geometry.dispose();
  }
});

test("river and basin shaders retain physical reflections, fog, and valid clearcoat normal order", () => {
  for (const river of [true, false]) {
    const time = { value: 0 }, material = waterMaterial(time, river);
    const shader = { vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader, uniforms: {} } as WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, null!);
    assert.equal(shader.uniforms.uWaterTime, time);
    assert.ok(shader.vertexShader.includes("transformed.z +="));
    assert.ok(shader.fragmentShader.includes("nonPerturbedNormal = normal;"));
    assert.ok(shader.fragmentShader.indexOf("nonPerturbedNormal = normal;") < shader.fragmentShader.indexOf("#include <clearcoat_normal_fragment_begin>"));
    for (const chunk of ["envmap_physical_pars_fragment", "lights_physical_fragment", "fog_fragment"]) assert.ok(shader.fragmentShader.includes(`#include <${chunk}>`));
    assert.ok(material.envMapIntensity > 1 && material.transmission === 0 && !material.depthWrite);
    material.dispose();
  }
});
