'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { getToken } from '@/lib/auth';
import type { Character, CharacterOverview } from '@/lib/contracts';
import { deskApi, samePartner, type DeskAction, type DeskRecord, type DeskState } from '@/lib/desk-tidy';
import { ChatDraftDialog } from './life-chat-draft';
import { Modal } from './common';
import styles from './desk-tidy.module.css';

type Props = { spaceId: string; person: Character; session: string };
type Item = '散纸' | '书';
type Place = '文件夹' | '桌角';
const destination: Record<Item, Place> = { 散纸: '文件夹', 书: '桌角' };

export default function DeskTidy(props: Props) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <button type="button" className={styles.entry} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Sparkles size={16} aria-hidden />一起收拾
    </button>
    {open && <Modal title="一起整理书桌" close={close}>
      <Tabletop {...props} close={close} />
    </Modal>}
  </>;
}

const dateLabel = (record: DeskRecord) => new Date(record.completed_at * 1000)
  .toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
const fact = '把散纸收进文件夹，又把书放到了桌角。';

function Tabletop({ spaceId, person, session, close }: Props & { close: () => void }) {
  const [desk, setDesk] = useState<DeskState | null>(null);
  const [people, setPeople] = useState<CharacterOverview[]>([]);
  const [selected, select] = useState<Item | null>(null);
  const [hint, setHint] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('正在读取书桌进度…');
  const [history, setHistory] = useState(false);
  const [before, setBefore] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [chat, setChat] = useState<DeskRecord | null>(null);
  const [reload, setReload] = useState(0);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    const current = () => !signal.aborted && getToken() === session;
    Promise.all([deskApi.read(spaceId, signal), api.characterOverview(signal)])
      .then(([saved, residents]) => {
        if (!current()) return;
        setDesk(saved);
        setPeople(residents);
        select(null);
        setHint('');
        setBefore(false);
        setConfirm(false);
        setProblem('');
      })
      .catch(() => { if (current()) setProblem('暂时无法读取书桌进度，请重新核对。'); })
      .finally(() => {
        if (current()) { pending.current = null; setBusy(''); }
      });
    return () => {
      controller.abort();
      pending.current?.abort();
    };
  }, [spaceId, session, reload]);

  const partner = desk?.partner ?? person;
  const resident = people.find(p => samePartner(p.character, partner));
  const here = resident?.character.status === 'ready' && resident.residence?.space_id === spaceId &&
    resident.residence.mode === 'shared' && resident.residence.scene_type === 'home' && !resident.gathering;
  const done = desk?.step === 2;
  const away = desk && !done && !here;
  const locked = !desk || !!busy || !!problem || !!away || done || confirm;
  const placed = { 散纸: !!desk?.step && !before, 书: done && !before };

  async function run(label: string, job: (signal: AbortSignal) => Promise<void>) {
    if (pending.current || getToken() !== session) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(label);
    try {
      await job(controller.signal);
    } catch {
      if (!controller.signal.aborted && getToken() === session) {
        setProblem('书桌状态待确认，请重新核对最新进度。');
      }
    } finally {
      if (!controller.signal.aborted && getToken() === session) {
        pending.current = null;
        setBusy('');
      }
    }
  }

  function save(action: DeskAction) {
    if (!desk || problem) return;
    const placing = action === 'paper' || action === 'book';
    void run('正在保存书桌进度…', async signal => {
      const saved = await deskApi.save(spaceId, signal, action, desk.revision, placing ? partner : null);
      if (signal.aborted || getToken() !== session) return;
      setDesk(saved);
      select(null);
      setHint('');
      setConfirm(false);
      setBefore(false);
    });
  }

  function older() {
    const last = desk?.records.at(-1);
    if (!desk || !last) return;
    void run('正在读取更早的记录…', async signal => {
      const page = await deskApi.read(spaceId, signal, last.revision);
      if (signal.aborted || getToken() !== session) return;
      if (page.revision !== desk.revision) throw new Error('进度已更新');
      setDesk({ ...desk, records: [...desk.records, ...page.records], more: page.more });
    });
  }

  function continueChat(record: DeskRecord) {
    void run('正在核对伙伴…', async signal => {
      const residents = await api.characterOverview(signal);
      if (signal.aborted || getToken() !== session) return;
      setPeople(residents);
      if (residents.some(p => samePartner(p.character, record.partner) && p.character.status === 'ready')) {
        setChat(record);
      }
    });
  }

  function chatButton(record: DeskRecord) {
    const original = people.find(p => samePartner(p.character, record.partner) && p.character.status === 'ready');
    return original ? <button type="button" className={styles.entry} disabled={!!busy || !!problem}
      onClick={() => continueChat(record)}>聊聊这件小事</button> : <span>原伙伴暂时无法续聊</span>;
  }

  function pick(item: Item) {
    if (item === '书' && !placed.散纸) {
      setHint('先把散纸放进文件夹，再来搬书吧。');
      return;
    }
    setHint('');
    select(item === selected ? null : item);
  }

  function place(at: Place) {
    if (!selected) {
      setHint(placed.散纸 ? '先点一下书，再点桌角。' : '先点一下散纸，再点文件夹。');
    } else if (destination[selected] !== at) {
      setHint('散纸放进文件夹就不会飞走啦。');
    } else {
      setHint('');
      save(selected === '散纸' ? 'paper' : 'book');
    }
  }

  const line = busy || problem || (away ? '伙伴暂时不在这里，等它回来再一起收拾吧。' : hint ||
    (done ? before ? '这是整理前的样子，进度不会改变。' : '两件都归位啦！这张小书桌收拾好了。'
      : selected === '散纸' ? '拿好啦，点一下左上方的文件夹。'
      : selected === '书' ? '最后一步，点右上方的桌角。'
      : placed.散纸 ? '纸收好了！点书，再点桌角。'
      : '先给书腾个地方吧。点散纸，再点文件夹。'));

  function retry() {
    setBusy('正在核对最新进度…');
    setReload(n => n + 1);
  }

  return <div className={styles.task}>
    <div className={styles.toolbar}>
      <button type="button" className={styles.link} disabled={!!busy} onClick={() => setHistory(!history)}>
        <BookOpen size={16} aria-hidden />{history ? '回到书桌' : '生活记录'}
      </button>
      <span>{history ? '仅自己可见' : busy || problem ? '' : desk?.step ? '进度已保存' : '归位后自动保存'}</span>
    </div>
    {history ? <>
      <strong>一起整理书桌 · 生活记录</strong>
      {(busy || problem) && <span role="status">{busy || problem}</span>}
      {desk && !desk.records.length && <p>两件都归位后，会在这里记下这件小事。</p>}
      {desk?.records.map(record => {
        const name = people.find(p => samePartner(p.character, record.partner))?.character.name;
        return <article className={styles.record} key={record.revision}>
          <time dateTime={new Date(record.completed_at * 1000).toISOString()}>{dateLabel(record)}（上海时间）</time>
          <strong>和{name ?? '原伙伴'}一起整理了书桌</strong>
          <span>{fact}</span>
          {chatButton(record)}
        </article>;
      })}
      {desk?.more && <button className={styles.link} type="button" disabled={!!busy || !!problem}
        onClick={older}>更早的记录</button>}
    </> : <>
      <div className={styles.tip} role="status" aria-atomic="true">
        <strong>{resident?.character.name ?? (desk?.partner ? '书桌角' : person.name)}</strong>
        {desk && <b>{before ? '整理前' : `已归位 ${desk.step} / 2`}</b>}
        <span>{line}</span>
      </div>
      {desk && <DeskBoard {...{placed, selected, locked, pick, place}} busy={!!busy}
        result={done && !before ? '已记入生活记录' : undefined}/>}
    </>}
    {(problem || (!history && away)) && <button className={styles.entry} disabled={!!busy}
      type="button" onClick={retry}>重新核对</button>}
    {!history && done && desk && <div className={styles.toolbar}>
      <button type="button" className={styles.link} onClick={() => setBefore(!before)}>
        {before ? '看整理后' : '看整理前'}
      </button>
      {chatButton(desk.records[0])}
    </div>}
    {!history && confirm && !problem ? <div className={styles.confirm}>
      <span>放弃本次进度？散纸会回到原位，以前的记录会保留。</span>
      <button type="button" className={styles.link} disabled={!!busy} onClick={() => setConfirm(false)}>继续整理</button>
      <button type="button" className={styles.entry} disabled={!!busy} onClick={() => save('abandon')}>确认放弃</button>
    </div> : <div className={styles.footer}>
      {!history && desk?.step === 1 && !problem ? <button type="button" className={styles.link} disabled={!!busy}
        onClick={() => setConfirm(true)}>放弃本次</button>
        : !history && done && !problem ? <button type="button" className={styles.link} disabled={!!busy}
          onClick={() => save('restart')}>再整理一次</button> : <span />}
      <button type="button" className={styles.entry} onClick={close}>返回庭院</button>
    </div>}
    {chat && <ChatDraftDialog companionId={chat.partner.id} close={() => setChat(null)}
      initialDraft={`想和你聊聊这条生活记录：\n${dateLabel(chat)}（上海时间） · 家庭庭院\n我们一起整理了小书桌，${fact}腾出来的地方，你想放点什么？`} />}
  </div>;
}

function Drawing({ kind, filled }: { kind: Place | Item; filled?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 120 88" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
    {kind === '文件夹' ? <g stroke="#276961">
      <path fill="#429e92" d="M13 73V16Q13 10 19 10H48L58 19H101Q107 19 107 25V73Z" />
      {filled && <g fill="#fffdf0" stroke="#93795e">
        <rect x="19" y="17" width="78" height="48" rx="3" transform="rotate(-5 58 41)" />
        <rect x="23" y="20" width="80" height="48" rx="3" transform="rotate(4 63 44)" />
      </g>}
      <path fill="#80d6be" d="M8 36Q7 31 13 31H107Q113 31 112 36L107 72Q106 78 100 78H20Q14 78 13 72Z" />
      <path stroke="#c3f6d9" d="M14 35H106" />
      <rect x="23" y="43" width="37" height="15" rx="3" fill="#fff4cc" />
      <path d="M30 50H52" />
    </g> : kind === '桌角' ? <g stroke="#996033" fill="#fff6dc66">
      <rect x="25" y="6" width="70" height="76" rx="8" strokeDasharray="5 5" />
      <path d="M85 14H103V32M52 44H68M60 36V52" fill="none" strokeWidth="3" />
    </g> : kind === '散纸' ? <g stroke="#a9744d" fill="#fff9df">
      <rect x="24" y="14" width="68" height="64" rx="3" transform="rotate(10 58 46)" />
      <g transform="rotate(-12 58 44)">
        <path fill="#fffef4" d="M25 10H79L94 25V76H25Z" />
        <path d="M79 10V25H94" fill="#ffdb9c" />
        <path stroke="#95b7b8" d="M37 34H78M37 44H81M37 54H68" />
        <path stroke="#cf5f47" fill="none" strokeWidth="3" d="M37 18V10A5 5 0 0 1 47 10V23A3 3 0 0 1 41 23V12" />
      </g>
    </g> : <g stroke="#774333" transform={filled ? undefined : 'rotate(11 60 44)'}>
      <rect x="29" y="13" width="65" height="66" rx="6" fill="#b15337" />
      <path d="M89 65V75H35Q27 70 35 65Z" fill="#fff1cb" />
      <path d="M69 68V84L75 79L81 84V68" fill="#529c9f" />
      <path d="M29 70V13Q29 7 36 7H91Q94 7 94 11V64H36Q29 64 29 70Z" fill="#ed805a" />
      <path d="M40 8V63" />
      <path fill="#ffe5a5" d="M66 19L70 31L81 35L70 39L66 51L62 39L51 35L62 31Z" />
    </g>}
  </svg>;
}

export function DeskBoard({placed,selected,locked,pick,place,busy,result}:{
  placed:Record<Item,boolean>;selected:Item|null;locked:boolean;busy:boolean;result?:string;
  pick:(item:Item)=>void;place:(at:Place)=>void;
}){
  function slot(at: Place, item: Item) {
    const filled = placed[item];
    return <button type="button" className={styles.prop} aria-label={at} disabled={locked || filled}
      data-target={selected === item} onClick={() => place(at)}>
      <Drawing kind={filled && at === '桌角' ? '书' : at} filled={filled} />
      <span>{filled && <Check size={15} aria-hidden />}{filled ? item + '已归位' : at}</span>
    </button>;
  }

  function loose(item: Item) {
    return placed[item] ? <div aria-hidden /> :
      <button type="button" className={styles.prop} aria-pressed={selected === item} disabled={locked}
        onClick={() => pick(item)}>
        <Drawing kind={item} /><span>{item}</span>
      </button>;
  }

  return <div className={styles.board} role="group" aria-label="小书桌" aria-busy={busy}>
    {slot('文件夹', '散纸')}{slot('桌角', '书')}
    {loose('散纸')}{loose('书')}
    {result && <div className={styles.clear}><Sparkles aria-hidden />{result}</div>}
  </div>;
}
