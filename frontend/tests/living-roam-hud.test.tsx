import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LivingRoamHud from '@/components/living-roam-hud';
import { parseGathering } from '@/lib/gatherings';
import { readChatDraft, writeChatDraft } from '@/lib/chat-draft';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

function sampleGathering() {
  return parseGathering({
    id: 'synthetic-life-preview', title: '画面预览', scene_type: 'home', revision: 1, closed: false, is_manager: true, me: 'owner', invitation: null,
    members: [{ id: 'owner', name: '我', manager: true }],
    companions: [
      { id: 7, name: '小缺', owner_id: 'owner', area: 'outdoor', activity: 'observe', x: 0.48, y: 0.58 },
      { id: 8, name: '陶陶', owner_id: 'owner', area: 'outdoor', activity: 'walk', x: 0.7, y: 0.48 },
    ],
    items: [], votes: [], events: [], stories: [], goal: null, story_enabled: false, season: { current_season: 'spring' },
  });
}

describe('living roam hud', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    push.mockReset();
    writeChatDraft(7, '');
    writeChatDraft(8, '');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('auto-dismisses the curtain after 8s even when textures stay pending', () => {
    render(<LivingRoamHud
      gathering={sampleGathering()} ready failed={false} paused={false} soundOn={false} upstairs={false} canUpstairs
      nearName="" intro={false} tier="full" texturePending chat="local"
      onPause={vi.fn()} onSound={vi.fn()} onUpstairs={vi.fn()} onSkipIntro={vi.fn()} onQuality={vi.fn()} onFocusCompanion={vi.fn()}
    />);
    expect(screen.getByText(/夜色正在落进院子/)).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(7900); });
    expect(screen.getByText(/夜色正在落进院子/)).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.queryByText(/夜色正在落进院子/)).not.toBeInTheDocument();
  });

  it('targets a companion picked from the companion list or 3D click and focuses the chat input', () => {
    const onFocus = vi.fn();
    const gathering = sampleGathering();
    const { rerender } = render(<LivingRoamHud
      gathering={gathering} ready failed={false} paused={false} soundOn={false} upstairs={false} canUpstairs
      nearName="" selectedId={null} chatFocusTick={0} intro={false} tier="full" texturePending={false} chat="navigate"
      onPause={vi.fn()} onSound={vi.fn()} onUpstairs={vi.fn()} onSkipIntro={vi.fn()} onQuality={vi.fn()} onFocusCompanion={onFocus}
    />);
    fireEvent.click(screen.getByRole('button', { name: '在场伙伴' }));
    fireEvent.click(screen.getByRole('button', { name: '陶陶' }));
    expect(onFocus).toHaveBeenCalledWith(8);
    const input = screen.getByLabelText('给陶陶的话');
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: '晚上好' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(readChatDraft(8)).toBe('晚上好');
    expect(push).toHaveBeenCalledWith('/companions/8?tab=chat#chat-draft');

    rerender(<LivingRoamHud
      gathering={gathering} ready failed={false} paused={false} soundOn={false} upstairs={false} canUpstairs
      nearName="" selectedId={7} chatFocusTick={1} intro={false} tier="full" texturePending={false} chat="local"
      onPause={vi.fn()} onSound={vi.fn()} onUpstairs={vi.fn()} onSkipIntro={vi.fn()} onQuality={vi.fn()} onFocusCompanion={onFocus}
    />);
    expect(screen.getByLabelText('给小缺的话')).toBe(document.activeElement);
  });

  it('offers the doorway the visitor is standing at and walks through it', () => {
    const onDoor = vi.fn();
    const props = {
      gathering: sampleGathering(), ready: true, failed: false, paused: false, soundOn: false, upstairs: false, canUpstairs: true,
      intro: false, tier: 'full' as const, texturePending: false, chat: 'local' as const,
      onPause: vi.fn(), onSound: vi.fn(), onUpstairs: vi.fn(), onSkipIntro: vi.fn(), onQuality: vi.fn(), onFocusCompanion: vi.fn(), onDoor,
    };
    const { rerender } = render(<LivingRoamHud {...props} nearName="" door="" />);
    act(() => { vi.advanceTimersByTime(800); });
    expect(screen.queryByRole('button', { name: /进屋看看/ })).not.toBeInTheDocument();
    rerender(<LivingRoamHud {...props} nearName="小缺" door="outdoor-indoor" />);
    fireEvent.click(screen.getByRole('button', { name: /进屋看看/ }));
    expect(onDoor).toHaveBeenCalledTimes(1);
    expect(screen.getByText('靠近小缺 · 按 E 聊天')).toBeInTheDocument();
    rerender(<LivingRoamHud {...props} nearName="" door="indoor-outdoor" />);
    expect(screen.getByRole('button', { name: /出门回院子/ })).toBeInTheDocument();
    rerender(<LivingRoamHud {...props} nearName="" door="indoor-bedroom" />);
    expect(screen.getByRole('button', { name: /进卧室/ })).toBeInTheDocument();
  });

  it('clears the preview chat note after typing or timeout and releases walk on lost capture', () => {
    const onWalk = vi.fn();
    render(<LivingRoamHud
      gathering={sampleGathering()} ready failed={false} paused={false} soundOn={false} upstairs={false} canUpstairs
      nearName="小缺" intro={false} tier="full" texturePending={false} chat="local"
      onPause={vi.fn()} onSound={vi.fn()} onUpstairs={vi.fn()} onSkipIntro={vi.fn()} onQuality={vi.fn()} onFocusCompanion={vi.fn()} onWalk={onWalk}
    />);
    act(() => { vi.advanceTimersByTime(800); });
    const input = screen.getByLabelText('给小缺的话');
    fireEvent.change(input, { target: { value: '你好' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(screen.getByText(/在这张预览里还不能回话/)).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(6100); });
    expect(screen.queryByText(/在这张预览里还不能回话/)).not.toBeInTheDocument();
    expect(screen.getByText('靠近小缺 · 按 E 聊天')).toBeInTheDocument();

    const forward = screen.getByRole('button', { name: '向前' });
    fireEvent.pointerDown(forward, { pointerId: 1 });
    expect(onWalk).toHaveBeenCalledWith('w', true);
    fireEvent.lostPointerCapture(forward);
    expect(onWalk).toHaveBeenCalledWith('w', false);
  });
});
