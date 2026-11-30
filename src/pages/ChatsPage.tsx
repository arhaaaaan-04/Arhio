import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Edit3, FileText, Film, Image as ImageIcon, Loader2, MessageCircle,
  Mic, Pin, Plus, Reply, Search, Send, Smile, Square, Trash2, Users, Video, X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/Avatar';
import type { Profile } from '@/types';

type Conversation = {
  id: string; user_one: string; user_two: string; retention_hours: number; updated_at: string;
  is_group?: boolean; group_name?: string | null; created_by?: string | null;
};
type MessageType = 'text' | 'image' | 'video' | 'voice' | 'gif' | 'sticker' | 'file';
type ChatMessage = {
  id: string; conversation_id: string; sender_id: string; body: string | null; message_type: MessageType;
  media_path: string | null; media_name: string | null; media_mime_type: string | null;
  media_size_bytes: number | null; media_duration_ms: number | null; created_at: string; expires_at: string | null;
  reply_to_message_id?: string | null; edited_at?: string | null;
};
type ChatRow = {
  conversation: Conversation;
  profile: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'> | null;
  latest: ChatMessage | null; unread: number;
};
type Reaction = { id?: string; message_id: string; user_id: string; reaction: string };
type MediaPreview = { path: string; url: string };
const reactionChoices = ['👍','❤️','😂','😮','😢','🔥'];

const dateTime = (value: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value));
const relativeTime = (value?: string) => {
  if (!value) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'now'; if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(value));
};
const messagePreview = (m: ChatMessage | null) => {
  if (!m) return '';
  if (m.message_type === 'image') return '📷 Photo'; if (m.message_type === 'video') return '🎥 Video';
  if (m.message_type === 'voice') return '🎙️ Voice message'; if (m.message_type === 'gif') return '🎞️ GIF';
  if (m.message_type === 'sticker') return '🧩 Sticker'; if (m.message_type === 'file') return `📎 ${m.media_name || 'File'}`;
  return m.body || '';
};
const mediaKind = (file: File): MessageType => {
  if (file.type.startsWith('image/gif')) return 'gif';
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  return 'file';
};
const formatBytes = (bytes: number | null) => !bytes ? '' : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export function ChatsPage() {
  const { user } = useAuth();
  const { conversationId } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();
  const [rows,setRows]=useState<ChatRow[]>([]); const [loadingList,setLoadingList]=useState(true); const [listError,setListError]=useState('');
  const [query,setQuery]=useState(''); const [searchResults,setSearchResults]=useState<Profile[]>([]); const [searching,setSearching]=useState(false);
  const [selectedConversation,setSelectedConversation]=useState<Conversation|null>(null); const [otherProfile,setOtherProfile]=useState<ChatRow['profile']>(null);
  const [messages,setMessages]=useState<ChatMessage[]>([]); const [mediaUrls,setMediaUrls]=useState<MediaPreview[]>([]); const [messagesLoading,setMessagesLoading]=useState(false);
  const [messageError,setMessageError]=useState(''); const [draft,setDraft]=useState(''); const [sending,setSending]=useState(false); const [uploading,setUploading]=useState(false);
  const [olderLoading,setOlderLoading]=useState(false); const [hasOlder,setHasOlder]=useState(false); const [pickerOpen,setPickerOpen]=useState(false); const [recording,setRecording]=useState(false);
  const [chatRealtimeConnected,setChatRealtimeConnected]=useState(false); const [listRealtimeConnected,setListRealtimeConnected]=useState(false);
  const [replyingTo,setReplyingTo]=useState<ChatMessage|null>(null); const [editingId,setEditingId]=useState<string|null>(null);
  const [reactions,setReactions]=useState<Reaction[]>([]); const [pinned,setPinned]=useState<Set<string>>(new Set());
  const [online,setOnline]=useState(false); const [typing,setTyping]=useState(false); const chatChannelRef=useRef<ReturnType<typeof supabase.channel>|null>(null);
  const [groupModal,setGroupModal]=useState(false); const [groupName,setGroupName]=useState(''); const [groupMembers,setGroupMembers]=useState<Profile[]>([]); const [creatingGroup,setCreatingGroup]=useState(false);

  const mediaInputRef=useRef<HTMLInputElement>(null); const messageEndRef=useRef<HTMLDivElement>(null); const messagesContainerRef=useRef<HTMLDivElement>(null);
  const recorderRef=useRef<MediaRecorder|null>(null); const recorderStreamRef=useRef<MediaStream|null>(null); const audioChunksRef=useRef<Blob[]>([]);
  const skipNextAutoScroll=useRef(false); const shouldScrollToLatest=useRef(true); const typingTimer=useRef<number|undefined>(undefined); const messagesRef=useRef<ChatMessage[]>([]); messagesRef.current=messages;

  const loadList=useCallback(async()=>{
    if(!user)return; setListError('');
    const [directResult, groupMembershipResult]=await Promise.all([
      supabase.from('conversations').select('*').or(`user_one.eq.${user.id},user_two.eq.${user.id}`).order('updated_at',{ascending:false}).limit(100),
      supabase.from('group_members').select('conversation_id').eq('user_id',user.id)
    ]);
    if(directResult.error && groupMembershipResult.error){setListError(directResult.error.message);setLoadingList(false);return;}
    const direct=(directResult.data??[]) as Conversation[];
    const groupIds=(groupMembershipResult.data??[]).map(x=>x.conversation_id);
    let groups:Conversation[]=[];
    if(groupIds.length){const {data,error}=await supabase.from('conversations').select('*').in('id',groupIds).eq('is_group',true);if(error){setListError(error.message);setLoadingList(false);return;}groups=(data??[]) as Conversation[];}
    const all=[...direct.filter(c=>!c.is_group),...groups]; if(!all.length){setRows([]);setLoadingList(false);return;}
    const ids=all.map(c=>c.id); const otherIds=all.filter(c=>!c.is_group).map(c=>c.user_one===user.id?c.user_two:c.user_one).filter(Boolean);
    const [members,profiles,latest]=await Promise.all([
      supabase.from('conversation_members').select('conversation_id,hidden_at,last_read_at').eq('user_id',user.id).in('conversation_id',ids),
      otherIds.length?supabase.from('profiles').select('id,username,display_name,avatar_url').in('id',otherIds):Promise.resolve({data:[],error:null}),
      supabase.from('messages').select('id,conversation_id,sender_id,body,message_type,media_path,media_name,media_mime_type,media_size_bytes,media_duration_ms,created_at,expires_at,reply_to_message_id,edited_at').in('conversation_id',ids).order('created_at',{ascending:false}).limit(500)
    ]);
    if(members.error||profiles.error||latest.error){setListError(members.error?.message||profiles.error?.message||latest.error?.message||'Could not load conversations.');setLoadingList(false);return;}
    const memberMap=new Map((members.data??[]).map(m=>[m.conversation_id,m])); const profileMap=new Map((profiles.data??[]).map(p=>[p.id,p as ChatRow['profile']]));
    const latestMap=new Map<string,ChatMessage>(); for(const m of (latest.data??[]) as ChatMessage[])if(!latestMap.has(m.conversation_id))latestMap.set(m.conversation_id,m);
    const unread=new Map<string,number>(); for(const m of (latest.data??[]) as ChatMessage[]){const member=memberMap.get(m.conversation_id);if(m.sender_id!==user.id&&member?.last_read_at&&m.created_at>member.last_read_at)unread.set(m.conversation_id,(unread.get(m.conversation_id)??0)+1);}
    const nextRows: ChatRow[] = [];
    for (const c of all) {
      const latestMessage = latestMap.get(c.id) ?? null;
      const unreadCount = unread.get(c.id) ?? 0;
      if (c.is_group) {
        nextRows.push({ conversation: c, profile: null, latest: latestMessage, unread: unreadCount });
        continue;
      }
      const oid = c.user_one === user.id ? c.user_two : c.user_one;
      const profile = profileMap.get(oid);
      if (profile) {
        nextRows.push({ conversation: c, profile, latest: latestMessage, unread: unreadCount });
      }
    }
    nextRows.sort((a, b) =>
      (b.latest?.created_at ?? b.conversation.updated_at).localeCompare(
        a.latest?.created_at ?? a.conversation.updated_at
      )
    );
    setRows(nextRows.filter(r => !memberMap.get(r.conversation.id)?.hidden_at));
    setLoadingList(false);
  },[user]);

  useEffect(()=>{void loadList();},[loadList]);

  useEffect(()=>{
    const search=query.trim(); if(!search||!user){setSearchResults([]);setSearching(false);return;}
    let cancelled=false;setSearching(true);const timer=window.setTimeout(async()=>{
      const safe=search.replace(/[\\%_]/g,'\\\\$&');
      const [a,b]=await Promise.all([supabase.from('profiles').select('id,username,display_name,bio,avatar_url,created_at').neq('id',user.id).ilike('username',`%${safe}%`).limit(12),supabase.from('profiles').select('id,username,display_name,bio,avatar_url,created_at').neq('id',user.id).ilike('display_name',`%${safe}%`).limit(12)]);
      const map=new Map<string,Profile>();for(const p of [...(a.data??[]),...(b.data??[])])map.set(p.id,p as Profile);if(!cancelled){setSearchResults([...map.values()].slice(0,12));setSearching(false);}
    },250);return()=>{cancelled=true;window.clearTimeout(timer);};
  },[query,user]);

  const loadExtras=useCallback(async(id:string)=>{
    const ids=messagesRef.current.map(m=>m.id);
    const [r,p]=await Promise.all([ids.length?supabase.from('message_reactions').select('id,message_id,user_id,reaction').in('message_id',ids):Promise.resolve({data:[],error:null}),supabase.from('conversation_pins').select('message_id').eq('conversation_id',id)]);
    if(!r.error)setReactions((r.data??[]) as Reaction[]); if(!p.error)setPinned(new Set((p.data??[]).map(x=>x.message_id)));
  },[]);

  const loadMessages=useCallback(async(id:string,reset=true)=>{
    if(reset){setMessagesLoading(true);setMessageError('');}
    const {data,error}=await supabase.from('messages').select('id,conversation_id,sender_id,body,message_type,media_path,media_name,media_mime_type,media_size_bytes,media_duration_ms,created_at,expires_at,reply_to_message_id,edited_at').eq('conversation_id',id).order('created_at',{ascending:false}).limit(50);
    if(error){setMessageError('Could not load these messages.');setMessagesLoading(false);return;}
    const ordered=((data??[]) as ChatMessage[]).reverse();setMessages(reset?ordered:current=>{const map=new Map(current.map(m=>[m.id,m]));for(const m of ordered)map.set(m.id,m);return[...map.values()].sort((a,b)=>a.created_at.localeCompare(b.created_at));});setHasOlder((data?.length??0)===50);setMessagesLoading(false);
  },[]);

  useEffect(()=>{if(messages.length&&selectedConversation)void loadExtras(selectedConversation.id);},[messages.length,selectedConversation?.id,loadExtras]);

  const markRead=useCallback(async(id:string)=>{if(!user)return;await supabase.from('conversation_members').update({last_read_at:new Date().toISOString(),hidden_at:null}).eq('conversation_id',id).eq('user_id',user.id);},[user]);

  useEffect(()=>{
    if(!conversationId||!user){setSelectedConversation(null);setOtherProfile(null);setMessages([]);return;}
    shouldScrollToLatest.current=true;let cancelled=false;
    (async()=>{setMessagesLoading(true);setMessageError('');const {data:c,error}=await supabase.from('conversations').select('*').eq('id',conversationId).maybeSingle();if(cancelled)return;
      if(error||!c||(!c.is_group&&![c.user_one,c.user_two].includes(user.id))){setSelectedConversation(null);setMessageError('Conversation not found or you do not have access.');setMessagesLoading(false);return;}
      const typed=c as Conversation;setSelectedConversation(typed);
      if(typed.is_group){setOtherProfile(null);}else{const oid=typed.user_one===user.id?typed.user_two:typed.user_one;const {data:p}=await supabase.from('profiles').select('id,username,display_name,avatar_url').eq('id',oid).maybeSingle();if(cancelled)return;setOtherProfile(p as ChatRow['profile']);}
      await loadMessages(conversationId);await markRead(conversationId);void loadList();
    })();return()=>{cancelled=true;};
  },[conversationId,user,loadMessages,markRead,loadList]);

  useEffect(()=>{
    if(!conversationId||!user)return;
    const channel=supabase.channel(`arhio-chat-${conversationId}`); chatChannelRef.current=channel;
    channel.on('postgres_changes',{event:'*',schema:'public',table:'messages',filter:`conversation_id=eq.${conversationId}`},payload=>{
      if(payload.eventType==='DELETE'){const id=(payload.old as Partial<ChatMessage>).id;if(id)setMessages(c=>c.filter(m=>m.id!==id));}
      else{const incoming=payload.new as ChatMessage;setMessages(c=>{const exists=c.some(m=>m.id===incoming.id);return exists?c.map(m=>m.id===incoming.id?incoming:m):[...c,incoming].slice(-50)});void markRead(conversationId);void loadList();}
    }).on('presence',{event:'sync'},()=>{const state=channel.presenceState();setOnline(Object.keys(state).some(k=>state[k].some((p:any)=>p.user_id!==user.id)));})
    .on('presence',{event:'join'},()=>setOnline(true)).on('presence',{event:'leave'},()=>setOnline(false))
    .on('postgres_changes',{event:'*',schema:'public',table:'message_reactions'},()=>{void loadExtras(conversationId);})
    .on('postgres_changes',{event:'*',schema:'public',table:'conversation_pins',filter:`conversation_id=eq.${conversationId}`},()=>{void loadExtras(conversationId);})
    .on('broadcast',{event:'typing'},({payload})=>{if(payload.user_id!==user.id){setTyping(Boolean(payload.typing));window.setTimeout(()=>setTyping(false),2500);}})
    .subscribe(async status=>{setChatRealtimeConnected(status==='SUBSCRIBED');if(status==='SUBSCRIBED')await channel.track({user_id:user.id,online_at:new Date().toISOString()});});
    return()=>{chatChannelRef.current=null;setChatRealtimeConnected(false);void supabase.removeChannel(channel);};
  },[conversationId,user,markRead,loadList,loadExtras]);

  useEffect(()=>{if(!user)return;const channel=supabase.channel(`arhio-chat-list-${user.id}`).on('postgres_changes',{event:'*',schema:'public',table:'messages'},()=>void loadList()).subscribe(status=>setListRealtimeConnected(status==='SUBSCRIBED'));return()=>{setListRealtimeConnected(false);void supabase.removeChannel(channel);};},[user,loadList]);
  useEffect(()=>{if(!conversationId||(!chatRealtimeConnected&&!listRealtimeConnected))return;const timer=window.setInterval(()=>{if(!chatRealtimeConnected)void loadMessages(conversationId,false);if(!listRealtimeConnected)void loadList();},20000);return()=>window.clearInterval(timer);},[conversationId,chatRealtimeConnected,listRealtimeConnected,loadMessages,loadList]);

  useEffect(()=>{const paths=messages.map(m=>m.media_path).filter((p):p is string=>Boolean(p));if(!paths.length){setMediaUrls([]);return;}let cancelled=false;(async()=>{const result=await Promise.all(paths.map(async path=>{const {data}=await supabase.storage.from('chat-media').createSignedUrl(path,3600);return data?.signedUrl?{path,url:data.signedUrl}:null;}));if(!cancelled)setMediaUrls(result.filter((x):x is MediaPreview=>Boolean(x)));})();return()=>{cancelled=true;};},[messages]);
  useEffect(()=>{if(skipNextAutoScroll.current){skipNextAutoScroll.current=false;return;}const c=messagesContainerRef.current;if(!c)return;const near=c.scrollHeight-c.scrollTop-c.clientHeight<160;if(shouldScrollToLatest.current||near){messageEndRef.current?.scrollIntoView({behavior:'smooth',block:'end'});shouldScrollToLatest.current=false;}},[messages.length,conversationId]);

  const mediaUrl=(path:string|null)=>path?mediaUrls.find(m=>m.path===path)?.url:undefined;
  const replyTarget=(id?:string|null)=>id?messages.find(m=>m.id===id):undefined;

  async function openChat(profile:Profile){
    if(!user)return;const [first,second]=[user.id,profile.id].sort();const {data:existing,error:lookupError}=await supabase.from('conversations').select('*').eq('user_one',first).eq('user_two',second).maybeSingle();if(lookupError){setMessageError(lookupError.message);return;}
    let c=existing as Conversation|null;if(!c){const {data,error}=await supabase.from('conversations').insert({user_one:first,user_two:second,is_group:false}).select('*').single();if(error){const {data:raced}=await supabase.from('conversations').select('*').eq('user_one',first).eq('user_two',second).maybeSingle();if(!raced){setMessageError(error.message);return;}c=raced as Conversation;}else c=data as Conversation;}
    await supabase.from('conversation_members').update({hidden_at:null}).eq('conversation_id',c.id).eq('user_id',user.id);await loadList();setQuery('');navigate(`/chats/${c.id}`);
  }

  async function createGroup(){
    if(!user||!groupName.trim()||groupMembers.length<1)return;setCreatingGroup(true);setMessageError('');
    const first=groupMembers[0].id;const [u1,u2]=[user.id,first].sort();
    const {data,error}=await supabase.from('conversations').insert({user_one:u1,user_two:u2,is_group:true,group_name:groupName.trim().slice(0,60),created_by:user.id}).select('*').single();
    if(error){setMessageError(error.message);setCreatingGroup(false);return;}
    const members=[...new Set([user.id,...groupMembers.map(p=>p.id)])];
    const {error:gmError}=await supabase.from('group_members').insert(members.map(id=>({conversation_id:data.id,user_id:id,role:id===user.id?'owner':'member'})));
    if(gmError){await supabase.from('conversations').delete().eq('id',data.id);setMessageError(`Could not add group members: ${gmError.message}`);setCreatingGroup(false);return;}
    const {error:cmError}=await supabase.from('conversation_members').insert(members.map(id=>({conversation_id:data.id,user_id:id})));
    if(cmError){await supabase.from('group_members').delete().eq('conversation_id',data.id);await supabase.from('conversations').delete().eq('id',data.id);setMessageError(`Could not finish group setup: ${cmError.message}`);setCreatingGroup(false);return;}
    setGroupModal(false);setGroupName('');setGroupMembers([]);setCreatingGroup(false);await loadList();navigate(`/chats/${data.id}`);
  }

  async function sendMessage(type:MessageType,body:string|null,file?:File,durationMs?:number){
    if(!user||!selectedConversation||sending||uploading)return;setMessageError('');let mediaPath:string|null=null;setUploading(Boolean(file));
    if(file){const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'_');mediaPath=`${user.id}/${selectedConversation.id}/${crypto.randomUUID()}-${safe}`;const {error}=await supabase.storage.from('chat-media').upload(mediaPath,file,{contentType:file.type||'application/octet-stream',upsert:false});if(error){setMessageError(`Upload failed: ${error.message}`);setUploading(false);return;}}
    const {error}=await supabase.from('messages').insert({conversation_id:selectedConversation.id,sender_id:user.id,body:body||null,message_type:type,media_path:mediaPath,media_name:file?.name||null,media_mime_type:file?.type||null,media_size_bytes:file?.size||null,media_duration_ms:durationMs||null,reply_to_message_id:replyingTo?.id||null});
    setUploading(false);if(error){if(mediaPath)await supabase.storage.from('chat-media').remove([mediaPath]);setMessageError(error.message);return;}setReplyingTo(null);shouldScrollToLatest.current=true;await loadMessages(selectedConversation.id);await markRead(selectedConversation.id);await loadList();
  }

  async function handleSend(event:FormEvent){event.preventDefault();const body=draft.trim();if(!body||!selectedConversation||sending)return;if(body.length>4000){setMessageError('Messages can be up to 4,000 characters.');return;}
    if(editingId){setSending(true);const {error}=await supabase.from('messages').update({body,edited_at:new Date().toISOString()}).eq('id',editingId).eq('sender_id',user?.id);if(error)setMessageError(error.message);else{setDraft('');setEditingId(null);await loadMessages(selectedConversation.id);}setSending(false);return;}
    setSending(true);setDraft('');await sendMessage('text',body);setSending(false);
  }

  async function handleFiles(files:FileList|null){if(!files?.length)return;const file=files[0];const max=file.type.startsWith('video/')?50*1024*1024:20*1024*1024;if(file.size>max){setMessageError(`This file is too large. Maximum is ${Math.round(max/(1024*1024))} MB.`);return;}setPickerOpen(false);await sendMessage(mediaKind(file),null,file);}
  async function startRecording(){if(!navigator.mediaDevices?.getUserMedia||!selectedConversation||recording)return;try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});const mime=MediaRecorder.isTypeSupported('audio/webm')?'audio/webm':'audio/ogg';const recorder=new MediaRecorder(stream,{mimeType:mime});audioChunksRef.current=[];recorder.ondataavailable=e=>{if(e.data.size)audioChunksRef.current.push(e.data);};recorder.onstop=async()=>{const blob=new Blob(audioChunksRef.current,{type:mime});stream.getTracks().forEach(t=>t.stop());recorderStreamRef.current=null;const file=new File([blob],`voice-${Date.now()}.webm`,{type:mime});setRecording(false);await sendMessage('voice',null,file);};recorderRef.current=recorder;recorderStreamRef.current=stream;recorder.start();setRecording(true);}catch{setMessageError('Microphone access was denied or is unavailable.');}}
  function stopRecording(){recorderRef.current?.stop();recorderRef.current=null;}

  async function loadOlderMessages(){if(!selectedConversation||!messages.length||olderLoading)return;setOlderLoading(true);const oldest=messages[0];const {data,error}=await supabase.from('messages').select('id,conversation_id,sender_id,body,message_type,media_path,media_name,media_mime_type,media_size_bytes,media_duration_ms,created_at,expires_at,reply_to_message_id,edited_at').eq('conversation_id',selectedConversation.id).lt('created_at',oldest.created_at).order('created_at',{ascending:false}).limit(50);if(!error&&data){skipNextAutoScroll.current=true;setMessages(c=>[...(data as ChatMessage[]).reverse(),...c]);setHasOlder(data.length===50);}setOlderLoading(false);}
  async function deleteMessage(id:string){const m=messages.find(x=>x.id===id);const {error}=await supabase.from('messages').delete().eq('id',id).eq('sender_id',user?.id);if(error){setMessageError(error.message);return;}if(m?.media_path)await supabase.storage.from('chat-media').remove([m.media_path]);setMessages(c=>c.filter(x=>x.id!==id));void loadList();}
  async function toggleReaction(messageId:string,reaction:string){if(!user)return;const mine=reactions.find(r=>r.message_id===messageId&&r.user_id===user.id&&r.reaction===reaction);const result=mine?await supabase.from('message_reactions').delete().eq('id',mine.id):await supabase.from('message_reactions').insert({message_id:messageId,user_id:user.id,reaction});if(result.error){setMessageError(`Reaction failed: ${result.error.message}`);return;}const {data,error}=await supabase.from('message_reactions').select('id,message_id,user_id,reaction').in('message_id',messages.map(m=>m.id));if(error){setMessageError(error.message);return;}setReactions((data??[]) as Reaction[]);}
  async function togglePin(messageId:string){if(!selectedConversation||!user)return;const isPinned=pinned.has(messageId);const result=isPinned?await supabase.from('conversation_pins').delete().eq('conversation_id',selectedConversation.id).eq('message_id',messageId):await supabase.from('conversation_pins').insert({conversation_id:selectedConversation.id,message_id:messageId,pinned_by:user.id});if(result.error){setMessageError(`Pin update failed: ${result.error.message}`);return;}await loadExtras(selectedConversation.id);}
  function beginEdit(m:ChatMessage){setEditingId(m.id);setReplyingTo(null);setDraft(m.body||'');}
  function beginReply(m:ChatMessage){setReplyingTo(m);setEditingId(null);}
  function emitTyping(value:boolean){if(!conversationId||!user||!chatChannelRef.current)return;void chatChannelRef.current.send({type:'broadcast',event:'typing',payload:{user_id:user.id,typing:value}});}
  useEffect(()=>{if(!draft||editingId)return;emitTyping(true);window.clearTimeout(typingTimer.current);typingTimer.current=window.setTimeout(()=>emitTyping(false),900);return()=>window.clearTimeout(typingTimer.current);},[draft,editingId,conversationId]);

  const pinnedMessages=useMemo(()=>messages.filter(m=>pinned.has(m.id)),[messages,pinned]);
  const groupedReactions=(id:string)=>reactionChoices.map(r=>({r,count:reactions.filter(x=>x.message_id===id&&x.reaction===r).length,mine:reactions.some(x=>x.message_id===id&&x.user_id===user?.id&&x.reaction===r)})).filter(x=>x.count||x.mine);

  const renderMedia=(m:ChatMessage)=>{const url=mediaUrl(m.media_path);if(!url)return <div className="flex items-center gap-2 text-xs opacity-70"><Loader2 size={14} className="animate-spin"/>Loading media…</div>;
    if(['image','gif','sticker'].includes(m.message_type))return <img src={url} alt={m.media_name||m.message_type} className={`max-h-80 max-w-full rounded-xl object-contain ${m.message_type==='sticker'?'bg-white p-2':''}`}/>;
    if(m.message_type==='video')return <video src={url} controls playsInline className="max-h-80 max-w-full rounded-xl"/>;
    if(m.message_type==='voice')return <audio src={url} controls className="max-w-full"/>;
    return <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl bg-black/5 p-3 text-sm underline"><FileText size={20}/><span className="max-w-[220px] truncate">{m.media_name||'File'}</span><span className="text-xs no-underline opacity-60">{formatBytes(m.media_size_bytes)}</span></a>;
  };

  return <section className="mx-auto flex h-[calc(100dvh-9.5rem)] min-h-[520px] max-w-6xl overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm md:h-[calc(100dvh-4rem)] md:min-h-[620px]">
    <aside className={`${conversationId?'hidden md:flex':'flex'} w-full flex-col border-r border-neutral-200 md:w-[340px] md:shrink-0`}>
      <div className="border-b border-neutral-100 p-4"><div className="mb-4 flex items-center justify-between"><h1 className="text-xl font-bold">Chats</h1><button onClick={()=>setGroupModal(true)} className="rounded-lg p-2 text-emerald-600 hover:bg-emerald-50" title="New group"><Users size={20}/></button></div>
        <label className="relative block"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find by username or name" className="w-full rounded-xl bg-neutral-100 py-2.5 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-emerald-200"/></label>
      </div>
      {query.trim()?<div className="flex-1 overflow-y-auto p-2">{searching?<div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin text-neutral-400"/></div>:searchResults.length?searchResults.map(p=><button type="button" key={p.id} onClick={()=>void openChat(p)} className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-neutral-50"><Avatar src={p.avatar_url} alt={p.username} size={44}/><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{p.display_name||p.username}</span><span className="block truncate text-xs text-neutral-500">@{p.username}</span></span><Plus size={18} className="text-emerald-600"/></button>):<p className="px-3 py-8 text-center text-sm text-neutral-400">No users found.</p>}</div>:
      loadingList?<div className="flex flex-1 justify-center py-10"><Loader2 size={22} className="animate-spin text-neutral-400"/></div>:listError?<div className="p-4 text-center text-sm text-red-600"><p>{listError}</p><button className="mt-2 underline" onClick={()=>{setLoadingList(true);void loadList();}}>Try again</button></div>:
      rows.length?<div className="flex-1 overflow-y-auto p-2">{rows.map(row=><Link key={row.conversation.id} to={`/chats/${row.conversation.id}`} className={`relative flex items-center gap-3 rounded-xl p-3 hover:bg-neutral-50 ${conversationId===row.conversation.id?'bg-emerald-50':''}`}><Avatar src={row.profile?.avatar_url} alt={row.profile?.username||row.conversation.group_name||'Group'} size={48}/><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="truncate text-sm font-semibold">{row.conversation.is_group?row.conversation.group_name||'Group':row.profile?.display_name||row.profile?.username}</p><span className="shrink-0 text-[10px] text-neutral-400">{relativeTime(row.latest?.created_at||row.conversation.updated_at)}</span></div><p className="truncate text-xs text-neutral-500">{row.latest?.sender_id===user?.id?'You: ':''}{messagePreview(row.latest)}</p></div>{row.unread>0&&<span className="absolute bottom-3 right-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">{row.unread}</span>}</Link>)}</div>:
      <div className="flex flex-1 flex-col items-center justify-center px-8 text-center"><div className="mb-3 rounded-full bg-emerald-50 p-4 text-emerald-600"><MessageCircle size={24}/></div><p className="font-semibold">Your chats live here</p><p className="mt-1 text-sm text-neutral-500">Search for an Arhio user or create a group.</p></div>}
    </aside>

    <div className={`${conversationId?'flex':'hidden md:flex'} min-w-0 flex-1 flex-col`}>
      {!conversationId?<div className="hidden flex-1 flex-col items-center justify-center text-center md:flex"><MessageCircle size={36} className="text-neutral-300"/><p className="mt-3 text-sm font-medium text-neutral-500">Choose a chat or find someone new.</p></div>:
      selectedConversation&&((selectedConversation.is_group)||otherProfile)?<>
        <header className="flex items-center gap-3 border-b border-neutral-100 px-4 py-3"><button onClick={()=>navigate('/chats')} className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 md:hidden"><ArrowLeft size={19}/></button>
          {selectedConversation.is_group?<div className="flex min-w-0 flex-1 items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Users size={18}/></div><span className="min-w-0"><span className="block truncate text-sm font-semibold">{selectedConversation.group_name||'Group'}</span><span className="block text-xs text-neutral-500">{typing?'typing…':online?'someone is online':'group chat'}</span></span></div>:
          <Link to={`/u/${otherProfile!.username}`} className="flex min-w-0 flex-1 items-center gap-3"><Avatar src={otherProfile!.avatar_url} alt={otherProfile!.username} size={40}/><span className="min-w-0"><span className="block truncate text-sm font-semibold">{otherProfile!.display_name||otherProfile!.username}</span><span className="block text-xs text-neutral-500">{typing?'typing…':online?'online':'offline'}</span></span></Link>}
          <select value={selectedConversation.retention_hours} onChange={async e=>{const hours=Number(e.target.value);const {error}=await supabase.from('conversations').update({retention_hours:hours}).eq('id',selectedConversation.id);if(error)setMessageError(error.message);else setSelectedConversation({...selectedConversation,retention_hours:hours});}} className="max-w-[110px] rounded-lg border border-neutral-200 px-2 py-1.5 text-xs"><option value={0}>Disappear off</option><option value={24}>24 hours</option><option value={168}>7 days</option></select>
        </header>
        {pinnedMessages.length>0&&<div className="flex gap-2 overflow-x-auto border-b border-amber-100 bg-amber-50 px-4 py-2 text-xs">{pinnedMessages.map(m=><button key={m.id} onClick={()=>document.getElementById(`msg-${m.id}`)?.scrollIntoView({behavior:'smooth'})} className="flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-amber-800 shadow-sm"><Pin size={12}/>{(m.body||messagePreview(m)).slice(0,45)}</button>)}</div>}
        <div ref={messagesContainerRef} className="flex-1 overflow-y-auto px-3 py-4 sm:px-6">{hasOlder&&<div className="mb-4 text-center"><button onClick={()=>void loadOlderMessages()} disabled={olderLoading} className="text-xs font-medium text-emerald-700">{olderLoading?'Loading…':'Load earlier messages'}</button></div>}
          {messagesLoading?<div className="flex justify-center py-12"><Loader2 size={22} className="animate-spin text-neutral-400"/></div>:messages.length===0?<div className="flex h-full min-h-52 flex-col items-center justify-center text-center"><p className="font-semibold text-neutral-700">Say hello</p><p className="mt-1 text-sm text-neutral-400">Send a message, photo, video, voice note or file.</p></div>:
          <div className="space-y-3">{messages.map(m=>{const own=m.sender_id===user?.id;const quoted=replyTarget(m.reply_to_message_id);return <div id={`msg-${m.id}`} key={m.id} className={`group flex ${own?'justify-end':'justify-start'}`}><div className={`relative max-w-[92%] rounded-2xl px-3 py-2.5 sm:max-w-[72%] ${own?'rounded-br-md bg-emerald-600 text-white':'rounded-bl-md bg-neutral-100 text-neutral-900'}`}>
            {quoted&&<button onClick={()=>document.getElementById(`msg-${quoted.id}`)?.scrollIntoView({behavior:'smooth'})} className={`mb-2 block w-full rounded-lg border-l-2 px-2 py-1 text-left text-xs ${own?'border-white/60 bg-white/10':'border-emerald-500 bg-white/70'}`}><span className="font-semibold">Reply</span><span className="ml-1 opacity-70">{(quoted.body||messagePreview(quoted)).slice(0,80)}</span></button>}
            {m.message_type==='text'?<p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>:renderMedia(m)}{m.body&&m.message_type!=='text'&&<p className="mt-2 whitespace-pre-wrap break-words text-sm">{m.body}</p>}
            {groupedReactions(m.id).length>0&&<div className="mt-1 flex flex-wrap gap-1">{groupedReactions(m.id).map(x=><button key={x.r} onClick={()=>void toggleReaction(m.id,x.r)} className={`rounded-full px-1.5 py-0.5 text-[11px] ${x.mine?'bg-white/30':'bg-black/5'}`}>{x.r} {x.count}</button>)}</div>}
            <div className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${own?'text-emerald-100':'text-neutral-400'}`}><time dateTime={m.created_at}>{dateTime(m.created_at)}</time>{m.edited_at&&<span>· edited</span>}{m.expires_at&&<span>· disappears</span>}</div>
            <div className="absolute -bottom-7 left-0 z-10 hidden gap-1 rounded-full border border-neutral-200 bg-white p-1 shadow-sm group-hover:flex">{reactionChoices.map(r=><button key={r} onClick={()=>void toggleReaction(m.id,r)} className="rounded-full px-1 text-xs hover:bg-neutral-100">{r}</button>)}<button onClick={()=>beginReply(m)} className="rounded-full p-1 text-neutral-500 hover:bg-neutral-100" title="Reply"><Reply size={13}/></button><button onClick={()=>void togglePin(m.id)} className={`rounded-full p-1 hover:bg-neutral-100 ${pinned.has(m.id)?'text-amber-600':'text-neutral-500'}`} title="Pin"><Pin size={13}/></button>{own&&m.message_type==='text'&&<button onClick={()=>beginEdit(m)} className="rounded-full p-1 text-neutral-500 hover:bg-neutral-100" title="Edit"><Edit3 size={13}/></button>}{own&&<button onClick={()=>void deleteMessage(m.id)} className="rounded-full p-1 text-neutral-500 hover:bg-red-50 hover:text-red-500" title="Delete"><Trash2 size={13}/></button>}</div>
          </div></div>})}<div ref={messageEndRef}/></div>}
        </div>
        {messageError&&<p className="px-4 pb-2 text-xs text-red-600">{messageError}</p>}
        {(replyingTo||editingId)&&<div className="mx-3 flex items-center gap-2 rounded-t-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs sm:mx-4"><div className="min-w-0 flex-1">{editingId?<><span className="font-semibold">Editing message</span><span className="ml-2 text-neutral-500">{draft.slice(0,80)}</span></>:<><span className="font-semibold">Replying</span><span className="ml-2 text-neutral-500">{(replyingTo?.body||messagePreview(replyingTo)).slice(0,80)}</span></>}</div><button onClick={()=>{setReplyingTo(null);setEditingId(null);setDraft('')}}><X size={16}/></button></div>}
        <form onSubmit={handleSend} className="relative flex items-end gap-2 border-t border-neutral-100 p-3 sm:p-4">
          {pickerOpen&&<div className="absolute bottom-16 left-3 z-10 w-72 rounded-2xl border border-neutral-200 bg-white p-3 shadow-xl"><div className="mb-2 grid grid-cols-4 gap-2"><button type="button" onClick={()=>mediaInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-xl p-2 text-xs hover:bg-neutral-100"><ImageIcon size={20}/>Photo</button><button type="button" onClick={()=>mediaInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-xl p-2 text-xs hover:bg-neutral-100"><Video size={20}/>Video</button><button type="button" onClick={()=>mediaInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-xl p-2 text-xs hover:bg-neutral-100"><Film size={20}/>GIF</button><button type="button" onClick={()=>mediaInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-xl p-2 text-xs hover:bg-neutral-100"><FileText size={20}/>File</button></div><p className="border-t pt-2 text-[11px] text-neutral-400">GIFs and stickers can be selected as image files for now.</p><button type="button" onClick={()=>setPickerOpen(false)} className="absolute right-2 top-2 text-neutral-400"><X size={15}/></button></div>}
          <input ref={mediaInputRef} type="file" className="hidden" accept="image/*,video/*,.pdf,.txt,.doc,.docx,.xls,.xlsx,.zip" onChange={e=>{void handleFiles(e.target.files);e.currentTarget.value='';}}/>
          <button type="button" onClick={()=>setPickerOpen(v=>!v)} disabled={uploading||sending} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-neutral-200 text-neutral-600 hover:bg-neutral-50 disabled:opacity-40"><Plus size={20}/></button>
          <button type="button" onClick={()=>setDraft(d=>d+'😀')} className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-neutral-200 text-neutral-600 hover:bg-neutral-50 sm:flex"><Smile size={19}/></button>
          <textarea value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void handleSend(e as unknown as FormEvent);}}} rows={1} maxLength={4000} placeholder={editingId?'Edit message…':'Message anything…'} className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm outline-none focus:border-emerald-400 focus:bg-white"/>
          {recording?<button type="button" onClick={stopRecording} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-500 text-white"><Square size={16} fill="currentColor"/></button>:draft.trim()||editingId?<button type="submit" disabled={sending||uploading} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-neutral-900 text-white disabled:opacity-40">{sending?<Loader2 size={18} className="animate-spin"/>:<Send size={18}/>}</button>:<button type="button" onClick={()=>void startRecording()} disabled={sending||uploading} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-neutral-900 text-white disabled:opacity-40"><Mic size={18}/></button>}
        </form>
      </>:
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">{messageError?<p className="text-sm text-red-600">{messageError}</p>:<Loader2 size={22} className="animate-spin text-neutral-400"/>}</div>}
    </div>

    {groupModal&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"><div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold">Create group</h2><button onClick={()=>setGroupModal(false)}><X size={18}/></button></div><input value={groupName} onChange={e=>setGroupName(e.target.value)} placeholder="Group name" maxLength={60} className="mb-3 w-full rounded-xl border border-neutral-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-400"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search people to add" className="mb-2 w-full rounded-xl bg-neutral-100 px-3 py-2.5 text-sm outline-none"/><div className="max-h-48 overflow-y-auto">{searchResults.map(p=><button key={p.id} type="button" onClick={()=>setGroupMembers(c=>c.some(x=>x.id===p.id)?c.filter(x=>x.id!==p.id):[...c,p])} className="flex w-full items-center gap-3 rounded-xl p-2 hover:bg-neutral-50"><Avatar src={p.avatar_url} alt={p.username} size={36}/><span className="flex-1 text-left text-sm">{p.display_name||p.username}</span><span className="text-emerald-600">{groupMembers.some(x=>x.id===p.id)?'✓':'+'}</span></button>)}</div><p className="mt-2 text-xs text-neutral-400">{groupMembers.length} member{groupMembers.length===1?'':'s'} selected + you</p><button disabled={!groupName.trim()||groupMembers.length<1||creatingGroup} onClick={()=>void createGroup()} className="mt-4 w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">{creatingGroup?'Creating…':'Create group'}</button></div></div>}
  </section>;
}
