import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Heart, MessageCircle, Trash2, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from './Avatar';
import { timeAgo, formatCount } from '@/lib/format';
import type { PostWithProfile, CommentWithProfile } from '@/types';

interface PostCardProps {
  post: PostWithProfile;
  onDelete?: (postId: string) => void;
}

export function PostCard({ post, onDelete }: PostCardProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<CommentWithProfile[]>([]);
  const [commentText, setCommentText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const commentInputRef = useRef<HTMLInputElement>(null);

  const isOwner = user?.id === post.user_id;

  useEffect(() => {
    let mounted = true;

    async function loadLikes() {
      const { count } = await supabase
        .from('likes')
        .select('*', { count: 'exact', head: true })
        .eq('post_id', post.id);

      if (!mounted) return;
      setLikeCount(count ?? 0);

      if (user) {
        const { data: myLike } = await supabase
          .from('likes')
          .select('id')
          .eq('post_id', post.id)
          .eq('user_id', user.id)
          .maybeSingle();

        if (!mounted) return;
        setLiked(!!myLike);
      }
    }

    loadLikes();
    return () => {
      mounted = false;
    };
  }, [post.id, user]);

  async function toggleLike() {
    if (!user) return;

    if (liked) {
      setLiked(false);
      setLikeCount((c) => Math.max(0, c - 1));
      await supabase.from('likes').delete().eq('post_id', post.id).eq('user_id', user.id);
    } else {
      setLiked(true);
      setLikeCount((c) => c + 1);
      await supabase.from('likes').insert({ post_id: post.id, user_id: user.id });
    }
  }

  async function loadComments() {
    setLoadingComments(true);
    const { data } = await supabase
      .from('comments')
      .select('*, profiles:profiles!comments_user_id_fkey(id, username, avatar_url)')
      .eq('post_id', post.id)
      .order('created_at', { ascending: true });

    setComments((data ?? []) as unknown as CommentWithProfile[]);
    setLoadingComments(false);
  }

  function toggleComments() {
    if (!showComments && comments.length === 0) {
      loadComments();
    }
    setShowComments(!showComments);
  }

  useEffect(() => {
    if (showComments && commentInputRef.current) {
      commentInputRef.current.focus();
    }
  }, [showComments]);

  async function submitComment(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !commentText.trim() || submitting) return;

    setSubmitting(true);
    const { data } = await supabase
      .from('comments')
      .insert({ post_id: post.id, user_id: user.id, content: commentText.trim() })
      .select('*, profiles:profiles!comments_user_id_fkey(id, username, avatar_url)')
      .maybeSingle();

    if (data) {
      setComments((prev) => [...prev, data as unknown as CommentWithProfile]);
      setCommentText('');
    }
    setSubmitting(false);
  }

  async function deleteComment(commentId: string) {
    setComments((prev) => prev.filter((c) => c.id !== commentId));
    await supabase.from('comments').delete().eq('id', commentId).eq('user_id', user!.id);
  }

  async function deletePost() {
    if (!isOwner) return;

    const path = post.image_url.split('/');
    const fileName = path[path.length - 1];

    await supabase.from('posts').delete().eq('id', post.id);
    if (fileName) {
      await supabase.storage.from('posts').remove([fileName]);
    }
    onDelete?.(post.id);
  }

  return (
    <article className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3">
        <Link to={`/u/${post.profiles.username}`} onClick={(e) => e.stopPropagation}>
          <Avatar src={post.profiles.avatar_url} alt={post.profiles.username} size={40} />
        </Link>
        <div className="min-w-0 flex-1">
          <Link
            to={`/u/${post.profiles.username}`}
            className="block truncate font-semibold text-neutral-900 hover:underline"
          >
            {post.profiles.username}
          </Link>
          <span className="text-xs text-neutral-400">{timeAgo(post.created_at)}</span>
        </div>
        {isOwner && (
          <button
            onClick={deletePost}
            className="rounded-lg p-2 text-neutral-400 transition hover:bg-neutral-50 hover:text-red-500"
            aria-label="Delete post"
          >
            <Trash2 size={18} />
          </button>
        )}
      </div>

      {/* Image */}
      <div className="relative aspect-square w-full overflow-hidden bg-neutral-100">
        <img
          src={post.image_url}
          alt={post.caption || 'Post'}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      </div>

      {/* Actions */}
      <div className="flex items-center gap-4 px-4 py-3">
        <button
          onClick={toggleLike}
          className="flex items-center gap-1.5 transition active:scale-90"
          aria-label="Like"
        >
          <Heart
            size={24}
            className={liked ? 'fill-red-500 text-red-500' : 'text-neutral-700'}
          />
        </button>
        <button
          onClick={toggleComments}
          className="flex items-center gap-1.5 transition active:scale-90"
          aria-label="Comments"
        >
          <MessageCircle size={24} className="text-neutral-700" />
        </button>
      </div>

      {/* Likes + caption */}
      <div className="px-4 pb-4">
        {likeCount > 0 && (
          <p className="mb-1 text-sm font-semibold text-neutral-900">
            {formatCount(likeCount)} {likeCount === 1 ? 'like' : 'likes'}
          </p>
        )}
        {post.caption && (
          <p className="text-sm text-neutral-800">
            <Link
              to={`/u/${post.profiles.username}`}
              className="mr-2 font-semibold text-neutral-900 hover:underline"
            >
              {post.profiles.username}
            </Link>
            {post.caption}
          </p>
        )}

        {/* Comments section */}
        {showComments && (
          <div className="mt-3 space-y-2">
            {loadingComments && (
              <p className="text-sm text-neutral-400">Loading comments…</p>
            )}
            {!loadingComments && comments.length === 0 && (
              <p className="text-sm text-neutral-400">No comments yet.</p>
            )}
            {comments.map((comment) => (
              <div key={comment.id} className="flex items-start gap-2">
                <Avatar
                  src={comment.profiles.avatar_url}
                  alt={comment.profiles.username}
                  size={24}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-neutral-800">
                    <Link
                      to={`/u/${comment.profiles.username}`}
                      className="mr-1.5 font-semibold text-neutral-900 hover:underline"
                    >
                      {comment.profiles.username}
                    </Link>
                    {comment.content}
                  </p>
                  <span className="text-xs text-neutral-400">
                    {timeAgo(comment.created_at)}
                  </span>
                </div>
                {comment.user_id === user?.id && (
                  <button
                    onClick={() => deleteComment(comment.id)}
                    className="shrink-0 text-neutral-300 transition hover:text-red-500"
                    aria-label="Delete comment"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Comment input */}
        {showComments && (
          <form onSubmit={submitComment} className="mt-3 flex items-center gap-2">
            <input
              ref={commentInputRef}
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Add a comment…"
              maxLength={500}
              className="flex-1 rounded-full border border-neutral-200 bg-neutral-50 px-4 py-2 text-sm outline-none transition focus:border-emerald-400 focus:bg-white"
            />
            <button
              type="submit"
              disabled={!commentText.trim() || submitting}
              className="rounded-full p-2 text-emerald-500 transition hover:bg-emerald-50 disabled:opacity-30"
              aria-label="Send comment"
            >
              <Send size={18} />
            </button>
          </form>
        )}
      </div>
    </article>
  );
}
