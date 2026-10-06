import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { PostCard } from '@/components/PostCard';
import { StoriesRail } from '@/components/Stories';
import type { PostWithProfile } from '@/types';

export function HomePage() {
  const { user } = useAuth();
  const [posts, setPosts] = useState<PostWithProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadPosts = useCallback(async () => {
    setLoading(true);
    setError('');

    const { data: followingRows } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', user!.id);

    const followingIds = (followingRows ?? []).map((r) => r.following_id);
    followingIds.push(user!.id);

    const { data, error: queryError } = await supabase
      .from('posts')
      .select('*, profiles:profiles!posts_user_id_fkey(id, username, display_name, avatar_url)')
      .in('user_id', followingIds)
      .order('created_at', { ascending: false })
      .limit(50);

    if (queryError) {
      setError('Could not load posts');
    } else {
      setPosts((data ?? []) as unknown as PostWithProfile[]);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    loadPosts();
  }, [loadPosts]);

  return (
    <div>
      <StoriesRail />
      {loading ? (
        <div className="flex justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-200 border-t-emerald-500" />
        </div>
      ) : error ? (
        <div className="py-12 text-center">
          <p className="text-neutral-500">{error}</p>
          <button
            onClick={loadPosts}
            className="mt-3 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white"
          >
            Try again
          </button>
        </div>
      ) : posts.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-lg font-semibold text-neutral-900">Your feed is empty</p>
          <p className="mt-1 text-sm text-neutral-400">
            Follow people to see their posts here.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              onDelete={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
