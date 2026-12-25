import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { ACESFilmicToneMapping, PCFShadowMap } from "three";
import { cinematicSky } from "./cinematic";

/**
 * Renderer settings for the open world: ACES tone mapping, exposure and soft shadows.
 * Occlusion, glow, sun shafts, mist and grading happen in cinematic.ts.
 */
export function Effects() {
  const { gl } = useThree();
  useEffect(() => {
    const prevToneMapping = gl.toneMapping;
    const prevExposure = gl.toneMappingExposure;
    const prevShadowType = gl.shadowMap.type;
    cinematicSky.outdoors = 1;
    gl.toneMapping = ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.15;
    gl.shadowMap.type = PCFShadowMap;
    return () => {
      cinematicSky.outdoors = 0;
      gl.toneMapping = prevToneMapping;
      gl.toneMappingExposure = prevExposure;
      gl.shadowMap.type = prevShadowType;
    };
  }, [gl]);
  return null;
}
