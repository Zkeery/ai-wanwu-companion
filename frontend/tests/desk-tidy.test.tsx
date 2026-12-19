import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import DeskConversation from '@/components/desk-conversation';
import { api } from '@/lib/api';
import { setToken } from '@/lib/auth';
import type { CharacterOverview } from '@/lib/contracts';
import { deskApi, parseDesk, type DeskState } from '@/lib/desk-tidy';
import { readChatDraft, writeChatDraft } from '@/lib/chat-draft';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const person = { id: 6, name: '小木', created_at: '2026-12-16T00:00:00', status: 'ready' as const,
  image_path: null, persona: '', opening_line: '' };
const residence = { mode: 'shared' as const, scene_type: 'home' as const, space_id: 'home' };
const here: CharacterOverview = { character: person, residence, last_interaction_at: null };
const desk = <DeskConversation spaceId="home" residents={[person]} />;
const empty: DeskState = { step: 0, revision: 0, partner: null, records: [], more: false };
const halfway: DeskState = { ...empty, step: 1, revision: 1, partner: person };
const record = { revision: 2, partner: person, completed_at: 1790467200 };
const done: DeskState = { ...halfway, step: 2, revision: 2, records: [record] };
let saved: DeskState;
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const progress = (n: number) => expect(screen.getByText(`已归位 ${n} / 2`)).toBeVisible();

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  setToken('owner');
  saved = empty;
  push.mockClear();
  writeChatDraft(6, '');
  vi.spyOn(deskApi, 'read').mockImplementation(async () => saved);
  vi.spyOn(deskApi, 'save').mockImplementation(async (_, __, action, revision) => {
    const next = action === 'paper' ? halfway : action === 'book' ? done : empty;
    saved = { ...next, revision: revision + 1, records: next.step === 2 ? [record, ...saved.records] : saved.records };
    return saved;
  });
  vi.spyOn(api, 'characterOverview').mockResolvedValue([here]);
  vi.spyOn(api.living, 'action');
  vi.spyOn(api.living, 'deskPair').mockResolvedValue(null);
});
afterEach(() => {
  expect(api.living.action).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

async function open() {
  click('一起收拾');
  await screen.findByText(/先给书腾/);
  progress(0);
}

async function filePaper() {
  click('散纸');
  click('文件夹');
  await screen.findByText(/纸收好了/);
  progress(1);
}

it('saves only correct placements, keeps the completed desk and resumes after reopening', async () => {
  render(desk);
  expect(api.characterOverview).not.toHaveBeenCalled();
  await open();
  expect(screen.getByText('小木')).toBeVisible();
  expect(api.living.deskPair).not.toHaveBeenCalled();
  click('文件夹');
  click('书');
  expect(screen.getByText(/先把散纸/)).toBeVisible();
  click('散纸');
  click('桌角');
  expect(button('散纸')).toHaveAttribute('aria-pressed', 'true');
  click('散纸');
  expect(button('散纸')).toHaveAttribute('aria-pressed', 'false');
  progress(0);
  expect(api.characterOverview).toHaveBeenCalledTimes(1);
  await filePaper();
  expect(screen.queryByRole('button', { name: '散纸' })).toBeNull();
  expect(button('文件夹')).toBeDisabled();
  click('文件夹');
  click('桌角');
  progress(1);
  expect(screen.queryByText(/两件都归位/)).toBeNull();
  click('书');
  click('桌角');
  await screen.findByText(/两件都归位/);
  expect(button('桌角')).toBeDisabled();
  click('桌角');
  progress(2);
  expect(deskApi.save).toHaveBeenCalledTimes(2);
  click('看整理前');
  expect(button('散纸')).toBeDisabled();
  click('看整理后');
  progress(2);
  click('返回庭院');
  expect(screen.queryByRole('dialog')).toBeNull();
  click('一起收拾');
  await screen.findByText(/两件都归位/);
  click('再整理一次');
  await screen.findByText(/先给书腾/);
  await filePaper();
  click('关闭');
  click('一起收拾');
  await screen.findByText(/纸收好了/);
  progress(1);
  click('放弃本次');
  click('继续整理');
  progress(1);
  click('放弃本次');
  click('确认放弃');
  await screen.findByText(/先给书腾/);
  progress(0);
  click('生活记录');
  expect(screen.getAllByRole('article')).toHaveLength(1);
});

it('offers no task at an empty desk', () => {
  render(<DeskConversation spaceId="home" residents={[]} />);
  expect(screen.queryByRole('button', { name: '一起收拾' })).toBeNull();
});

it('uses the lamp when paired, and keeps the debate and the task separate', async () => {
  vi.mocked(api.living.deskPair).mockResolvedValue({ lamp: 6, cup: 9, version: 'v1' });
  render(<DeskConversation spaceId="home" residents={[{ ...person, id: 9, name: '杯子' }, person]} />);
  await screen.findByText('听它们聊两句');
  await open();
  click('关闭');
  click('听它们聊两句');
  expect(screen.queryByText('一起收拾')).toBeNull();
  click('到这儿吧');
  expect(button('一起收拾')).toBeVisible();
});

it.each<CharacterOverview | null>([
  null, { ...here, gathering: { id: 'visit', title: '相聚' } },
  { ...here, residence: { ...residence, space_id: 'other' } },
  { ...here, residence: { ...residence, mode: 'private' } },
  { ...here, residence: { ...residence, scene_type: 'forest' } },
  { ...here, character: { ...person, created_at: 'replaced' } },
  { ...here, character: { ...person, status: 'failed' } },
])('rejects unavailable residents before moving anything %#', async (row) => {
  vi.mocked(api.characterOverview).mockResolvedValueOnce(row ? [row] : []);
  render(desk);
  click('一起收拾');
  await screen.findByText(/伙伴暂时不在/);
  expect(button('散纸')).toBeDisabled();
  click('重新核对');
  await screen.findByText(/先给书腾/);
  progress(0);
});

it('keeps progress on a failed check and requires an explicit placement after retry', async () => {
  render(desk);
  await open();
  await filePaper();
  click('书');
  vi.mocked(deskApi.save).mockRejectedValueOnce(new Error('offline'));
  click('桌角');
  await screen.findByText(/状态待确认/);
  progress(1);
  vi.mocked(api.characterOverview).mockResolvedValueOnce([]);
  click('重新核对');
  await screen.findByText(/伙伴暂时不在/);
  progress(1);
  click('重新核对');
  await screen.findByText(/纸收好了/);
  expect(deskApi.save).toHaveBeenCalledTimes(2);
  click('书');
  click('桌角');
  await screen.findByText(/两件都归位/);
});

it.each(['close', 'switch'])('locks duplicate placement and discards late results on %s', async (action) => {
  render(desk);
  await open();
  let finish!: (result: DeskState) => void;
  vi.mocked(deskApi.save).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  click('散纸');
  click('文件夹');
  click('文件夹');
  expect(deskApi.save).toHaveBeenCalledTimes(1);
  const signal = vi.mocked(deskApi.save).mock.calls[0][1];
  if (action === 'close') {
    click('关闭');
    await open();
  } else {
    act(() => setToken('other'));
  }
  expect(signal?.aborted).toBe(true);
  await act(async () => finish(halfway));
  if (action === 'close') progress(0);
  else expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(/纸收好了/)).toBeNull();
});

it('reconciles a committed save with a missing response without posting a second time', async () => {
  saved = halfway;
  render(desk);
  click('一起收拾');
  await screen.findByText(/纸收好了/);
  vi.mocked(deskApi.save).mockImplementationOnce(async () => {
    saved = done;
    throw new Error('response lost');
  });
  click('书');
  click('桌角');
  await screen.findByText(/状态待确认/);
  progress(1);
  click('重新核对');
  await screen.findByText(/两件都归位/);
  progress(2);
  expect(deskApi.save).toHaveBeenCalledTimes(1);
  click('生活记录');
  expect(screen.getAllByRole('article')).toHaveLength(1);
});

it('sends nothing and keeps the original draft when continuing from history', async () => {
  saved = { ...empty, revision: 3, records: [record] };
  writeChatDraft(6, '原草稿');
  render(desk);
  await open();
  click('生活记录');
  click('聊聊这件小事');
  const field = await screen.findByLabelText('想和伙伴聊的话') as HTMLTextAreaElement;
  expect(field.value).toContain('散纸收进文件夹');
  expect(field.value).toContain('书放到了桌角');
  expect(push).not.toHaveBeenCalled();
  expect(readChatDraft(6)).toBe('原草稿');
  fireEvent.change(field, { target: { value: '桌角那本书好看吗？' } });
  click('接在原草稿后面');
  expect(readChatDraft(6)).toMatch(/^原草稿\s+桌角那本书好看吗？$/);
  expect(push).toHaveBeenCalledExactlyOnceWith('/companions/6?tab=chat#chat-draft');
  expect(deskApi.save).not.toHaveBeenCalled();
});

it('does not reassign a saved task or a chat to a reused character id', async () => {
  saved = { ...halfway, revision: 4, records: [record] };
  vi.mocked(api.characterOverview).mockResolvedValue([{ ...here, character: { ...person, created_at: 'later' } }]);
  render(desk);
  click('一起收拾');
  await screen.findByText(/伙伴暂时不在/);
  expect(button('书')).toBeDisabled();
  click('生活记录');
  expect(screen.getByText('原伙伴暂时无法续聊')).toBeVisible();
  expect(screen.queryByText('聊聊这件小事')).toBeNull();
});

it('checks the original companion again before opening the draft', async () => {
  saved = done;
  render(desk);
  click('一起收拾');
  await screen.findByText(/两件都归位/);
  vi.mocked(api.characterOverview).mockResolvedValueOnce([]);
  click('聊聊这件小事');
  await screen.findByText('原伙伴暂时无法续聊');
  expect(screen.queryByLabelText('想和伙伴聊的话')).toBeNull();
});

it('checks the record and partner before accepting completion', () => {
  expect(parseDesk(done).records).toHaveLength(1);
  expect(() => parseDesk({ ...done, records: [] })).toThrow();
  expect(() => parseDesk({ ...done, partner: { ...person, id: 2 } })).toThrow();
  expect(() => parseDesk({ ...done, records: [record, record] })).toThrow();
  expect(() => parseDesk({ ...halfway, partner: null })).toThrow();
});

it('verifies each shared desk move before reporting it to a call and resumes after leaving',async()=>{
  const {default:CallDesk}=await import('@/components/call-desk');
  const onStep=vi.fn();
  const props={saved:{spaceId:'home',partner:person},name:person.name,onStep};
  const ui=render(<CallDesk {...props}/>);
  await vi.waitFor(()=>expect(onStep).toHaveBeenLastCalledWith(0));
  ui.rerender(<CallDesk {...props} step={0}/>);
  click('书');click('桌角');
  expect(deskApi.save).not.toHaveBeenCalled();
  click('散纸');click('文件夹');
  await vi.waitFor(()=>expect(onStep).toHaveBeenLastCalledWith(1));
  ui.unmount();
  onStep.mockClear();
  const again=render(<CallDesk {...props}/>);
  await vi.waitFor(()=>expect(onStep).toHaveBeenLastCalledWith(1));
  again.rerender(<CallDesk {...props} step={1}/>);
  click('书');click('桌角');
  await vi.waitFor(()=>expect(onStep).toHaveBeenLastCalledWith(2));
  expect(deskApi.save).toHaveBeenLastCalledWith('home',expect.anything(),'book',1,person);
  expect(saved.records).toHaveLength(1);
});

it('keeps other partners’ progress and withholds an unconfirmed step on failure',async()=>{
  const {default:CallDesk}=await import('@/components/call-desk');
  const onStep=vi.fn();
  saved={...halfway,partner:{...person,id:777}};
  const props={saved:{spaceId:'home',partner:person},name:person.name,onStep};
  const ui=render(<CallDesk {...props}/>);
  await screen.findByText(/已有另一位伙伴/);
  expect(deskApi.save).not.toHaveBeenCalled();
  saved=halfway;
  click('重新核对');
  await vi.waitFor(()=>expect(onStep).toHaveBeenLastCalledWith(1));
  ui.rerender(<CallDesk {...props} step={1}/>);
  vi.mocked(deskApi.save).mockRejectedValueOnce(new Error('stale'));
  click('书');click('桌角');
  await screen.findByText(/保存结果待核对/);
  expect(onStep).toHaveBeenLastCalledWith(undefined);
  expect(onStep).not.toHaveBeenCalledWith(2);
});
