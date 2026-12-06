'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Settings, UserRound, Volume2, VolumeX } from 'lucide-react';
import { writeChatDraft } from '@/lib/chat-draft';
import type { Gathering } from '@/lib/gatherings';
import type { RoamEffectTier, RoamQualityMode } from '@/lib/living-roam-rig';
import styles from './living-roam-hud.module.css';

type Props = {
  gathering: Gathering;
  ready: boolean;
  failed: boolean;
  paused: boolean;
  soundOn: boolean;
  upstairs: boolean;
  canUpstairs: boolean;
  nearName: string;
  door?: string;
  onDoor?: () => void;
  selectedId?: number | null;
  chatFocusTick?: number;
  intro: boolean;
  tier: RoamEffectTier;
  texturePending: boolean;
  chat: 'navigate' | 'local';
  onPause: () => void;
  onSound: () => void;
  onUpstairs: () => void;
  onSkipIntro: () => void;
  onQuality: (mode: RoamQualityMode) => void;
  onArrange?: () => void;
  onFocusCompanion: (id: number) => void;
  onZoom?: (closer: boolean) => void;
  onWalk?: (key: 'w' | 'a' | 's' | 'd', down: boolean) => void;
};

export default function LivingRoamHud({
  gathering, ready, failed, paused, soundOn, upstairs, canUpstairs, nearName, door = '', onDoor, selectedId = null, chatFocusTick = 0, intro, tier, texturePending, chat,
  onPause, onSound, onUpstairs, onSkipIntro, onQuality, onArrange, onFocusCompanion, onZoom, onWalk,
}: Props) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [picked, setPicked] = useState<{ id: number; near: string; tick: number } | null>(null);
  const [hintVisible, setHintVisible] = useState(true);
  const [curtain, setCurtain] = useState(true);
  const dismissed = useRef(false);
  const shownAt = useRef(0);
  const lastFocusTick = useRef(chatFocusTick);
  const owner = gathering.companions.find(companion => companion.owner_id === gathering.me) ?? gathering.companions[0];
  const place = gathering.scene_type === 'desert' ? '绿洲' : gathering.scene_type === 'forest' ? '营地' : '院子';
  const title = `万物伙伴 · ${owner?.name ?? '我'}的${place}`;
  const doorLabel = door && onDoor ? ({ 'outdoor-indoor': '进屋看看', 'indoor-outdoor': `出门回${place}`, 'indoor-bedroom': '进卧室', 'bedroom-indoor': '离开卧室' } as Record<string, string>)[door] ?? '' : '';
  const nearCompanion = nearName ? gathering.companions.find(companion => companion.name === nearName) : undefined;
  const activePickedId = picked && picked.tick === chatFocusTick && (!nearName || picked.near === nearName) ? picked.id : null;
  const pickedCompanion = activePickedId != null ? gathering.companions.find(companion => companion.id === activePickedId) : undefined;
  const selectedCompanion = selectedId != null ? gathering.companions.find(companion => companion.id === selectedId) : undefined;
  const listener = pickedCompanion ?? selectedCompanion ?? nearCompanion ?? owner;

  useEffect(() => {
    if (!ready || failed || !curtain) return;
    if (!shownAt.current) shownAt.current = performance.now();
    const wait = texturePending ? Math.max(0, 8000 - (performance.now() - shownAt.current)) : 700;
    const timer = window.setTimeout(() => setCurtain(false), wait);
    return () => window.clearTimeout(timer);
  }, [ready, failed, texturePending, curtain]);
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(''), 6000);
    return () => window.clearTimeout(timer);
  }, [note]);
  useEffect(() => {
    if (chatFocusTick === lastFocusTick.current) return;
    lastFocusTick.current = chatFocusTick;
    input.current?.focus();
  }, [chatFocusTick]);
  useEffect(() => {
    if (curtain) return;
    const timer = window.setTimeout(() => setHintVisible(false), 4500);
    return () => window.clearTimeout(timer);
  }, [curtain]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.key !== 'e' && event.key !== 'E') return;
      event.preventDefault();
      const targetCompanion = nearCompanion ?? listener;
      if (targetCompanion) { setPicked({ id: targetCompanion.id, near: nearName, tick: chatFocusTick }); onFocusCompanion(targetCompanion.id); }
      input.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nearCompanion, listener, nearName, chatFocusTick, onFocusCompanion]);

  function dismissCurtain() {
    if (dismissed.current) return;
    dismissed.current = true;
    setCurtain(false);
    onSkipIntro();
  }
  function send(event: FormEvent) {
    event.preventDefault();
    const message = text.trim();
    if (!listener || !message) { input.current?.focus(); return; }
    writeChatDraft(listener.id, message);
    onFocusCompanion(listener.id);
    if (chat === 'local') { setNote(`${listener.name}在这张预览里还不能回话。这句话已经留下，要等登录后的院子，才会真的交给${listener.name}。`); setText(''); return; }
    router.push(`/companions/${listener.id}?tab=chat#chat-draft`);
  }

  return <div className={styles.hud}>
    <div className={styles.top}>
      <div className={styles.brand}><span className={styles.mark} aria-hidden="true">月</span><strong>{title}</strong></div>
      <p className={styles.hint} data-hidden={hintVisible ? 'false' : 'true'}>方向键走动 · 拖动转视角 · 靠近伙伴按 E 聊天 · 走到门口按 F 进出</p>
      <div className={styles.tools}>
        <button type="button" aria-label="设置" aria-expanded={settingsOpen} onClick={() => { setSettingsOpen(open => !open); setPeopleOpen(false); }}><Settings size={16} aria-hidden="true" /></button>
        <button type="button" aria-label={soundOn ? '关闭声音' : '打开声音'} aria-pressed={soundOn} onClick={onSound}>{soundOn ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}</button>
        <button type="button" aria-label="在场伙伴" aria-expanded={peopleOpen} onClick={() => { setPeopleOpen(open => !open); setSettingsOpen(false); }}><UserRound size={16} aria-hidden="true" /></button>
      </div>
    </div>
    {settingsOpen && <div className={styles.panel} role="group" aria-label="院子设置">
      <p>特效：{tier === 'full' ? '全开' : '已减轻光柱和飘絮'}</p>
      <button type="button" onClick={() => onQuality('auto')}>特效自动</button>
      <button type="button" onClick={() => onQuality('full')}>打开光柱和飘絮</button>
      <button type="button" onClick={() => onQuality('reduced')}>减轻特效</button>
      <button type="button" onClick={onPause}>{paused ? '继续画面' : '暂停画面'}</button>
      {canUpstairs && <button type="button" onClick={onUpstairs}>{upstairs ? '返回一楼' : '查看二楼'}</button>}
      {onArrange && <button type="button" onClick={onArrange}>布置与照料</button>}
      {intro && <button type="button" onClick={onSkipIntro}>跳过开场</button>}
    </div>}
    {peopleOpen && <div className={styles.panel} role="group" aria-label="在场伙伴">
      {gathering.companions.length === 0 && <p>院子已经备好，先拍一样东西，伙伴就会过来。</p>}
      {gathering.companions.map(companion => <button type="button" key={companion.id} onClick={() => { setPicked({ id: companion.id, near: nearName, tick: chatFocusTick }); onFocusCompanion(companion.id); setPeopleOpen(false); input.current?.focus(); }}>{companion.name}</button>)}
    </div>}
    {doorLabel && !curtain && <button type="button" className={styles.door} data-stacked={nearName && !note ? 'true' : 'false'} onClick={onDoor}>{doorLabel}<kbd>F</kbd></button>}
    {nearName && !curtain && !note && <p className={styles.prompt}>靠近{nearName} · 按 E 聊天</p>}
    {note && <p className={styles.note} role="status">{note}</p>}
    <div className={styles.move} role="group" aria-label="走动">
      {([['w', '向前', '↑'], ['a', '向左', '←'], ['s', '向后', '↓'], ['d', '向右', '→']] as const).map(([key, label, mark]) => <button key={key} type="button" className={styles[key === 'w' ? 'forward' : key === 'a' ? 'left' : key === 's' ? 'back' : 'right']} aria-label={label} onPointerDown={event => { event.preventDefault(); event.currentTarget.setPointerCapture?.(event.pointerId); onWalk?.(key, true); }} onPointerUp={() => onWalk?.(key, false)} onPointerCancel={() => onWalk?.(key, false)} onLostPointerCapture={() => onWalk?.(key, false)}>{mark}</button>)}
    </div>
    <div className={styles.zoom} role="group" aria-label="缩放">
      <button type="button" aria-label="放大" onClick={() => onZoom?.(true)}>放大</button>
      <button type="button" aria-label="缩小" onClick={() => onZoom?.(false)}>缩小</button>
    </div>
    <form className={styles.dock} onSubmit={send}>
      <div className={styles.chatRow}>
        <input ref={input} value={text} placeholder={listener ? `和${listener.name}说点什么…` : '先等一位伙伴过来…'} aria-label={listener ? `给${listener.name}的话` : '给伙伴的话'} onChange={event => { setText(event.target.value); if (note) setNote(''); }} />
        <button type="submit" className={styles.send}>发送</button>
      </div>
      <Link className={styles.capture} href="/companions/new">拍一样东西</Link>
    </form>
    {curtain && !failed && <div className={styles.curtain} role="status" onPointerDown={dismissCurtain}>
      <div className={styles.card}>
        <span className={styles.moon} aria-hidden="true" />
        <strong>夜色正在落进{place}</strong>
        <p>灯笼、石径和伙伴都还在原来的位置。画面准备好就可以走进去。</p>
        <button type="button" className={styles.skip} onPointerDown={dismissCurtain}>跳过</button>
      </div>
    </div>}
  </div>;
}
