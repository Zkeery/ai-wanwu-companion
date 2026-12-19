import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import BlenderHomePreview from '@/app/local-blender-home/preview';
import { createLivingWorld } from '@/lib/living-world-engine';

vi.mock('@/lib/living-world-engine', () => ({ createLivingWorld: vi.fn() }));
const width = window.innerWidth;
beforeEach(() => { vi.stubEnv('NODE_ENV', 'development'); Object.defineProperty(window, 'innerWidth', { configurable: true, value: 452 }); });
afterEach(() => { vi.unstubAllEnvs(); Object.defineProperty(window, 'innerWidth', { configurable: true, value: width }); });

it('initializes the desktop sample inside a 452px panel without creating a login or sending a generation request', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  const storage = vi.spyOn(Storage.prototype, 'setItem');
  const dispose = vi.fn();
  vi.mocked(createLivingWorld).mockImplementation(((host: HTMLElement) => {
    const canvas = document.createElement('canvas'); canvas.setAttribute('role', 'img'); host.appendChild(canvas);
    return { setHouseView: vi.fn(), setMotion: vi.fn(), zoom: vi.fn(), dispose };
  }) as unknown as typeof createLivingWorld);
  const view = render(<BlenderHomePreview />);
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  expect(screen.getByRole('img')).toBeInTheDocument();
  expect(createLivingWorld).toHaveBeenCalledWith(expect.any(HTMLElement), expect.any(HTMLElement),
    expect.objectContaining({ companions: [expect.objectContaining({ id: 16 })] }), expect.any(Function), expect.any(Function),
    expect.objectContaining({ localBlenderHome: true }));
  expect(fetch).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled();
  view.unmount(); expect(dispose).toHaveBeenCalledOnce();
});

it('shows a failure message instead of silently leaving an empty scene if WebGL cannot start', async () => {
  vi.mocked(createLivingWorld).mockImplementation(() => { throw new Error('WebGL 初始化失败'); });
  render(<BlenderHomePreview />);
  expect(await screen.findByRole('alert')).toHaveTextContent('WebGL 初始化失败');
  expect(screen.getByRole('status')).toHaveTextContent('立体预览未能启动');
});
