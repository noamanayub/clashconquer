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

test("water shaders keep reflections and fog, and perturb the normal before lighting", () => {
  for (const kind of ["river", "basin", "pool"] as const) {
    const time = { value: 0 }, material = waterMaterial(time, kind);
    const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {} } as WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, null!);
    assert.equal(shader.uniforms.uWaterTime, time);
    assert.ok(shader.uniforms.uNoise);
    const { fragmentShader } = shader, ripples = fragmentShader.indexOf("vec2 slope");
    assert.ok(fragmentShader.includes("float foam ="));
    assert.ok(ripples > 0 && ripples < fragmentShader.indexOf("#include <lights_physical_fragment>"));
    for (const chunk of ["envmap_physical_pars_fragment", "lights_physical_fragment", "fog_fragment"]) assert.ok(fragmentShader.includes(`#include <${chunk}>`));
    assert.ok(material.transparent && !material.depthWrite);
    material.dispose();
  }
});
