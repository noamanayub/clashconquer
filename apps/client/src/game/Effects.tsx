import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { ACESFilmicToneMapping, PCFShadowMap } from "three";

/**
 * High-efficiency native HDR tone-mapping pipeline.
 * Direct hardware MSAA + ACES Filmic tone mapping delivers crisp, cinema-grade lighting
 * and specular highlights without the severe GPU fill-rate cost of multi-pass float bloom FBOs.
 */
export function Effects() {
  const { gl } = useThree();
  useEffect(() => {
    const prevToneMapping = gl.toneMapping;
    const prevExposure = gl.toneMappingExposure;
    const prevShadowType = gl.shadowMap.type;
    gl.toneMapping = ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.15;
    gl.shadowMap.type = PCFShadowMap;
    return () => {
      gl.toneMapping = prevToneMapping;
      gl.toneMappingExposure = prevExposure;
      gl.shadowMap.type = prevShadowType;
    };
  }, [gl]);
  return null;
}
