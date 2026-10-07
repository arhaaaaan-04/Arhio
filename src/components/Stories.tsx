import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Loader2, Pause, Play, Plus, X, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/Avatar';
import type { Profile } from '@/types';

type Story = {
  id: string;
  user_id: string;
  image_path: string;
  caption: string;
  created_at: string;
  expires_at: string;
};

type StoryGroup = {
  profile: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>;
  stories: Story[];
};

type StoryItem = {
  story: Story;
  profile: StoryGroup['profile'];
};

const storyDuration = 6000;

function postedTime(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return 'Today';
}

export function StoriesRail() {
  const { user, profile } = useAuth();
  const [groups, setGroups] = useState<StoryGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showComposer, setShowComposer] = useState(false);
  const [viewerStart, setViewerStart] = useState<number | null>(null);

  const loadStories = useCallback(async () => {
    if (!user) return;
    setError('');
    const { data: following, error: followingError } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', user.id);
    if (followingError) {
      setError('Could not load stories.');
      setLoading(false);
      return;
    }
    const ids = [...new Set([user.id, ...(following ?? []).map((row) => row.following_id)])];
    const { data, error: storyError } = await supabase
      .from('stories')
      .select('id, user_id, image_path, caption, created_at, expires_at, profiles!stories_user_id_fkey(id, username, display_name, avatar_url)')
      .in('user_id', ids)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(120);
    if (storyError) {
      setError(storyError.message);
      setLoading(false);
      return;
    }
    const byUser = new Map<string, StoryGroup>();
    for (const row of data ?? []) {
      const profileData = row.profiles as unknown as StoryGroup['profile'];
      if (!byUser.has(row.user_id)) byUser.set(row.user_id, { profile: profileData, stories: [] });
      byUser.get(row.user_id)?.stories.push({
        id: row.id,
        user_id: row.user_id,
        image_path: row.image_path,
        caption: row.caption,
        created_at: row.created_at,
        expires_at: row.expires_at,
      });
    }
    const nextGroups = [...byUser.values()];
    nextGroups.sort((a, b) => {
      if (a.profile.id === user.id) return -1;
      if (b.profile.id === user.id) return 1;
      return b.stories[0].created_at.localeCompare(a.stories[0].created_at);
    });
    setGroups(nextGroups);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void loadStories();
  }, [loadStories]);

  const items = useMemo(
    () => groups.flatMap((group) => group.stories.map((story) => ({ story, profile: group.profile }))),
    [groups],
  );
  const myGroupIndex = groups.findIndex((group) => group.profile.id === user?.id);
  const nextStoryExpiration = groups.reduce<number | null>((nearest, group) => {
    for (const story of group.stories) {
      const expiration = new Date(story.expires_at).getTime();
      if (nearest === null || expiration < nearest) nearest = expiration;
    }
    return nearest;
  }, null);

  useEffect(() => {
    if (nextStoryExpiration === null) return;
    const timer = window.setTimeout(
      () => void loadStories(),
      Math.max(0, nextStoryExpiration - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [nextStoryExpiration, loadStories]);

  async function viewGroup(groupIndex: number) {
    const selected = groups[groupIndex];
    if (!selected) return;
    const index = items.findIndex((item) => item.story.id === selected.stories[0]?.id);
    setViewerStart(index >= 0 ? index : null);
  }

  return (
    <>
      <section className="mb-7 border-b border-neutral-100 pb-5" aria-label="Stories">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-neutral-900">Stories</h2>
          <button onClick={() => void loadStories()} className="text-xs font-medium text-neutral-500 hover:text-neutral-900">
            Refresh
          </button>
        </div>
        {error && <p className="mb-2 text-xs text-red-600">{error}</p>}
        <div className="flex gap-4 overflow-x-auto pb-1">
          <div className="relative flex w-[66px] shrink-0 flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={() => myGroupIndex >= 0 ? void viewGroup(myGroupIndex) : setShowComposer(true)}
              aria-label={myGroupIndex >= 0 ? 'View your stories' : 'Create a story'}
              className="rounded-full p-[3px] ring-2 ring-emerald-500"
            >
              <Avatar src={profile?.avatar_url} alt={profile?.username ?? 'Your profile'} size={54} />
            </button>
            <button
              type="button"
              onClick={() => setShowComposer(true)}
              aria-label="Add a story"
              className="absolute right-0 top-9 rounded-full border-2 border-white bg-emerald-600 p-1 text-white shadow-sm hover:bg-emerald-700"
            >
              <Plus size={13} />
            </button>
            <span className="w-full truncate text-[11px] font-medium text-neutral-700">Your story</span>
          </div>
          {!loading && groups.filter((group) => group.profile.id !== user?.id).map((group) => {
            const index = groups.indexOf(group);
            return (
              <button
                key={group.profile.id}
                type="button"
                onClick={() => void viewGroup(index)}
                className="flex w-[66px] shrink-0 flex-col items-center gap-1.5"
              >
                <span className="rounded-full p-[3px] ring-2 ring-emerald-500">
                  <Avatar src={group.profile.avatar_url} alt={group.profile.username} size={54} />
                </span>
                <span className="w-full truncate text-[11px] text-neutral-600">{group.profile.username}</span>
              </button>
            );
          })}
          {loading && (
            <div className="flex h-[68px] items-center px-3"><Loader2 size={19} className="animate-spin text-neutral-300" /></div>
          )}
          {!loading && !error && groups.length <= (myGroupIndex >= 0 ? 1 : 0) && (
            <button onClick={() => setShowComposer(true)} className="flex min-w-[150px] items-center text-left text-xs text-neutral-400 hover:text-neutral-700">
              Share a photo that disappears in 24 hours.
            </button>
          )}
        </div>
      </section>

      {showComposer && user && (
        <StoryComposer
          userId={user.id}
          onClose={() => setShowComposer(false)}
          onPublished={async () => {
            await loadStories();
            setShowComposer(false);
          }}
        />
      )}
      {viewerStart !== null && items[viewerStart] && (
        <StoryViewer
          items={items}
          startIndex={viewerStart}
          currentUserId={user?.id ?? ''}
          onClose={() => setViewerStart(null)}
          onDeleted={async () => {
            setViewerStart(null);
            await loadStories();
          }}
        />
      )}
    </>
  );
}

function StoryComposer({
  userId,
  onClose,
  onPublished,
}: {
  userId: string;
  onClose: () => void;
  onPublished: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function chooseFile(selected: File | undefined) {
    if (!selected) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) {
      setFile(null);
      setError('Choose a JPG, PNG, or WebP image.');
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      setFile(null);
      setError('Choose an image smaller than 10 MB.');
      return;
    }
    setError('');
    setFile(selected);
  }

  async function publish() {
    if (!file) {
      setError('Choose an image for your story.');
      return;
    }
    setBusy(true);
    setError('');
    const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp';
    const path = `${userId}/${crypto.randomUUID()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from('stories')
      .upload(path, file, { contentType: file.type, cacheControl: '300', upsert: false });
    if (uploadError) {
      setError(uploadError.message);
      setBusy(false);
      return;
    }
    const { error: insertError } = await supabase.from('stories').insert({
      user_id: userId,
      image_path: path,
      caption: caption.trim(),
    });
    if (insertError) {
      await supabase.storage.from('stories').remove([path]);
      setError(insertError.message);
      setBusy(false);
      return;
    }
    onPublished();
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-labelledby="story-create-title">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 id="story-create-title" className="font-bold">Create a story</h3>
            <p className="mt-0.5 text-xs text-neutral-500">Your photo expires after 24 hours.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-2 text-neutral-500 hover:bg-neutral-100"><X size={19} /></button>
        </div>
        {preview ? (
          <img src={preview} alt="Story preview" className="max-h-[55vh] w-full rounded-xl bg-neutral-100 object-contain" />
        ) : (
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-neutral-200 bg-neutral-50 py-14 text-center hover:border-emerald-400">
            <ImagePlus size={32} className="text-neutral-300" />
            <span className="mt-3 text-sm font-medium text-neutral-600">Choose a photo</span>
            <span className="mt-1 text-xs text-neutral-400">JPG, PNG, or WebP · up to 10 MB</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => chooseFile(event.target.files?.[0])} />
          </label>
        )}
        {preview && (
          <label className="mt-3 block cursor-pointer text-center text-xs font-medium text-emerald-700">
            Choose another photo
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => chooseFile(event.target.files?.[0])} />
          </label>
        )}
        <textarea
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          maxLength={200}
          rows={2}
          placeholder="Add a short caption (optional)"
          className="mt-4 w-full resize-none rounded-xl border border-neutral-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-400"
        />
        {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-xl border border-neutral-200 py-2.5 text-sm font-medium">Cancel</button>
          <button onClick={() => void publish()} disabled={busy || !file} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-neutral-900 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {busy && <Loader2 size={16} className="animate-spin" />} Share story
          </button>
        </div>
      </div>
    </div>
  );
}

function StoryViewer({
  items,
  startIndex,
  currentUserId,
  onClose,
  onDeleted,
}: {
  items: StoryItem[];
  startIndex: number;
  currentUserId: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [index, setIndex] = useState(startIndex);
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const elapsedBeforeRun = useRef(0);
  const runStartedAt = useRef(0);
  const isAdvancing = useRef(false);
  const current = items[index] ?? items[0];
  const groupStart = items.findIndex((item, itemIndex) =>
    item.profile.id === current.profile.id && (itemIndex === 0 || items[itemIndex - 1].profile.id !== current.profile.id),
  );
  const groupEnd = items.findIndex((item, itemIndex) =>
    item.profile.id !== current.profile.id && itemIndex > index,
  );
  const end = groupEnd < 0 ? items.length : groupEnd;
  const storyIndex = index - groupStart;
  const groupSize = end - groupStart;

  useEffect(() => {
    let cancelled = false;
    setImageUrl('');
    setImageError('');
    void supabase.storage.from('stories').createSignedUrl(current.story.image_path, 60).then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data?.signedUrl) setImageError('This story is no longer available.');
      else setImageUrl(data.signedUrl);
    });
    return () => { cancelled = true; };
  }, [current.story.id, current.story.image_path]);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setIndex(-1),
      Math.max(0, new Date(current.story.expires_at).getTime() - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [current.story.id, current.story.expires_at]);

  useEffect(() => {
    elapsedBeforeRun.current = 0;
    isAdvancing.current = false;
    setElapsed(0);
  }, [index]);

  useEffect(() => {
    if (paused) return;
    runStartedAt.current = Date.now();
    const timer = window.setInterval(() => {
      const nextElapsed = elapsedBeforeRun.current + Date.now() - runStartedAt.current;
      setElapsed(nextElapsed);
      if (nextElapsed >= storyDuration && !isAdvancing.current) {
        isAdvancing.current = true;
        setIndex((old) => old >= items.length - 1 ? -1 : old + 1);
      }
    }, 100);
    return () => {
      window.clearInterval(timer);
      elapsedBeforeRun.current = Math.min(
        storyDuration,
        elapsedBeforeRun.current + Date.now() - runStartedAt.current,
      );
    };
  }, [index, paused, items.length]);

  useEffect(() => {
    if (index < 0) onClose();
  }, [index, onClose]);

  function go(direction: number) {
    elapsedBeforeRun.current = 0;
    isAdvancing.current = false;
    setElapsed(0);
    setIndex((value) => {
      const next = value + direction;
      if (next < 0) return -1;
      if (next >= items.length) return -1;
      return next;
    });
  }

  async function deleteCurrent() {
    setDeleteBusy(true);
    setActionError('');
    const { error: storageError } = await supabase.storage.from('stories').remove([current.story.image_path]);
    if (storageError) {
      setActionError(storageError.message);
      setDeleteBusy(false);
      return;
    }
    const { error } = await supabase.from('stories').delete().eq('id', current.story.id);
    if (error) {
      setActionError(error.message);
      setDeleteBusy(false);
      return;
    }
    onDeleted();
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-neutral-950/95 p-3 text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Story viewer"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
        if (event.key === 'ArrowRight') go(1);
        if (event.key === 'ArrowLeft') go(-1);
        if (event.key === ' ') setPaused((value) => !value);
      }}
      tabIndex={-1}
      autoFocus
    >
      <button onClick={onClose} aria-label="Close story" className="absolute right-4 top-4 z-10 rounded-full bg-white/10 p-2 hover:bg-white/20"><X size={22} /></button>
      {current.story.user_id === currentUserId && (
        <button onClick={() => void deleteCurrent()} disabled={deleteBusy} aria-label="Delete story" className="absolute right-16 top-4 z-10 rounded-full bg-white/10 p-2 hover:bg-white/20 disabled:opacity-50">
          {deleteBusy ? <Loader2 size={20} className="animate-spin" /> : <Trash2 size={20} />}
        </button>
      )}
      <div className="flex h-full max-h-[850px] w-full max-w-[470px] flex-col overflow-hidden rounded-2xl bg-neutral-900 shadow-2xl">
        <div className="z-10 px-3 pt-3">
          <div className="mb-3 flex gap-1">
            {Array.from({ length: groupSize }).map((_, barIndex) => {
              const barValue = barIndex < storyIndex ? 100 : barIndex === storyIndex ? Math.min(100, elapsed / storyDuration * 100) : 0;
              return <span key={barIndex} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/35">
                <span className="block h-full bg-white transition-[width] duration-100" style={{ width: `${barValue}%` }} />
              </span>;
            })}
          </div>
          <div className="flex items-center gap-2">
            <Avatar src={current.profile.avatar_url} alt={current.profile.username} size={34} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{current.profile.display_name || current.profile.username}</p>
              <p className="text-[11px] text-white/60">{postedTime(current.story.created_at)}</p>
            </div>
            <button onClick={() => setPaused((value) => !value)} aria-label={paused ? 'Resume story' : 'Pause story'} className="rounded-full p-2 hover:bg-white/10">
              {paused ? <Play size={17} /> : <Pause size={17} />}
            </button>
          </div>
        </div>
        <div
          className="relative flex min-h-0 flex-1 items-center justify-center"
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
        >
          {imageUrl ? <img key={current.story.id} src={imageUrl} alt={current.story.caption || `Story by ${current.profile.username}`} className="absolute inset-0 h-full w-full animate-[story-enter_260ms_ease-out] object-contain" /> : imageError ? (
            <p className="px-8 text-center text-sm text-white/70">{imageError}</p>
          ) : <Loader2 size={26} className="animate-spin text-white/50" />}
          <button aria-label="Previous story" onClick={() => go(-1)} className="absolute left-0 top-0 flex h-full w-[28%] items-center justify-start pl-3 text-white/70 hover:text-white">
            <ChevronLeft size={22} />
          </button>
          <button aria-label="Next story" onClick={() => go(1)} className="absolute right-0 top-0 flex h-full w-[28%] items-center justify-end pr-3 text-white/70 hover:text-white">
            <ChevronRight size={22} />
          </button>
          {current.story.caption && <p className="absolute bottom-5 left-4 right-4 z-[1] text-center text-sm font-medium drop-shadow-md">{current.story.caption}</p>}
        </div>
        {actionError && <p className="bg-red-950/90 px-3 py-2 text-center text-xs text-red-100">{actionError}</p>}
      </div>
    </div>
  );
}
