import React, { useState, useEffect, useRef } from 'react';
import { RefreshCw, MessageSquare, Search, Paperclip, Send, User as UserIcon, Zap, ShieldCheck, PauseCircle, PlayCircle, PowerOff, Bot, MapPin, TrendingUp, ArrowLeft, X, QrCode, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabaseClient';

export interface ChatMessage {
    id: string;
    body: string;
    from: string;
    to: string;
    fromMe: boolean;
    timestamp: number;
    chatName?: string;
}

export interface ChatItem {
    id: string;
    name: string;
    phone: string;
    lastMsg: string;
    time: string;
    unread: number;
    tag: string;
    tagColor: string;
    messages: ChatMessage[];
}

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001';

const Conversations: React.FC = () => {
    const messagesEndRef = useRef<HTMLDivElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const [selectedChat, setSelectedChat] = useState<string | null>(null);
    const [chats, setChats] = useState<ChatItem[]>([]);

    useEffect(() => {
        const fetchChats = async () => {
            try {
                const timeoutPromise = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000));
                const fetchPromise = supabase
                    .from('whatsapp_messages')
                    .select('*')
                    .order('timestamp', { ascending: true });

                const { data, error } = await Promise.race([fetchPromise, timeoutPromise]) as any;
                
                if (error) throw error;
                if (!data || data.length === 0) throw new Error("No remote messages");

                const chatMap = new Map<string, ChatItem>();

                data.forEach((msg: any) => {
                    const chatId = msg.chat_id;
                    if (!chatId) return;

                    const isMe = msg.from_me;
                    const name = msg.chat_name || chatId.split('@')[0];

                    if (!chatMap.has(chatId)) {
                        chatMap.set(chatId, {
                            id: chatId,
                            name: name,
                            phone: chatId.split('@')[0],
                            lastMsg: msg.body,
                            time: new Date(msg.timestamp * 1000).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
                            unread: 0,
                            tag: 'Lead',
                            tagColor: 'bg-blue-500/20 text-blue-400',
                            messages: []
                        });
                    }

                    const chat = chatMap.get(chatId)!;
                    chat.lastMsg = msg.body;
                    chat.time = new Date(msg.timestamp * 1000).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
                    chat.messages.push({
                        id: msg.id,
                        body: msg.body,
                        from: msg.from_user,
                        to: msg.to_user,
                        fromMe: isMe,
                        timestamp: msg.timestamp,
                        chatName: name
                    });
                });

                const getChatTimestamp = (c: ChatItem) => (c.messages.length > 0 ? c.messages[c.messages.length - 1].timestamp : 0);
                const loaded = Array.from(chatMap.values()).sort((a, b) => getChatTimestamp(b) - getChatTimestamp(a));
                setChats(loaded);
                try { localStorage.setItem('quark_chats_cache', JSON.stringify(loaded)); } catch (_) {}
            } catch (err) {
                console.warn("WhatsApp: Carregando conversas do cache/demonstração offline:", err);
                const localStr = localStorage.getItem('quark_chats_cache');
                if (localStr) {
                    try {
                        const parsed = JSON.parse(localStr);
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            setChats(parsed);
                            return;
                        }
                    } catch (_) {}
                }
                const sampleChats: ChatItem[] = [
                    {
                        id: '5582988887777@s.whatsapp.net',
                        name: 'Clínica Médica Teste',
                        phone: '5582988887777',
                        lastMsg: 'Boa tarde! Gostaria de receber uma simulação para a clínica.',
                        time: '14:32',
                        unread: 1,
                        tag: 'Qualificado',
                        tagColor: 'bg-yellow-500/20 text-yellow-400',
                        messages: [
                            {
                                id: 'm1',
                                body: 'Olá! Vi o anúncio da Quark Energia sobre redução de até 95% na conta de luz.',
                                from: '5582988887777',
                                to: 'me',
                                fromMe: false,
                                timestamp: Math.floor(Date.now() / 1000) - 3600,
                                chatName: 'Clínica Médica Teste'
                            },
                            {
                                id: 'm2',
                                body: 'Olá Dr.! Prazer falar com você. Sou o consultor da Quark Energia. Qual é o valor médio da sua conta de luz na clínica?',
                                from: 'me',
                                to: '5582988887777',
                                fromMe: true,
                                timestamp: Math.floor(Date.now() / 1000) - 3000,
                                chatName: 'Clínica Médica Teste'
                            },
                            {
                                id: 'm3',
                                body: 'Nossa conta gira em torno de R$ 2.400 por mês. Temos ar-condicionado em todos os consultórios.',
                                from: '5582988887777',
                                to: 'me',
                                fromMe: false,
                                timestamp: Math.floor(Date.now() / 1000) - 1800,
                                chatName: 'Clínica Médica Teste'
                            },
                            {
                                id: 'm4',
                                body: 'Boa tarde! Gostaria de receber uma simulação para a clínica.',
                                from: '5582988887777',
                                to: 'me',
                                fromMe: false,
                                timestamp: Math.floor(Date.now() / 1000) - 600,
                                chatName: 'Clínica Médica Teste'
                            }
                        ]
                    },
                    {
                        id: '5582991112222@s.whatsapp.net',
                        name: 'Academia Elitech Fit',
                        phone: '5582991112222',
                        lastMsg: 'A proposta já foi aprovada pela diretoria!',
                        time: '11:15',
                        unread: 0,
                        tag: 'Proposta',
                        tagColor: 'bg-purple-500/20 text-purple-400',
                        messages: [
                            {
                                id: 'm5',
                                body: 'Oi consultor, recebemos o link da proposta solar.',
                                from: '5582991112222',
                                to: 'me',
                                fromMe: false,
                                timestamp: Math.floor(Date.now() / 1000) - 7200,
                                chatName: 'Academia Elitech Fit'
                            },
                            {
                                id: 'm6',
                                body: 'A proposta já foi aprovada pela diretoria!',
                                from: '5582991112222',
                                to: 'me',
                                fromMe: false,
                                timestamp: Math.floor(Date.now() / 1000) - 5400,
                                chatName: 'Academia Elitech Fit'
                            }
                        ]
                    }
                ];
                setChats(sampleChats);
                try { localStorage.setItem('quark_chats_cache', JSON.stringify(sampleChats)); } catch (_) {}
            }
        };

        fetchChats();

        const subscription = supabase
            .channel('whatsapp_messages')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'whatsapp_messages' }, payload => {
                const msg = payload.new;
                setChats(prev => {
                    const chatId = msg.chat_id;
                    if (!chatId) return prev;
                    const existingChatIndex = prev.findIndex(c => c.id === chatId);
                    const newMsg = {
                        id: msg.id,
                        body: msg.body,
                        from: msg.from_user,
                        to: msg.to_user,
                        fromMe: msg.from_me,
                        timestamp: msg.timestamp,
                        chatName: msg.chat_name || chatId.split('@')[0]
                    };
                    
                    if (existingChatIndex >= 0) {
                        const newChats = [...prev];
                        const chat = { ...newChats[existingChatIndex] };
                        const alreadyExists = chat.messages.some(
                            m => m.id === newMsg.id || (m.body === newMsg.body && Math.abs(m.timestamp - newMsg.timestamp) < 5)
                        );
                        if (alreadyExists) return prev;
                        chat.messages = [...chat.messages, newMsg];
                        chat.lastMsg = msg.body;
                        chat.time = new Date(msg.timestamp * 1000).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
                        chat.unread = selectedChat === chatId ? 0 : chat.unread + 1;
                        newChats[existingChatIndex] = chat;
                        return newChats.sort((a, b) => (b.messages[b.messages.length - 1]?.timestamp || 0) - (a.messages[a.messages.length - 1]?.timestamp || 0));

                    } else {
                        const newChat = {
                            id: chatId,
                            name: msg.chat_name || chatId.split('@')[0],
                            phone: chatId.split('@')[0],
                            lastMsg: msg.body,
                            time: new Date(msg.timestamp * 1000).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
                            unread: 1,
                            tag: 'Novo',
                            tagColor: 'bg-green-500/20 text-green-400',
                            messages: [newMsg]
                        };
                        return [newChat, ...prev];
                    }
                });
            })
            .subscribe();

        return () => {
            supabase.removeChannel(subscription);
        };
    }, []);
    const [messageText, setMessageText] = useState("");
    const [searchText, setSearchText] = useState("");
    const [showContactPanel, setShowContactPanel] = useState(false);
    const [aiLoading, setAiLoading] = useState(false);
    const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
    const [agentEnabled, setAgentEnabled] = useState(false);
    const [pausedContacts, setPausedContacts] = useState<Set<string>>(new Set());
    const [activeContacts, setActiveContacts] = useState<Set<string>>(new Set());
    const [leadContext, setLeadContext] = useState<any>(null);
    const [isContextLoading, setIsContextLoading] = useState(false);

    // Mobile: track if we're viewing a chat (hides sidebar on mobile)
    const [mobileShowChat, setMobileShowChat] = useState(false);

    // Evolution API QR Modal State
    const [showQrModal, setShowQrModal] = useState(false);
    const [qrCodeBase64, setQrCodeBase64] = useState<string | null>(null);
    const [qrLoading, setQrLoading] = useState(false);
    const [qrError, setQrError] = useState<string | null>(null);
    const [connectionState, setConnectionState] = useState<'connected' | 'disconnected' | 'connecting' | 'unknown'>('unknown');

    const checkConnectionState = async () => {
        try {
            const res = await fetch('/api/evolution/status');
            if (!res.ok) {
                setConnectionState('disconnected');
                return;
            }
            const data = await res.json();
            const state = data.instance?.state || data.evolutionState;
            if (state === 'open') {
                setConnectionState('connected');
                setShowQrModal(false);
            } else if (state === 'connecting') {
                setConnectionState('connecting');
            } else {
                setConnectionState('disconnected');
            }
        } catch (e) {
            setConnectionState('disconnected');
        }
    };

    useEffect(() => {
        let timeoutId: NodeJS.Timeout;
        let delay = 5000;
        
        const poll = async () => {
            await checkConnectionState();
            // If disconnected or unknown, back off up to 60s
            if (connectionState === 'disconnected' || connectionState === 'unknown') {
                delay = Math.min(delay * 1.5, 60000);
            } else {
                delay = 5000;
            }
            timeoutId = setTimeout(poll, delay);
        };
        
        poll();
        return () => clearTimeout(timeoutId);
    }, [connectionState]);

    const fetchQrCode = async () => {
        setQrLoading(true);
        setQrError(null);
        try {
            const res = await fetch('/api/evolution/connect', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
                body: JSON.stringify({ instanceName: 'quark' })
            });

            if (!res.ok) {
                throw new Error('Falha ao obter QR Code da Evolution API.');
            }

            const data = await res.json();
            
            if (data.instance?.state === 'open') {
                setConnectionState('connected');
                setShowQrModal(false);
                return;
            }

            const base64 = data.qrcode?.base64 || data.base64;
            if (base64) {
                setQrCodeBase64(base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`);
            } else {
                setQrError('QR Code não retornado. Certifique-se de que os containers Docker estão rodando (docker compose up -d).');
            }
        } catch (err: any) {
            setQrError('Erro ao conectar na Evolution API. Verifique se o Docker está ativo e execute: docker compose up -d');
        } finally {
            setQrLoading(false);
        }
    };



    const handleToggleAgent = async () => {
        const newState = !agentEnabled;
        setAgentEnabled(newState);
        try {
            await fetch(`${BACKEND_URL}/agent/toggle`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
                body: JSON.stringify({ enabled: newState })
            });
        } catch (e) {
            console.error("Failed to toggle agent", e);
        }
    };

    const QUICK_REPLIES = [
        { label: '☀️ Simulação', text: 'Olá! Posso preparar uma simulação personalizada de economia com energia solar para você. Qual é o valor médio da sua conta de luz?' },
        { label: '📅 Agendamento', text: 'Que tal agendarmos uma visita técnica gratuita? Nosso consultor vai até você sem compromisso. Qual o melhor dia e horário?' },
        { label: '💰 Proposta', text: 'Tenho uma proposta exclusiva preparada para você com as melhores condições de financiamento. Posso enviar os detalhes agora?' },
        { label: '⚡ Follow-up', text: 'Oi! Passando para saber se você teve a chance de analisar nossa proposta. Ficou alguma dúvida que posso esclarecer?' },
    ];

    const AVAILABLE_TAGS = [
        { label: 'Novo Contato', color: 'text-blue-400 bg-blue-400/10 border-blue-400/20' },
        { label: 'Em Qualificação', color: 'text-yellow-400 bg-yellow-400/10 border-yellow-400/20' },
        { label: 'Proposta Enviada', color: 'text-purple-400 bg-purple-400/10 border-purple-400/20' },
        { label: 'Cliente', color: 'text-lime-400 bg-lime-400/10 border-lime-400/20' },
        { label: 'Não Interessado', color: 'text-red-400 bg-red-400/10 border-red-400/20' },
    ];

    const filteredChats = chats.filter(c =>
        c.name.toLowerCase().includes(searchText.toLowerCase()) ||
        c.phone.includes(searchText) ||
        c.lastMsg.toLowerCase().includes(searchText.toLowerCase())
    );

    const handleTagChange = (chatId: string, tag: { label: string; color: string }) => {
        setChats(prev => {
            const next = prev.map(c => c.id === chatId ? { ...c, tag: tag.label, tagColor: tag.color } : c);
            try {
                const tagsMap = JSON.parse(localStorage.getItem('quark_chats_tags') || '{}');
                tagsMap[chatId] = { label: tag.label, color: tag.color };
                localStorage.setItem('quark_chats_tags', JSON.stringify(tagsMap));
            } catch (_) {}
            return next;
        });
        toast.success(`Etapa atualizada: ${tag.label}`);
    };

    const handleAiAssist = async () => {
        const activeChat = chats.find(c => c.id === selectedChat);
        if (!activeChat) return;
        setAiLoading(true);
        setAiSuggestion(null);

        try {
            const res = await fetch(`${BACKEND_URL}/agent/suggest/${encodeURIComponent(activeChat.id)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
                body: JSON.stringify({ messages: activeChat.messages.slice(-10).map(m => ({ role: m.fromMe ? 'assistant' : 'user', content: m.body })) }),
            });
            const data = await res.json();
            setAiSuggestion(data.suggestion || 'Não foi possível gerar sugestão.');
        } catch {
            setAiSuggestion('Erro ao conectar com a IA. Verifique o backend.');
        }
        setAiLoading(false);
    };

    const handleConnectWhatsapp = () => {
        setShowQrModal(true);
        fetchQrCode();
    };

    const handleDisconnect = async () => {
        if (!window.confirm('Tem certeza que deseja desconectar o WhatsApp da empresa?')) return;
        try { 
            await fetch('/api/evolution/logout', { method: 'POST', headers: { 'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` } });
            setConnectionState('disconnected');
            setQrCodeBase64(null);
        } catch (e) {
            console.error(e);
        }
    };


    const handlePauseContact = async (contactId: string) => {
        const isPaused = pausedContacts.has(contactId);
        setPausedContacts(prev => {
            const next = new Set(prev);
            if (isPaused) next.delete(contactId);
            else next.add(contactId);
            return next;
        });
        try {
            const endpoint = isPaused ? 'resume' : 'pause';
            await fetch(`${BACKEND_URL}/agent/${endpoint}/${encodeURIComponent(contactId)}`, { method: 'POST', headers: { 'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` } });
        } catch {}
    };

    const handleActivateContact = async (contactId: string) => {
        const isActive = activeContacts.has(contactId);
        setActiveContacts(prev => {
            const next = new Set(prev);
            if (isActive) next.delete(contactId);
            else next.add(contactId);
            return next;
        });
        const endpoint = isActive ? 'deactivate' : 'activate';
        try { await fetch(`${BACKEND_URL}/agent/${endpoint}/${encodeURIComponent(contactId)}`, { method: 'POST', headers: { 'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` } }); } catch {}
    };

    const handleSelectChat = (chatId: string) => {
        setSelectedChat(chatId);
        setAiSuggestion(null);
        setChats(prev => prev.map(c => c.id === chatId ? { ...c, unread: 0 } : c));
        setMobileShowChat(true);
        setIsContextLoading(true);
        const chat = chats.find(c => c.id === chatId);
        if (chat) {
            setLeadContext({
                phase: chat.tag === 'Qualificado' ? 'qualify' : 'greeting',
                visitScheduled: false,
                disqualified: false,
                billValue: null,
                city: 'Maceió - AL'
            });
        } else {
            setLeadContext(null);
        }
        setIsContextLoading(false);
    };

    const handleBackToList = () => {
        setMobileShowChat(false);
        setSelectedChat(null);
        setShowContactPanel(false);
    };

    // ─────────────────────────────────────────────────────────────────────
    // CONNECTED STATE: Full WhatsApp CRM
    // ─────────────────────────────────────────────────────────────────────
    const activeChat = chats.find(c => c.id === selectedChat);

    useEffect(() => {
        if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
        }
    }, [activeChat?.messages.length, selectedChat]);


    return (
        <div className="h-[calc(100vh-80px)] bg-[#050b14] border border-white/5 rounded-2xl overflow-hidden flex shadow-2xl relative animate-enter mx-auto">

            {/* ─── LEFT PANEL: Chat List ─────────────────────────────── */}
            <div className="w-full md:w-80 flex flex-col border-r border-white/5 bg-[#0a0f16] shrink-0">
                {/* Account Header */}
                <div className="p-4 border-b border-white/5">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-lime-500/10 border border-lime-500/20 flex items-center justify-center">
                                <Zap size={20} className="text-lime-400" />
                            </div>
                            <div>
                                <h3 className="font-bold text-white text-sm">Quark Energia</h3>
                                <p className="text-xs text-lime-400 flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse inline-block" />
                                    {chats.length} conversa{chats.length !== 1 ? 's' : ''}
                                </p>
                            </div>
                        </div>
                        <button
                            onClick={handleToggleAgent}
                            title={agentEnabled ? 'Agente IA ligado' : 'Agente IA desligado'}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all ${agentEnabled
                                ? 'bg-lime-500/15 border-lime-500/30 text-lime-400'
                                : 'bg-zinc-800/60 border-white/10 text-slate-500 hover:border-white/20 hover:text-slate-300'
                                }`}
                        >
                            <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${agentEnabled ? 'bg-lime-400 animate-pulse' : 'bg-slate-600'}`} />
                            Bot {agentEnabled ? 'ON' : 'OFF'}
                        </button>
                    </div>
                    <div className="mt-3 flex flex-col gap-2">
                        {connectionState === 'connected' ? (
                            <div className="flex flex-col gap-2">
                                <div className="flex items-center justify-center gap-2 w-full py-2 bg-green-500/20 text-green-400 border border-green-500/30 text-xs font-bold rounded-lg">
                                    <ShieldCheck size={14} />
                                    WhatsApp Conectado
                                </div>
                                <button onClick={handleDisconnect} className="text-[10px] text-slate-600 hover:text-red-400 transition-colors w-full text-center py-1 flex items-center justify-center gap-1">
                                    <PowerOff size={10} /> Desconectar Instância
                                </button>
                            </div>
                        ) : (
                            <button
                                onClick={handleConnectWhatsapp}
                                className="flex items-center justify-center gap-2 w-full py-2 bg-lime-500 hover:bg-lime-400 text-black text-xs font-bold rounded-lg transition-colors"
                            >
                                <QrCode size={14} />
                                Conectar WhatsApp
                            </button>
                        )}
                    </div>
                </div>

                {/* Search */}
                <div className="p-3 border-b border-white/5">
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={14} />
                        <input
                            type="text"
                            value={searchText}
                            onChange={e => setSearchText(e.target.value)}
                            placeholder="Buscar conversas..."
                            className="w-full bg-black/40 border border-white/10 rounded-lg py-2.5 pl-8 pr-4 text-sm text-white focus:outline-none focus:border-lime-500 transition-colors placeholder-slate-600"
                        />
                    </div>
                </div>

                {/* Chat List */}
                <div className="flex-1 overflow-y-auto">
                    {filteredChats.length === 0 ? (
                        <div className="p-8 text-center">
                            <MessageSquare size={32} className="text-slate-700 mx-auto mb-3" />
                            <p className="text-slate-500 text-sm">{searchText ? 'Nenhuma conversa encontrada.' : 'Aguardando mensagens no WhatsApp...'}</p>
                            <p className="text-slate-600 text-xs mt-2">As conversas aparecerão aqui automaticamente quando alguém enviar uma mensagem.</p>
                        </div>
                    ) : (
                        filteredChats.map((chat) => (
                            <div
                                key={chat.id}
                                onClick={() => handleSelectChat(chat.id)}
                                className={`p-3 border-b border-white/5 cursor-pointer transition-all flex gap-3 relative
                                    ${selectedChat === chat.id ? 'bg-lime-500/5' : 'hover:bg-white/[0.03]'}
                                    ${pausedContacts.has(chat.id) && activeContacts.has(chat.id) ? 'border-l-[3px] border-l-orange-500 bg-orange-500/5' : ''}
                                `}
                            >
                                {selectedChat === chat.id && !pausedContacts.has(chat.id) && <div className="absolute left-0 top-0 bottom-0 w-0.5 bg-lime-500" />}
                                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-zinc-700 to-zinc-900 border border-white/10 flex items-center justify-center flex-shrink-0 text-lg font-bold text-white">
                                    {chat.name.charAt(0).toUpperCase()}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex justify-between items-baseline mb-0.5">
                                        <h4 className="font-semibold text-white text-sm truncate pr-2">{chat.name}</h4>
                                        <span className="text-[10px] text-slate-500 flex-shrink-0">{chat.time}</span>
                                    </div>
                                    <p className={`text-xs truncate mb-1.5 ${chat.unread > 0 ? 'text-white font-medium' : 'text-slate-500'}`}>
                                        {chat.lastMsg}
                                    </p>
                                    <div className="flex items-center justify-between">
                                        <span className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${chat.tagColor}`}>
                                            {chat.tag}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                            {agentEnabled && (
                                                <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold border ${activeContacts.has(chat.id)
                                                    ? pausedContacts.has(chat.id)
                                                        ? 'text-orange-400 bg-orange-400/10 border-orange-400/20'
                                                        : 'text-lime-400 bg-lime-400/10 border-lime-400/20'
                                                    : 'text-slate-600 bg-zinc-800/50 border-white/5'
                                                    }`}>
                                                    {activeContacts.has(chat.id) ? (pausedContacts.has(chat.id) ? 'Aguardando' : 'Bot ON') : 'Bot OFF'}
                                                </span>
                                            )}
                                            {chat.unread > 0 && (
                                                <div className="w-5 h-5 rounded-full bg-lime-500 text-black text-[10px] font-bold flex items-center justify-center">
                                                    {chat.unread}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {/* ─── CENTER PANEL: Active Chat ─────────────────────────── */}
            <div className={`
                flex-1 flex flex-col bg-[#050b14] min-w-0 transition-transform duration-300 ease-in-out
                absolute inset-0 z-50 md:relative md:inset-auto md:z-auto md:translate-x-0
                ${mobileShowChat ? 'translate-x-0' : 'translate-x-full md:translate-x-0'}
            `}>
                <div className="absolute inset-0 opacity-[0.03] pointer-events-none" style={{ backgroundImage: 'radial-gradient(#22c55e 1px, transparent 1px)', backgroundSize: '24px 24px' }} />

                {activeChat ? (
                    <>
                        {/* Chat Header */}
                        <div className="h-14 md:h-16 px-3 md:px-5 border-b border-white/5 flex items-center justify-between bg-zinc-900/40 backdrop-blur-md z-20 shrink-0">
                            <div className="flex items-center gap-2 md:gap-3">
                                {/* Mobile back button */}
                                <button onClick={handleBackToList} className="md:hidden p-1.5 text-slate-400 hover:text-white rounded-lg min-w-[44px] min-h-[44px] flex items-center justify-center">
                                    <ArrowLeft size={20} />
                                </button>
                                <div className="w-9 h-9 md:w-10 md:h-10 rounded-full bg-gradient-to-br from-zinc-700 to-zinc-900 border border-white/10 flex items-center justify-center text-white font-bold text-sm md:text-base">
                                    {activeChat.name.charAt(0).toUpperCase()}
                                </div>
                                <div>
                                    <h3 className="font-bold text-white text-sm leading-tight">{activeChat.name}</h3>
                                    <p className="text-xs text-slate-400 hidden sm:block">{activeChat.phone}</p>
                                </div>
                            </div>

                            <div className="flex items-center gap-1.5 md:gap-2">
                                <button
                                    onClick={() => handleActivateContact(activeChat.id)}
                                    title={activeContacts.has(activeChat.id) ? 'Desativar bot' : 'Ativar bot'}
                                    className={`hidden sm:flex items-center gap-1.5 px-2 md:px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all ${!agentEnabled
                                        ? 'opacity-40 cursor-not-allowed bg-zinc-800/60 border-white/10 text-slate-600'
                                        : activeContacts.has(activeChat.id)
                                            ? 'bg-lime-500/15 border-lime-500/30 text-lime-400'
                                            : 'bg-zinc-800/60 border-white/10 text-slate-400 hover:border-lime-500/30 hover:text-lime-400'
                                        }`}
                                    disabled={!agentEnabled}
                                >
                                    {activeContacts.has(activeChat.id) ? <><Bot size={13} /> Bot Ativo</> : <><PowerOff size={13} /> Ativar Bot</>}
                                </button>
                                {activeContacts.has(activeChat.id) && (
                                    <button
                                        onClick={() => handlePauseContact(activeChat.id)}
                                        className={`hidden sm:flex items-center gap-1.5 px-2 md:px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all ${pausedContacts.has(activeChat.id)
                                            ? 'bg-orange-500/15 border-orange-500/30 text-orange-400'
                                            : 'bg-zinc-800/60 border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/20'
                                            }`}
                                    >
                                        {pausedContacts.has(activeChat.id) ? <><PlayCircle size={13} /> Retomar</> : <><PauseCircle size={13} /> Pausar</>}
                                    </button>
                                )}
                                <button
                                    onClick={() => setShowContactPanel(v => !v)}
                                    className={`p-2 rounded-lg transition-colors text-sm border ${showContactPanel ? 'bg-lime-500/10 text-lime-400 border-lime-500/20' : 'bg-zinc-800/50 text-slate-400 border-white/5 hover:text-white'}`}
                                    title="Painel do Contato"
                                >
                                    <UserIcon size={16} />
                                </button>
                            </div>
                        </div>

                        {/* AI Suggestion Banner */}
                        {aiSuggestion && (
                            <div className="mx-3 md:mx-4 mt-3 p-3 bg-lime-500/10 border border-lime-500/20 rounded-xl text-sm text-lime-300 relative z-10">
                                <div className="flex items-start gap-2">
                                    <Zap size={14} className="text-lime-400 mt-0.5 flex-shrink-0" />
                                    <div className="flex-1 min-w-0">
                                        <p className="font-bold text-lime-400 text-xs mb-1">Quark IA Suggest</p>
                                        <p className="text-xs text-slate-300 whitespace-pre-line break-words">{aiSuggestion}</p>
                                    </div>
                                    <button onClick={() => { setMessageText(aiSuggestion || ''); setAiSuggestion(null); }} className="text-xs bg-lime-500 text-black font-bold px-2 py-1 rounded-lg flex-shrink-0">
                                        Usar
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* Messages */}
                        <div className="flex-1 p-3 md:p-5 overflow-y-auto flex flex-col gap-2.5 md:gap-3 relative z-10">
                            <div className="flex justify-center">
                                <span className="bg-zinc-900 border border-white/5 text-[10px] text-zinc-500 font-medium px-3 py-1 rounded-full uppercase tracking-wider">
                                    Histórico via WhatsApp
                                </span>
                            </div>

                            {activeChat.messages && activeChat.messages.map((msg: ChatMessage, idx: number) => {
                                const msgDate = new Date(msg.timestamp * 1000);
                                const dateString = msgDate.toLocaleDateString('pt-BR');
                                const prevMsgDate = idx > 0 ? new Date(activeChat.messages[idx - 1].timestamp * 1000).toLocaleDateString('pt-BR') : null;
                                const showDate = dateString !== prevMsgDate;

                                return (
                                    <React.Fragment key={msg.id || idx}>
                                        {showDate && (
                                            <div className="flex justify-center my-3">
                                                <span className="bg-zinc-900 border border-white/10 text-[10px] text-zinc-400 font-bold px-3 py-1 rounded-full uppercase tracking-wider shadow-sm">
                                                    {dateString === new Date().toLocaleDateString('pt-BR') ? 'Hoje' : dateString}
                                                </span>
                                            </div>
                                        )}
                                        <div className={`flex flex-col gap-1 max-w-[85%] md:max-w-[75%] ${msg.fromMe ? 'self-end items-end' : 'self-start items-start'}`}>
                                            <div className={`px-3.5 py-2.5 shadow-md relative group ${msg.fromMe
                                                ? 'bg-lime-500 text-black rounded-2xl rounded-tr-sm'
                                                : 'bg-zinc-800 border border-white/5 text-slate-100 rounded-2xl rounded-tl-sm'
                                                }`}>
                                                <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{msg.body}</p>
                                            </div>
                                            <span className="text-[10px] text-slate-500 flex items-center gap-1 font-medium">
                                                {msgDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                {msg.fromMe && (
                                                    <svg viewBox="0 0 18 18" width="14" height="14" className="text-lime-500 ml-0.5">
                                                        <path fill="currentColor" d="M17.394 5.035l-.57-.444a.434.434 0 0 0-.609.076l-6.39 8.198a.38.38 0 0 1-.577.039l-.427-.388a.381.381 0 0 0-.578.038l-.451.576a.497.497 0 0 0 .043.645l1.575 1.51c.2.193.53.193.73-.01.206-.21.21-.54.015-.748L8.74 13.06l5.965-7.653a.434.434 0 0 0-.077-.611H17.4z"></path>
                                                        <path fill="currentColor" d="M10.776 5.035l-.57-.444a.434.434 0 0 0-.609.076l-6.39 8.198a.38.38 0 0 1-.577.039L1.04 11.458a.43.43 0 0 0-.604.032l-.46.568a.43.43 0 0 0 .032.604l2.844 2.302c.2.164.492.148.67-.043l6.096-7.854a.434.434 0 0 0-.077-.61z"></path>
                                                    </svg>
                                                )}
                                            </span>
                                        </div>
                                    </React.Fragment>
                                );
                            })}
                            
                            {aiLoading && (
                                <div className="self-start items-start flex flex-col gap-1 max-w-[85%] md:max-w-[75%] animate-pulse">
                                    <div className="px-4 py-3 shadow-md bg-zinc-800 border border-white/5 text-slate-100 rounded-2xl rounded-tl-sm flex items-center gap-1.5">
                                        <div className="w-1.5 h-1.5 bg-lime-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                                        <div className="w-1.5 h-1.5 bg-lime-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                                        <div className="w-1.5 h-1.5 bg-lime-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                                    </div>
                                    <span className="text-[10px] text-lime-500 font-bold ml-1">IA digitando...</span>
                                </div>
                            )}
                            {/* Auto-scroll anchor */}
                            <div ref={messagesEndRef} />
                        </div>

                        {/* Quick Reply Templates */}
                        <div className="px-3 md:px-4 py-2 border-t border-white/5 flex gap-2 overflow-x-auto no-scrollbar bg-zinc-900/20 z-20 shrink-0">
                            {QUICK_REPLIES.map((qr, i) => (
                                <button
                                    key={i}
                                    onClick={() => setMessageText(qr.text)}
                                    className="flex-shrink-0 px-3 py-1.5 bg-zinc-800/70 hover:bg-zinc-700/70 border border-white/5 hover:border-lime-500/30 text-slate-300 hover:text-lime-400 rounded-lg text-xs transition-all font-medium"
                                >
                                    {qr.label}
                                </button>
                            ))}
                        </div>

                        {/* Message Input */}
                        <div className="p-3 md:p-4 border-t border-white/5 bg-zinc-900/40 z-20 shrink-0" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
                            <form
                                className="flex items-end gap-2 bg-black/40 border border-white/10 p-1.5 md:p-2 rounded-2xl focus-within:border-lime-500/40 transition-colors"
                                onSubmit={async e => {
                                    e.preventDefault();
                                    if (!messageText.trim() || !activeChat) return;
                                    const text = messageText.trim();
                                    setMessageText(""); // optimistic clear

                                    const tempId = crypto.randomUUID();
                                    const optimisticMsg: ChatMessage = {
                                        id: tempId,
                                        body: text,
                                        from: 'me',
                                        to: activeChat.phone,
                                        fromMe: true,
                                        timestamp: Math.floor(Date.now() / 1000),
                                        chatName: activeChat.name
                                    };

                                    // 1. Optimistic UI update
                                    setChats(prev => {
                                        const idx = prev.findIndex(c => c.id === activeChat.id);
                                        if (idx === -1) return prev;
                                        const updated = [...prev];
                                        const chat = { ...updated[idx] };
                                        chat.messages = [...chat.messages, optimisticMsg];
                                        chat.lastMsg = text;
                                        chat.time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                                        updated[idx] = chat;
                                        return updated;
                                    });

                                    // 2. Dispatch via unified backend with Supabase fallback
                                    try {
                                        const res = await fetch('/api/evolution/send', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
                                            body: JSON.stringify({
                                                phone: activeChat.phone,
                                                message: text,
                                                chatName: activeChat.name
                                            })
                                        });

                                        if (!res.ok) {
                                            await supabase.from('whatsapp_messages').insert([{
                                                id: tempId,
                                                chat_id: activeChat.id,
                                                chat_name: activeChat.name,
                                                from_user: 'me',
                                                to_user: activeChat.id,
                                                from_me: true,
                                                body: text,
                                                is_group: false,
                                                timestamp: Math.floor(Date.now() / 1000)
                                            }]);
                                        }
                                    } catch (err) {
                                        console.warn("Backend offline, salvando direto no Supabase:", err);
                                        await supabase.from('whatsapp_messages').insert([{
                                            id: tempId,
                                            chat_id: activeChat.id,
                                            chat_name: activeChat.name,
                                            from_user: 'me',
                                            to_user: activeChat.id,
                                            from_me: true,
                                            body: text,
                                            is_group: false,
                                            timestamp: Math.floor(Date.now() / 1000)
                                        }]);
                                    }
                                }}
                            >
                                <input 
                                    type="file" 
                                    ref={fileInputRef} 
                                    className="hidden" 
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) {
                                            toast.success(`Arquivo "${file.name}" anexado!`);
                                            setMessageText(prev => prev ? `${prev} [Anexo: ${file.name}]` : `[Anexo: ${file.name}]`);
                                        }
                                    }}
                                />
                                <button 
                                    type="button" 
                                    onClick={() => fileInputRef.current?.click()}
                                    className="p-2.5 md:p-3 text-slate-500 hover:text-slate-300 transition-colors rounded-xl hover:bg-white/5 flex-shrink-0 cursor-pointer"
                                    title="Anexar arquivo / foto"
                                >
                                    <Paperclip size={18} />
                                </button>
                                <button 
                                    type="button" 
                                    disabled={aiLoading}
                                    onClick={async () => {
                                        setAiLoading(true);
                                        try {
                                            const res = await fetch(`${BACKEND_URL}/agent/suggest/${activeChat.id}`, {
                                                method: 'POST',
                                                headers: { 'Content-Type': 'application/json' },
                                                body: JSON.stringify({
                                                    messages: (activeChat.messages || []).map(m => ({ from_me: m.fromMe, body: m.body })),
                                                }),
                                            });
                                            if (res.ok) {
                                                const data = await res.json();
                                                if (data.suggestion) {
                                                    setMessageText(data.suggestion);
                                                    setAiLoading(false);
                                                    return;
                                                }
                                            }
                                        } catch (_) {}
                                        const clientName = activeChat.name.split(' ')[0] || 'amigo';
                                        setMessageText(`Olá ${clientName}! Analisei seu histórico e podemos dimensionar um sistema solar sob medida com redução de até 95% na sua fatura. Qual é a média da sua conta de luz hoje?`);
                                        setAiLoading(false);
                                    }}
                                    className="p-2.5 md:p-3 text-purple-400 hover:text-purple-300 transition-colors rounded-xl hover:bg-purple-500/10 flex-shrink-0 cursor-pointer disabled:opacity-50"
                                    title="Sugerir resposta com Gemini IA"
                                >
                                    {aiLoading ? <Loader2 size={18} className="animate-spin text-purple-400" /> : <Bot size={18} />}
                                </button>
                                <textarea
                                    rows={1}
                                    value={messageText}
                                    onChange={e => setMessageText(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault();
                                            e.currentTarget.form?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
                                        }
                                    }}
                                    placeholder="Escreva uma mensagem..."
                                    className="flex-1 bg-transparent text-white py-2.5 md:py-3 px-2 text-sm focus:outline-none resize-none max-h-32 placeholder-slate-600"
                                    style={{ minHeight: '40px' }}
                                />
                                <button
                                    type="submit"
                                    disabled={!messageText.trim()}
                                    className="p-2.5 md:p-3 bg-lime-500 hover:bg-lime-400 text-black rounded-xl transition-all shadow-lg shadow-lime-500/20 flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed group"
                                >
                                    <Send size={16} className="group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                                </button>
                            </form>
                        </div>
                    </>
                ) : (
                    <div className="flex-1 flex flex-col items-center justify-center text-slate-600">
                        <div className="w-20 h-20 rounded-3xl bg-zinc-900/50 border border-white/5 flex items-center justify-center mb-5">
                            <MessageSquare size={36} className="opacity-40" />
                        </div>
                        <p className="text-lg font-semibold text-slate-400">Selecione uma conversa</p>
                        <p className="text-sm mt-2 text-slate-600 max-w-xs text-center">Escolha uma das conversas na lista para começar a atender.</p>
                    </div>
                )}
            </div>

            {/* ─── RIGHT PANEL: Contact Info (Desktop overlay on mobile) ─── */}
            {showContactPanel && activeChat && (
                <>
                    {/* Mobile overlay backdrop */}
                    <div className="fixed inset-0 bg-black/60 z-50 md:hidden" onClick={() => setShowContactPanel(false)} />
                    <div className="
                        fixed right-0 top-0 bottom-0 w-[85%] max-w-sm z-50
                        md:static md:w-80 md:z-auto
                        border-l border-white/5 bg-[#050b14] flex flex-col shrink-0 overflow-y-auto isolate pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]
                        animate-in slide-in-from-right duration-200
                    ">
                        {/* Close button (mobile) */}
                        <button onClick={() => setShowContactPanel(false)} className="md:hidden absolute top-[max(1rem,env(safe-area-inset-top))] right-4 p-2 text-slate-400 hover:text-white z-10">
                            <X size={20} />
                        </button>

                        <div className="absolute top-0 right-0 w-32 h-32 bg-lime-500/10 rounded-full blur-3xl -z-10 pointer-events-none" />

                        {/* Contact Header */}
                        <div className="p-6 border-b border-white/5 text-center relative">
                            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-zinc-800 to-black border border-white/10 shadow-xl shadow-black/50 flex items-center justify-center text-white font-display font-bold text-3xl mx-auto mb-4 relative group">
                                <div className="absolute inset-0 rounded-full bg-lime-500/20 blur-md opacity-0 group-hover:opacity-100 transition-opacity" />
                                <span className="relative z-10">{activeChat.name.charAt(0).toUpperCase()}</span>
                            </div>
                            <h3 className="font-bold text-white text-lg tracking-tight mb-1">{activeChat.name}</h3>
                            <p className="text-sm text-slate-400 font-medium">+{activeChat.phone}</p>
                        </div>

                        {/* AI Context */}
                        <div className="p-5 border-b border-white/5 space-y-4">
                            <div className="flex items-center gap-2 mb-2">
                                <Zap size={16} className="text-lime-400" />
                                <p className="text-xs text-lime-400/90 uppercase font-bold tracking-widest">Inteligência Quark</p>
                            </div>

                            {isContextLoading ? (
                                <div className="space-y-3 animate-pulse">
                                    <div className="h-10 bg-white/5 rounded-xl w-full" />
                                    <div className="h-10 bg-white/5 rounded-xl w-full" />
                                </div>
                            ) : leadContext ? (
                                <div className="space-y-3">
                                    <div className="p-3 bg-white/[0.02] border border-white/5 rounded-xl flex justify-between items-center transition-colors hover:bg-white/[0.04]">
                                        <div>
                                            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Qualificação da IA</p>
                                            <span className={`text-[10px] px-2 py-0.5 rounded-md font-bold border ${leadContext.visitScheduled ? 'bg-green-500/20 text-green-400 border-green-500/30' :
                                                leadContext.disqualified ? 'bg-red-500/20 text-red-400 border-red-500/30' :
                                                    (leadContext.phase === 'qualify' || leadContext.phase === 'greeting') ? 'bg-yellow-500/20 text-yellow-500 border-yellow-500/30' :
                                                        'bg-zinc-800 text-slate-300 border-white/10'
                                                }`}>
                                                {leadContext.visitScheduled ? 'Visita Agendada' :
                                                    leadContext.disqualified ? 'Desqualificado' :
                                                        leadContext.phase?.toUpperCase() || 'DESCONHECIDO'}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="p-3 bg-white/[0.02] border border-white/5 rounded-xl flex items-start gap-3 transition-colors hover:bg-white/[0.04]">
                                        <div className="p-2 bg-lime-500/10 rounded-lg text-lime-400"><TrendingUp size={16} /></div>
                                        <div>
                                            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-0.5">Conta Extraída</p>
                                            <p className="text-sm text-white font-medium">
                                                {leadContext.billValue ? `R$ ${leadContext.billValue}` : <span className="text-slate-600 italic">Analisando...</span>}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="p-3 bg-white/[0.02] border border-white/5 rounded-xl flex items-start gap-3 transition-colors hover:bg-white/[0.04]">
                                        <div className="p-2 bg-blue-500/10 rounded-lg text-blue-400"><MapPin size={16} /></div>
                                        <div>
                                            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-0.5">Localização</p>
                                            <p className="text-sm text-white font-medium">
                                                {leadContext.city || <span className="text-slate-600 italic">Desconhecida</span>}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="p-4 bg-zinc-900/50 border border-white/5 rounded-xl text-center">
                                    <p className="text-xs text-slate-500">Sem histórico de Inteligência para este lead.</p>
                                </div>
                            )}
                        </div>

                        {/* CRM Tags */}
                        <div className="p-5 border-b border-white/5">
                            <p className="text-xs text-slate-500 uppercase font-bold tracking-wider mb-3">CRM: Etapa Manual</p>
                            <div className="flex flex-wrap gap-2">
                                {AVAILABLE_TAGS.map(tag => (
                                    <button
                                        key={tag.label}
                                        onClick={() => handleTagChange(activeChat.id, tag)}
                                        className={`text-[10px] px-2.5 py-1.5 rounded-lg border font-medium transition-all ${activeChat.tag === tag.label
                                            ? tag.color + ' ring-1 ring-current shadow-md'
                                            : 'text-slate-400 bg-zinc-800/30 border-white/5 hover:border-white/20 hover:bg-white/5'
                                            }`}
                                    >
                                        {tag.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Quick Tools */}
                        <div className="px-5 py-5 space-y-3 mt-auto mb-2">
                            <button
                                onClick={handleAiAssist}
                                disabled={aiLoading}
                                className="w-full text-left px-3 py-3 bg-lime-500/10 hover:bg-lime-500/20 border border-lime-500/20 text-lime-400 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-2 relative overflow-hidden group min-w-[44px] min-h-[44px]"
                            >
                                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-transparent translate-x-[-100%] group-hover:animate-[shimmer_1.5s_infinite]" />
                                {aiLoading ? <RefreshCw size={14} className="animate-spin" /> : <Zap size={14} />}
                                {aiLoading ? 'Analisando conversa...' : 'Quark IA Suggest'}
                            </button>

                            <button
                                className="w-full py-3 bg-zinc-800/50 hover:bg-zinc-700/50 text-slate-300 border border-white/5 rounded-xl text-xs font-medium transition-all flex items-center justify-center gap-2 group min-w-[44px] min-h-[44px]"
                                onClick={() => window.open('/calculator', '_blank')}
                            >
                                <TrendingUp size={14} className="text-slate-500" />
                                Abrir Calculadora
                            </button>
                        </div>
                    </div>
                </>
            )}
            {/* QR Code Modal */}
            {showQrModal && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
                    <div className="bg-[#0a0f16] border border-white/10 rounded-2xl p-6 w-full max-w-md shadow-2xl relative flex flex-col items-center">
                        <button 
                            onClick={() => setShowQrModal(false)}
                            className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white bg-zinc-800/50 hover:bg-zinc-700/50 rounded-lg transition-colors"
                        >
                            <X size={18} />
                        </button>
                        
                        <div className="w-12 h-12 rounded-full bg-lime-500/10 flex items-center justify-center mb-4">
                            <QrCode size={24} className="text-lime-400" />
                        </div>
                        
                        <h2 className="text-xl font-bold text-white mb-2">Conectar WhatsApp</h2>
                        <p className="text-sm text-slate-400 text-center mb-6">
                            Escaneie o QR Code abaixo com o seu WhatsApp para conectar a conta ao QuarkCRM.
                        </p>

                        <div className="bg-white p-4 rounded-xl mb-6 min-h-[320px] flex items-center justify-center w-[320px] relative">
                            {qrLoading ? (
                                <RefreshCw size={32} className="animate-spin text-slate-400" />
                            ) : qrError ? (
                                <p className="text-xs text-red-500 text-center font-medium">{qrError}</p>
                            ) : qrCodeBase64 ? (
                                <img src={qrCodeBase64.startsWith('data:image') ? qrCodeBase64 : `data:image/png;base64,${qrCodeBase64}`} alt="WhatsApp QR Code" className="w-full h-full object-contain" />
                            ) : (
                                <p className="text-xs text-slate-400 text-center">Nenhum código gerado.</p>
                            )}
                        </div>

                        <button 
                            onClick={fetchQrCode}
                            disabled={qrLoading}
                            className="flex items-center gap-2 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-medium rounded-lg transition-colors border border-white/5 disabled:opacity-50"
                        >
                            <RefreshCw size={14} className={qrLoading ? 'animate-spin' : ''} />
                            Gerar novamente
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Conversations;
