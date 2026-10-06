import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Heart, UserPlus, MessageCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/Avatar';
import { timeAgo } from '@/lib/format';
import type { NotificationWithActor } from '@/types';

export function ActivityPage() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<NotificationWithActor[]>([]);
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    setLoading(true);

    const { data } = await supabase
      .from('notifications')
      .select('*, actor:profiles!notifications_actor_id_fkey(id, username, avatar_url)')
      .eq('user_id', user!.id)
      .order('created_at', { ascending: false })
      .limit(50);

    setNotifications((data ?? []) as unknown as NotificationWithActor[]);
    setLoading(false);

    await supabase
      .from('notifications')
      .update({ read: true })
      .eq('user_id', user!.id)
      .eq('read', false);
  }, [user]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-200 border-t-emerald-500" />
      </div>
    );
  }

  if (notifications.length === 0) {
    return (
      <div className="py-20 text-center">
        <Heart size={36} className="mx-auto text-neutral-300" />
        <p className="mt-4 text-lg font-semibold text-neutral-900">No activity yet</p>
        <p className="mt-1 text-sm text-neutral-400">
          When people follow you, like, or comment on your posts, it'll show up here.
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-6 text-xl font-bold text-neutral-900">Activity</h1>
      <div className="space-y-1">
        {notifications.map((n) => (
          <div
            key={n.id}
            className="flex items-center gap-3 rounded-xl p-3 transition hover:bg-neutral-50"
          >
            <Link to={`/u/${n.actor.username}`}>
              <Avatar src={n.actor.avatar_url} alt={n.actor.username} size={44} />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-neutral-800">
                <Link
                  to={`/u/${n.actor.username}`}
                  className="font-semibold text-neutral-900 hover:underline"
                >
                  {n.actor.username}
                </Link>{' '}
                {n.type === 'follow' && 'started following you'}
                {n.type === 'like' && 'liked your post'}
                {n.type === 'comment' && 'commented on your post'}
              </p>
              <span className="text-xs text-neutral-400">{timeAgo(n.created_at)}</span>
            </div>
            {n.type === 'like' && <Heart size={18} className="fill-red-500 text-red-500" />}
            {n.type === 'comment' && <MessageCircle size={18} className="text-neutral-400" />}
            {n.type === 'follow' && <UserPlus size={18} className="text-neutral-400" />}
          </div>
        ))}
      </div>
    </div>
  );
}
