import { AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, Mesh, PMREMGenerator, Points, Scene, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CLOUD_GLSL, SKY_PICTURE_GLSL, bakeSky } from "../cinematic";
import { noiseTexture } from "../wind";
import { REGION_BY_ID, SUN_DIR, mulberry32, type Quality } from "./common";

const HAZE_COOL = [0.098, 0.082, 0.118], HAZE_WARM = [0.62, 0.285, 0.125], HAZE_EMBER = [0.3, 0.105, 0.066];
const SUN_FLAT = new Vector3(SUN_DIR.x, 0, SUN_DIR.z).normalize();
const glsl = (v: { x: number; y: number; z: number }) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;
const rgb = ([x, y, z]: number[]) => glsl({ x, y, z });

/** What far things fade into, by compass direction `d`: amber under the sun, smoky ember towards the Caldera, mauve elsewhere. */
export const HAZE_GLSL = /* glsl */ `
  vec3 valleyHaze(vec2 d) {
    d = normalize(d);
    float w = dot(d, ${glsl(SUN_FLAT)}.xz) * 0.5 + 0.5, n = max(0.0, -d.y);
    w *= w; w *= w;
    return mix(mix(${rgb(HAZE_COOL)}, ${rgb(HAZE_WARM)}, w * 0.8), ${rgb(HAZE_EMBER)}, n * n * 0.4);
  }`;
/** the same haze on the CPU, for the scene fog */
export function valleyHaze(x: number, z: number, into: Color) {
  const length = Math.hypot(x, z) || 1, w = ((x * SUN_FLAT.x + z * SUN_FLAT.z) / length * 0.5 + 0.5) ** 4 * 0.8, n = Math.max(0, -z / length) ** 2 * 0.4;
  const mix = (i: number) => (HAZE_COOL[i] + (HAZE_WARM[i] - HAZE_COOL[i]) * w) * (1 - n) + HAZE_EMBER[i] * n;
  return into.setRGB(mix(0), mix(1), mix(2));
}

const SKY_COMMON = /* glsl */ `
  const vec3 SUN = ${glsl(SUN_DIR)};
  // the far volcano stands a little east of north
  const vec2 VENT = vec2(0.196, -0.981);
  ${HAZE_GLSL}`;

const BAKE_FRAGMENT = /* glsl */ `
  ${CLOUD_GLSL}
  ${SKY_COMMON}
  const float LOW = 1.5, TOP = 3.7;
  const vec3 SUNLIGHT = vec3(1.0, 0.5, 0.235) * 8.0;
  float deck(vec3 p, bool fine) {
    float up = (altitude(p) - LOW) / (TOP - LOW);
    if (up < 0.0 || up > 1.0) return 0.0;
    float bank = T(p.xz * 0.019 + vec2(0.13, 0.41)).r * 0.62 + T(p.xz * 0.053 + 0.37).r * 0.38;
    float cover = smoothstep(0.445, 0.67, bank - p.z * 0.0005);
    float body = cover * smoothstep(0.0, 0.1, up) * (1.0 - smoothstep(0.25 + cover * 0.35, 1.0, up));
    p.xz += p.y * vec2(0.6, 0.35);
    float heads = N(vec3(p.x * 0.058, p.y * 1.5, p.z * 0.058)).y * 0.5 + N(vec3(p.x * 0.137, p.y * 3.0, p.z * 0.137) + 0.23).y * 0.5;
    float d = body - (1.0 - heads) * 0.66;
    if (fine && d > 0.0 && d < 0.4) d -= (0.86 - curls(p * 0.31) * 0.65 - curls(p * 0.83 + 0.5) * 0.35) * 0.62;
    return clamp(d * 4.0, 0.0, 1.0);
  }
  // smoke rising from the vent, bent over by the wind and swelling as it climbs
  float plume(vec3 p, bool fine) {
    float up = altitude(p) - 1.75;
    if (up < 0.0) return 0.0;
    vec2 axis = VENT * 22.0 + vec2(0.95, 0.12) * (up * 0.35 + up * up * 0.17);
    float width = 0.35 + up * 0.27, r = length(p.xz - axis) / width;
    if (r > 1.6) return 0.0;
    float d = 1.0 - r - (0.62 - N(vec3(p.x * 0.085, p.y * 0.95 - r * 0.2, p.z * 0.085)).y) * 1.5;
    if (fine) d -= (0.5 - curls(p * 0.27)) * 0.5;
    return clamp(d * 2.4, 0.0, 1.0) * (1.0 - smoothstep(4.0, 9.0, up)) * 0.85;
  }
  float thick(vec3 p, bool smoke, bool fine) { return smoke ? plume(p, fine) : deck(p, fine); }
  // rgb: light coming back, a: how much passes through
  vec4 march(vec3 ray, float from, float to, bool smoke, float dither) {
    float s = dot(ray, SUN), stride = (to - from) / float(STEPS), clear = 1.0;
    float forward = 0.64 / (12.57 * pow(1.36 - 1.2 * s, 1.5));
    float phase = 0.068 + 0.3 * forward;
    vec3 light = vec3(0.0);
    for (int i = 0; i < STEPS; i++) {
      float t = from + stride * (float(i) + dither);
      vec3 p = ray * t;
      float d = thick(p, smoke, true);
      if (d < 0.004) continue;
      // the crater lights the clouds above it from below
      float block = 0.0, reached = 0.0;
      for (int k = 0; k < 5; k++) {
        float leap = 0.1 * pow(1.9, float(k)) * (smoke ? 1.7 : 1.0);
        reached += leap;
        block += thick(p + SUN * (reached - leap * 0.4), smoke, k < 2) * leap;
      }
      float up = smoke ? 0.6 : clamp((altitude(p) - LOW) / (TOP - LOW), 0.0, 1.0);
      // light bounces about inside, so thick parts stay dimly lit rather than black
      vec3 sun = SUNLIGHT * phase * (exp(-block * 6.5) + 0.2 * exp(-block * 1.3)) * (0.45 + 0.55 * (1.0 - exp(-d * 6.0)));
      vec3 ember = vec3(0.34, 0.075, 0.02) * exp(-length(p.xz - VENT * 22.0) * 0.22);
      vec3 bounce = mix(vec3(0.026, 0.022, 0.034), vec3(0.085, 0.078, 0.14), up) + ember * (1.0 - up);
      if (smoke) { bounce = vec3(0.036, 0.029, 0.036) + vec3(1.3, 0.26, 0.05) * exp(-(altitude(p) - 1.75) * 2.2); sun *= vec3(0.52, 0.58, 0.72); }
      float pass = exp(-d * stride * (smoke ? 3.0 : 7.0));
      float add = clear * (1.0 - pass);
      light += (sun + bounce) * add;
      clear *= pass;
      if (clear < 0.02) break;
    }
    return vec4(light, clear);
  }
  void main() {
    vec3 ray = skyRay();
    float h = ray.y, s = max(dot(ray, SUN), 0.0), w = dot(normalize(ray.xz), normalize(SUN.xz)) * 0.5 + 0.5;
    vec3 haze = valleyHaze(ray.xz);
    vec3 low = mix(vec3(0.115, 0.088, 0.17), vec3(0.36, 0.18, 0.13), pow(w, 5.0));
    vec3 col = mix(haze, low, smoothstep(0.0, 0.2, h));
    col = mix(col, vec3(0.05, 0.052, 0.12), smoothstep(0.06, 0.42, h));
    col = mix(col, vec3(0.012, 0.018, 0.048), smoothstep(0.3, 0.85, h));
    col += vec3(1.0, 0.46, 0.19) * (pow(s, 6.0) * 0.13 + pow(s, 28.0) * 0.5 + pow(s, 240.0) * 2.0 + pow(s, 1500.0) * 5.0);
    float clear = 1.0, dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))* 0.6 + 0.2;

    // combed ice high above everything, still in full sun
    vec2 p = ray.xz * reach(h, 8.5), q = vec2(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6);
    float veil = T(vec2(q.x * 0.0045, q.y * 0.026)).r * 0.55 + T(vec2(q.x * 0.013, q.y * 0.075) + 0.3).r * 0.3 + T(q * vec2(0.05, 0.2)).r * 0.15;
    veil = smoothstep(0.52, 0.74, veil) * 0.42 * smoothstep(0.02, 0.16, h);
    col = mix(col, mix(vec3(0.17, 0.12, 0.18), vec3(0.8, 0.42, 0.25), pow(w, 6.0)) * (0.75 + 1.1 * pow(s, 8.0)), veil);
    clear *= 1.0 - veil * 0.8;

    if (h < 0.5 && dot(normalize(ray.xz), VENT) > 0.72) {
      vec4 smoke = march(ray, 15.0, 33.0, true, dither);
      col = col * smoke.a + mix(haze * (1.0 - smoke.a), smoke.rgb, 0.88);
      clear *= smoke.a;
    }
    float from = reach(h, LOW), to = min(reach(h, TOP), from + 15.0);
    if (from < 75.0) {
      vec4 cloud = march(ray, from, to, false, dither);
      float near = exp(-from * 0.03);
      col = mix(col, col * cloud.a + cloud.rgb, near);
      clear *= mix(1.0, cloud.a, near);
    }
    // smoke lies along the horizon
    col = mix(haze, col, smoothstep(0.0, 0.11, h));
    gl_FragColor = vec4(col, clear);
  }`;

const SKY_FRAGMENT = /* glsl */ `
  uniform float uTime, uLive;
  uniform sampler2D uNoise;
  varying vec3 vDir;
  ${SKY_PICTURE_GLSL}
  ${SKY_COMMON}
  float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1131)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 37.7); }
  float ridge(vec2 at, float size) { return texture2D(uNoise, at * size).r * 0.8 + texture2D(uNoise, at * size * 5.3 + 0.4).r * 0.2; }
  // painted from far to near: each range is darker and clearer than the one behind it
  void range(inout vec3 col, vec2 at, float h, float top, float clean, vec3 haze) {
    float edge = max(fwidth(h) * 1.2, 0.0004), cover = 1.0 - smoothstep(top - edge, top + edge, h);
    if (cover <= 0.0) return;
    vec2 slope = texture2D(uNoise, at * 4.3 + vec2(h, -h) * 4.0).ba - 0.5;
    float lit = clamp(0.32 + dot(slope, normalize(SUN.xz)) * 3.2, 0.0, 1.0) * smoothstep(-0.2, 0.9, 1.0 - dot(at, normalize(SUN.xz)));
    vec3 rock = vec3(0.021, 0.019, 0.027) + vec3(0.19, 0.088, 0.05) * lit;
    col = mix(col, mix(haze, rock, clean * smoothstep(-0.012, top + 0.01, h)), cover);
  }
  void main() {
    vec3 dir = normalize(vDir);
    float h = dir.y;
    vec3 haze = valleyHaze(dir.xz);
    if (h < 0.0) {
      gl_FragColor = vec4(mix(haze, vec3(0.13, 0.092, 0.08), smoothstep(0.0, 0.3, -h)), 1.0);
    } else {
      vec4 seen = drifting(dir, uTime);
      vec3 col = seen.rgb;
      if (uLive > 0.5) {
        float s = dot(dir, SUN);
        col += vec3(1.0, 0.62, 0.3) * smoothstep(0.99984, 0.99995, s) * 30.0 * seen.a;
        float dark = smoothstep(0.34, 0.75, h) * smoothstep(0.35, 0.95, seen.a) * smoothstep(0.9, 0.3, s);
        if (dark > 0.0) {
          vec2 at = dir.xz / (h + 0.35);
          vec3 stars = vec3(0.0);
          for (int i = 0; i < 2; i++) {
            float size = i == 0 ? 37.0 : 71.0;
            vec2 grid = mat2(0.83, -0.56, 0.56, 0.83) * at * size + float(i) * 13.7, cell = floor(grid);
            float pick = hash(cell + 3.0), bright = hash(cell + 41.0);
            vec2 off = fract(grid) - 0.5 - (vec2(hash(cell + 11.0), hash(cell + 23.0)) - 0.5) * 0.7;
            float glow = exp(-dot(off, off) * (i == 0 ? 520.0 : 150.0)) * step(0.72, pick) * (0.05 + pow(bright, 7.0) * 1.7);
            stars += mix(vec3(0.7, 0.82, 1.0), vec3(1.0, 0.82, 0.62), hash(cell + 57.0)) * glow * (0.8 + 0.2 * sin(uTime * (1.0 + pick * 2.0) + bright * 60.0));
          }
          col += stars * dark;
        }
      }
      if (h < 0.17) {
        vec2 at = normalize(dir.xz);
        float side = dot(at, vec2(-VENT.y, VENT.x)), front = max(dot(at, VENT), 0.001);
        range(col, at, h, (ridge(at, 0.42) - 0.27) * 0.2, 0.34, haze);
        // the volcano: hollow flanks, a broken rim and the fire below it on the smoke
        float cone = pow(max(0.0, 1.0 - abs(side) / 0.42), 1.9) * 0.118 * step(0.5, front) + (ridge(at, 2.4) - 0.5) * 0.012;
        float rim = 0.082 + (ridge(at, 7.0) - 0.5) * 0.01 + abs(side) * 0.1;
        col += vec3(1.5, 0.34, 0.06) * exp(-length(vec2(side, (h - 0.084) * 1.3)) * 42.0) * step(0.5, front);
        range(col, at, h, min(cone, rim), 0.52, haze);
        range(col, at, h, (ridge(at + 0.31, 0.63) - 0.36) * 0.17, 0.6, haze);
        range(col, at, h, (ridge(at + 0.77, 1.1) - 0.38) * 0.085, 0.72, haze);
      }
      col = mix(haze, col, smoothstep(0.0, 0.03, h));
      gl_FragColor = vec4(col, 1.0);
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function createEmberPointsMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      attribute float aScale;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vec3 pos = position;
        float life = fract(uTime * (0.08 + fract(aSeed * 3.7) * 0.07) + aSeed);
        pos.y += life * 26.0;
        pos.x += sin(uTime * 0.7 + aSeed * 19.0) * 2.2;
        pos.z += cos(uTime * 0.6 + aSeed * 23.0) * 2.2;
        vAlpha = sin(life * 3.14159) * 0.85;
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        gl_PointSize = clamp(aScale * (180.0 / max(-mv.z, 1.0)), 1.5, 9.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float glow = smoothstep(1.0, 0.0, d);
        vec3 col = mix(vec3(1.0, 0.28, 0.06), vec3(1.0, 0.78, 0.34), glow * glow);
        gl_FragColor = vec4(col * glow * vAlpha, glow * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function SkyDome({ quality, reducedMotion }: { quality: Quality; reducedMotion: boolean }) {
  const meshRef = useRef<Mesh>(null);
  const { gl, scene } = useThree();
  const material = useMemo(
    () =>
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { uTime: { value: 0 }, uLive: { value: 1 }, uSky: { value: null }, uNoise: { value: noiseTexture() } },
        vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }",
        fragmentShader: SKY_FRAGMENT,
      }),
    [],
  );
  const geo = useMemo(() => new SphereGeometry(460, 32, 20), []);

  // bake the clouds, then light the valley with the same sky (without sun and stars: the sun is a light of its own)
  useEffect(() => {
    const sky = bakeSky(gl, quality, BAKE_FRAGMENT), pmrem = new PMREMGenerator(gl), room = new Scene();
    material.uniforms.uSky.value = sky.texture;
    material.uniforms.uLive.value = 0;
    room.add(new Mesh(geo, material));
    const light = pmrem.fromScene(room, 0.03, 1, 500);
    material.uniforms.uLive.value = 1;
    pmrem.dispose();
    scene.environment = light.texture;
    return () => {
      if (scene.environment === light.texture) scene.environment = null;
      light.dispose();
      sky.dispose();
    };
  }, [geo, gl, material, quality, scene]);

  useEffect(() => {
    return () => {
      geo.dispose();
      material.dispose();
    };
  }, [geo, material]);

  useFrame(({ camera }, dt) => {
    if (meshRef.current) {
      meshRef.current.position.copy(camera.position);
    }
    // things in the distance fade into the haze of the direction the player looks in
    if (scene.fog) {
      const e = camera.matrixWorld.elements;
      valleyHaze(-e[8], -e[10], scene.fog.color);
    }
    if (!reducedMotion) {
      material.uniforms.uTime.value += Math.min(dt, 0.05);
    }
  });

  // at the very back and drawn after everything solid, so that hidden sky costs nothing
  return <mesh ref={meshRef} geometry={geo} material={material} renderOrder={1} frustumCulled={false} />;
}

export function VolcanicEmbers({ quality, reducedMotion }: { quality: Quality; reducedMotion: boolean }) {
  const count = quality === "high" ? 260 : quality === "medium" ? 160 : 80;
  const pointsRef = useRef<Points>(null);

  const geo = useMemo(() => {
    const rng = mulberry32(99012);
    const drg = REGION_BY_ID.get("dragon_spire")!;
    const deo = REGION_BY_ID.get("deos_rift")!;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const scales = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const center = i % 2 === 0 ? drg : deo;
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 115;
      positions[i * 3] = center.x + Math.cos(a) * r;
      positions[i * 3 + 1] = 0.5 + rng() * 6.0;
      positions[i * 3 + 2] = center.z + Math.sin(a) * r;
      seeds[i] = rng();
      scales[i] = 0.8 + rng() * 1.4;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(positions, 3));
    g.setAttribute("aSeed", new BufferAttribute(seeds, 1));
    g.setAttribute("aScale", new BufferAttribute(scales, 1));
    return g;
  }, [count]);

  const mat = useMemo(() => createEmberPointsMaterial(), []);

  useEffect(() => {
    return () => {
      geo.dispose();
      mat.dispose();
    };
  }, [geo, mat]);

  useFrame((_, dt) => {
    if (!reducedMotion) {
      mat.uniforms.uTime.value += Math.min(dt, 0.05);
    }
  });

  if (reducedMotion) return null;
  return <points ref={pointsRef} geometry={geo} material={mat} frustumCulled={false} />;
}
