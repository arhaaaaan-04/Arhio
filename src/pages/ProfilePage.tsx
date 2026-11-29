import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Camera, ArrowLeft, Loader2, Grid3x3, LogOut, Settings } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/Avatar';
import { EditProfileModal } from '@/components/EditProfileModal';
import { PhoneLinkCard } from '@/components/PhoneLinkCard';
import { formatCount } from '@/lib/format';
import type { Profile, Post } from '@/types';

export function ProfilePage() {
  const { username } = useParams<{ username: string }>();
  const { user, profile: myProfile, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [followLoading, setFollowLoading] = useState(false);
  const [showEdit, setShowEdit] = useState(false);

  const isOwnProfile = !username || (myProfile && username === myProfile.username);

  const loadProfile = useCallback(async () => {
    setLoading(true);

    let targetProfile: Profile | null = null;

    if (!username || isOwnProfile) {
      if (myProfile) {
        targetProfile = myProfile;
      } else if (user) {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle();
        targetProfile = data as Profile | null;
      }
    } else {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('username', username)
        .maybeSingle();
      targetProfile = data as Profile | null;
    }

    if (!targetProfile) {
      setLoading(false);
      return;
    }

    setProfile(targetProfile);

    const [postsRes, followersRes, followingRes] = await Promise.all([
      supabase.from('posts').select('*').eq('user_id', targetProfile.id).order('created_at', { ascending: false }),
      supabase.from('follows').select('*', { count: 'exact', head: true }).eq('following_id', targetProfile.id),
      supabase.from('follows').select('*', { count: 'exact', head: true }).eq('follower_id', targetProfile.id),
    ]);

    setPosts((postsRes.data ?? []) as Post[]);
    setFollowers(followersRes.count ?? 0);
    setFollowing(followingRes.count ?? 0);

    if (user && user.id !== targetProfile.id) {
      const { data: followRow } = await supabase
        .from('follows')
        .select('id')
        .eq('follower_id', user.id)
        .eq('following_id', targetProfile.id)
        .maybeSingle();
      setIsFollowing(!!followRow);
    }

    setLoading(false);
  }, [username, isOwnProfile, myProfile, user]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  async function toggleFollow() {
    if (!user || !profile || user.id === profile.id) return;
    setFollowLoading(true);

    if (isFollowing) {
      setIsFollowing(false);
      setFollowers((f) => Math.max(0, f - 1));
      await supabase
        .from('follows')
        .delete()
        .eq('follower_id', user.id)
        .eq('following_id', profile.id);
    } else {
      setIsFollowing(true);
      setFollowers((f) => f + 1);
      await supabase
        .from('follows')
        .insert({ follower_id: user.id, following_id: profile.id });
    }
    setFollowLoading(false);
  }

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-200 border-t-emerald-500" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="py-20 text-center">
        <p className="text-lg font-semibold text-neutral-900">User not found</p>
        <button
          onClick={() => navigate('/search')}
          className="mt-3 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white"
        >
          Search users
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg">
      {/* Mobile back button for other profiles */}
      {!isOwnProfile && (
        <button
          onClick={() => navigate(-1)}
          className="mb-4 flex items-center gap-1 text-sm text-neutral-500 md:hidden"
        >
          <ArrowLeft size={18} /> Back
        </button>
      )}

      {/* Profile header */}
      <div className="flex items-start gap-6">
        <Avatar src={profile.avatar_url} alt={profile.username} size={88} />
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-bold text-neutral-900">{profile.username}</h2>
            {isOwnProfile ? (
              <>
                <button
                  onClick={() => setShowEdit(true)}
                  className="rounded-lg border border-neutral-200 px-4 py-1.5 text-sm font-medium text-neutral-700 transition hover:bg-neutral-50"
                >
                  Edit Profile
                </button>
                <button
                  onClick={() => navigate('/settings')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-sm font-medium text-neutral-600 transition hover:bg-neutral-50"
                >
                  <Settings size={15} /> Settings
                </button>
                <button
                  onClick={async () => {
                    await supabase.auth.signOut();
                    navigate('/auth', { replace: true });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-sm font-medium text-neutral-600 transition hover:bg-neutral-50"
                >
                  <LogOut size={15} /> Sign out
                </button>
              </>
            ) : (
              <button
                onClick={toggleFollow}
                disabled={followLoading}
                className={`rounded-lg px-5 py-1.5 text-sm font-semibold transition active:scale-95 disabled:opacity-50 ${
                  isFollowing
                    ? 'border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
                    : 'bg-neutral-900 text-white hover:bg-neutral-800'
                }`}
              >
                {followLoading ? <Loader2 size={16} className="animate-spin" /> : isFollowing ? 'Following' : 'Follow'}
              </button>
            )}
          </div>
          <div className="mt-4 flex gap-6">
            <div>
              <span className="font-semibold text-neutral-900">{formatCount(posts.length)}</span>{' '}
              <span className="text-sm text-neutral-500">posts</span>
            </div>
            <div>
              <span className="font-semibold text-neutral-900">{formatCount(followers)}</span>{' '}
              <span className="text-sm text-neutral-500">followers</span>
            </div>
            <div>
              <span className="font-semibold text-neutral-900">{formatCount(following)}</span>{' '}
              <span className="text-sm text-neutral-500">following</span>
            </div>
          </div>
          {profile.display_name && (
            <p className="mt-3 font-semibold text-neutral-900">{profile.display_name}</p>
          )}
          {profile.bio && <p className="mt-1 text-sm text-neutral-600">{profile.bio}</p>}
        </div>
      </div>

      {isOwnProfile && <PhoneLinkCard />}

      {/* Posts grid */}
      <div className="mt-8 border-t border-neutral-100 pt-4">
        <div className="mb-4 flex items-center gap-2 text-sm font-medium text-neutral-400">
          <Grid3x3 size={16} /> Posts
        </div>
        {posts.length === 0 ? (
          <div className="py-16 text-center">
            <Camera size={36} className="mx-auto text-neutral-300" />
            <p className="mt-3 text-sm text-neutral-400">
              {isOwnProfile ? 'No posts yet. Share your first post!' : 'No posts yet.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1">
            {posts.map((post) => (
              <div
                key={post.id}
                className="relative aspect-square overflow-hidden rounded-md bg-neutral-100"
              >
                <img
                  src={post.image_url}
                  alt={post.caption || 'Post'}
                  className="h-full w-full object-cover transition hover:opacity-90"
                  loading="lazy"
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {showEdit && isOwnProfile && profile && (
        <EditProfileModal
          profile={profile}
          onClose={() => setShowEdit(false)}
          onSaved={async () => {
            await refreshProfile();
            await loadProfile();
            setShowEdit(false);
          }}
        />
      )}
    </div>
  );
}
