import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { HalfFloatType, Vector2, WebGLRenderTarget } from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

/** HDR pipeline: render to a float target, bloom only what is brighter than white (sun, fire, lanterns, crystals), then tone-map. */
export function Effects() {
  const { gl, scene, camera, size } = useThree(),
    composer = useMemo(() => {
      const c = new EffectComposer(gl, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
      c.addPass(new RenderPass(scene, camera));
      c.addPass(new UnrealBloomPass(new Vector2(1, 1), 0.14, 0.4, 1));
      c.addPass(new OutputPass());
      return c;
    }, [gl, scene, camera]);
  useEffect(() => {
    composer.setPixelRatio(gl.getPixelRatio());
    composer.setSize(size.width, size.height);
  }, [composer, gl, size]);
  useEffect(() => () => composer.dispose(), [composer]);
  // priority 1 takes over rendering from react-three-fiber
  useFrame((_, dt) => composer.render(dt), 1);
  return null;
}
