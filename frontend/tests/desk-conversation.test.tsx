import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import DeskConversation from '@/components/desk-conversation';
import { api } from '@/lib/api';
import { setToken } from '@/lib/auth';

const base = { opening_line: '', image_path: null, status: 'ready' as const, created_at: '' };
const lamp = { ...base, id: 8, name: '星星', persona: '喜欢早睡' };
const cup = { ...base, id: 2, name: '团子', persona: '爱熬夜' };
const pair = { lamp: 8, cup: 2, version: 'v1' };
const desk = <DeskConversation spaceId="home" residents={[cup, lamp]} />;
const first = '这页只剩三行了，我再亮十分钟？';
const second = '你上一页也这么说。先合上书，喝口水吧。';
const click = (text: string) => fireEvent.click(screen.getByRole('button', { name: text }));
async function tick(ms = 0) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }

beforeEach(() => {
  setToken('owner');
  vi.useFakeTimers();
  vi.spyOn(api.living, 'deskPair').mockResolvedValue(pair);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('binds by the server pair, waits for a click, checks each speaker and finishes without more requests', async () => {
  render(desk);
  await tick(10000);
  expect(screen.getByText(/预设台词/)).toBeVisible();
  expect(screen.queryByText(first)).toBeNull();
  expect(api.living.deskPair).toHaveBeenCalledTimes(1);
  click('听它们聊两句');
  await tick();
  expect(screen.getByText(first)).toHaveTextContent('星星');
  expect(screen.queryByText(second)).toBeNull();
  await tick(4200);
  expect(screen.getByText(second)).toHaveTextContent('团子');
  await tick(20000);
  expect(api.living.deskPair).toHaveBeenCalledTimes(3);
  click('我也说一句');
  await tick(20000);
  expect(api.living.deskPair).toHaveBeenCalledTimes(3);
  click('返回');
  click('继续旁听');
  await tick();
  expect(screen.getByText(/先把书签夹在这页/)).toHaveTextContent('星星');
  await tick(4200);
  expect(screen.getByText(/明天就从这三行/)).toHaveTextContent('团子');
  await tick(20000);
  expect(screen.queryByText('我')).toBeNull();
  expect(screen.getByText('再听一次')).toBeVisible();
  expect(api.living.deskPair).toHaveBeenCalledTimes(5);
  click('再听一次');
  await tick();
  click('到这儿吧');
  await tick(10000);
  expect(api.living.deskPair).toHaveBeenCalledTimes(6);
  expect(screen.queryByText(second)).toBeNull();
});

async function openStances() {
  const view = render(desk);
  await tick();
  click('听它们聊两句');
  await tick();
  expect(screen.queryByText('我也说一句')).toBeNull();
  await tick(4200);
  click('我也说一句');
  expect(screen.getByRole('group', { name: '选一句加入' })).toHaveFocus();
  expect(screen.queryByText('我')).toBeNull();
  return view;
}

it.each([
  ['读完这三行就停', /只照这三行/, /看着翻页的手/],
  ['再读十分钟', /到点我就收起/, /读成半小时/],
  ['现在就合书', /夹好书签/, /剩下的明天再读/],
] as const)('responds to %s exactly once per speaker, then clears it on replay', async (choice, a, b) => {
  await openStances();
  const button = screen.getByRole('button', { name: choice });
  fireEvent.click(button);
  fireEvent.click(button);
  await tick();
  expect(screen.getByText(choice)).toHaveTextContent('我');
  expect(screen.getByText(a)).toHaveTextContent('星星');
  expect(screen.queryByText(b)).toBeNull();
  expect(screen.queryByText('我也说一句')).toBeNull();
  await tick(4200);
  expect(screen.getByText(b)).toHaveTextContent('团子');
  expect(screen.queryByText(a)).toBeNull();
  await tick(15000);
  expect(screen.getByText(a)).toBeVisible();
  expect(screen.getByText(b)).toBeVisible();
  expect(screen.getAllByText('我')).toHaveLength(1);
  expect(api.living.deskPair).toHaveBeenCalledTimes(5);
  for (const args of vi.mocked(api.living.deskPair).mock.calls) {
    expect(args).toEqual(['home', expect.any(AbortSignal)]);
  }
  click('再听一次');
  await tick();
  expect(screen.queryByText(choice)).toBeNull();
  expect(screen.getByText(first)).toBeVisible();
});

it.each(['menu', 'awaiting', 'reply', 'hidden', 'logout'])('interrupts at %s without a late line', async when => {
  await openStances();
  let resolve!: (value: typeof pair) => void;
  if (when === 'awaiting') vi.mocked(api.living.deskPair).mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  if (when !== 'menu') {
    click('读完这三行就停');
    await tick();
  }
  if (when === 'hidden') act(() => { window.dispatchEvent(new Event('pagehide')); });
  else if (when === 'logout') act(() => setToken('another user'));
  else click('到这儿吧');
  if (when === 'awaiting') resolve(pair);
  await tick(30000);
  expect(screen.queryByText(/只照这三行|看着翻页的手|读完这三行就停/)).toBeNull();
  expect(api.living.deskPair).toHaveBeenCalledTimes(when === 'menu' ? 3 : 4);
});

it.each(['choose', 'next speaker', 'request error'])('rechecks the original pair before closing at %s', async when => {
  await openStances();
  if (when === 'next speaker') {
    click('再读十分钟');
    await tick();
    expect(screen.getByText(/到点我就收起/)).toBeVisible();
    vi.mocked(api.living.deskPair).mockResolvedValueOnce(null);
  } else {
    if (when === 'choose') vi.mocked(api.living.deskPair).mockResolvedValueOnce({ ...pair, version: 'other' });
    else vi.mocked(api.living.deskPair).mockRejectedValueOnce(new Error('offline'));
    click('再读十分钟');
  }
  await tick(20000);
  expect(screen.getByText('重新核对')).toBeVisible();
  expect(screen.queryByText(/到点我就收起|读成半小时/)).toBeNull();
  click('重新核对');
  await tick();
  expect(screen.getByText('听它们聊两句')).toBeVisible();
  expect(screen.queryByText('我')).toBeNull();
});

it('does not turn a double click into an accidental choice or restart', async () => {
  await openStances();
  fireEvent.click(screen.getByRole('button', { name: '再读十分钟' }), { detail: 2 });
  expect(screen.queryByText('我')).toBeNull();
  const stop = screen.getByRole('button', { name: '到这儿吧' });
  fireEvent.click(stop, { detail: 1 });
  fireEvent.click(stop, { detail: 2 });
  await tick(12000);
  expect(screen.getByText('先聊到这里。')).toBeVisible();
  expect(api.living.deskPair).toHaveBeenCalledTimes(3);
});

it('keeps tidying available without offering debate when either partner is missing', async () => {
  const { rerender } = render(<DeskConversation spaceId="home" residents={[cup]} />);
  expect(api.living.deskPair).not.toHaveBeenCalled();
  vi.mocked(api.living.deskPair).mockResolvedValue(null);
  rerender(desk);
  await tick();
  expect(screen.queryByRole('button', { name: '听它们聊两句' })).toBeNull();
  expect(screen.getByRole('button', { name: '一起收拾' })).toBeVisible();
});

it('stops on a changed visit even if the same two ids are back', async () => {
  render(desk);
  await tick();
  click('听它们聊两句');
  await tick();
  vi.mocked(api.living.deskPair).mockResolvedValue({ ...pair, version: 'returned' });
  await tick(4200);
  expect(screen.queryByText(second)).toBeNull();
  expect(screen.getByText(/在场伙伴变了/)).toBeVisible();
  click('重新核对');
  await tick();
  expect(screen.queryByText(first)).toBeNull();
});

it('aborts a pending check on a second click and discards late success', async () => {
  render(desk);
  await tick();
  let finish!: (value: typeof pair) => void;
  const check = vi.mocked(api.living.deskPair);
  check.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  click('听它们聊两句');
  click('到这儿吧');
  expect(check.mock.calls[1][1].aborted).toBe(true);
  finish(pair);
  await tick(12000);
  expect(check).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(first)).toBeNull();
});

it.each(['pagehide', 'logout', 'unmount'])('never resumes after %s', async reason => {
  const view = render(desk);
  await tick();
  click('听它们聊两句');
  await tick();
  act(() => {
    if (reason === 'logout') setToken('someone-else');
    else if (reason === 'pagehide') window.dispatchEvent(new Event('pagehide'));
    else view.unmount();
  });
  await tick(10000);
  expect(screen.queryByText(second)).toBeNull();
  expect(api.living.deskPair).toHaveBeenCalledTimes(2);
  if (reason === 'logout') expect(screen.queryByLabelText('书桌角')).toBeNull();
});

it('offers an explicit recheck and never starts automatically after a network failure', async () => {
  vi.mocked(api.living.deskPair).mockRejectedValueOnce(new Error('offline'));
  render(desk);
  await tick();
  click('重新核对');
  await tick();
  expect(screen.getByText('听它们聊两句')).toBeVisible();
  expect(screen.queryByText(first)).toBeNull();
});
