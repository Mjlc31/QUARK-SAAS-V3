import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, MessageCircle, MessageSquare, Search } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import { readRows } from '../lib/db';
import { formatPhone, whatsappUrl } from '../lib/format';
import { LoadError } from '../components/LoadError';
import { SkeletonPage } from '../components/SkeletonLoader';

interface Message {
  id: string;
  chat_id: string | null;
  chat_name: string | null;
  body: string | null;
  from_me: boolean | null;
  is_group: boolean | null;
  timestamp: number;
}

interface Chat {
  id: string;
  name: string;
  /** Vazio em grupo: não há número para abrir. */
  phone: string;
  messages: Message[];
}

const QUICK_REPLIES = [
  { label: 'Simulação', text: 'Olá! Posso preparar uma simulação de economia com energia solar para você. Qual é o valor médio da sua conta de luz?' },
  { label: 'Visita', text: 'Que tal agendarmos uma visita técnica gratuita? Qual o melhor dia e horário para você?' },
  { label: 'Follow-up', text: 'Oi! Conseguiu ver a proposta? Ficou alguma dúvida que eu possa esclarecer?' },
];

const when = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const last = (chat: Chat) => chat.messages[chat.messages.length - 1];

function groupChats(newestFirst: Message[]): Chat[] {
  const chats = new Map<string, Chat>();
  for (const m of newestFirst) {
    if (!m.chat_id) continue;
    const phone = m.is_group || m.chat_id.endsWith('@g.us') ? '' : m.chat_id.split('@')[0];
    const chat = chats.get(m.chat_id) ?? { id: m.chat_id, name: m.chat_name || formatPhone(phone.replace(/^55/, '')) || 'Grupo', phone, messages: [] };
    chat.messages.unshift(m);
    chats.set(m.chat_id, chat);
  }
  return [...chats.values()];
}

const Conversations: React.FC = () => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [reply, setReply] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['whatsapp_messages'],
    queryFn: () =>
      readRows<Message>(
        supabase
          .from('whatsapp_messages')
          .select('id, chat_id, chat_name, body, from_me, is_group, timestamp')
          .order('timestamp', { ascending: false })
          .limit(1000),
      ),
  });

  useEffect(() => {
    try {
      localStorage.removeItem('quark_chats_cache'); // guardava conversas inventadas
    } catch {
      /* navegador sem armazenamento */
    }
    const channel = supabase
      .channel('whatsapp_messages')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'whatsapp_messages' }, () => refetch())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [refetch]);

  const chats = useMemo(() => groupChats(data ?? []), [data]);
  const selected = chats.find((c) => c.id === selectedId) ?? null;
  const q = search.trim().toLowerCase();
  const shown = chats.filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q.replace(/\D/g, '') || '§'));

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [selectedId, selected?.messages.length]);

  if (isError) return <LoadError what="as conversas" onRetry={refetch} />;
  if (isLoading) return <SkeletonPage />;

  return (
    <div className="space-y-4">
      <div className={selected ? 'max-md:hidden' : ''}>
        <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">WhatsApp</h2>
        <p role="note" className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          Nenhum número conectado ao sistema. Mensagens novas não chegam aqui
          {chats.length ? `; a última registrada é de ${when(last(chats[0]).timestamp)}` : ''}. Responder abre o WhatsApp do seu aparelho.
        </p>
      </div>

      {chats.length === 0 ? (
        <div className="rounded-2xl border border-white/5 p-10 text-center">
          <MessageSquare size={32} className="mx-auto mb-3 text-zinc-600" />
          <p className="text-sm text-zinc-400">Nenhuma conversa registrada.</p>
        </div>
      ) : (
        <div
          className={`flex overflow-hidden rounded-2xl border border-white/5 bg-zinc-950/60 md:h-[calc(100dvh-16rem)] md:min-h-[26rem] ${
            // no celular a conversa ocupa o espaço entre o cabeçalho e a barra de baixo (as margens do <main>)
            selected ? 'max-md:h-[calc(100dvh-10.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]' : ''
          }`}
        >
          <div className={`w-full shrink-0 flex-col border-r border-white/5 md:flex md:w-80 ${selected ? 'hidden' : 'flex'}`}>
            <div className="relative border-b border-white/5 p-3">
              <Search className="absolute top-1/2 left-6 -translate-y-1/2 text-zinc-500" size={16} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome ou número"
                className="h-11 w-full rounded-xl border border-white/10 bg-black/40 pr-3 pl-9 text-sm text-white outline-none focus:border-lime-500"
              />
            </div>
            <ul className="flex-1 overflow-y-auto">
              {shown.map((chat) => (
                <li key={chat.id}>
                  <button
                    onClick={() => {
                      setSelectedId(chat.id);
                      setReply('');
                    }}
                    className={`w-full border-b border-white/5 p-3 text-left transition ${selectedId === chat.id ? 'bg-lime-500/10' : 'hover:bg-white/5'}`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-white">{chat.name}</span>
                      <span className="shrink-0 text-xs text-zinc-500">{when(last(chat).timestamp)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-zinc-400">{last(chat).body}</span>
                  </button>
                </li>
              ))}
              {shown.length === 0 && <li className="p-6 text-center text-sm text-zinc-400">Nenhuma conversa encontrada.</li>}
            </ul>
          </div>

          <div className={`min-w-0 flex-1 flex-col md:flex ${selected ? 'flex' : 'hidden'}`}>
            {!selected ? (
              <p className="m-auto p-6 text-sm text-zinc-400">Escolha uma conversa para ver o histórico.</p>
            ) : (
              <>
                <header className="flex items-center gap-2 border-b border-white/5 p-3">
                  <button onClick={() => setSelectedId(null)} aria-label="Voltar para a lista" className="grid h-11 w-11 place-items-center rounded-lg text-zinc-300 md:hidden">
                    <ArrowLeft size={20} />
                  </button>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">{selected.name}</p>
                    {selected.phone && <p className="text-xs text-zinc-400">{formatPhone(selected.phone.replace(/^55/, ''))}</p>}
                  </div>
                </header>
                <div className="flex-1 space-y-2 overflow-y-auto p-4">
                  {selected.messages.map((m) => (
                    <div key={m.id} className={`w-fit max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${m.from_me ? 'ml-auto bg-emerald-600/25 text-emerald-50' : 'bg-zinc-800 text-zinc-100'}`}>
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      <p className="mt-1 text-right text-[11px] text-zinc-400">{when(m.timestamp)}</p>
                    </div>
                  ))}
                  <div ref={endRef} />
                </div>
                {selected.phone && (
                  <footer className="space-y-2 border-t border-white/5 p-3">
                    <div className="flex gap-2 overflow-x-auto">
                      {QUICK_REPLIES.map((r) => (
                        <button key={r.label} onClick={() => setReply(r.text)} className="min-h-11 shrink-0 rounded-xl bg-white/5 px-3.5 text-sm text-zinc-200 hover:bg-white/10 md:min-h-9">
                          {r.label}
                        </button>
                      ))}
                    </div>
                    <textarea
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      rows={2}
                      aria-label="Resposta"
                      placeholder="Escreva a resposta"
                      className="w-full resize-none rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-lime-500"
                    />
                    <a
                      href={whatsappUrl(selected.phone, reply.trim() || undefined)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-bold text-zinc-950 hover:bg-emerald-400"
                    >
                      <MessageCircle size={18} /> Abrir no WhatsApp
                    </a>
                  </footer>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Conversations;
