import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, FileText, Film, Image as ImageIcon, Loader2, MessageCircle, Mic,
  Paperclip, Plus, Search, Send, Smile, Square, Trash2, Video, X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/Avatar';
import type { Profile } from '@/types';

type Conversation = {
  id: string; user_one: string; user_two: string;
  retention_hours: number; updated_at: string;
};

type MessageType = 'text' | 'image' | 'video' | 'voice' | 'gif' | 'sticker' | 'file';

type ChatMessage = {
  id: string; conversation_id: string; sender_id: string;
  body: string | null; message_type: MessageType;
  media_path: string | null; media_name: string | null;
  media_mime_type: string | null; media_size_bytes: number | null;
  media_duration_ms: number | null; created_at: string; expires_at: string | null;
};

type ChatRow = {
  conversation: Conversation;
  profile: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>;
  latest: ChatMessage | null; unread: number;
};

type MediaPreview = { path: string; url: string };

const dateTime = (value: string) =>
  new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value));

const relativeTime = (value?: string) => {
  if (!value) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(value));
};

const messagePreview = (message: ChatMessage | null) => {
  if (!message) return '';
  if (message.message_type === 'image') return '📷 Photo';
  if (message.message_type === 'video') return '🎥 Video';
  if (message.message_type === 'voice') return '🎙️ Voice message';
  if (message.message_type === 'gif') return '🎞️ GIF';
  if (message.message_type === 'sticker') return '🧩 Sticker';
  if (message.message_type === 'file') return `📎 ${message.media_name || 'File'}`;
  return message.body || '';
};

const mediaKind = (file: File): MessageType => {
  if (file.type.startsWith('image/gif')) return 'gif';
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  return 'file';
};

const formatBytes = (bytes: number | null) => {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export function ChatsPage() {
  const { user } = useAuth();
  const { conversationId } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();

  const [rows, setRows] = useState<ChatRow[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [otherProfile, setOtherProfile] = useState<ChatRow['profile'] | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mediaUrls, setMediaUrls] = useState<MediaPreview[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messageError, setMessageError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [chatRealtimeConnected, setChatRealtimeConnected] = useState(false);
  const [listRealtimeConnected, setListRealtimeConnected] = useState(false);

  const mediaInputRef = useRef<HTMLInputElement>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const skipNextAutoScroll = useRef(false);
  const shouldScrollToLatest = useRef(true);

  const loadList = useCallback(async () => {
    if (!user) return;
    setListError('');
    const { data: conversations, error } = await supabase.from('conversations')
      .select('*').or(`user_one.eq.${user.id},user_two.eq.${user.id}`)
      .order('updated_at', { ascending: false }).limit(100);
    if (error) { setListError(error.message); setLoadingList(false); return; }

    const all = (conversations ?? []) as Conversation[];
    if (!all.length) { setRows([]); setLoadingList(false); return; }
    const ids = all.map(c => c.id);
    const otherIds = all.map(c => c.user_one === user.id ? c.user_two : c.user_one);
    const [membersResult, profilesResult, latestResult] = await Promise.all([
      supabase.from('conversation_members').select('conversation_id, hidden_at, last_read_at').eq('user_id', user.id).in('conversation_id', ids),
      supabase.from('profiles').select('id, username, display_name, avatar_url').in('id', otherIds),
      supabase.from('messages').select('id, conversation_id, sender_id, body, message_type, media_path, media_name, media_mime_type, media_size_bytes, media_duration_ms, created_at, expires_at').in('conversation_id', ids).order('created_at', { ascending: false }).limit(500),
    ]);
    if (membersResult.error || profilesResult.error || latestResult.error) {
      setListError(membersResult.error?.message || profilesResult.error?.message || latestResult.error?.message || 'Could not load conversations.');
      setLoadingList(false); return;
    }
    const memberMap = new Map((membersResult.data ?? []).map(m => [m.conversation_id, m]));
    const profileMap = new Map((profilesResult.data ?? []).map(p => [p.id, p as ChatRow['profile']]));
    const latestMap = new Map<string, ChatMessage>();
    for (const m of (latestResult.data ?? []) as ChatMessage[]) if (!latestMap.has(m.conversation_id)) latestMap.set(m.conversation_id, m);
    const visible = all.filter(c => !memberMap.get(c.id)?.hidden_at);
    const unreadByConversation = new Map<string, number>();
    for (const m of (latestResult.data ?? []) as ChatMessage[]) {
      const member = memberMap.get(m.conversation_id);
      if (m.sender_id !== user.id && member?.last_read_at && m.created_at > member.last_read_at) {
        unreadByConversation.set(m.conversation_id, (unreadByConversation.get(m.conversation_id) ?? 0) + 1);
      }
    }
    setRows(visible.flatMap(conversation => {
      const otherId = conversation.user_one === user.id ? conversation.user_two : conversation.user_one;
      const profile = profileMap.get(otherId);
      return profile ? [{ conversation, profile, latest: latestMap.get(conversation.id) ?? null, unread: unreadByConversation.get(conversation.id) ?? 0 }] : [];
    }).sort((a,b) => (b.latest?.created_at ?? b.conversation.updated_at).localeCompare(a.latest?.created_at ?? a.conversation.updated_at)));
    setLoadingList(false);
  }, [user]);

  useEffect(() => { void loadList(); }, [loadList]);

  useEffect(() => {
    const search = query.trim();
    if (!search || !user) { setSearchResults([]); setSearching(false); return; }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const safe = search.replace(/[\\%_]/g, '\\\\$&');
      const [a,b] = await Promise.all([
        supabase.from('profiles').select('id, username, display_name, bio, avatar_url, created_at').neq('id', user.id).ilike('username', `%${safe}%`).limit(12),
        supabase.from('profiles').select('id, username, display_name, bio, avatar_url, created_at').neq('id', user.id).ilike('display_name', `%${safe}%`).limit(12),
      ]);
      const map = new Map<string, Profile>();
      for (const p of [...(a.data ?? []), ...(b.data ?? [])]) map.set(p.id, p as Profile);
      if (!cancelled) { setSearchResults([...map.values()].slice(0,12)); setSearching(false); }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [query, user]);

  const loadMessages = useCallback(async (id: string, reset = true) => {
    if (reset) { setMessagesLoading(true); setMessageError(''); }
    const { data, error } = await supabase.from('messages')
      .select('id, conversation_id, sender_id, body, message_type, media_path, media_name, media_mime_type, media_size_bytes, media_duration_ms, created_at, expires_at')
      .eq('conversation_id', id).order('created_at', { ascending: false }).limit(50);
    if (error) { setMessageError('Could not load these messages.'); setMessagesLoading(false); return; }
    const ordered = ((data ?? []) as ChatMessage[]).reverse();
    setMessages(reset ? ordered : current => {
      const merged = new Map(current.map(m => [m.id, m]));
      for (const m of ordered) merged.set(m.id, m);
      return [...merged.values()].sort((a,b) => a.created_at.localeCompare(b.created_at));
    });
    setHasOlder((data?.length ?? 0) === 50);
    setMessagesLoading(false);
  }, []);

  const markRead = useCallback(async (id: string) => {
    if (!user) return;
    await supabase.from('conversation_members').update({ last_read_at: new Date().toISOString(), hidden_at: null })
      .eq('conversation_id', id).eq('user_id', user.id);
  }, [user]);

  useEffect(() => {
    if (!conversationId || !user) {
      setSelectedConversation(null); setOtherProfile(null); setMessages([]); return;
    }
    shouldScrollToLatest.current = true;
    let cancelled = false;
    (async () => {
      setMessagesLoading(true); setMessageError('');
      const { data: conversation, error } = await supabase.from('conversations').select('*').eq('id', conversationId).maybeSingle();
      if (cancelled) return;
      if (error || !conversation || ![conversation.user_one, conversation.user_two].includes(user.id)) {
        setSelectedConversation(null); setMessageError('Conversation not found or you do not have access.'); setMessagesLoading(false); return;
      }
      const typed = conversation as Conversation;
      setSelectedConversation(typed);
      const otherId = typed.user_one === user.id ? typed.user_two : typed.user_one;
      const { data: profile } = await supabase.from('profiles').select('id, username, display_name, avatar_url').eq('id', otherId).maybeSingle();
      if (cancelled) return;
      setOtherProfile(profile as ChatRow['profile'] | null);
      await loadMessages(conversationId);
      await markRead(conversationId);
      void loadList();
    })();
    return () => { cancelled = true; };
  }, [conversationId, user, loadMessages, markRead, loadList]);

  useEffect(() => {
    if (!conversationId || !user) return;
    const channel = supabase.channel(`arhio-chat-${conversationId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` }, payload => {
        if (payload.eventType === 'DELETE') {
          const deleted = payload.old as Partial<ChatMessage>;
          if (deleted.id) setMessages(current => current.filter(m => m.id !== deleted.id));
        } else {
          const incoming = payload.new as ChatMessage;
          setMessages(current => current.some(m => m.id === incoming.id) ? current : [...current, incoming].slice(-50));
          void markRead(conversationId); void loadList();
        }
      })
      .subscribe(status => setChatRealtimeConnected(status === 'SUBSCRIBED'));
    return () => { setChatRealtimeConnected(false); void supabase.removeChannel(channel); };
  }, [conversationId, user, markRead, loadList]);

  useEffect(() => {
    if (!user) return;
    const channel = supabase.channel(`arhio-chat-list-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => void loadList())
      .subscribe(status => setListRealtimeConnected(status === 'SUBSCRIBED'));
    return () => { setListRealtimeConnected(false); void supabase.removeChannel(channel); };
  }, [user, loadList]);

  useEffect(() => {
    if (!conversationId || (!chatRealtimeConnected && !listRealtimeConnected)) return;
    const timer = window.setInterval(() => {
      if (!chatRealtimeConnected) void loadMessages(conversationId, false);
      if (!listRealtimeConnected) void loadList();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [conversationId, chatRealtimeConnected, listRealtimeConnected, loadMessages, loadList]);

  useEffect(() => {
    const paths = messages.map(m => m.media_path).filter((p): p is string => Boolean(p));
    if (!paths.length) { setMediaUrls([]); return; }
    let cancelled = false;
    (async () => {
      const result = await Promise.all(paths.map(async path => {
        const { data } = await supabase.storage.from('chat-media').createSignedUrl(path, 60 * 60);
        return data?.signedUrl ? { path, url: data.signedUrl } : null;
      }));
      if (!cancelled) setMediaUrls(result.filter((x): x is MediaPreview => Boolean(x)));
    })();
    return () => { cancelled = true; };
  }, [messages]);

  useEffect(() => {
    if (skipNextAutoScroll.current) { skipNextAutoScroll.current = false; return; }
    const container = messagesContainerRef.current;
    if (!container) return;
    const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 160;
    if (shouldScrollToLatest.current || nearBottom) {
      messageEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      shouldScrollToLatest.current = false;
    }
  }, [messages.length, conversationId]);

  const mediaUrl = (path: string | null) => path ? mediaUrls.find(m => m.path === path)?.url : undefined;

  async function openChat(profile: Profile | ChatRow['profile']) {
    if (!user) return;
    const [first, second] = [user.id, profile.id].sort();
    const { data: existing, error: lookupError } = await supabase.from('conversations').select('*').eq('user_one', first).eq('user_two', second).maybeSingle();
    if (lookupError) { setMessageError(lookupError.message); return; }
    let conversation = existing as Conversation | null;
    if (!conversation) {
      const { data, error } = await supabase.from('conversations').insert({ user_one: first, user_two: second }).select('*').single();
      if (error) {
        const { data: raced } = await supabase.from('conversations').select('*').eq('user_one', first).eq('user_two', second).maybeSingle();
        if (!raced) { setMessageError(error.message); return; }
        conversation = raced as Conversation;
      } else conversation = data as Conversation;
    }
    await supabase.from('conversation_members').update({ hidden_at: null }).eq('conversation_id', conversation.id).eq('user_id', user.id);
    await loadList(); setQuery(''); navigate(`/chats/${conversation.id}`);
  }

  async function sendMessage(type: MessageType, body: string | null, file?: File, durationMs?: number) {
    if (!user || !selectedConversation || sending || uploading) return;
    setMessageError('');
    let mediaPath: string | null = null;
    setUploading(Boolean(file));
    if (file) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      mediaPath = `${user.id}/${selectedConversation.id}/${crypto.randomUUID()}-${safeName}`;
      const { error } = await supabase.storage.from('chat-media').upload(mediaPath, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) { setMessageError(`Upload failed: ${error.message}`); setUploading(false); return; }
    }
    const { error } = await supabase.from('messages').insert({
      conversation_id: selectedConversation.id, sender_id: user.id, body: body || null,
      message_type: type, media_path: mediaPath, media_name: file?.name || null,
      media_mime_type: file?.type || null, media_size_bytes: file?.size || null,
      media_duration_ms: durationMs || null,
    });
    setUploading(false);
    if (error) {
      if (mediaPath) await supabase.storage.from('chat-media').remove([mediaPath]);
      setMessageError(error.message); return;
    }
    shouldScrollToLatest.current = true;
    await loadMessages(selectedConversation.id); await markRead(selectedConversation.id); await loadList();
  }

  async function handleSend(event: FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !selectedConversation || sending) return;
    if (body.length > 4000) { setMessageError('Messages can be up to 4,000 characters.'); return; }
    setSending(true); setDraft('');
    await sendMessage('text', body);
    setSending(false);
  }

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    const file = files[0];
    const max = file.type.startsWith('video/') ? 50 * 1024 * 1024 : 20 * 1024 * 1024;
    if (file.size > max) { setMessageError(`This file is too large. Maximum is ${Math.round(max / (1024 * 1024))} MB.`); return; }
    const type = mediaKind(file);
    setPickerOpen(false);
    await sendMessage(type, null, file);
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !selectedConversation || recording) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/ogg';
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      audioChunksRef.current = [];
      recorder.ondataavailable = event => { if (event.data.size) audioChunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: mime });
        stream.getTracks().forEach(track => track.stop());
        recorderStreamRef.current = null;
        const file = new File([blob], `voice-${Date.now()}.webm`, { type: mime });
        setRecording(false);
        await sendMessage('voice', null, file);
      };
      recorderRef.current = recorder; recorderStreamRef.current = stream; recorder.start();
      setRecording(true); setMessageError('');
    } catch { setMessageError('Microphone access was denied or is unavailable.'); }
  }

  function stopRecording() {
    recorderRef.current?.stop(); recorderRef.current = null;
  }

  async function loadOlderMessages() {
    if (!selectedConversation || !messages.length || olderLoading) return;
    setOlderLoading(true);
    const oldest = messages[0];
    const { data, error } = await supabase.from('messages')
      .select('id, conversation_id, sender_id, body, message_type, media_path, media_name, media_mime_type, media_size_bytes, media_duration_ms, created_at, expires_at')
      .eq('conversation_id', selectedConversation.id).lt('created_at', oldest.created_at).order('created_at', { ascending: false }).limit(50);
    if (!error && data) {
      skipNextAutoScroll.current = true;
      setMessages(current => [...((data as ChatMessage[]).reverse()), ...current]);
      setHasOlder(data.length === 50);
    }
    setOlderLoading(false);
  }

  async function deleteMessage(id: string) {
    const message = messages.find(m => m.id === id);
    const { error } = await supabase.from('messages').delete().eq('id', id);
    if (error) { setMessageError(error.message); return; }
    if (message?.media_path) await supabase.storage.from('chat-media').remove([message.media_path]);
    setMessages(current => current.filter(m => m.id !== id)); void loadList();
  }

  async function hideConversation(id: string) {
    if (!user) return;
    const { error } = await supabase.from('conversation_members').update({ hidden_at: new Date().toISOString() }).eq('conversation_id', id).eq('user_id', user.id);
    if (error) setMessageError(error.message);
    else { setRows(current => current.filter(r => r.conversation.id !== id)); if (conversationId === id) navigate('/chats'); }
  }

  async function setRetention(hours: number) {
    if (!selectedConversation) return;
    const { error } = await supabase.from('conversations').update({ retention_hours: hours }).eq('id', selectedConversation.id);
    if (error) setMessageError(error.message);
    else setSelectedConversation({ ...selectedConversation, retention_hours: hours });
  }

  const renderMessageMedia = (message: ChatMessage) => {
    const url = mediaUrl(message.media_path);
    if (!url) return <div className="flex items-center gap-2 text-xs opacity-70"><Loader2 size={14} className="animate-spin" /> Loading media…</div>;
    if (message.message_type === 'image' || message.message_type === 'gif' || message.message_type === 'sticker')
      return <img src={url} alt={message.media_name || message.message_type} className={`max-h-80 max-w-full rounded-xl object-contain ${message.message_type === 'sticker' ? 'bg-white p-2' : ''}`} />;
    if (message.message_type === 'video')
      return <video src={url} controls playsInline className="max-h-80 max-w-full rounded-xl" />;
    if (message.message_type === 'voice')
      return <audio src={url} controls className="max-w-full" />;
    return <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl bg-black/5 p-3 text-sm underline"><FileText size={20} /><span className="max-w-[220px] truncate">{message.media_name || 'File'}</span><span className="text-xs no-underline opacity-60">{formatBytes(message.media_size_bytes)}</span></a>;
  };

  return (
    <section className="mx-auto flex h-[calc(100dvh-9.5rem)] min-h-[520px] max-w-6xl overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm md:h-[calc(100dvh-4rem)] md:min-h-[620px]">
      <aside className={`${conversationId ? 'hidden md:flex' : 'flex'} w-full flex-col border-r border-neutral-200 md:w-[340px] md:shrink-0`}>
        <div className="border-b border-neutral-100 p-4">
          <div className="mb-4 flex items-center justify-between"><h1 className="text-xl font-bold">Chats</h1><MessageCircle className="text-emerald-600" size={21} /></div>
          <label className="relative block">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Find by username or name" className="w-full rounded-xl bg-neutral-100 py-2.5 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-emerald-200" />
          </label>
        </div>
        {query.trim() ? <div className="flex-1 overflow-y-auto p-2">
          {searching ? <div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin text-neutral-400" /></div> :
          searchResults.length ? searchResults.map(profile => <button type="button" key={profile.id} onClick={() => void openChat(profile)} className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-neutral-50">
            <Avatar src={profile.avatar_url} alt={profile.username} size={44} /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{profile.display_name || profile.username}</span><span className="block truncate text-xs text-neutral-500">@{profile.username}</span></span><Plus size={18} className="text-emerald-600" />
          </button>) : <p className="px-3 py-8 text-center text-sm text-neutral-400">No users found.</p>}
        </div> : loadingList ? <div className="flex flex-1 justify-center py-10"><Loader2 size={22} className="animate-spin text-neutral-400" /></div> :
        listError ? <div className="p-4 text-center text-sm text-red-600"><p>{listError}</p><button className="mt-2 underline" onClick={() => { setLoadingList(true); void loadList(); }}>Try again</button></div> :
        rows.length ? <div className="flex-1 overflow-y-auto p-2">{rows.map(row => <div key={row.conversation.id} className="group relative">
          <Link to={`/chats/${row.conversation.id}`} className={`flex items-center gap-3 rounded-xl p-3 pr-11 hover:bg-neutral-50 ${conversationId === row.conversation.id ? 'bg-emerald-50' : ''}`}>
            <Avatar src={row.profile.avatar_url} alt={row.profile.username} size={48} /><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="truncate text-sm font-semibold">{row.profile.display_name || row.profile.username}</p><span className="shrink-0 text-[10px] text-neutral-400">{relativeTime(row.latest?.created_at || row.conversation.updated_at)}</span></div><p className="truncate text-xs text-neutral-500">{row.latest?.sender_id === user?.id ? 'You: ' : ''}{messagePreview(row.latest)}</p></div>
            {row.unread > 0 && <span className="absolute bottom-3 right-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">{row.unread}</span>}
          </Link>
          <button type="button" onClick={() => void hideConversation(row.conversation.id)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-neutral-300 hover:text-red-500 md:opacity-0 md:group-hover:opacity-100" aria-label="Hide chat"><Trash2 size={15} /></button>
        </div>)}</div> :
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center"><div className="mb-3 rounded-full bg-emerald-50 p-4 text-emerald-600"><MessageCircle size={24} /></div><p className="font-semibold">Your chats live here</p><p className="mt-1 text-sm text-neutral-500">Search for an Arhio user above to start a private conversation.</p></div>}
      </aside>

      <div className={`${conversationId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {!conversationId ? <div className="hidden flex-1 flex-col items-center justify-center text-center md:flex"><MessageCircle size={36} className="text-neutral-300" /><p className="mt-3 text-sm font-medium text-neutral-500">Choose a chat or find someone new.</p></div> :
        selectedConversation && otherProfile ? <>
          <header className="flex items-center gap-3 border-b border-neutral-100 px-4 py-3">
            <button onClick={() => navigate('/chats')} className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 md:hidden" aria-label="Back"><ArrowLeft size={19} /></button>
            <Link to={`/u/${otherProfile.username}`} className="flex min-w-0 flex-1 items-center gap-3"><Avatar src={otherProfile.avatar_url} alt={otherProfile.username} size={40} /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{otherProfile.display_name || otherProfile.username}</span><span className="block truncate text-xs text-neutral-500">@{otherProfile.username}</span></span></Link>
            <select value={selectedConversation.retention_hours} onChange={e => void setRetention(Number(e.target.value))} className="max-w-[110px] rounded-lg border border-neutral-200 px-2 py-1.5 text-xs"><option value={0}>Disappear off</option><option value={24}>24 hours</option><option value={168}>7 days</option></select>
          </header>
          <div ref={messagesContainerRef} className="flex-1 overflow-y-auto px-3 py-4 sm:px-6">
            {hasOlder && <div className="mb-4 text-center"><button onClick={() => void loadOlderMessages()} disabled={olderLoading} className="text-xs font-medium text-emerald-700">{olderLoading ? 'Loading…' : 'Load earlier messages'}</button></div>}
            {messagesLoading ? <div className="flex justify-center py-12"><Loader2 size={22} className="animate-spin text-neutral-400" /></div> :
            messages.length === 0 ? <div className="flex h-full min-h-52 flex-col items-center justify-center text-center"><p className="font-semibold text-neutral-700">Say hello</p><p className="mt-1 text-sm text-neutral-400">Send a message, photo, video, voice note or file.</p></div> :
            <div className="space-y-3">{messages.map(message => {
              const own = message.sender_id === user?.id;
              return <div key={message.id} className={`group flex ${own ? 'justify-end' : 'justify-start'}`}>
                <div className={`relative max-w-[88%] rounded-2xl px-3 py-2.5 sm:max-w-[70%] ${own ? 'rounded-br-md bg-emerald-600 text-white' : 'rounded-bl-md bg-neutral-100 text-neutral-900'}`}>
                  {message.message_type === 'text' ? <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p> : renderMessageMedia(message)}
                  {message.body && message.message_type !== 'text' && <p className="mt-2 whitespace-pre-wrap break-words text-sm">{message.body}</p>}
                  <div className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${own ? 'text-emerald-100' : 'text-neutral-400'}`}><time dateTime={message.created_at}>{dateTime(message.created_at)}</time>{message.expires_at && <span>· disappears</span>}{own && <button onClick={() => void deleteMessage(message.id)} title="Delete" aria-label="Delete" className="rounded p-0.5 hover:bg-black/10"><Trash2 size={12} /></button>}</div>
                </div>
              </div>;
            })}<div ref={messageEndRef} /></div>}
          </div>
          {messageError && <p className="px-4 pb-2 text-xs text-red-600">{messageError}</p>}
          <form onSubmit={handleSend} className="relative flex items-end gap-2 border-t border-neutral-100 p-3 sm:p-4">
            {pickerOpen && <div className="absolute bottom-16 left-3 z-10 w-72 rounded-2xl border border-neutral-200 bg-white p-3 shadow-xl">
              <div className="mb-2 grid grid-cols-4 gap-2">
                <button type="button" onClick={() => mediaInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-xl p-2 text-xs hover:bg-neutral-100"><ImageIcon size={20} />Photo</button>
                <button type="button" onClick={() => mediaInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-xl p-2 text-xs hover:bg-neutral-100"><Video size={20} />Video</button>
                <button type="button" onClick={() => mediaInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-xl p-2 text-xs hover:bg-neutral-100"><Film size={20} />GIF</button>
                <button type="button" onClick={() => mediaInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-xl p-2 text-xs hover:bg-neutral-100"><FileText size={20} />File</button>
              </div>
              <p className="border-t pt-2 text-[11px] text-neutral-400">GIFs and stickers can be selected as image files. A dedicated searchable GIF/sticker provider can be added later without changing the message system.</p>
              <button type="button" onClick={() => setPickerOpen(false)} className="absolute right-2 top-2 text-neutral-400"><X size={15} /></button>
            </div>}
            <input ref={mediaInputRef} type="file" className="hidden" accept="image/*,video/*,.pdf,.txt,.doc,.docx,.xls,.xlsx,.zip" onChange={e => { void handleFiles(e.target.files); e.currentTarget.value = ''; }} />
            <button type="button" onClick={() => setPickerOpen(v => !v)} disabled={uploading || sending} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-neutral-200 text-neutral-600 hover:bg-neutral-50 disabled:opacity-40" aria-label="Attach"><Plus size={20} /></button>
            <button type="button" onClick={() => setDraft(d => d + '😀')} className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-neutral-200 text-neutral-600 hover:bg-neutral-50 sm:flex" aria-label="Emoji"><Smile size={19} /></button>
            <textarea value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void handleSend(e as unknown as FormEvent); } }} rows={1} maxLength={4000} placeholder="Message anything…" className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm outline-none focus:border-emerald-400 focus:bg-white" />
            {recording ? <button type="button" onClick={stopRecording} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-500 text-white" aria-label="Stop recording"><Square size={16} fill="currentColor" /></button> :
            draft.trim() ? <button type="submit" disabled={sending || uploading} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-neutral-900 text-white disabled:opacity-40" aria-label="Send">{sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}</button> :
            <button type="button" onClick={() => void startRecording()} disabled={sending || uploading} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-neutral-900 text-white disabled:opacity-40" aria-label="Record voice message">{uploading ? <Loader2 size={18} className="animate-spin" /> : <Mic size={18} />}</button>}
          </form>
        </> :
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">{messageError ? <p className="text-sm text-red-600">{messageError}</p> : <Loader2 size={22} className="animate-spin text-neutral-400" />}</div>}
      </div>
    </section>
  );
}
