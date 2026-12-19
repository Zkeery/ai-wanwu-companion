import { readFile } from 'node:fs/promises';
import path from 'node:path';

const files = new Set([
  'day-night.html', 'home-day.png', 'home-night.png',
  'index.html', 'wide-base.png', 'wide-mini.png', 'desk-base.png', 'desk-mini.png',
  'cabin.png', 'sunny.png', 'night.png', 'rooms.png',
  'cabin-desk.png', 'sunny-desk.png', 'night-desk.png', 'rooms-desk.png',
]);

// Standalone camera study. The local HTML also works without Next or an account.
export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  if (process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 });
  const { file } = await context.params;
  if (!files.has(file)) return new Response(null, { status: 404 });
  try {
    const bytes = await readFile(path.resolve(process.cwd(), '../assets/blender/desk-study', file));
    return new Response(bytes, { headers: {
      'Content-Type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'image/png',
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:",
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
