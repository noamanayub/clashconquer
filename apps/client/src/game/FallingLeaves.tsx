import { useEffect, useMemo } from "react";
import { Color, DoubleSide, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, Object3D, PlaneGeometry } from "three";
import { TREES } from "@clash/shared";
import { WIND_GLSL, foliageWindTime } from "./wind";

const PER_TREE = 5;
const COLORS = ["#8b8a34", "#a9803a", "#6f7d33", "#b0913f"];
const rand = (n: number) => { const s = Math.sin(n * 78.233) * 43758.5453; return s - Math.floor(s); };

/** A few loose leaves tumbling down from each village tree; one draw call, moved on the GPU. */
export function FallingLeaves() {
  const mesh = useMemo(() => {
    const geometry = new PlaneGeometry(0.075, 0.13, 1, 2);
    // creased along the midrib so a leaf catches light as it turns
    const p = geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) { p.setX(i, p.getX(i) * (p.getY(i) === 0 ? 1 : 0.3)); p.setZ(i, Math.abs(p.getX(i)) * 0.45); }
    const count = TREES.length * PER_TREE, seeds = new Float32Array(count * 3);
    const material = new MeshStandardMaterial({ roughness: 0.75, side: DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = foliageWindTime;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${WIND_GLSL}\nattribute vec3 aSeed;`)
        .replace("#include <begin_vertex>", `
          float life = fract(uWind * (0.055 + aSeed.x * 0.035) + aSeed.y);
          float t = uWind * (1.6 + aSeed.x) + aSeed.z * 40.0;
          float ca = cos(t * 1.7), sa = sin(t * 1.7), cb = cos(t * 1.1), sb = sin(t * 1.1);
          vec3 transformed = position * smoothstep(0.0, 0.04, life) * smoothstep(1.0, 0.97, life);
          transformed = vec3(transformed.x, ca * transformed.y - sa * transformed.z, sa * transformed.y + ca * transformed.z);
          transformed = vec3(cb * transformed.x + sb * transformed.z, transformed.y, cb * transformed.z - sb * transformed.x);
          float around = aSeed.y * 40.0, out_ = 0.6 + 1.8 * aSeed.z;
          float fall = min(1.0, life * 1.12); // rests on the grass for the last moments
          transformed += vec3(cos(around) * out_, 4.6 * (1.0 - fall) + 0.03, sin(around) * out_);
          transformed += WIND * fall * (1.6 + 1.8 * aSeed.x) + vec3(sin(t), 0.0, cos(t * 0.8)) * 0.32 * (1.0 - fall);`);
    };
    const m = new InstancedMesh(geometry, material, count), at = new Object3D(), color = new Color();
    TREES.forEach(([x, z, scale], tree) => {
      for (let i = 0; i < PER_TREE; i++) {
        const k = tree * PER_TREE + i;
        at.position.set(x, 0, z);
        at.scale.setScalar(scale);
        at.updateMatrix();
        m.setMatrixAt(k, at.matrix);
        m.setColorAt(k, color.set(COLORS[k % COLORS.length]!));
        seeds.set([rand(k + 1), rand(k + 211), rand(k + 509)], k * 3);
      }
    });
    geometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 3));
    m.frustumCulled = false;
    return m;
  }, []);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as MeshStandardMaterial).dispose(); mesh.dispose(); }, [mesh]);
  return <primitive object={mesh} />;
}
