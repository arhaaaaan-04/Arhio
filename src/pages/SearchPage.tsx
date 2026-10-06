import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Search as SearchIcon, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Avatar } from '@/components/Avatar';
import type { Profile } from '@/types';

export function SearchPage() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (query.trim().length < 1) {
      setResults([]);
      return;
    }

    setLoading(true);
    const timer = setTimeout(async () => {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .or(`username.ilike.%${query.trim().toLowerCase()}%,display_name.ilike.%${query.trim()}%`)
        .limit(20);

      setResults((data ?? []) as Profile[]);
      setLoading(false);
    }, 200);

    return () => clearTimeout(timer);
  }, [query]);

  return (
    <div>
      <h1 className="mb-6 text-xl font-bold text-neutral-900">Search</h1>

      <div className="relative mb-6">
        <SearchIcon
          size={18}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400"
        />
        <input
          type="text"
          placeholder="Search by username or name…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-full border border-neutral-200 bg-neutral-50 py-3 pl-11 pr-10 text-sm outline-none transition focus:border-emerald-400 focus:bg-white"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-neutral-400 transition hover:text-neutral-700"
            aria-label="Clear"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {query.trim().length === 0 ? (
        <p className="py-10 text-center text-sm text-neutral-400">
          Find people by their username or display name.
        </p>
      ) : loading ? (
        <div className="flex justify-center py-10">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-neutral-200 border-t-emerald-500" />
        </div>
      ) : results.length === 0 ? (
        <p className="py-10 text-center text-sm text-neutral-400">
          No users found for “{query}”.
        </p>
      ) : (
        <div className="space-y-1">
          {results.map((profile) => (
            <Link
              key={profile.id}
              to={`/u/${profile.username}`}
              className="flex items-center gap-3 rounded-xl p-2 transition hover:bg-neutral-50"
            >
              <Avatar src={profile.avatar_url} alt={profile.username} size={44} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-neutral-900">
                  {profile.username}
                </p>
                <p className="truncate text-sm text-neutral-400">
                  {profile.display_name || profile.bio || 'No bio'}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
