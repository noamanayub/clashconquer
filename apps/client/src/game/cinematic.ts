import {
  DepthTexture, HalfFloatType, LinearFilter, Matrix4, NoBlending, RepeatWrapping, ShaderMaterial, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget,
  type Mesh, type Object3D, type PerspectiveCamera, type Scene, type Texture, type WebGLRenderer,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { nextRenderScale, type RenderQuality } from "./lod-policy";
import { foliageWindTime, noiseTexture } from "./wind";

/** Written by the outdoor world each frame; `outdoors` 0 (jail) turns mist and sun shafts off. */
export const cinematicSky = { sun: new Vector3(0, 1, 0), daylight: 1, outdoors: 0 };

/**
 * The colourist's desk. The values here are the game's own look; the opening story keyframes them per shot.
 * `focus` is the distance in metres that stays sharp and `aperture` how fast the rest goes soft (0: everything sharp).
 */
export const cinematicLook = {
  bloom: 1, contrast: 0.06, saturation: 0.9, vignette: 0.28, focus: 10, aperture: 0,
  shadows: new Vector3(-0.008, 0.002, 0.014), lights: new Vector3(0.016, 0.005, -0.014),
};
const GAME_LOOK = { ...cinematicLook, shadows: cinematicLook.shadows.clone(), lights: cinematicLook.lights.clone() };
export function resetCinematicLook() {
  const { shadows, lights, ...rest } = GAME_LOOK;
  Object.assign(cinematicLook, rest);
  cinematicLook.shadows.copy(shadows);
  cinematicLook.lights.copy(lights);
}

/** What a sky bake needs: `skyRay` is the direction of this texel and distances are kilometres. */
export const CLOUD_GLSL = /* glsl */ `
  varying vec2 vUv; uniform sampler2D uNoise;
  // the ground curves away, so far clouds sink to the horizon
  const float BEND = 1.0 / 2400.0;
  vec3 skyRay() {
    float up = vUv.y * vUv.y * 1.5708, around = (vUv.x - 0.5) * 6.28319;
    return vec3(cos(up) * cos(around), sin(up), cos(up) * sin(around));
  }
  // nine even steps in every 3 x 3 texels: the soft pass of bakeSky averages just those nine, so no pattern is left
  float grain() { vec2 c = mod(floor(gl_FragCoord.xy), 3.0); return (mod((c.x + 3.0 * c.y) * 5.0, 9.0) + 0.5) / 9.0; }
  vec2 T(vec2 p) { return textureLod(uNoise, p, 0.0).rg; }
  // slices of the flat noise stacked and blended: x soft, y round heads
  vec2 N(vec3 p) {
    float i = floor(p.y), f = p.y - i;
    return mix(T(p.xz + i * vec2(0.371, 0.173)), T(p.xz + (i + 1.0) * vec2(0.371, 0.173)), f * f * (3.0 - 2.0 * f));
  }
  // two upright sets of slices: small heads that are as round from the side as from below
  float curls(vec3 p) { return 0.5 * (N(p.yxz).y + N(vec3(p.x, p.z, p.y) + 0.37).y); }
  float altitude(vec3 p) { return p.y + dot(p.xz, p.xz) * BEND; }
  float reach(float y, float h) { return 2.0 * h / (y + sqrt(y * y + 4.0 * BEND * (1.0 - y * y) * h)); }
`;
/** Reads a baked sky: two copies slide downwind and take turns, so the banks keep moving without ever leaving. */
export const SKY_PICTURE_GLSL = /* glsl */ `
  uniform sampler2D uSky;
  vec4 skyPicture(vec3 d) {
    d = normalize(d);
    return texture2D(uSky, vec2(atan(d.z, d.x) / 6.28319 + 0.5, sqrt(asin(clamp(d.y, 0.0, 1.0)) / 1.5708)));
  }
  vec4 drifting(vec3 dir, float seconds) {
    float a = fract(seconds / 80.0), b = fract(seconds / 80.0 + 0.5);
    const vec3 slide = vec3(0.0125, 0.0, 0.0016);
    return mix(skyPicture(dir - slide * (a - 0.5)), skyPicture(dir - slide * (b - 0.5)), abs(a * 2.0 - 1.0));
  }`;
const BAKE: Record<RenderQuality, [number, number, number]> = { low: [1536, 512, 48], medium: [2048, 640, 48], high: [3072, 896, 64] };

/**
 * Marches through the clouds once and keeps the result as a picture of the whole sky: across is the compass, up is the
 * square root of the height, so the horizon gets the most texels. `fragmentShader` starts with CLOUD_GLSL; the caller disposes the target.
 */
export function bakeSky(gl: WebGLRenderer, quality: RenderQuality, fragmentShader: string) {
  const [width, height, steps] = BAKE[quality], strips = 8;
  const target = new WebGLRenderTarget(width, height, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping });
  const material = new ShaderMaterial({
    defines: { STEPS: steps }, depthTest: false, depthWrite: false,
    uniforms: { uNoise: { value: noiseTexture() } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader,
  });
  const quad = new FullScreenQuad(material), before = gl.getRenderTarget(), { autoClear } = gl;
  gl.autoClear = false;
  target.scissorTest = true;
  // in strips, so that no single draw keeps a small graphics card busy for long
  for (let i = 0; i < strips; i++) {
    target.scissor.set(i * width / strips, 0, width / strips, height);
    gl.setRenderTarget(target);
    quad.render(gl);
  }
  gl.autoClear = autoClear;
  material.dispose();
  // one soft pass over 3 x 3 texels takes the grain of the march away
  const soft = target.clone(), blend = new ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { uFrom: { value: target.texture } }, vertexShader: material.vertexShader,
    fragmentShader: `varying vec2 vUv; uniform sampler2D uFrom;
      void main() { vec2 t = 1.0 / vec2(textureSize(uFrom, 0)); gl_FragColor = vec4(0.0);
        for (int i = 0; i < 9; i++) gl_FragColor += texture2D(uFrom, vUv + t * (vec2(i % 3, i / 3) - 1.0)) / 9.0; }`,
  });
  soft.scissorTest = false;
  quad.material = blend;
  gl.setRenderTarget(soft);
  quad.render(gl);
  gl.setRenderTarget(before);
  target.dispose();
  blend.dispose();
  quad.dispose();
  return soft;
}

/** Front slice of the depth range kept for the first-person hands. */
const HANDS = 0.05;

const vertexShader = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const DEPTH_GLSL = `varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uUnproject;
  vec3 viewAt(vec2 uv, float d){ vec4 p = uUnproject * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  vec3 viewAt(vec2 uv){ return viewAt(uv, texture2D(tDepth, uv).r); }
  const float HANDS = ${HANDS};`;
const pass = (fragmentShader: string, uniforms: Record<string, unknown>, defines: Record<string, number> = {}) =>
  new ShaderMaterial({
    vertexShader, fragmentShader, defines, blending: NoBlending, depthTest: false, depthWrite: false,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([key, value]) => [key, { value }])),
  });

const TAPS = { low: 0, medium: 6, high: 10 };

class Cinematic {
  readonly scene: WebGLRenderTarget;
  private readonly occlusion: WebGLRenderTarget;
  private readonly glow: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly halo: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly quad = new FullScreenQuad();
  private readonly size = new Vector2();
  private readonly unproject = new Matrix4();
  private readonly toWorld = new Matrix4();
  private readonly sunAt = new Vector3();
  private readonly forward = new Vector3();
  private scale = 1;
  private seconds = 0;
  private frames = 0;
  private readonly ao: ShaderMaterial;
  private readonly bright: ShaderMaterial;
  private readonly shafts: ShaderMaterial;
  private readonly blur: ShaderMaterial;
  private readonly final: ShaderMaterial;

  constructor(readonly quality: RenderQuality) {
    const half = { type: HalfFloatType, depthBuffer: false } as const;
    this.scene = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType, samples: { low: 0, medium: 2, high: 2 }[quality], depthTexture: new DepthTexture(1, 1, UnsignedIntType),
    });
    this.occlusion = new WebGLRenderTarget(1, 1, half);
    this.glow = [new WebGLRenderTarget(1, 1, half), new WebGLRenderTarget(1, 1, half)];
    this.halo = [new WebGLRenderTarget(1, 1, half), new WebGLRenderTarget(1, 1, half)];
    const depth = this.scene.depthTexture as Texture, color = this.scene.texture;

    // r: how open this point is, g: its distance (so the blur below never crosses an edge)
    this.ao = pass(`${DEPTH_GLSL}
      uniform vec2 uTexel; uniform float uScale;
      void main(){
        float d = texture2D(tDepth, vUv).r;
        vec3 p = viewAt(vUv, d);
        if (d >= 1.0 || d < HANDS || p.z < -70.0) { gl_FragColor = vec4(1.0, -p.z, 0.0, 1.0); return; }
        vec3 r = viewAt(vUv + vec2(uTexel.x, 0.0)) - p, l = p - viewAt(vUv - vec2(uTexel.x, 0.0));
        vec3 u = viewAt(vUv + vec2(0.0, uTexel.y)) - p, b = p - viewAt(vUv - vec2(0.0, uTexel.y));
        vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
        // 0.65 m of reach, held to a sane size on screen
        float reach = min(0.65 * uScale / -p.z, 0.16);
        float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
        float shut = 0.0;
        for (int i = 0; i < TAPS; i++) {
          float k = (float(i) + 0.5) / float(TAPS), a = turn + float(i) * 2.39996;
          vec3 v = viewAt(vUv + vec2(cos(a) * uTexel.x / uTexel.y, sin(a)) * k * reach) - p;
          float d2 = dot(v, v);
          shut += max(0.0, dot(v, n) / sqrt(d2 + 1e-4) - 0.12 - 0.002 * -p.z) * max(0.0, 1.0 - d2 / 0.55);
        }
        float open = clamp(1.0 - shut * 2.3 / float(TAPS), 0.0, 1.0);
        gl_FragColor = vec4(mix(open, 1.0, smoothstep(40.0, 70.0, -p.z)), -p.z, 0.0, 1.0);
      }`, { tDepth: depth, uUnproject: this.unproject, uTexel: new Vector2(), uScale: 1 }, { TAPS: Math.max(1, TAPS[quality]) });

    // rgb: light too strong for the lens, a: open sky the sun can shine through
    this.bright = pass(`${DEPTH_GLSL} uniform sampler2D tColor; uniform vec2 uTexel; uniform float uKnee;
      void main(){
        vec3 sum = vec3(0.0); float sky = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 at = vUv + vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0) * uTexel;
          vec3 c = min(texture2D(tColor, at).rgb, 12.0);
          float peak = max(c.r, max(c.g, c.b));
          sum += c * smoothstep(uKnee, uKnee * 2.1, peak);
          sky += step(1.0, texture2D(tDepth, at).r);
        }
        gl_FragColor = vec4(sum, sky) * 0.25;
      }`, { tDepth: depth, uUnproject: this.unproject, tColor: color, uTexel: new Vector2(), uKnee: 1.25 });
    this.shafts = pass(`varying vec2 vUv; uniform sampler2D tGlow; uniform vec2 uSun;
      void main(){
        vec2 stride = (uSun - vUv) * 0.7 / 18.0;
        vec2 at = vUv + stride * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float light = 0.0, weight = 1.0, total = 0.0;
        for (int i = 0; i < 18; i++) { light += texture2D(tGlow, at).a * weight; total += weight; weight *= 0.93; at += stride; }
        gl_FragColor = vec4(texture2D(tGlow, vUv).rgb, light / total);
      }`, { tGlow: null, uSun: new Vector2() });
    this.blur = pass(`varying vec2 vUv; uniform sampler2D tGlow; uniform vec2 uStep;
      void main(){
        vec4 sum = texture2D(tGlow, vUv) * 0.2;
        for (int i = 1; i < 6; i++) { float k = float(i); sum += (texture2D(tGlow, vUv + uStep * k * 1.6) + texture2D(tGlow, vUv - uStep * k * 1.6)) * 0.4 * exp(-k * k * 0.12); }
        gl_FragColor = sum / 2.05;
      }`, { tGlow: null, uStep: new Vector2() });

    this.final = pass(`${DEPTH_GLSL}
      uniform sampler2D tColor, tOcclusion, tGlow, tHalo, uNoise; uniform mat4 uToWorld; uniform vec2 uTexel, uPixel;
      uniform vec3 uFog, uSunDir; uniform vec3 uShadows, uLights;
      uniform float uTime, uDaylight, uOutdoors, uShafts, uBloom, uContrast, uSaturation, uVignette, uFocus, uAperture, uFar;
      void main(){
        float d = texture2D(tDepth, vUv).r;
        vec3 view = viewAt(vUv, d); float away = -view.z;
        vec3 color = texture2D(tColor, vUv).rgb;
        #if DOF
          // skip depth-of-field sampling when neither story aperture nor distant blur is active
          float soft = 0.0;
          if (uAperture > 0.0001 || uFar > 0.0001) {
            // the lens stays on the hero; only far scenery goes soft, and nothing near bleeds into it
            soft = smoothstep(70.0, 260.0, away) * 1.7 * uFar * step(d, 0.99999);
            // a story lens focuses on one distance: blur grows with the gap, as a share of the picture's height
            float lens = min(abs(away - uFocus) / max(away, 0.3) * uAperture, 0.016) / uPixel.y;
            if (d < HANDS) soft = 0.0; else soft = max(soft, lens);
            if (soft > 0.05) {
              float total = 1.0, taps = lens > 0.5 ? 18.0 : 8.0;
              float turn = lens > 0.5 ? fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832 : 0.0;
              for (int i = 0; i < 18; i++) {
                if (float(i) >= taps) break;
                float a = turn + float(i) * 2.39996;
                vec2 at = vUv + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / taps) * soft * uPixel;
                float w = step(min(away, max(uFocus * step(0.0001, uAperture), away * 0.6)) * 0.92, -viewAt(at).z);
                color += min(texture2D(tColor, at).rgb, 4.0) * w; total += w;
              }
              color /= total;
            }
          }
        #endif
        #if TAPS
          // 4-tap rotated diamond bilateral AO filter (4x fewer full-res fetches than a 4x4 grid)
          float open = 0.0, weight = 1e-4;
          vec2 aoOff[4];
          aoOff[0] = vec2(-1.0, -0.5);
          aoOff[1] = vec2(0.5, -1.0);
          aoOff[2] = vec2(1.0, 0.5);
          aoOff[3] = vec2(-0.5, 1.0);
          for (int k = 0; k < 4; k++) {
            vec2 s = texture2D(tOcclusion, vUv + aoOff[k] * uTexel).rg;
            float w = max(0.0, 1.0 - abs(s.g - away) * 6.0 / (1.0 + away * 0.25));
            open += s.r * w; weight += w;
          }
          open = weight > 0.01 ? open / weight : 1.0;
          // corners keep some of the colour bounced around inside them
          color *= mix(vec3(1.0), mix(vec3(0.24, 0.2, 0.2), vec3(1.0), open), d < 1.0 ? 1.0 : 0.0);
        #endif
        vec3 eye = uToWorld[3].xyz, point = (uToWorld * vec4(view, 1.0)).xyz;
        vec3 ray = normalize(point - eye);
        float toSun = max(dot(ray, uSunDir), 0.0);
        if (uOutdoors > 0.0 && d >= HANDS) {
          float len = min(length(point - eye), 160.0);
          vec3 end = eye + ray * len;
          // mist thins with height: closed-form average along the ray
          float a = max(eye.y, 0.0) / 1.5, b = max(end.y, 0.0) / 1.5;
          float mean = abs(a - b) < 0.01 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a);
          // signed distance to the river (centre z = -29, half width 5): mist gathers over it and drifts along
          float bank = abs(end.z + 29.0) - 5.0;
          float drift = texture2D(uNoise, end.xz * 0.011 + uTime * vec2(0.006, 0.0025)).r * 0.6 + texture2D(uNoise, end.xz * 0.031 - uTime * vec2(0.004, -0.007)).g * 0.4;
          float thick = (0.0014 + 0.012 * exp(-max(bank, 0.0) * 0.16)) * (1.0 + (1.0 - uDaylight) * 3.0) * smoothstep(0.2, 0.75, drift);
          float mist = (1.0 - exp(-len * mean * thick)) * 0.75;
          color = mix(color, uFog * (1.0 + 0.35 * pow(toSun, 4.0) * uDaylight), mist);
        }
        #if TAPS
          vec4 glow = texture2D(tGlow, vUv);
          color += (glow.rgb * 0.2 + texture2D(tHalo, vUv).rgb * 0.16) * uBloom + mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.9, 0.72), uDaylight) * glow.a * uShafts * (0.35 + 0.65 * toSun);
        #endif
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // grade: gentle contrast, cool shadows against warm light, a lens that falls off at the corners
        vec3 c = clamp(gl_FragColor.rgb, 0.0, 1.0);
        c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
        float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(luma), c, uSaturation);
        c += mix(uShadows, uLights, smoothstep(0.1, 0.8, luma));
        vec2 off = vUv - 0.5;
        c *= 1.0 - smoothstep(0.16, 0.62, dot(off, off)) * uVignette;
        // one step of grain hides banding in the sky
        c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0;
        gl_FragColor = vec4(c, 1.0);
      }`, {
      tDepth: depth, uUnproject: this.unproject, tColor: color, tOcclusion: this.occlusion.texture, tGlow: this.glow[1].texture, tHalo: this.halo[1].texture,
      uNoise: noiseTexture(), uToWorld: this.toWorld, uTexel: new Vector2(), uPixel: new Vector2(), uFog: new Vector3(),
      uSunDir: cinematicSky.sun, uTime: 0, uDaylight: 1, uOutdoors: 0, uShafts: 0,
      uShadows: cinematicLook.shadows, uLights: cinematicLook.lights, uBloom: 1, uContrast: 0, uSaturation: 1, uVignette: 0,
      uFocus: 10, uAperture: 0, uFar: Number(quality === "high"),
    }, { TAPS: TAPS[quality], DOF: Number(quality !== "low") });
  }

  private draw(gl: WebGLRenderer, material: ShaderMaterial, to: WebGLRenderTarget | null) {
    gl.setRenderTarget(to);
    this.quad.material = material;
    this.quad.render(gl);
  }

  render(gl: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, delta: number) {
    // heavy views are drawn slightly smaller and scaled up here, instead of dropping frames
    if (delta < 0.25) { this.seconds += delta; this.frames++; }
    if (this.seconds > 2) {
      this.scale = nextRenderScale(this.scale, this.seconds / this.frames * 1000);
      this.seconds = this.frames = 0;
    }
    const { x, y } = gl.getDrawingBufferSize(this.size).multiplyScalar(this.scale).round();
    if (this.scene.width !== x || this.scene.height !== y) {
      this.scene.setSize(x, y);
      const half = [Math.ceil(x / 2), Math.ceil(y / 2)] as const, small = [Math.ceil(x / 5), Math.ceil(y / 5)] as const;
      this.occlusion.setSize(...half);
      for (const target of this.glow) target.setSize(...small);
      for (const target of this.halo) target.setSize(Math.ceil(x / 16), Math.ceil(y / 16));
      this.ao.uniforms.uTexel.value.set(1 / half[0], 1 / half[1]);
      this.final.uniforms.uTexel.value.set(1 / half[0], 1 / half[1]);
      this.final.uniforms.uPixel.value.set(1 / x, 1 / y);
      this.bright.uniforms.uTexel.value.set(1.25 / x, 1.25 / y);
    }
    gl.setRenderTarget(this.scene);
    gl.render(scene, camera);
    this.unproject.copy(camera.projectionMatrixInverse);
    this.toWorld.copy(camera.matrixWorld);
    const final = this.final.uniforms, { sun, daylight, outdoors } = cinematicSky;
    // nights are low-key: deeper shadows, and flames and windows that bloom out of them
    const night = outdoors * (1 - daylight), look = cinematicLook;
    final.uContrast.value = 0.28 * outdoors + 0.2 * night + look.contrast; // the jail is dark enough already
    final.uBloom.value = look.bloom * (1 + night * 0.6);
    final.uSaturation.value = look.saturation;
    final.uVignette.value = look.vignette + 0.12 * night;
    final.uFocus.value = look.focus;
    final.uAperture.value = look.aperture;
    this.bright.uniforms.uKnee.value = 1.25 - night * 0.35;
    final.uDaylight.value = daylight;
    final.uOutdoors.value = outdoors;
    final.uTime.value = foliageWindTime.value;
    if (scene.fog) final.uFog.value.set(scene.fog.color.r, scene.fog.color.g, scene.fog.color.b);
    if (TAPS[this.quality]) {
      this.ao.uniforms.uScale.value = camera.projectionMatrix.elements[5] * 0.5;
      this.draw(gl, this.ao, this.occlusion);
      const facing = camera.getWorldDirection(this.forward).dot(sun);
      final.uShafts.value = outdoors * daylight * 0.075 * Math.max(0, Math.min(1, (facing - 0.1) * 2.5));
      const [a, b] = this.glow, [c, d] = this.halo;
      this.draw(gl, this.bright, a);
      // Skip 18-tap sun shaft raymarch when facing away from sun or indoors.
      let blurInput = a;
      if (final.uShafts.value > 0.001) {
        this.sunAt.copy(sun).multiplyScalar(100).add(camera.position).project(camera);
        this.shafts.uniforms.uSun.value.set(this.sunAt.x * 0.5 + 0.5, this.sunAt.y * 0.5 + 0.5);
        this.shafts.uniforms.tGlow.value = a.texture;
        this.draw(gl, this.shafts, b);
        blurInput = b;
      }
      this.blur.uniforms.tGlow.value = blurInput.texture;
      this.blur.uniforms.uStep.value.set(1 / a.width, 0);
      this.draw(gl, this.blur, a);
      this.blur.uniforms.tGlow.value = a.texture;
      this.blur.uniforms.uStep.value.set(0, 1 / a.height);
      this.draw(gl, this.blur, b);
      // the same light again, spread wide: a tight glow inside a soft halo
      this.blur.uniforms.tGlow.value = b.texture;
      this.blur.uniforms.uStep.value.set(1 / c.width, 0);
      this.draw(gl, this.blur, c);
      this.blur.uniforms.tGlow.value = c.texture;
      this.blur.uniforms.uStep.value.set(0, 1 / c.height);
      this.draw(gl, this.blur, d);
    }
    this.draw(gl, this.final, null);
  }

  dispose() {
    this.scene.depthTexture?.dispose();
    for (const target of [this.scene, this.occlusion, ...this.glow, ...this.halo]) target.dispose();
    for (const material of [this.ao, this.bright, this.shafts, this.blur, this.final]) material.dispose();
    this.quad.dispose();
  }
}

/** Gives a held viewmodel the front slice of the depth range, so it never clips into walls. */
export function drawInFront(viewmodel: Object3D) {
  viewmodel.traverse((o) => {
    if (!(o as Mesh).isMesh) return;
    o.castShadow = false;
    o.onBeforeRender = (gl) => gl.getContext().depthRange(0, HANDS);
    o.onAfterRender = (gl) => gl.getContext().depthRange(0, 1);
  });
}

const views = new WeakMap<WebGLRenderer, Cinematic>();
/** One per canvas; rebuilt when the quality setting changes. */
export function cinematicFor(gl: WebGLRenderer, quality: RenderQuality) {
  let view = views.get(gl);
  if (view?.quality !== quality) {
    view?.dispose();
    views.set(gl, view = new Cinematic(quality));
  }
  return view;
}
