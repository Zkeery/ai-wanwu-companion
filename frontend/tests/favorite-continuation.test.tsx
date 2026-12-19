import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { FavoriteDialog, SceneFavorite } from '@/components/favorite-continuation';
import { api } from '@/lib/api';
import { setToken } from '@/lib/auth';
import { readChatDraft, writeChatDraft } from '@/lib/chat-draft';
import { clearPendingChat } from '@/lib/chat-recovery';
import type { LivingSpace, Message } from '@/lib/contracts';
import { sendChat } from '@/lib/stream';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/stream', () => ({ sendChat: vi.fn() }));
const companion = { id: 51, name: '水杯', persona: '', opening_line: '', image_path: null, status: 'ready' as const, created_at: '' };
const home: LivingSpace = { id: 'my-home', mode: 'private', scene_type: 'home', companion_id: '51', owner_id: 'me',
  items: [], observed_at: 1, revision: 1, can_undo: false, resident_here: true };
const line: Message = { id: 17, role: 'assistant', content: '明天把柠檬切薄一点？', created_at: '2026-12-15T04:05:06',
  favorite: { starred_at: '2026-12-15T04:05:07', space_id: 'my-home', scene_type: 'home' } };

beforeEach(() => {
  vi.restoreAllMocks(); vi.clearAllMocks(); clearPendingChat(51);
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  setToken('test-account'); writeChatDraft(51, '我原来的草稿');
  vi.spyOn(api, 'sceneFavorite').mockResolvedValue(line);
  vi.spyOn(api, 'messages').mockResolvedValue([line]);
  vi.mocked(sendChat).mockResolvedValue({ message: line, proposal: null });
});

it('collapses and previews without sending, and cancellation leaves the composer intact', async () => {
  render(<SceneFavorite space={home} companion={companion} />);
  fireEvent.click(await screen.findByText('上次留了一句'));
  expect(screen.queryByText('接着聊')).toBeNull();
  fireEvent.click(screen.getByText('上次留了一句'));
  fireEvent.click(screen.getByText('接着聊'));
  fireEvent.change(await screen.findByLabelText('这次想说的话'), { target: { value: '今天试了' } });
  fireEvent.click(screen.getByText('取消'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(readChatDraft(51)).toBe('我原来的草稿');
  expect(sendChat).not.toHaveBeenCalled();
});

it('sends only the new text and the bound reference once', async () => {
  const finished = vi.fn();
  render(<SceneFavorite space={home} companion={companion} onContinued={finished} />);
  fireEvent.click(await screen.findByText('接着聊'));
  const field = await screen.findByLabelText('这次想说的话');
  const button = screen.getByText('发送');
  expect(button).toBeDisabled();
  fireEvent.change(field, { target: { value: ' 我试过了 ' } });
  fireEvent.click(button); fireEvent.click(button);
  await waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
  expect(sendChat).toHaveBeenCalledExactlyOnceWith(51, '我试过了', expect.any(AbortSignal), expect.any(Function),
    { message_id: 17, starred_at: line.favorite!.starred_at, space_id: home.id });
  expect(readChatDraft(51)).toBe('我原来的草稿');
});

it('allows explicit selection from the list without a residence binding', async () => {
  render(<FavoriteDialog companion={companion} line={line} close={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText('这次想说的话'), { target: { value: '我试过了' } });
  await act(async () => fireEvent.click(screen.getByText('发送')));
  expect(vi.mocked(sendChat).mock.calls[0][4]).toEqual({ message_id: 17, starred_at: line.favorite!.starred_at });
});

it('hides removed quotes before preview and clears hints at account change', async () => {
  vi.mocked(api.sceneFavorite).mockResolvedValueOnce(line).mockResolvedValueOnce(null);
  render(<SceneFavorite space={home} companion={companion} />);
  fireEvent.click(await screen.findByText('接着聊'));
  await screen.findByText(/收藏或住处已变化/);
  expect(screen.getByText('发送')).toBeDisabled();
  act(() => setToken('someone-else'));
  expect(screen.queryByText('上次留了一句')).toBeNull();
  expect(sendChat).not.toHaveBeenCalled();
});

it('never offers another home, companion, absent resident or shared space a private line', async () => {
  const view = render(<SceneFavorite space={{ ...home, mode: 'shared' }} companion={companion} />);
  view.rerender(<SceneFavorite space={{ ...home, resident_here: false }} companion={companion} />);
  view.rerender(<SceneFavorite space={home} companion={{ ...companion, id: 52 }} />);
  expect(api.sceneFavorite).not.toHaveBeenCalled();
  await act(async () => view.rerender(<SceneFavorite space={{ ...home, id: 'another-home' }} companion={companion} />));
  expect(screen.queryByText('上次留了一句')).toBeNull();
});
