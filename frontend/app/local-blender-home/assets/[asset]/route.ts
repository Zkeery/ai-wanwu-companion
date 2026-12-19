import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Development-only, fixed file allowlist. No production/private-asset endpoint changes.
export async function GET(_request: Request, context: { params: Promise<{ asset: string }> }) {
  if (process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 });
  const { asset } = await context.params;
  const root = path.resolve(process.cwd(), '..');
  const files: Record<string, string> = {
    home: 'assets/blender/home-pilot/family-courtyard.glb',
    companion: 'assets/blender/home-pilot/xiaoq-walk-preview.glb',
    'garden-xiaoq': 'assets/blender/companion-game-walk/xiaoq-game-walk.glb',
  };
  if (!Object.hasOwn(files, asset)) return new Response(null, { status: 404 });
  const filename = files[asset];
  if (!filename) return new Response(null, { status: 404 });
  try {
    const data = await readFile(path.join(root, filename));
    return new Response(data, { headers: { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'no-store' } });
  } catch { return new Response(null, { status: 404 }); }
}
