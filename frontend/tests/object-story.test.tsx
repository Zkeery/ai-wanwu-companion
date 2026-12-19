import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import Memories from '@/components/memories';
import ObjectStoryDialog from '@/components/object-story';
import { api } from '@/lib/api';
import { setToken } from '@/lib/auth';
import { parseObjectStory } from '@/lib/contracts';

const empty = { content: null, revision: 'empty-1' };
const first = { content: '毕业时姐姐送的水杯', revision: 'revision-a' };
const updated = { content: '毕业时同学送的水杯', revision: 'revision-b' };
const open = () => render(<ObjectStoryDialog id={1} name="小杯" close={vi.fn()} />);
const field = () => screen.findByLabelText('它是怎么来到你身边的？');
beforeEach(() => {
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  setToken('owner');
  vi.spyOn(api, 'objectStory').mockResolvedValue(empty);
  vi.spyOn(api, 'memories').mockResolvedValue([]);
  vi.spyOn(api, 'saveObjectStory').mockResolvedValue(first);
  vi.spyOn(api, 'deleteObjectStory').mockResolvedValue(empty);
});

it('reads only on demand and preserves ordinary memory drafts when skipping', async () => {
  render(<Memories id={1} name="小杯" close={vi.fn()} />);
  await screen.findByText(/还没有记忆/);
  fireEvent.change(screen.getByLabelText('留下一条记忆'), { target: { value: '普通草稿' } });
  expect(api.objectStory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('我和它的故事'));
  expect(await field()).toHaveValue('');
  fireEvent.click(screen.getByText('以后再写'));
  expect(screen.getByLabelText('留下一条记忆')).toHaveValue('普通草稿');
  expect(api.saveObjectStory).not.toHaveBeenCalled();
});

it('validates before saving, respects composition and blocks duplicate saves', async () => {
  open();
  const area = await field();
  const save = screen.getByText('保存故事');
  expect(save).toBeDisabled();
  fireEvent.change(area, { target: { value: '🌱'.repeat(1001) } });
  expect(save).toBeDisabled();
  expect(screen.getByText('1001/1000')).toBeInTheDocument();
  fireEvent.change(area, { target: { value: '🌱'.repeat(1000) } });
  expect(save).toBeEnabled();
  fireEvent.change(area, { target: { value: '  ' + first.content + '  ' } });
  fireEvent.compositionStart(area);
  fireEvent.click(save);
  expect(api.saveObjectStory).not.toHaveBeenCalled();
  fireEvent.compositionEnd(area);
  fireEvent.click(save); fireEvent.click(save);
  await screen.findByText('故事已保存。');
  expect(screen.getByText(first.content)).toBeVisible();
  expect(api.saveObjectStory).toHaveBeenCalledExactlyOnceWith(1, first.content, empty.revision, expect.any(AbortSignal));
});

it('starts read-only, can cancel an edit, and confirms deletion against the latest version', async () => {
  vi.mocked(api.objectStory).mockResolvedValue(first);
  vi.mocked(api.saveObjectStory).mockResolvedValue(updated);
  open();
  await screen.findByText(first.content);
  fireEvent.click(screen.getByText('修改故事'));
  fireEvent.change(await field(), { target: { value: updated.content } });
  fireEvent.click(screen.getByText('取消修改'));
  expect(api.saveObjectStory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('修改故事'));
  expect(await field()).toHaveValue(first.content);
  fireEvent.change(await field(), { target: { value: updated.content } });
  fireEvent.click(screen.getByText('保存故事'));
  await screen.findByText(updated.content);
  fireEvent.click(screen.getByText('删除故事'));
  fireEvent.click(screen.getByText('保留故事'));
  expect(api.deleteObjectStory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('删除故事'));
  fireEvent.click(screen.getByText('确认删除'));
  expect(await field()).toHaveValue('');
  expect(api.deleteObjectStory).toHaveBeenCalledExactlyOnceWith(1, updated.revision, expect.any(AbortSignal));
  expect(screen.queryByText(updated.content)).toBeNull();
});

it('rechecks a conflict without resubmitting and restores unsaved text only on request', async () => {
  vi.mocked(api.objectStory).mockResolvedValueOnce(empty).mockResolvedValueOnce(updated);
  vi.mocked(api.saveObjectStory).mockRejectedValueOnce(new Error('内容已变化'));
  open();
  fireEvent.change(await field(), { target: { value: first.content } });
  fireEvent.click(screen.getByText('保存故事'));
  fireEvent.click(await screen.findByText(/重新加载$/));
  await screen.findByText(updated.content);
  fireEvent.click(screen.getByText('取回上次输入'));
  expect(await field()).toHaveValue(first.content);
  expect(api.saveObjectStory).toHaveBeenCalledTimes(1);
});

it('dismisses on account switch and rejects malformed data', async () => {
  const close = vi.fn();
  render(<ObjectStoryDialog id={1} name="小杯" close={close} />);
  await field();
  act(() => setToken('other'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(() => parseObjectStory({ content: null })).toThrow();
  expect(() => parseObjectStory({ content: true, revision: 'a' })).toThrow();
  expect(parseObjectStory(empty)).toEqual(empty);
});
