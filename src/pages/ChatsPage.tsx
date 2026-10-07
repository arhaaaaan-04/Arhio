import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Clock3, Loader2, MessageCircle, Plus, Search, Send, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/Avatar';
import type { Profile } from '@/types';

type Conversation = {
  id: string;
  user_one: string;
  user_two: string;
  retention_hours: number;
  updated_at: string;
};

type ChatMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  expires_at: string | null;
};

type ChatRow = {
  conversation: Conversation;
  profile: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>;
  latest: ChatMessage | null;
  unread: number;
  lastReadAt: string;
};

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
  const [listActionError, setListActionError] = useState('');
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [otherProfile, setOtherProfile] = useState<ChatRow['profile'] | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messageError, setMessageError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [chatRealtimeConnected, setChatRealtimeConnected] = useState(false);
  const [listRealtimeConnected, setListRealtimeConnected] = useState(false);
  const latestMessageId = messages[messages.length - 1]?.id;
  const nextMessageExpiration = messages.reduce<number | null>((nearest, message) => {
    if (!message.expires_at) return nearest;
    const expiration = new Date(message.expires_at).getTime();
    return nearest === null || expiration < nearest ? expiration : nearest;
  }, null);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const skipNextAutoScroll = useRef(false);
  const shouldScrollToLatest = useRef(true);

  const loadList = useCallback(async () => {
    if (!user) return;
    setListError('');
    const { data: conversations, error: conversationError } = await supabase
      .from('conversations')
      .select('*')
      .or(`user_one.eq.${user.id},user_two.eq.${user.id}`)
      .order('updated_at', { ascending: false })
      .limit(100);

    if (conversationError) {
      setListError(conversationError.message);
      setLoadingList(false);
      return;
    }
    const all = (conversations ?? []) as Conversation[];
    if (!all.length) {
      setRows([]);
      setLoadingList(false);
      return;
    }
    const ids = all.map((conversation) => conversation.id);
    const otherIds = all.map((conversation) =>
      conversation.user_one === user.id ? conversation.user_two : conversation.user_one,
    );
    const [membersResult, profilesResult, latestResult] = await Promise.all([
      supabase
        .from('conversation_members')
        .select('conversation_id, hidden_at, last_read_at')
        .eq('user_id', user.id)
        .in('conversation_id', ids),
      supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url')
        .in('id', otherIds),
      supabase
        .from('messages')
        .select('id, conversation_id, sender_id, body, created_at, expires_at')
        .in('conversation_id', ids)
        .order('created_at', { ascending: false })
        .limit(500),
    ]);
    if (membersResult.error || profilesResult.error || latestResult.error) {
      setListError(
        membersResult.error?.message ||
          profilesResult.error?.message ||
          latestResult.error?.message ||
          'Could not load conversations.',
      );
      setLoadingList(false);
      return;
    }

    const memberMap = new Map(
      (membersResult.data ?? []).map((member) => [member.conversation_id, member]),
    );
    const profileMap = new Map(
      (profilesResult.data ?? []).map((profile) => [profile.id, profile as ChatRow['profile']]),
    );
    const latestMap = new Map<string, ChatMessage>();
    for (const message of (latestResult.data ?? []) as ChatMessage[]) {
      if (!latestMap.has(message.conversation_id)) latestMap.set(message.conversation_id, message);
    }
    const visible = all.filter((conversation) => !memberMap.get(conversation.id)?.hidden_at);
    const minReadAt = visible
      .map((conversation) => memberMap.get(conversation.id)?.last_read_at)
      .filter((value): value is string => Boolean(value))
      .sort()[0];
    let unreadMessages: Pick<ChatMessage, 'conversation_id' | 'sender_id' | 'created_at'>[] = [];
    if (minReadAt && visible.length) {
      const { data: unreadData, error: unreadError } = await supabase
        .from('messages')
        .select('conversation_id, sender_id, created_at')
        .in('conversation_id', visible.map((conversation) => conversation.id))
        .neq('sender_id', user.id)
        .gt('created_at', minReadAt)
        .order('created_at', { ascending: false })
        .limit(5000);
      if (!unreadError) unreadMessages = (unreadData ?? []) as typeof unreadMessages;
    }
    const unreadByConversation = new Map<string, number>();
    for (const message of unreadMessages) {
      const member = memberMap.get(message.conversation_id);
      if (member?.last_read_at && message.created_at > member.last_read_at) {
        unreadByConversation.set(
          message.conversation_id,
          (unreadByConversation.get(message.conversation_id) ?? 0) + 1,
        );
      }
    }
    const nextRows = visible.flatMap((conversation) => {
      const otherId = conversation.user_one === user.id ? conversation.user_two : conversation.user_one;
      const profile = profileMap.get(otherId);
      if (!profile) return [];
      return [{
        conversation,
        profile,
        latest: latestMap.get(conversation.id) ?? null,
        unread: unreadByConversation.get(conversation.id) ?? 0,
        lastReadAt: memberMap.get(conversation.id)?.last_read_at ?? new Date(0).toISOString(),
      }];
    });
    nextRows.sort((a, b) => (b.latest?.created_at ?? b.conversation.updated_at).localeCompare(
      a.latest?.created_at ?? a.conversation.updated_at,
    ));
    setRows(nextRows);
    setLoadingList(false);
  }, [user]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    const search = query.trim();
    if (search.length < 1 || !user) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const safeQuery = search.replace(/[\\%_]/g, '\\$&');
      const [usernames, displayNames] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, username, display_name, bio, avatar_url, created_at')
          .neq('id', user.id)
          .ilike('username', `%${safeQuery}%`)
          .limit(12),
        supabase
          .from('profiles')
          .select('id, username, display_name, bio, avatar_url, created_at')
          .neq('id', user.id)
          .ilike('display_name', `%${safeQuery}%`)
          .limit(12),
      ]);
      const profiles = new Map<string, Profile>();
      for (const profile of [...(usernames.data ?? []), ...(displayNames.data ?? [])]) {
        profiles.set(profile.id, profile as Profile);
      }
      if (!cancelled) {
        setSearchResults([...profiles.values()].slice(0, 12));
        setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, user]);

  const loadMessages = useCallback(async (id: string, reset = true) => {
    if (reset) {
      setMessagesLoading(true);
      setMessageError('');
    }
    const { data, error } = await supabase
      .from('messages')
      .select('id, conversation_id, sender_id, body, created_at, expires_at')
      .eq('conversation_id', id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) {
      setMessageError('Could not load these messages. You may not have access to this conversation.');
      setMessagesLoading(false);
      return;
    }
    const ordered = ((data ?? []) as ChatMessage[]).reverse();
    if (reset) {
      setMessages(ordered);
    } else {
      setMessages((current) => {
        const merged = new Map(current.map((message) => [message.id, message]));
        for (const message of ordered) merged.set(message.id, message);
        return [...merged.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
      });
    }
    setHasOlder((data?.length ?? 0) === 50);
    setMessagesLoading(false);
  }, []);

  const markRead = useCallback(async (id: string) => {
    if (!user) return;
    await supabase
      .from('conversation_members')
      .update({ last_read_at: new Date().toISOString(), hidden_at: null })
      .eq('conversation_id', id)
      .eq('user_id', user.id);
  }, [user]);

  useEffect(() => {
    if (!conversationId || !user) {
      setSelectedConversation(null);
      setOtherProfile(null);
      setMessages([]);
      return;
    }
    shouldScrollToLatest.current = true;
    let cancelled = false;
    setMessagesLoading(true);
    setMessageError('');
    (async () => {
      const { data: conversation, error } = await supabase
        .from('conversations')
        .select('*')
        .eq('id', conversationId)
        .maybeSingle();
      if (cancelled) return;
      if (error || !conversation || ![conversation.user_one, conversation.user_two].includes(user.id)) {
        setSelectedConversation(null);
        setMessageError('Conversation not found or you do not have access.');
        setMessagesLoading(false);
        return;
      }
      const typedConversation = conversation as Conversation;
      setSelectedConversation(typedConversation);
      const otherId = typedConversation.user_one === user.id
        ? typedConversation.user_two
        : typedConversation.user_one;
      const { data: profile } = await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url')
        .eq('id', otherId)
        .maybeSingle();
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
    const channel = supabase
      .channel(`arhio-chat-${conversationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const deleted = payload.old as Partial<ChatMessage>;
            if (deleted.id) setMessages((current) => current.filter((message) => message.id !== deleted.id));
          } else {
            const incoming = payload.new as ChatMessage;
            setMessages((current) => {
              if (current.some((message) => message.id === incoming.id)) return current;
              return [...current, incoming].slice(-50);
            });
            void markRead(conversationId);
            void loadList();
          }
        },
      )
      .subscribe((status) => setChatRealtimeConnected(status === 'SUBSCRIBED'));
    return () => {
      setChatRealtimeConnected(false);
      void supabase.removeChannel(channel);
    };
  }, [conversationId, user, markRead, loadList]);

  useEffect(() => {
    if (!conversationId || !user) return;
    if (chatRealtimeConnected && listRealtimeConnected) return;
    const refresh = window.setInterval(() => {
      if (!chatRealtimeConnected) void loadMessages(conversationId, false);
      if (!listRealtimeConnected) void loadList();
    }, 20_000);
    return () => window.clearInterval(refresh);
  }, [conversationId, user, loadMessages, loadList, chatRealtimeConnected, listRealtimeConnected]);

  useEffect(() => {
    if (skipNextAutoScroll.current) {
      skipNextAutoScroll.current = false;
      return;
    }
    const container = messagesContainerRef.current;
    if (!container) return;
    const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 160;
    if (shouldScrollToLatest.current || nearBottom) {
      messageEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      shouldScrollToLatest.current = false;
    }
  }, [messages.length, latestMessageId, conversationId]);

  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`arhio-chat-list-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => {
        void loadList();
      })
      .subscribe((status) => setListRealtimeConnected(status === 'SUBSCRIBED'));
    return () => {
      setListRealtimeConnected(false);
      void supabase.removeChannel(channel);
    };
  }, [user, loadList]);

  useEffect(() => {
    if (nextMessageExpiration === null) return;
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setMessages((current) => current.filter(
        (message) => !message.expires_at || new Date(message.expires_at).getTime() > now,
      ));
    }, Math.max(0, nextMessageExpiration - Date.now()));
    return () => window.clearTimeout(timer);
  }, [nextMessageExpiration]);

  async function openChat(profile: Profile | ChatRow['profile']) {
    if (!user) return;
    setListActionError('');
    const [first, second] = [user.id, profile.id].sort();
    const { data: existing, error: lookupError } = await supabase
      .from('conversations')
      .select('*')
      .eq('user_one', first)
      .eq('user_two', second)
      .maybeSingle();
    if (lookupError) {
      setListActionError(lookupError.message);
      return;
    }
    let conversation = existing as Conversation | null;
    if (!conversation) {
      const { data, error } = await supabase
        .from('conversations')
        .insert({ user_one: first, user_two: second })
        .select('*')
        .single();
      if (error) {
        const { data: raced } = await supabase
          .from('conversations')
          .select('*')
          .eq('user_one', first)
          .eq('user_two', second)
          .maybeSingle();
        if (!raced) {
          setListActionError(error.message);
          return;
        }
        conversation = raced as Conversation;
      } else {
        conversation = data as Conversation;
      }
    }
    await supabase
      .from('conversation_members')
      .update({ hidden_at: null })
      .eq('conversation_id', conversation.id)
      .eq('user_id', user.id);
    await loadList();
    setQuery('');
    navigate(`/chats/${conversation.id}`);
  }

  async function handleSend(event: FormEvent) {
    event.preventDefault();
    if (!user || !selectedConversation || !draft.trim() || sending) return;
    const body = draft.trim();
    if (body.length > 4000) {
      setMessageError('Messages can be up to 4,000 characters.');
      return;
    }
    setSending(true);
    setDraft('');
    setMessageError('');
    const { error } = await supabase.from('messages').insert({
      conversation_id: selectedConversation.id,
      sender_id: user.id,
      body,
    });
    if (error) {
      setDraft(body);
      setMessageError(error.message);
    } else {
      await loadMessages(selectedConversation.id);
      await markRead(selectedConversation.id);
      await loadList();
    }
    setSending(false);
  }

  async function loadOlderMessages() {
    if (!selectedConversation || !messages.length || olderLoading) return;
    setOlderLoading(true);
    const oldest = messages[0];
    const { data, error } = await supabase
      .from('messages')
      .select('id, conversation_id, sender_id, body, created_at, expires_at')
      .eq('conversation_id', selectedConversation.id)
      .lt('created_at', oldest.created_at)
      .order('created_at', { ascending: false })
      .limit(50);
      if (!error && data) {
      const older = (data as ChatMessage[]).reverse();
      skipNextAutoScroll.current = true;
      setMessages((current) => [...older, ...current]);
      setHasOlder(data.length === 50);
    }
    setOlderLoading(false);
  }

  async function deleteMessage(messageId: string) {
    const { error } = await supabase.from('messages').delete().eq('id', messageId);
    if (error) setMessageError(error.message);
    else {
      setMessages((current) => current.filter((message) => message.id !== messageId));
      void loadList();
    }
  }

  async function hideConversation(id: string) {
    if (!user) return;
    const { error } = await supabase
      .from('conversation_members')
      .update({ hidden_at: new Date().toISOString() })
      .eq('conversation_id', id)
      .eq('user_id', user.id);
    if (error) setListActionError(error.message);
    else {
      setRows((current) => current.filter((row) => row.conversation.id !== id));
      if (conversationId === id) navigate('/chats');
    }
  }

  async function setRetention(hours: number) {
    if (!selectedConversation) return;
    const { error } = await supabase
      .from('conversations')
      .update({ retention_hours: hours })
      .eq('id', selectedConversation.id);
    if (error) setMessageError(error.message);
    else setSelectedConversation({ ...selectedConversation, retention_hours: hours });
  }

  return (
    <section className="mx-auto flex h-[calc(100dvh-9.5rem)] min-h-[520px] max-w-6xl overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm md:h-[calc(100dvh-4rem)] md:min-h-[620px]">
      <aside className={`${conversationId ? 'hidden md:flex' : 'flex'} w-full flex-col border-r border-neutral-200 md:w-[340px] md:shrink-0`}>
        <div className="border-b border-neutral-100 p-4">
          <div className="mb-4 flex items-center justify-between">
            <h1 className="text-xl font-bold">Chats</h1>
            <MessageCircle className="text-emerald-600" size={21} />
          </div>
          <label className="relative block">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find by username or name"
              className="w-full rounded-xl bg-neutral-100 py-2.5 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-emerald-200"
            />
          </label>
        </div>
        {listActionError && <p className="px-4 pt-3 text-xs text-red-600">{listActionError}</p>}
        {query.trim() ? (
          <div className="flex-1 overflow-y-auto p-2">
            {searching ? (
              <div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin text-neutral-400" /></div>
            ) : searchResults.length ? searchResults.map((profile) => (
              <button
                type="button"
                key={profile.id}
                onClick={() => void openChat(profile)}
                className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-neutral-50"
              >
                <Avatar src={profile.avatar_url} alt={profile.username} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{profile.display_name || profile.username}</span>
                  <span className="block truncate text-xs text-neutral-500">@{profile.username}</span>
                </span>
                <Plus size={18} className="text-emerald-600" />
              </button>
            )) : <p className="px-3 py-8 text-center text-sm text-neutral-400">No users found.</p>}
          </div>
        ) : loadingList ? (
          <div className="flex flex-1 justify-center py-10"><Loader2 size={22} className="animate-spin text-neutral-400" /></div>
        ) : listError ? (
          <div className="p-4 text-center text-sm text-red-600">
            <p>{listError}</p>
            <button className="mt-2 underline" onClick={() => { setLoadingList(true); void loadList(); }}>Try again</button>
          </div>
        ) : rows.length ? (
          <div className="flex-1 overflow-y-auto p-2">
            {rows.map((row) => (
              <div key={row.conversation.id} className="group relative">
                <Link
                  to={`/chats/${row.conversation.id}`}
                  className={`flex items-center gap-3 rounded-xl p-3 pr-11 transition hover:bg-neutral-50 ${conversationId === row.conversation.id ? 'bg-emerald-50' : ''}`}
                >
                  <Avatar src={row.profile.avatar_url} alt={row.profile.username} size={48} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-semibold">{row.profile.display_name || row.profile.username}</p>
                      <span className="shrink-0 text-[10px] text-neutral-400">{relativeTime(row.latest?.created_at || row.conversation.updated_at)}</span>
                    </div>
                    <p className="truncate text-xs text-neutral-500">
                      {row.latest?.sender_id === user?.id ? 'You: ' : ''}
                      {row.latest?.body || `@${row.profile.username}`}
                    </p>
                  </div>
                  {row.unread > 0 && <span className="absolute bottom-3 right-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">{row.unread}</span>}
                </Link>
                <button
                  type="button"
                  title="Hide this conversation"
                  aria-label={`Hide chat with ${row.profile.username}`}
                  onClick={() => void hideConversation(row.conversation.id)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-neutral-300 hover:bg-white hover:text-red-500 md:opacity-0 md:group-hover:opacity-100"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
            <div className="mb-3 rounded-full bg-emerald-50 p-4 text-emerald-600"><MessageCircle size={24} /></div>
            <p className="font-semibold">Your chats live here</p>
            <p className="mt-1 text-sm text-neutral-500">Search for an Arhio user above to start a private conversation.</p>
          </div>
        )}
      </aside>

      <div className={`${conversationId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {!conversationId ? (
          <div className="hidden flex-1 flex-col items-center justify-center text-center md:flex">
            <MessageCircle size={36} className="text-neutral-300" />
            <p className="mt-3 text-sm font-medium text-neutral-500">Choose a chat or find someone new.</p>
          </div>
        ) : selectedConversation && otherProfile ? (
          <>
            <header className="flex items-center gap-3 border-b border-neutral-100 px-4 py-3">
              <button onClick={() => navigate('/chats')} className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 md:hidden" aria-label="Back to chats">
                <ArrowLeft size={19} />
              </button>
              <Link to={`/u/${otherProfile.username}`} className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar src={otherProfile.avatar_url} alt={otherProfile.username} size={40} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{otherProfile.display_name || otherProfile.username}</span>
                  <span className="block truncate text-xs text-neutral-500">@{otherProfile.username}</span>
                </span>
              </Link>
              <label className="flex items-center gap-2 rounded-lg border border-neutral-200 px-2 py-1.5 text-xs text-neutral-600">
                <Clock3 size={14} className="text-emerald-600" />
                <span className="hidden sm:inline">Disappearing</span>
                <select
                  value={selectedConversation.retention_hours}
                  onChange={(event) => void setRetention(Number(event.target.value))}
                  className="max-w-[100px] bg-transparent font-medium outline-none"
                  aria-label="Disappearing message timer"
                >
                  <option value={0}>Off</option>
                  <option value={24}>24 hours</option>
                  <option value={168}>7 days</option>
                </select>
              </label>
            </header>
            {selectedConversation.retention_hours > 0 && (
              <div className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-center text-xs text-amber-800">
                New messages disappear after {selectedConversation.retention_hours === 24 ? '24 hours' : '7 days'}.
              </div>
            )}
            <div ref={messagesContainerRef} className="flex-1 overflow-y-auto px-3 py-4 sm:px-6">
              {hasOlder && (
                <div className="mb-4 text-center">
                  <button onClick={() => void loadOlderMessages()} disabled={olderLoading} className="text-xs font-medium text-emerald-700 disabled:opacity-50">
                    {olderLoading ? 'Loading…' : 'Load earlier messages'}
                  </button>
                </div>
              )}
              {messagesLoading ? (
                <div className="flex justify-center py-12"><Loader2 size={22} className="animate-spin text-neutral-400" /></div>
              ) : messages.length === 0 ? (
                <div className="flex h-full min-h-52 flex-col items-center justify-center text-center">
                  <p className="font-semibold text-neutral-700">Say hello</p>
                  <p className="mt-1 text-sm text-neutral-400">This is the start of your private conversation.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {messages.map((message) => {
                    const own = message.sender_id === user?.id;
                    return (
                      <div key={message.id} className={`group flex ${own ? 'justify-end' : 'justify-start'}`}>
                        <div className={`relative max-w-[82%] rounded-2xl px-4 py-2.5 sm:max-w-[70%] ${own ? 'rounded-br-md bg-emerald-600 text-white' : 'rounded-bl-md bg-neutral-100 text-neutral-900'}`}>
                          <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>
                          <div className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${own ? 'text-emerald-100' : 'text-neutral-400'}`}>
                            <time dateTime={message.created_at}>{dateTime(message.created_at)}</time>
                            {message.expires_at && <span title={`Expires ${new Date(message.expires_at).toLocaleString()}`}>· disappears</span>}
                            {own && <button onClick={() => void deleteMessage(message.id)} title="Delete your message" aria-label="Delete your message" className="rounded p-0.5 text-emerald-100 hover:bg-emerald-500 hover:text-white"><Trash2 size={12} /></button>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messageEndRef} />
                </div>
              )}
            </div>
            {messageError && <p className="px-4 pb-2 text-xs text-red-600">{messageError}</p>}
            <form onSubmit={handleSend} className="flex items-end gap-2 border-t border-neutral-100 p-3 sm:p-4">
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void handleSend(event as unknown as FormEvent);
                  }
                }}
                rows={1}
                maxLength={4000}
                placeholder="Write a message…"
                className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm outline-none focus:border-emerald-400 focus:bg-white"
              />
              <button type="submit" disabled={!draft.trim() || sending} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-neutral-900 text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40" aria-label="Send message">
                {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              </button>
            </form>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            {messageError ? <p className="text-sm text-red-600">{messageError}</p> : <Loader2 size={22} className="animate-spin text-neutral-400" />}
            {messageError && <button onClick={() => navigate('/chats')} className="mt-3 text-sm font-medium text-emerald-700">Back to chats</button>}
          </div>
        )}
      </div>
    </section>
  );
}
