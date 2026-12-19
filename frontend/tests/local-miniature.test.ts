import { existsSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { GET } from '@/app/local-miniature/[file]/route';

const read = (file: string) => GET(new Request('http://localhost/local-miniature/' + file),
  { params: Promise.resolve({ file }) });

afterEach(() => { vi.unstubAllEnvs(); });

it('only serves the local study in development', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  expect((await read('index.html')).status).toBe(404);
  for (const file of ['day-night.html', 'home-day.png', 'home-night.png']) {
    expect((await read(file)).status).toBe(404);
  }
  expect((await read('wide-mini.png')).status).toBe(404);
  vi.stubEnv('NODE_ENV', 'development');
  for (const file of ['build.py', 'courtyard-study.blend', '../index.html', 'unknown.png', 'constructor']) {
    expect((await read(file)).status).toBe(404);
  }
});

const withLocalStills = it.skipIf(!existsSync('../assets/blender/desk-study'));
withLocalStills('serves a standalone comparison with no account, API or external resources', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  const response = await read('index.html');
  expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
  const html = await response.text();
  expect(html).toContain('并排对照');
  expect(html).not.toMatch(/https?:|fetch\(|\/api\/|localStorage|sessionStorage/);
});

withLocalStills('keeps the day and night comparison local to the two stills', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  const response = await read('day-night.html');
  expect(response.headers.get('content-type')).toMatch(/^text\/html/);
  const html = await response.text();
  expect(html).toContain('home-day.png');
  expect(html).toContain('home-night.png');
  expect(html).not.toMatch(/https?:|fetch\(|\/api\/|localStorage|sessionStorage/);
  expect((await read('home-night.blend')).status).toBe(404);
});

withLocalStills('provides the room studies, day and night pair and full resolution camera stills', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  const sizes = new Set<number>();
  const rooms = ['cabin', 'sunny', 'night', 'rooms'].flatMap(key => [key, key + '-desk']);
  for (const shot of [...rooms, 'wide-base', 'wide-mini', 'desk-base', 'desk-mini', 'home-day', 'home-night']) {
    const response = await read(shot + '.png');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1920, 1280]);
    sizes.add(bytes.length);
  }
  expect(sizes.size).toBe(14);
});
