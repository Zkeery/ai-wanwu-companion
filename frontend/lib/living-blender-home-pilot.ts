import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createHomeToonRamp } from './living-home-toon-style';
import { SCENE_SCALE } from './living-scene-scale';

export const BLENDER_HOME_PILOT_URL = '/partner/local-blender-home/assets/home';

/** Visual children only. The original parent keeps navigation, seats and door ownership. */
export function installBlenderHomePilot(world: THREE.Group, asset: THREE.Group): void {
  const shell = world.getObjectByName('home-soft-cottage');
  const table = world.getObjectByName('home-farmhouse-tea-table-body');
  const stool = world.getObjectByName('home-tea-stool');
  const cottage = asset.getObjectByName('pilot-cottage');
  const tableModel = asset.getObjectByName('pilot-table');
  const stoolModel = asset.getObjectByName('pilot-stool');
  if (!shell || !table || !stool || !cottage || !tableModel || !stoolModel) throw new Error('样板结构不完整，保留原家园');
  const ramp = createHomeToonRamp();
  const replacements = new Map<THREE.Material, THREE.MeshToonMaterial>();
  asset.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = object.receiveShadow = true;
    // The saved world never acquires new portals, supports or collision boxes from the art asset.
    object.userData = { blenderHomePilot: true, bakedAO: true };
    const convert = (old: THREE.Material) => {
      let next = replacements.get(old);
      if (!next) {
        const source = old as THREE.MeshStandardMaterial;
        next = new THREE.MeshToonMaterial({ color: source.color, gradientMap: ramp,
          vertexColors: !!object.geometry.getAttribute('color'), side: THREE.FrontSide });
        next.userData = { sceneStyle: 'soft-toon', bakedAO: true, homeOwnedTextures: [ramp] };
        replacements.set(old, next);
      }
      return next;
    };
    object.material = Array.isArray(object.material) ? object.material.map(convert) : convert(object.material);
  });
  replacements.forEach((_next, old) => old.dispose());
  function replace(parent: THREE.Object3D, model: THREE.Object3D) {
    for (const child of parent.children) child.visible = false;
    model.removeFromParent();
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.scale.set(1, 1, 1);
    parent.add(model);
  }
  replace(shell, cottage);
  cottage.scale.x = 1 / shell.scale.x;
  replace(table, tableModel);
  // Cancel existing visual scale without changing its parent's authoritative support positions.
  tableModel.scale.set(1 / table.scale.x, .73 / SCENE_SCALE.tableHeight, 1 / table.scale.z);
  replace(stool, stoolModel);
  stoolModel.scale.set(1 / stool.scale.x, .465 / SCENE_SCALE.seatHeight, 1 / stool.scale.z);
  world.userData.blenderHomePilot = true;
  world.updateMatrixWorld(true);
}

/** Explicit dev-only sample, cancelled on scene replacement/unmount; no production downloads. */
export async function loadBlenderHomePilot(world: THREE.Group, signal: AbortSignal): Promise<void> {
  if (process.env.NODE_ENV !== 'development') throw new Error('仅供本地开发预览');
  const response = await fetch(BLENDER_HOME_PILOT_URL, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('Blender 样板未加载，保留原家园');
  const data = await response.arrayBuffer();
  if (signal.aborted) return;
  const gltf = await new GLTFLoader().parseAsync(data, '');
  if (signal.aborted) {
    gltf.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      for (const m of Array.isArray(object.material) ? object.material : [object.material]) m.dispose();
    });
    return;
  }
  installBlenderHomePilot(world, gltf.scene);
}
