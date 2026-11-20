import { BoxGeometry, CatmullRomCurve3, CylinderGeometry, Group, Mesh, MeshStandardMaterial, OctahedronGeometry, SphereGeometry, TubeGeometry, Vector3, type BufferGeometry } from "three";
import type { ArtisanGearId } from "@clash/shared";

const templates = new Map<ArtisanGearId, Group>();
const wood = new MeshStandardMaterial({ color: "#855539", roughness: 0.88 });
const iron = new MeshStandardMaterial({ color: "#b8c6cc", metalness: 0.65, roughness: 0.32 });
const brass = new MeshStandardMaterial({ color: "#ca9f54", metalness: 0.54, roughness: 0.4 });
const cord = new MeshStandardMaterial({ color: "#eed9ac", roughness: 0.8 });
const stone = new MeshStandardMaterial({ color: "#676579", roughness: 0.95 });
const crystal = new MeshStandardMaterial({ color: "#92c9f7", emissive: "#446bb0", emissiveIntensity: 0.45, roughness: 0.22 });

function buildGear(id: ArtisanGearId) {
  const root = new Group();
  function part(geometry: BufferGeometry, surface: MeshStandardMaterial, x: number, y: number, z = 0) {
    const mesh = new Mesh(geometry, surface);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  }
  function pole(radius: number, length: number, y: number, surface = wood) {
    return part(new CylinderGeometry(radius, radius, length, 8), surface, 0, y);
  }
  switch (id) {
    case "quickstep_knife":
      pole(0.034, 0.23, 0);
      part(new BoxGeometry(0.22, 0.032, 0.065), brass, 0, 0.12);
      part(new CylinderGeometry(0.003, 0.08, 0.43, 4), iron, 0, 0.35).scale.z = 0.38;
      break;
    case "reedsteel_glaive":
      pole(0.034, 1.65, 0.38);
      pole(0.063, 0.18, 1.15, brass);
      {
        const blade = part(new CylinderGeometry(0.008, 0.15, 0.63, 4), iron, 0.08, 1.52);
        blade.rotation.z = -0.31;
        blade.scale.z = 0.34;
      }
      break;
    case "hearthbreaker_maul":
      pole(0.054, 1.04, 0.31);
      part(new BoxGeometry(0.52, 0.32, 0.29), stone, 0, 0.81);
      for (const x of [-0.25, 0.25]) part(new BoxGeometry(0.095, 0.35, 0.32), iron, x, 0.81);
      break;
    case "galeweave_bow": {
      const curve = new CatmullRomCurve3([
        new Vector3(-0.26, -0.66, 0), new Vector3(0.14, -0.41, 0), new Vector3(0.205, 0, 0),
        new Vector3(0.14, 0.41, 0), new Vector3(-0.26, 0.66, 0),
      ]);
      part(new TubeGeometry(curve, 16, 0.034, 6, false), wood, -0.205, 0);
      part(new CylinderGeometry(0.006, 0.006, 1.32, 5), cord, -0.465, 0);
      for (const y of [-0.66, 0.66]) part(new OctahedronGeometry(0.057), crystal, -0.465, y);
      break;
    }
    case "stormglass_scepter":
      pole(0.04, 0.91, 0.24);
      pole(0.08, 0.17, 0.68, brass);
      part(new OctahedronGeometry(0.16), crystal, 0, 0.87).scale.y = 1.5;
      break;
    case "hearthsong_lute":
      part(new SphereGeometry(0.24, 14, 10), wood, 0, -0.15).scale.set(0.91, 1.25, 0.42);
      part(new CylinderGeometry(0.19, 0.19, 0.025, 16), brass, 0, -0.15, 0.091).rotation.x = Math.PI / 2;
      part(new BoxGeometry(0.092, 0.44, 0.042), wood, 0, 0.2, 0.065);
      for (const x of [-0.02, 0, 0.02]) part(new BoxGeometry(0.006, 0.66, 0.008), cord, x, 0.06, 0.112);
      break;
    case "wayfarer_flute":
      pole(0.034, 0.72, 0.09);
      for (const y of [-0.23, 0.39]) pole(0.043, 0.047, y, brass);
      for (const y of [-0.14, -0.067, 0.006, 0.079, 0.152]) part(new SphereGeometry(0.013, 6, 5), stone, 0, y, 0.029);
      root.rotation.z = Math.PI / 5;
      break;
    case "ironbeat_drum":
      pole(0.22, 0.25, 0, wood);
      for (const y of [-0.13, 0.13]) pole(0.233, 0.044, y, iron);
      pole(0.206, 0.01, 0.155, cord);
      for (const x of [-0.13, 0, 0.13]) part(new BoxGeometry(0.013, 0.25, 0.013), cord, x, 0, x === 0 ? 0.218 : 0.174).rotation.z = 0.24;
      break;
  }
  return root;
}

export function createGearModel(id: ArtisanGearId) {
  let template = templates.get(id);
  if (!template) {
    template = buildGear(id);
    templates.set(id, template);
  }
  return template.clone(true);
}
