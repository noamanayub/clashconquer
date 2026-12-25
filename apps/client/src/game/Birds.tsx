import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BufferGeometry, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, Object3D, Vector3 } from "three";
import { worldDaylightFactor } from "./materials";
import { BIRDS, birdPose, createBirdPose } from "./bird-flight";

/** a gliding bird about 1.1 m across, facing +z. `aWing` is how far along the wing a vertex sits (0 body, ±1 tip) */
function birdGeometry() {
  const position: number[] = [], wing: number[] = [], color: number[] = [];
  const tri = (shade: number, ...points: [number, number, number, number][]) => {
    for (const [x, y, z, w] of points) { position.push(x, y, z); wing.push(w); color.push(shade, shade, shade * 1.04); }
  };
  // body: a spindle with a beak, four sides
  const ring: [number, number][] = [[0, 0.055], [0.05, 0], [0, -0.05], [-0.05, 0]];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = ring[i]!, [bx, by] = ring[(i + 1) % 4]!, shade = i > 0 && i < 3 ? 1.5 : 0.8;
    tri(shade, [ax, ay, 0.06, 0], [bx, by, 0.06, 0], [0, 0.01, 0.31, 0]);
    tri(shade, [bx, by, 0.06, 0], [ax, ay, 0.06, 0], [0, 0.02, -0.24, 0]);
  }
  tri(0.7, [0, 0.02, -0.16, 0], [0.085, 0.015, -0.38, 0], [-0.085, 0.015, -0.38, 0]);
  for (const s of [-1, 1]) {
    // arm, then the swept hand with three split primaries
    tri(0.95, [s * 0.03, 0.02, 0.12, 0], [s * 0.03, 0.02, -0.1, 0], [s * 0.27, 0.03, 0.15, s * 0.5]);
    tri(0.85, [s * 0.03, 0.02, -0.1, 0], [s * 0.27, 0.025, -0.07, s * 0.5], [s * 0.27, 0.03, 0.15, s * 0.5]);
    tri(0.6, [s * 0.27, 0.03, 0.15, s * 0.5], [s * 0.27, 0.025, -0.07, s * 0.5], [s * 0.44, 0.02, -0.08, s * 0.8]);
    tri(0.55, [s * 0.27, 0.03, 0.15, s * 0.5], [s * 0.4, 0.02, -0.02, s * 0.75], [s * 0.53, 0.02, -0.06, s * 0.95]);
    tri(0.5, [s * 0.27, 0.03, 0.15, s * 0.5], [s * 0.45, 0.02, 0.03, s * 0.8], [s * 0.57, 0.02, 0.01, s]);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(position, 3));
  g.setAttribute("aWing", new Float32BufferAttribute(wing, 1));
  g.setAttribute("color", new Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}

/** Daytime flocks wheeling over wherever the camera is: one draw call, wings beaten on the GPU. */
export function Birds() {
  const ref = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => {
    const g = birdGeometry();
    g.setAttribute("aBeat", new InstancedBufferAttribute(new Float32Array(BIRDS * 2), 2));
    return g;
  }, []);
  const material = useMemo(() => {
    const m = new MeshStandardMaterial({ color: "#3d4046", vertexColors: true, roughness: 0.85, side: DoubleSide });
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float aWing; attribute vec2 aBeat;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          // the hand trails the arm through the beat, and both rest slightly raised in a glide
          float reachOut = abs(aWing), tip = max(0.0, reachOut - 0.5) * 2.0;
          float arm = sin(aBeat.x) * 0.72 * aBeat.y + 0.16, hand = arm + sin(aBeat.x - 0.95) * 0.75 * aBeat.y;
          if (reachOut > 0.0) {
            float inner = min(abs(position.x), 0.27), outer = max(0.0, abs(position.x) - 0.27);
            transformed.x = sign(aWing) * (inner * cos(arm) + outer * cos(hand));
            transformed.y += inner * sin(arm) + outer * sin(hand);
            transformed.z -= tip * 0.05 * aBeat.y * (1.0 + cos(aBeat.x));
          } else transformed.y -= sin(aBeat.x) * 0.035 * aBeat.y;`);
    };
    m.customProgramCacheKey = () => "birds-v1";
    return m;
  }, []);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  const s = useMemo(() => ({ time: 0, home: new Vector3(NaN, 0, 0), dummy: new Object3D(), pose: createBirdPose() }), []);
  useFrame(({ camera }, delta) => {
    const mesh = ref.current;
    if (!mesh) return;
    // birds go to roost at dusk
    mesh.visible = worldDaylightFactor.value > 0.35;
    if (!mesh.visible) return;
    const dt = Math.min(delta, 0.05), { home, dummy, pose } = s;
    s.time += dt;
    if (!(Math.hypot(home.x - camera.position.x, home.z - camera.position.z) < 220)) home.set(camera.position.x, 0, camera.position.z);
    home.x += (camera.position.x - home.x) * dt * 0.05;
    home.z += (camera.position.z - home.z) * dt * 0.05;
    const beat = geometry.getAttribute("aBeat") as InstancedBufferAttribute;
    for (let i = 0; i < BIRDS; i++) {
      birdPose(i, s.time, pose);
      dummy.position.set(home.x + pose.x, pose.y, home.z + pose.z);
      dummy.rotation.set(-pose.climb, pose.yaw, pose.bank, "YXZ");
      dummy.scale.setScalar(pose.size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      beat.setXY(i, pose.beat, pose.effort);
    }
    mesh.instanceMatrix.needsUpdate = true;
    beat.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geometry, material, BIRDS]} frustumCulled={false} />;
}
