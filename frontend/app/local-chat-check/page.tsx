'use client';
import { useEffect, useRef, useState } from 'react';
import Companion from '@/components/companion';
import { api } from '@/lib/api';
import type { Character, Message } from '@/lib/contracts';

// Local-only acceptance harness; never included in a release archive.
export default function LocalChatCheck() {
  const [ready, setReady] = useState(false), [failure, setFailure] = useState(false);
  const fail = useRef(false);
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') return;
    const id = 88018;
    const character: Character = { id, name: '本地小黑包', persona: '只用于滚轮和输入框验收的合成伙伴', opening_line: '你好，来试试滚轮吧。', image_path: null, status: 'ready', created_at: '' };
    const messages: Message[] = Array.from({ length: 40 }, (_, index) => ({ id: index + 1, role: index % 2 ? 'assistant' : 'user', content: `第 ${index + 1} 条本地历史记录。这里只使用预设数据，不连接线上账号，也不调用模型。`, created_at: '2026-10-29T10:00:00Z' }));
    const originals = { character: api.character, messages: api.messages, scene: api.scene, characterOverview: api.characterOverview };
    const transport = window.fetch;
    api.character = async () => character;
    api.messages = async () => [...messages];
    api.scene = async () => { throw new Error('本地合成伙伴尚未选择住处'); };
    api.characterOverview = async () => [];
    window.fetch = async (input, options) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!url.endsWith(`/api/v1/characters/${id}/chat`)) throw new Error('本地验收禁止真实网络请求');
      if (fail.current) return new Response(JSON.stringify({ error: { code: 'test_rejection', message: '本地模拟发送失败' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      const { message } = JSON.parse(String(options?.body));
      const answer: Message = { id: messages.length + 2, role: 'assistant', content: '', created_at: '2026-10-29T10:00:00Z' };
      const encoder = new TextEncoder(); let timer: ReturnType<typeof setInterval>;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          let n = 0;
          timer = setInterval(() => {
            if (n++ < 48) {
              const delta = '这是本地预设回复，向上查看历史时画面应该保持原位。\n'; answer.content += delta;
              controller.enqueue(encoder.encode(`event: chunk\ndata: ${JSON.stringify({ delta })}\n\n`));
            } else {
              clearInterval(timer);
              messages.push({ id: answer.id - 1, role: 'user', content: message, created_at: '' }, answer);
              controller.enqueue(encoder.encode(`event: done\ndata: ${JSON.stringify({ message: answer, proposal: null })}\n\n`));
              controller.close();
            }
          }, 250);
        },
        cancel() { clearInterval(timer); },
      });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    };
    setReady(true);
    return () => { Object.assign(api, originals); window.fetch = transport; };
  }, []);
  return <>
    <div className="shell" style={{ paddingTop: 20 }}>
      <strong>本地聊天验收 · 合成数据 · 不调用 AI · 不连接线上账号</strong>
      <button onClick={() => { fail.current = !failure; setFailure(!failure); }}>{failure ? '当前：模拟失败' : '当前：模拟成功（12秒预设回复）'}</button>
    </div>
    {ready && <Companion id={88018} />}
  </>;
}
