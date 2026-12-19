'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, MessagesSquare, Square } from 'lucide-react';
import { api } from '@/lib/api';
import { AUTH_CHANGED, getToken } from '@/lib/auth';
import { imageUrl, type Character } from '@/lib/contracts';
import PrivateImage from './private-image';
import DeskTidy from './desk-tidy';
import styles from './desk-conversation.module.css';

type Pair = NonNullable<Awaited<ReturnType<typeof api.living.deskPair>>>;
type Phase = 'checking' | 'ready' | 'starting' | 'lamp' | 'cup' | 'choosing' | 'responding'
  | 'lampReply' | 'cupReply' | 'done' | 'stopped' | 'changed' | 'error' | 'signedOut';
const lines = {
  lamp: '这页只剩三行了，我再亮十分钟？',
  cup: '你上一页也这么说。先合上书，喝口水吧。',
};
const stances = [
  { say: '读完这三行就停', lamp: '成交。我只照这三行。', cup: '那我负责看着翻页的手。' },
  { say: '再读十分钟', lamp: '好，十分钟。到点我就收起这圈光。', cup: '十分钟可以，先喝一口。可别又把十分钟读成半小时。' },
  { say: '现在就合书', lamp: '那我再亮一小会儿，等你夹好书签。', cup: '合上啦！喝口水，剩下的明天再读。' },
] as const;
const listening = { lamp: '要不，先把书签夹在这页？', cup: '好主意。明天就从这三行接着读。' };
type Stance = typeof stances[number];
const nextSpeaker: Partial<Record<Phase, Phase>> = {
  starting: 'lamp', lamp: 'cup', responding: 'lampReply', lampReply: 'cupReply',
};

function DeskIcon({ role }: { role: 'lamp' | 'cup' }) {
  return <svg viewBox="0 0 64 64" width="100%" fill="none" stroke="#634533" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
    {role === 'lamp' ? <>
      <path d="M35 46 17 30l13-13" strokeWidth="6" />
      <path d="M35 46 17 30l13-13" stroke="#fcad63" strokeWidth="3" />
      <circle cx="17" cy="30" r="4" fill="#fff2c7" />
      <path d="M16 53q0-8 15-8t15 8Z" fill="#ea8457" />
      <circle cx="39" cy="29" r="7" fill="#fff8b1" />
      <path d="M24 22q9-18 21-12 10 4 9 23Z" fill="#ff9566" />
      <path d="m42 38 1 4m6-6 3 3" stroke="#ad6924" />
    </> : <>
      <path d="M46 22c17-3 14 19-2 18l1-5c10 0 12-11 1-8Z" fill="#87cfc3" />
      <path d="M11 21h36l-3 22q-2 8-15 8t-15-8Z" fill="#6acebf" />
      <ellipse cx="29" cy="21" rx="18" ry="5" fill="#f5fffa" />
      <path d="M16 22q13-5 26 0-13 4-26 0" stroke="none" fill="#80c6e6" />
      <path d="M23 12q3-2 1-5m9 5q3-2 1-5" stroke="#559485" />
      <path d="m18 30 1 9" stroke="#caffeb" />
    </>}
    <g transform={role === 'lamp' ? 'translate(42 20) rotate(20)' : 'translate(31 36)'}>
      <path d="M-7-1v2M6-1v2m-9 1q3 4 6 0" />
    </g>
  </svg>;
}

function Speaker({ person, role, active }: { person: Character; role: 'lamp' | 'cup'; active: boolean }) {
  const src = imageUrl(person.image_path);
  // The offline mock SVG contains only the name already printed on the desk.
  const placeholder = process.env.NEXT_PUBLIC_OFFLINE_PREVIEW === 'true' && src?.endsWith('.svg');
  return <div className={styles.person} data-speaking={active}>
    <div className={styles.portrait}>
      <DeskIcon role={role} />
      {src && !placeholder && <PrivateImage src={src} alt="" retryable={false} />}
    </div>
    <span title={person.name}>{person.name}</span>
  </div>;
}

export default function DeskConversation({ spaceId, residents, panelRef }: {
  spaceId: string; residents: Character[]; panelRef?: (panel: HTMLElement | null) => void;
}) {
  const [pair, setPair] = useState<Pair | null>(null);
  const [phase, setPhase] = useState<Phase>('checking');
  const [stance, setStance] = useState<Stance | null>(null);
  const options = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLButtonElement>(null);
  const [session] = useState(getToken);
  const pending = useRef<AbortController | null>(null);
  const enough = residents.length >= 2;
  const waiting = phase === 'cup' || phase === 'choosing';
  const closing = phase === 'responding' || phase === 'lampReply' || phase === 'cupReply';
  const playing = phase === 'starting' || phase === 'lamp' || waiting || closing;
  const reply = stance ?? listening;
  const speaker = phase === 'lamp' || phase === 'lampReply' ? 'lamp'
    : phase === 'cup' || phase === 'cupReply' ? 'cup' : null;

  useEffect(() => {
    if (waiting && (control.current === document.activeElement || phase === 'choosing' || document.activeElement === document.body)) {
      options.current?.focus({ preventScroll: true });
    }
    if (phase === 'responding') control.current?.focus({ preventScroll: true });
    if (waiting && options.current && control.current && control.current.getBoundingClientRect().top < window.innerHeight &&
        options.current.getBoundingClientRect().top > 0) {
      options.current.scrollIntoView?.({ block: 'nearest' });
    }
  }, [phase, waiting]);

  useEffect(() => {
    function interrupt(event: Event) {
      const signedOut = getToken() !== session;
      if (!signedOut && !document.hidden && event.type !== 'pagehide') return;
      if (signedOut) {
        pending.current?.abort();
        setStance(null);
        setPair(null);
        setPhase('signedOut');
      } else if (playing) {
        pending.current?.abort();
        setStance(null);
        setPhase('stopped');
      }
    }
    window.addEventListener('pagehide', interrupt);
    document.addEventListener('visibilitychange', interrupt);
    window.addEventListener(AUTH_CHANGED, interrupt);
    window.addEventListener('storage', interrupt);
    return () => {
      window.removeEventListener('pagehide', interrupt);
      document.removeEventListener('visibilitychange', interrupt);
      window.removeEventListener(AUTH_CHANGED, interrupt);
      window.removeEventListener('storage', interrupt);
    };
  }, [session, playing]);

  useEffect(() => {
    const nextPhase = nextSpeaker[phase];
    if (!enough || !session || (!nextPhase && phase !== 'checking' && phase !== 'cupReply')) return;
    const controller = new AbortController();
    pending.current = controller;
    const current = () => !controller.signal.aborted && getToken() === session && (phase === 'checking' || !document.hidden);
    async function check() {
      try {
        const next = await api.living.deskPair(spaceId, controller.signal);
        if (!current()) return;
        if (phase === 'checking') {
          setPair(next);
          setPhase('ready');
          return;
        }
        if (!next || next.version !== pair?.version || next.lamp !== pair.lamp || next.cup !== pair.cup) {
          setPair(null);
          setPhase('changed');
          return;
        }
        if (nextPhase) setPhase(nextPhase);
      } catch {
        if (current()) setPhase('error');
      }
    }
    // No timer or request while the reader decides. Recheck before every line.
    let timer: number | undefined;
    if (phase === 'cupReply') timer = window.setTimeout(() => { if (current()) setPhase('done'); }, 5000);
    else if (phase === 'lamp' || phase === 'lampReply') timer = window.setTimeout(() => { if (current()) void check(); }, 4200);
    else void check();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [phase, spaceId, session, enough, pair]);

  if (!session || phase === 'signedOut' || (enough && phase === 'checking')) return null;
  const lamp = residents.find(c => c.id === pair?.lamp);
  const cup = residents.find(c => c.id === pair?.cup);
  const helper = lamp ?? residents[0];
  const tidy = helper && !playing && <DeskTidy key={`${spaceId}:${helper.id}:${helper.created_at}`}
    spaceId={spaceId} person={helper} session={session} />;
  if (phase === 'error' || phase === 'changed') return <div className={styles.note} role="status" ref={panelRef} tabIndex={-1}>
    {phase === 'changed' ? '在场伙伴变了，这次先聊到这里。' : '暂时没能确认谁在书桌旁。'}
    <button type="button" className="text-button" onClick={() => setPhase('checking')}>重新核对</button>
    {tidy}
  </div>;
  if (!lamp || !cup) return <section className={styles.note} aria-label="书桌角" ref={helper ? panelRef : undefined} tabIndex={-1}>
    <BookOpen size={17} aria-hidden /><strong>书桌角</strong>{tidy}
    <span>台灯和水杯伙伴都搬进来后，重新打开场景就能听它们聊两句。</span>
  </section>;

  function toggle() {
    pending.current?.abort();
    setStance(null);
    setPhase(playing ? 'stopped' : 'starting');
  }
  function respond(choice: Stance | null) {
    setStance(choice);
    setPhase('responding');
  }
  return <section className={styles.corner} aria-label="书桌角" ref={panelRef} tabIndex={-1}>
    <div className={styles.desk} aria-hidden="true">
      <Speaker person={lamp} role="lamp" active={speaker === 'lamp'} />
      <div className={styles.book} />
      <Speaker person={cup} role="cup" active={speaker === 'cup'} />
    </div>
    <div className={styles.copy}>
      <div className={styles.heading}><strong>书桌角</strong><span>预设台词 · {phase === 'done' ? '本轮结束' : closing ? '最后两句' : '可以加入'}</span></div>
      <div aria-live="polite" aria-atomic="true">
        {closing && stance && <p className={styles.mine}><strong>我</strong> {stance.say}</p>}
        {speaker ? <div className={styles.bubble}>
          <strong>{speaker === 'lamp' ? lamp.name : cup.name}</strong>{' '}{(closing ? reply : lines)[speaker]}
        </div> : phase === 'responding' ? <p>等它们接话…</p>
        : phase === 'choosing' ? <h3>要不要再熬十分钟？</h3>
        : phase === 'done' ? <div className={styles.recap}>
          <p><strong>{lamp.name}</strong> {lines.lamp}</p>
          <p><strong>{cup.name}</strong> {lines.cup}</p>
          {stance && <p className={styles.mine}><strong>我</strong> {stance.say}</p>}
          <p><strong>{lamp.name}</strong> {reply.lamp}</p>
          <p><strong>{cup.name}</strong> {reply.cup}</p>
        </div> : <><h3>要不要再熬十分钟？</h3>
          <p>{phase === 'starting' ? '看看谁在书桌旁…' : phase === 'stopped' ? '先聊到这里。' :
            `${lamp.name}和${cup.name}各有主意。`}</p></>}
      </div>
    </div>
    <div className={styles.actions}>
      <button ref={control} type="button" className={styles.control} data-playing={playing}
        onClick={event => { if (event.detail < 2) toggle(); }}>
        {playing ? <Square size={14} aria-hidden /> : <MessagesSquare size={17} aria-hidden />}
        {playing ? '到这儿吧' : phase === 'done' || phase === 'stopped' ? '再听一次' : '听它们聊两句'}
      </button>
      {tidy}
    </div>
    {waiting && <div ref={options} className={styles.options} role="group" tabIndex={-1}
      aria-label={phase === 'cup' ? '接下来怎么聊' : '选一句加入'}>
      {phase === 'cup' ? <>
        <button type="button" className={styles.join} onClick={() => setPhase('choosing')}>
          <MessagesSquare size={16} aria-hidden />我也说一句
        </button>
        <button type="button" onClick={() => respond(null)}>继续旁听</button>
      </> : <>
        <div className={styles.prompt}>
          <strong>选一句加入</strong>
          <button type="button" onClick={() => setPhase('cup')}><ChevronLeft size={16} aria-hidden />返回</button>
        </div>
        {stances.map(choice => <button type="button" key={choice.say}
          onClick={event => { if (event.detail < 2) respond(choice); }}>{choice.say}</button>)}
      </>}
    </div>}
  </section>;
}
