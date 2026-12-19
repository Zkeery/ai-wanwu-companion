'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronUp, Star } from 'lucide-react';
import { api, errorText } from '@/lib/api';
import { AUTH_CHANGED, getToken } from '@/lib/auth';
import { pendingChat } from '@/lib/chat-recovery';
import { inspectText } from '@/lib/input-limits';
import { watchStoryChange } from '@/lib/story-change';
import { sendChat } from '@/lib/stream';
import type { Character, LivingSpace, Message } from '@/lib/contracts';
import { Modal } from './common';

type Props = { companion: Character; spaceId?: string; onContinued?: () => void };

export function FavoriteDialog({ companion, spaceId, line, close, onContinued }: Props & {
  line: Message; close: () => void;
}) {
  const router = useRouter();
  const id = companion.id;
  const [verified, setVerified] = useState<Message | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState(() => !!pendingChat(id));
  const token = useRef(getToken());
  const request = useRef<AbortController | null>(null);
  const composing = useRef(false);
  const input = inspectText(text, 'message');
  const dismiss = useRef(close);
  useEffect(() => { dismiss.current = close; }, [close]);
  useEffect(() => {
    const c = new AbortController();
    const changed = () => {
      if (getToken() !== token.current || (document.hidden && !request.current)) dismiss.current();
    };
    window.addEventListener(AUTH_CHANGED, changed);
    window.addEventListener('storage', changed);
    document.addEventListener('visibilitychange', changed);
    async function verify() {
      const current = spaceId ? await api.sceneFavorite(id, spaceId, c.signal)
        : (await api.messages(id, c.signal)).find(m => m.id === line.id);
      if (c.signal.aborted || token.current !== getToken()) return;
      if (current?.id !== line.id || !current.favorite || current.favorite.starred_at !== line.favorite?.starred_at ||
          current.favorite.can_continue === false || (spaceId && current.favorite.space_id !== spaceId)) {
        setError('收藏或住处已变化，请重新选择原话。'); return;
      }
      setVerified(current);
    }
    void verify().catch(e => { if (!c.signal.aborted) setError(errorText(e)); });
    return () => {
      c.abort(); request.current?.abort();
      window.removeEventListener(AUTH_CHANGED, changed);
      window.removeEventListener('storage', changed);
      document.removeEventListener('visibilitychange', changed);
    };
  }, [id, spaceId, line.id, line.favorite?.starred_at]);

  function backToChat() {
    close();
    if (onContinued) onContinued();
    else router.push(`/companions/${id}?tab=chat`);
  }
  async function submit() {
    if (request.current || composing.current || !input.valid || !verified?.favorite || token.current !== getToken()) return;
    if (pendingChat(id)) { setPending(true); return; }
    const c = new AbortController();
    request.current = c; setSending(true); setError('');
    try {
      await sendChat(id, input.text, AbortSignal.any([c.signal, AbortSignal.timeout(180000)]), () => {}, {
        message_id: verified.id, starred_at: verified.favorite.starred_at, ...(spaceId ? { space_id: spaceId } : {}),
      });
      if (!c.signal.aborted && token.current === getToken()) backToChat();
    } catch (e) {
      if (!c.signal.aborted) {
        setError(errorText(e)); setPending(!!pendingChat(id));
        if (e instanceof Error && 'status' in e && (e.status === 409 || e.status === 404)) setVerified(null);
      }
    } finally {
      request.current = null;
      if (!c.signal.aborted) setSending(false);
    }
  }
  return <Modal title={`和${companion.name}接着聊`} close={() => { if (!request.current) close(); }}>
    {verified ? <>
      <blockquote className="continued-line"><strong>{verified.role === 'user' ? '我' : companion.name}说过</strong>
        <p>{verified.content}</p></blockquote>
      <label htmlFor="continue-text">这次想说的话</label>
      <textarea id="continue-text" rows={3} value={text} disabled={sending || pending}
        placeholder="比如，我试过了……" onChange={e => setText(e.target.value)}
        onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} />
      <p className="field-hint">原聊天草稿会保留。这里只聊这句话，不操作场景。<span>{input.count}/{input.limit}</span></p>
    </> : !error && <p role="status">正在核对原话…</p>}
    {(error || input.issue) && <p role="alert">{error || input.issue}</p>}
    {pending && <p>有一条消息等待核对，请回聊天查看结果。</p>}
    <div className="row end">
      <button onClick={close} disabled={sending}>取消</button>
      {pending ? <button className="primary" onClick={backToChat}>回聊天核对</button>
        : <button className="primary" disabled={!verified || sending || !input.valid} onClick={() => void submit()}>
          {sending ? '等伙伴回复…' : '发送'}</button>}
    </div>
  </Modal>;
}

export function SceneFavorite({ space, companion, onContinued }: Props & { space: LivingSpace }) {
  const [line, setLine] = useState<Message | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const id = companion.id;
  const spaceId = space.id;
  const allowed = space.mode === 'private' && space.resident_here === true && space.companion_id === String(id);
  useEffect(() => watchStoryChange(id, () => {
    setLine(null); setOpen(false); setVersion(v => v + 1);
  }), [id]);
  useEffect(() => {
    if (!allowed || !getToken()) return;
    const c = new AbortController();
    const token = getToken();
    const clear = () => { c.abort(); setLine(null); setOpen(false); };
    const changed = () => { if (token !== getToken()) clear(); };
    const visibility = () => {
      if (document.hidden) setLine(null);
      else setVersion(v => v + 1);
    };
    window.addEventListener(AUTH_CHANGED, changed);
    window.addEventListener('storage', changed);
    document.addEventListener('visibilitychange', visibility);
    api.sceneFavorite(id, spaceId, c.signal).then(value => {
      if (!c.signal.aborted && token === getToken() && !document.hidden) {
        setLine(value?.favorite?.space_id === spaceId ? value : null);
      }
    }).catch(() => { if (!c.signal.aborted) setLine(null); });
    return () => {
      c.abort();
      window.removeEventListener(AUTH_CHANGED, changed);
      window.removeEventListener('storage', changed);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [id, spaceId, allowed, version]);
  if (!allowed || line?.favorite?.space_id !== spaceId) return null;
  return <aside className="scene-favorite">
    <button aria-expanded={!collapsed} onClick={() => setCollapsed(v => !v)}>
      <Star size={16} />上次留了一句{collapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
    </button>
    {!collapsed && <><span>{line.role === 'user' ? '我' : companion.name}说过「{line.content}」</span>
      <button className="primary" onClick={() => setOpen(true)}>接着聊</button></>}
    {open && <FavoriteDialog companion={companion} line={line} spaceId={spaceId} onContinued={onContinued}
      close={() => { setOpen(false); setVersion(v => v + 1); }} />}
  </aside>;
}
