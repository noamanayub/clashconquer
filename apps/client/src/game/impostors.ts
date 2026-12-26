// Cylindrical Y-axis billboard impostors for distant NPCs and trees (1 instanced draw call per batch).
import {
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  type BufferGeometry,
} from "three";
import { worldDaylightFactor } from "./materials";

export const MAX_NPC_IMPOSTORS = 160;

// ---- Shared NPC impostor silhouette mask ----
// R = skin (head, neck, hands), G = torso/tunic/sleeves, B = legs/boots, A = anti-aliased silhouette + ground contact disc.
let cachedNpcMask: CanvasTexture | null = null;
function getNpcMaskTexture(): CanvasTexture | null {
  if (cachedNpcMask) return cachedNpcMask;
  if (typeof document === "undefined") return null;
  const W = 128;
  const H = 256;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");
  if (!g) return null;

  g.clearRect(0, 0, W, H);
  // Subtle rounded capsule regions painted in pure R/G/B channels with baked vertical shading in alpha/RGB blend
  const fillPart = (draw: () => void, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    draw();
    g.fill();
  };

  // Legs (B channel)
  fillPart(() => {
    g.roundRect(38, 134, 22, 108, 10);
    g.roundRect(68, 134, 22, 108, 10);
  }, "rgba(0,0,255,1)");

  // Torso and sleeves (G channel)
  fillPart(() => {
    g.roundRect(26, 60, 76, 86, 20);
    g.roundRect(14, 68, 18, 66, 9);
    g.roundRect(96, 68, 18, 66, 9);
  }, "rgba(0,255,0,1)");

  // Head, neck, and hands (R channel)
  fillPart(() => {
    g.ellipse(64, 34, 21, 25, 0, 0, Math.PI * 2);
    g.rect(54, 52, 20, 14);
    g.ellipse(23, 138, 8, 9, 0, 0, Math.PI * 2);
    g.ellipse(105, 138, 8, 9, 0, 0, Math.PI * 2);
  }, "rgba(255,0,0,1)");

  // Normalize subtle shading inside RGB via multiply pass? Keep channels clean so shader tinting is exact.
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  cachedNpcMask = tex;
  return tex;
}

export interface NpcImpostorEntry {
  x: number;
  y: number;
  z: number;
  skin: string;
  torso: string;
  legs: string;
  visible: boolean;
}

const _impostorMatrix = new Matrix4();
const _tmpColor = new Color();

/** Holds a single GPU-instanced cylindrical billboard mesh drawing up to 160 distant human NPCs in 1 draw call. */
export class NpcImpostorBatch {
  readonly mesh: InstancedMesh;
  private readonly skinAttr: InstancedBufferAttribute;
  private readonly torsoAttr: InstancedBufferAttribute;
  private readonly legsAttr: InstancedBufferAttribute;
  private readonly geometry: PlaneGeometry;
  private readonly material: ShaderMaterial;

  constructor(maxCount = MAX_NPC_IMPOSTORS) {
    this.geometry = new PlaneGeometry(0.92, 1.84);
    this.geometry.translate(0, 0.92, 0);

    this.skinAttr = new InstancedBufferAttribute(new Float32Array(maxCount * 3), 3);
    this.torsoAttr = new InstancedBufferAttribute(new Float32Array(maxCount * 3), 3);
    this.legsAttr = new InstancedBufferAttribute(new Float32Array(maxCount * 3), 3);
    this.skinAttr.setUsage(DynamicDrawUsage);
    this.torsoAttr.setUsage(DynamicDrawUsage);
    this.legsAttr.setUsage(DynamicDrawUsage);

    this.geometry.setAttribute("aSkin", this.skinAttr);
    this.geometry.setAttribute("aTorso", this.torsoAttr);
    this.geometry.setAttribute("aLegs", this.legsAttr);

    this.material = new ShaderMaterial({
      transparent: false,
      depthWrite: true,
      side: DoubleSide,
      uniforms: {
        uMask: { value: getNpcMaskTexture() },
        uDaylight: worldDaylightFactor,
        uFogColor: { value: new Color("#b8cfe4") },
        uFogNear: { value: 120 },
        uFogFar: { value: 400 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSkin;
        attribute vec3 aTorso;
        attribute vec3 aLegs;
        varying vec2 vUv;
        varying vec3 vSkin;
        varying vec3 vTorso;
        varying vec3 vLegs;
        varying float vDepth;
        void main() {
          vUv = uv;
          vSkin = aSkin;
          vTorso = aTorso;
          vLegs = aLegs;
          vec3 center = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vec2 toCam = cameraPosition.xz - center.xz;
          float len = max(length(toCam), 1e-4);
          vec2 fwd = toCam / len;
          vec3 right = vec3(fwd.y, 0.0, -fwd.x);
          vec3 worldPos = center + right * position.x + vec3(0.0, position.y, 0.0);
          vec4 mv = viewMatrix * vec4(worldPos, 1.0);
          vDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMask;
        uniform float uDaylight;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        varying vec2 vUv;
        varying vec3 vSkin;
        varying vec3 vTorso;
        varying vec3 vLegs;
        varying float vDepth;
        void main() {
          vec4 m = texture2D(uMask, vUv);
          if (m.a < 0.45) discard;
          vec3 base = vSkin * m.r + vTorso * m.g + vLegs * m.b;
          // Simple cylindrical side + vertical shading so impostors match 3D lighting
          float sideShade = 0.72 + 0.28 * (1.0 - abs(vUv.x * 2.0 - 1.0));
          float vertShade = 0.76 + 0.28 * vUv.y;
          float light = (0.34 + 0.76 * uDaylight) * sideShade * vertShade;
          vec3 col = base * light;
          float fogFactor = smoothstep(uFogNear, uFogFar, vDepth);
          col = mix(col, uFogColor, fogFactor);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.mesh = new InstancedMesh(this.geometry, this.material, maxCount);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = "npc-impostor-batch";
  }

  flush(entries: Iterable<NpcImpostorEntry>, fogColor?: Color, fogNear?: number, fogFar?: number): void {
    if (fogColor) this.material.uniforms.uFogColor.value.copy(fogColor);
    if (fogNear !== undefined) this.material.uniforms.uFogNear.value = fogNear;
    if (fogFar !== undefined) this.material.uniforms.uFogFar.value = fogFar;

    let count = 0;
    const max = this.mesh.instanceMatrix.count;
    for (const e of entries) {
      if (!e.visible || count >= max) continue;
      _impostorMatrix.makeTranslation(e.x, e.y, e.z);
      this.mesh.setMatrixAt(count, _impostorMatrix);
      _tmpColor.set(e.skin);
      this.skinAttr.setXYZ(count, _tmpColor.r, _tmpColor.g, _tmpColor.b);
      _tmpColor.set(e.torso);
      this.torsoAttr.setXYZ(count, _tmpColor.r, _tmpColor.g, _tmpColor.b);
      _tmpColor.set(e.legs);
      this.legsAttr.setXYZ(count, _tmpColor.r, _tmpColor.g, _tmpColor.b);
      count++;
    }

    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.mesh.instanceMatrix.clearUpdateRanges();
      this.mesh.instanceMatrix.addUpdateRange(0, count * 16);
      this.mesh.instanceMatrix.needsUpdate = true;

      this.skinAttr.clearUpdateRanges();
      this.skinAttr.addUpdateRange(0, count * 3);
      this.skinAttr.needsUpdate = true;

      this.torsoAttr.clearUpdateRanges();
      this.torsoAttr.addUpdateRange(0, count * 3);
      this.torsoAttr.needsUpdate = true;

      this.legsAttr.clearUpdateRanges();
      this.legsAttr.addUpdateRange(0, count * 3);
      this.legsAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

// ---- Tree cylindrical billboard impostor (2 triangles per distant tree) ----
let cachedTreeImpostorGeo: BufferGeometry | null = null;
let cachedTreeImpostorMat: ShaderMaterial | null = null;

/** Shared 2-triangle bottom-pivoted upright quad for cylindrical tree impostors. */
export function treeImpostorGeometry(): BufferGeometry {
  if (cachedTreeImpostorGeo) return cachedTreeImpostorGeo;
  const g = new PlaneGeometry(5.6, 8.6);
  g.translate(0, 4.3, 0);
  // Crown-biased UVs matching a soft broadleaf/pine silhouette rendered inside the shader
  const pos = g.getAttribute("position");
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = pos.getX(i) / 5.6 + 0.5;
    uvs[i * 2 + 1] = pos.getY(i) / 8.6;
  }
  g.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  cachedTreeImpostorGeo = g;
  return g;
}

/** Shared cylindrical Y-axis camera-facing shader material for distant tree silhouettes. */
export function treeImpostorMaterial(): ShaderMaterial {
  if (cachedTreeImpostorMat) return cachedTreeImpostorMat;
  cachedTreeImpostorMat = new ShaderMaterial({
    side: DoubleSide,
    depthWrite: true,
    uniforms: {
      uDaylight: worldDaylightFactor,
      uFogColor: { value: new Color("#b8cfe4") },
      uFogNear: { value: 140 },
      uFogFar: { value: 440 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vDepth;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(0.36, 0.48, 0.25);
        #endif
        vec3 base = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float sx = length(instanceMatrix[0].xyz);
        float sy = length(instanceMatrix[1].xyz);
        vec2 toCam = cameraPosition.xz - base.xz;
        float len = max(length(toCam), 1e-4);
        vec2 fwd = toCam / len;
        vec3 right = vec3(fwd.y, 0.0, -fwd.x);
        vec3 worldPos = base + right * (position.x * sx) + vec3(0.0, position.y * sy, 0.0);
        vec4 mv = viewMatrix * vec4(worldPos, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDaylight;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vDepth;
      void main() {
        float x = vUv.x * 2.0 - 1.0;
        float y = vUv.y;
        // Organic trunk + layered foliage crown silhouette with subtle leaf-edge breakup
        float trunk = step(abs(x), 0.075) * step(y, 0.38);
        float w1 = 0.72 * sqrt(max(0.0, 1.0 - pow((y - 0.56) / 0.34, 2.0)));
        float w2 = 0.54 * sqrt(max(0.0, 1.0 - pow((y - 0.78) / 0.24, 2.0)));
        float notch = 0.08 * sin(y * 28.0 + x * 12.0) + 0.05 * sin(y * 61.0 - x * 23.0) + 0.04 * sin(y * 113.0 + x * 71.0);
        float crown = step(abs(x), max(w1, w2) + notch) * step(0.24, y) * step(y, 0.99);
        if (trunk < 0.5 && crown < 0.5) discard;
        vec3 trunkCol = vec3(0.18, 0.14, 0.10);
        float crownLit = 0.62 + 0.44 * y + 0.14 * (1.0 - abs(x));
        // the instance colour only tints the leaf picture of the near trees, so the green itself has to come from here
        float clump = 0.8 + 0.2 * sin(x * 9.0 + y * 21.0) * sin(y * 15.0 - x * 13.0);
        vec3 col = trunk > 0.5 && crown < 0.5 ? trunkCol : vColor * vec3(0.15, 0.2, 0.07) * crownLit * clump;
        col *= (0.34 + 0.72 * uDaylight);
        float fogFactor = smoothstep(uFogNear, uFogFar, vDepth);
        col = mix(col, uFogColor, fogFactor);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return cachedTreeImpostorMat;
}
