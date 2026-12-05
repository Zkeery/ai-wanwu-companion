import { withBasePath } from './base-path';

const MAPS = [
  'wood_floor/wood_floor_diff_1k.webp',
  'wood_floor/wood_floor_nor_gl_1k.webp',
  'wood_floor/wood_floor_rough_1k.webp',
  'old_stone_wall/old_stone_wall_diff_1k.webp',
  'old_stone_wall/old_stone_wall_nor_gl_1k.webp',
  'old_stone_wall/old_stone_wall_rough_1k.webp',
  'clay_roof_tiles_02/clay_roof_tiles_02_diff_1k.webp',
  'clay_roof_tiles_02/clay_roof_tiles_02_nor_gl_1k.webp',
  'clay_roof_tiles_02/clay_roof_tiles_02_rough_1k.webp',
  'rectangular_paving/rectangular_paving_diff_1k.webp',
  'rectangular_paving/rectangular_paving_nor_gl_1k.webp',
  'rectangular_paving/rectangular_paving_rough_1k.webp',
  'grass_ground/grass_ground_diff_1k.webp',
  'grass_ground/grass_ground_nor_gl_1k.webp',
  'grass_ground/grass_ground_rough_1k.webp',
];

/** Warm the courtyard textures while the homepage is idle. A failed image is ignored; the scene still falls back to JPEG. */
export function preloadLivingTextures() {
  if (typeof window === 'undefined') return;
  const run = () => {
    for (const map of MAPS) {
      const image = new Image();
      image.decoding = 'async';
      image.src = withBasePath(`/home-realistic/polyhaven/${map}`);
    }
  };
  const idle = window.requestIdleCallback;
  if (typeof idle === 'function') idle(run, { timeout: 2500 });
  else window.setTimeout(run, 600);
}
