import * as THREE from 'three';
import type { RoamEffectTier } from './living-roam-rig';

type SceneKind = 'home' | 'forest' | 'desert';

const SKY: Record<SceneKind, string> = { home: '#2a1c4e', forest: '#1b2740', desert: '#3d2a4e' };
const FOG: Record<SceneKind, string> = { home: '#342454', forest: '#243044', desert: '#4a3458' };

function kindOf(sceneType: string): SceneKind {
  return sceneType === 'forest' || sceneType === 'desert' ? sceneType : 'home';
}

/** Night light, moon, drifting petals and fireflies. The houses and stairs stay the existing meshes. */
export function createNightAtmosphere(sceneType: string) {
  const root = new THREE.Group();
  root.name = 'living-night-atmosphere';
  const kind = kindOf(sceneType);
  const lanterns = new THREE.Group();
  const rays = new THREE.Group();
  const petals = new THREE.Group();
  const sparkles = new THREE.Points();
  const stars = new THREE.Points();
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(0.72, 24, 16),
    new THREE.MeshBasicMaterial({ color: '#fff4cf', fog: false }),
  );
  moon.position.set(7.2, 11.4, -9);
  const moonGlow = new THREE.PointLight('#ffe7b0', 0.35, 30, 2);
  moonGlow.position.copy(moon.position);
  root.add(moon, moonGlow, lanterns, rays, petals, sparkles, stars);

  const warm = ['#ffb15a', '#ffd27a', '#ffc56a'];
  const spots: Record<SceneKind, Array<[number, number, number]>> = {
    home: [[-1.7, 1.55, 5.6], [2.15, 1.35, 3.4], [0.15, 2.15, 1.15], [0.4, 1.7, 7.1]],
    forest: [[-2.5, 1.6, 0.8], [2.4, 1.45, -0.4], [0.1, 1.85, 2.2]],
    desert: [[-2.1, 1.5, 1.1], [2.6, 1.4, -0.8], [0.3, 1.75, 2.3]],
  };
  for (const [index, spot] of spots[kind].entries()) {
    const light = new THREE.PointLight(warm[index % warm.length], index === 2 ? 4.2 : 2.8, 11, 1.4);
    light.position.set(spot[0], spot[1], spot[2]);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffe1a8' }));
    bulb.position.copy(light.position);
    lanterns.add(light, bulb);
  }

  const rayMaterial = new THREE.MeshBasicMaterial({
    color: '#fff0c8', transparent: true, opacity: 0.055, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true,
  });
  for (let index = 0; index < 5; index++) {
    const ray = new THREE.Mesh(new THREE.PlaneGeometry(0.85 + index * 0.18, 16), rayMaterial);
    ray.position.set(4.2 + index * 0.55, 7.2, -1.5 + index * 0.4);
    ray.rotation.set(-0.35, 0.5, 0.42 + index * 0.04);
    rays.add(ray);
  }

  const petalMaterial = new THREE.MeshBasicMaterial({ color: '#e56d8a', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const petalCount = 16;
  const petalMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.07, 0.11), petalMaterial, petalCount);
  const petalState = Array.from({ length: petalCount }, (_, index) => ({
    x: (index % 7) * 1.3 - 4, z: (index % 5) * 1.5 + 1.2, y: (index * 0.37) % 4.5, spin: index,
  }));
  petals.add(petalMesh);

  const sparkCount = 70;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkSeed = Array.from({ length: sparkCount }, (_, index) => ({
    x: ((index * 17) % 23) / 23 * 12 - 6,
    z: ((index * 13) % 19) / 19 * 10 - 2,
    y: (index % 9) * 0.35 + 0.3,
    speed: 0.15 + (index % 5) * 0.05,
  }));
  sparkles.geometry.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparkles.material = new THREE.PointsMaterial({ color: '#ffe7a2', size: 0.035, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true });

  const starPositions = new Float32Array(80 * 3);
  for (let index = 0; index < 80; index++) {
    starPositions[index * 3] = (index % 10) * 4 - 18;
    starPositions[index * 3 + 1] = 10 + (index % 4) * 1.4;
    starPositions[index * 3 + 2] = Math.floor(index / 10) * 3 - 16;
  }
  stars.geometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  stars.material = new THREE.PointsMaterial({ color: '#f7f1cf', size: 0.07, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true, fog: false });

  const dummy = new THREE.Object3D();
  let elapsed = 0;

  return {
    object: root,
    sky: SKY[kind],
    fog: FOG[kind],
    update(dt: number, quality: RoamEffectTier) {
      elapsed += Number.isFinite(dt) ? dt : 0;
      const show = quality === 'full';
      rays.visible = show;
      petals.visible = show;
      sparkles.visible = show;
      if (!show) return;
      petalState.forEach((petal, index) => {
        petal.y -= dt * (0.28 + (index % 4) * 0.05);
        if (petal.y < 0.15) petal.y = 4.4;
        petal.x += Math.sin(elapsed * 0.7 + petal.spin) * dt * 0.15;
        dummy.position.set(petal.x, petal.y, petal.z);
        dummy.rotation.set(-1.05, elapsed * 0.4 + petal.spin, 0.4);
        dummy.updateMatrix();
        petalMesh.setMatrixAt(index, dummy.matrix);
      });
      petalMesh.instanceMatrix.needsUpdate = true;
      sparkSeed.forEach((spark, index) => {
        const y = spark.y + Math.sin(elapsed * spark.speed + spark.x) * 0.18;
        sparkPositions[index * 3] = spark.x + Math.sin(elapsed * 0.35 + spark.z) * 0.2;
        sparkPositions[index * 3 + 1] = y;
        sparkPositions[index * 3 + 2] = spark.z;
      });
      sparkles.geometry.attributes.position.needsUpdate = true;
    },
    dispose() {
      root.traverse(object => {
        if (object instanceof THREE.Mesh || object instanceof THREE.InstancedMesh || object instanceof THREE.Points) {
          object.geometry?.dispose();
          const material = object.material;
          if (Array.isArray(material)) material.forEach(entry => entry.dispose());
          else material?.dispose();
        }
      });
      root.removeFromParent();
    },
  };
}
