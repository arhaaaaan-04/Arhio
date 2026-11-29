import { NavLink, useLocation } from 'react-router-dom';
import { Home, Search, PlusSquare, Heart, MessageCircle, Settings } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from './Avatar';

const navItems = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/search', label: 'Search', icon: Search },
  { to: '/create', label: 'Create', icon: PlusSquare },
  { to: '/chats', label: 'Chats', icon: MessageCircle },
  { to: '/activity', label: 'Activity', icon: Heart },
  { to: '/profile', label: 'Profile', icon: null },
];

export function BottomNav() {
  const { profile } = useAuth();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-neutral-200 bg-white/90 backdrop-blur-xl md:hidden">
      <div className="flex items-center justify-around px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {navItems.map((item) => {
          if (item.to === '/profile') {
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end
                className="flex flex-1 items-center justify-center py-1.5"
              >
                {({ isActive }) => (
                  <Avatar
                    src={profile?.avatar_url}
                    alt={profile?.username ?? ''}
                    size={28}
                    className={
                      isActive
                        ? 'ring-2 ring-emerald-500 ring-offset-1'
                        : ''
                    }
                  />
                )}
              </NavLink>
            );
          }

          const Icon = item.icon!;

          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className="flex flex-1 items-center justify-center py-1.5"
            >
              {({ isActive }) => (
                <Icon
                  size={26}
                  strokeWidth={isActive ? 2.5 : 2}
                  className={
                    isActive ? 'text-neutral-900' : 'text-neutral-400'
                  }
                />
              )}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}

export function SideNav() {
  const { profile } = useAuth();

  return (
    <aside className="fixed left-0 top-0 z-50 hidden h-screen w-64 flex-col border-r border-neutral-200 bg-white px-4 py-6 md:flex">
      <div className="mb-10 px-2">
        <span className="text-2xl font-extrabold tracking-tight">
          <span className="text-neutral-900">Ar</span>
          <span className="text-emerald-500">h</span>
          <span className="text-neutral-900">io</span>
        </span>
      </div>

      <nav className="flex flex-1 flex-col gap-1">
        {navItems.map((item) => {
          if (item.to === '/profile') {
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end
                className="flex items-center gap-4 rounded-xl px-3 py-3 transition hover:bg-neutral-50"
              >
                {({ isActive }) => (
                  <>
                    <Avatar
                      src={profile?.avatar_url}
                      alt={profile?.username ?? ''}
                      size={26}
                      className={
                        isActive
                          ? 'ring-2 ring-emerald-500 ring-offset-1'
                          : ''
                      }
                    />
                    <span
                      className={
                        isActive ? 'font-semibold text-neutral-900' : 'text-neutral-700'
                      }
                    >
                      Profile
                    </span>
                  </>
                )}
              </NavLink>
            );
          }

          const Icon = item.icon!;

          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className="flex items-center gap-4 rounded-xl px-3 py-3 transition hover:bg-neutral-50"
            >
              {({ isActive }) => (
                <>
                  <Icon
                    size={24}
                    strokeWidth={isActive ? 2.5 : 2}
                    className={
                      isActive ? 'text-neutral-900' : 'text-neutral-700'
                    }
                  />
                  <span
                    className={
                      isActive ? 'font-semibold text-neutral-900' : 'text-neutral-700'
                    }
                  >
                    {item.label}
                  </span>
                </>
              )}
            </NavLink>
          );
        })}
      </nav>
      <NavLink to="/settings" className="flex items-center gap-4 rounded-xl px-3 py-3 text-neutral-700 transition hover:bg-neutral-50">
        <Settings size={24} />
        <span>Settings</span>
      </NavLink>
    </aside>
  );
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const wideContent = location.pathname.startsWith('/chats');
  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <SideNav />
      <main className="md:pl-64">
        <div className={`mx-auto px-4 pb-20 pt-6 md:pb-6 md:pt-8 ${wideContent ? 'max-w-6xl' : 'max-w-xl'}`}>
          {children}
        </div>
      </main>
      <BottomNav />
    </div>
  );
}
