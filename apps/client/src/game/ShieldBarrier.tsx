import { useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, DoubleSide, type Mesh } from "three";
import { ELEMENT_COLORS, ITEM_DEFINITIONS, type ItemId } from "@clash/shared";

const arc = 1.23;
const vertexShader = /* glsl */ `
  varying vec3 vShell;
  varying vec3 vNormal;
  varying vec3 vEye;

  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vShell = position;
    vNormal = normalize(normalMatrix * normal);
    vEye = -view.xyz;
    gl_Position = projectionMatrix * view;
  }
`;
const fragmentShader = /* glsl */ `
  uniform vec3 uTint;
  uniform float uTime;
  uniform float uImpactAge;
  varying vec3 vShell;
  varying vec3 vNormal;
  varying vec3 vEye;

  void main() {
    vec3 shell = normalize(vShell);
    float angle = acos(clamp(shell.y, 0.0, 1.0));
    float edgeDistance = ${arc.toFixed(2)} - angle;
    float rim = exp(-max(edgeDistance, 0.0) * 86.0);
    float innerRim = exp(-abs(edgeDistance - 0.037) * 100.0);
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vEye))), 2.6);

    vec2 p = shell.xz;
    float current = sin(p.x * 9.5 + p.y * 6.5 - uTime * 0.6)
                  + cos(p.y * 12.0 - p.x * 5.0 + uTime * 0.4);
    float interference = sin(p.y * 22.0 + p.x * 14.0 + 2.4 * current - uTime * 1.2);
    float veins = pow(0.5 + 0.5 * interference, 8.0) * (0.55 + 0.45 * sin(p.x * 15.0 + current));
    float folds = 0.5 + 0.5 * sin(angle * 19.0 - current * 1.2 - uTime * 0.9);

    float travel = distance(p, vec2(-0.19, 0.15));
    float wave = exp(-abs(travel - uImpactAge * 2.4) * 36.0)
                 + 0.5 * exp(-abs(travel - uImpactAge * 1.7) * 23.0);
    float impact = wave * max(0.0, 1.0 - uImpactAge * 1.6);
    float sheen = clamp(fresnel * 0.7 + rim + veins * 0.48 + impact * 0.75, 0.0, 1.0);
    vec3 light = mix(uTint * (0.55 + 0.6 * folds), vec3(0.86, 0.95, 1.0), sheen);
    float alpha = 0.035 + 0.055 * folds + 0.20 * fresnel
                + 0.20 * veins * (0.45 + fresnel) + 0.48 * rim
                + 0.16 * innerRim + 0.46 * impact;
    gl_FragColor = vec4(light, min(alpha, 0.74));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function ShieldBarrier({
  meshRef, shield, stamina, firstPerson = false, reducedMotion = false,
}: {
  meshRef: RefObject<Mesh | null>;
  shield?: ItemId | null;
  stamina?: number | RefObject<number>;
  firstPerson?: boolean;
  reducedMotion?: boolean;
}) {
  const lastStamina = useRef<number | undefined>(undefined);
  const element = shield ? ITEM_DEFINITIONS[shield].element : undefined;
  const uniforms = useMemo(() => ({
    uTint: { value: new Color(element ? ELEMENT_COLORS[element] : "#66c8f5") },
    uTime: { value: 0 },
    uImpactAge: { value: 2 },
  }), [element]);
  useFrame((_, delta) => {
    const current = typeof stamina === "number" ? stamina : stamina?.current;
    const previous = lastStamina.current;
    lastStamina.current = current;
    if (!meshRef.current?.visible || reducedMotion) {
      uniforms.uTime.value = 0;
      uniforms.uImpactAge.value = 2;
      return;
    }
    uniforms.uTime.value += delta;
    uniforms.uImpactAge.value = previous !== undefined && current !== undefined && previous - current > 1
      ? 0
      : Math.min(2, uniforms.uImpactAge.value + delta);
  });

  return (
    <mesh
      ref={meshRef}
      position={firstPerson ? [0, -0.16, -0.46] : [0, 0.92, 0.22]}
      rotation={[firstPerson ? -Math.PI / 2 : Math.PI / 2, 0, 0]}
      scale={firstPerson ? [0.61, 0.72, 0.52] : [0.94, 0.88, 1.02]}
      visible={false}
    >
      <sphereGeometry args={[1, 48, 24, 0, Math.PI * 2, 0, arc]} />
      <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader}
        side={DoubleSide} transparent depthWrite={false} forceSinglePass />
    </mesh>
  );
}
