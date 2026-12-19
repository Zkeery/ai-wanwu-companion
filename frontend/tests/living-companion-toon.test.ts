import * as THREE from 'three';
import { expect,it } from 'vitest';
import { applyCompanionToon } from '@/lib/living-companion-toon';
import { disposeLivingObject } from '@/lib/living-world-engine';

it('reuses existing texture and geometry, drops physical highlights, and shares one light outline',()=>{
  const root=new THREE.Group(),map=new THREE.Texture(),geometry=new THREE.BoxGeometry(1,2,1);
  const source=new THREE.MeshStandardMaterial({map,normalMap:new THREE.Texture(),roughness:.15,metalness:.8});
  const mesh=new THREE.Mesh(geometry,source);mesh.position.set(1,2,3);root.add(mesh);
  const before=Array.from(geometry.getAttribute('position').array);applyCompanionToon(root);
  const material=mesh.material as THREE.Material as THREE.MeshToonMaterial;
  expect(material).toBeInstanceOf(THREE.MeshToonMaterial);expect(material.map).toBe(map);expect(material.normalMap).toBeNull();
  const outline=root.getObjectByName('companion-toon-outline') as THREE.Mesh;
  expect(outline.geometry).toBe(geometry);expect(outline.position).toEqual(mesh.position);expect(outline.castShadow).toBe(false);
  expect((outline.material as THREE.MeshBasicMaterial).side).toBe(THREE.BackSide);
  expect(Array.from(geometry.getAttribute('position').array)).toEqual(before);
  applyCompanionToon(root);expect(root.children).toHaveLength(2);disposeLivingObject(root);
});
