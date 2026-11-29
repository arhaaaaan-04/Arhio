import { Link } from 'react-router-dom';

export function Footer() {
  return (
    <footer className="border-t border-neutral-100 py-8">
      <div className="mx-auto max-w-xl px-4 text-center">
        <p className="text-sm font-semibold text-neutral-700">Arhio</p>
        <div className="mt-2 space-y-1 text-xs text-neutral-400">
          <p>Made on: 11 October 2026</p>
          <p>Last updated: 29 November 2026</p>
          <p>
            Made by{' '}
            <Link to="/about" className="font-medium text-neutral-600 transition hover:text-neutral-900">
              Arhaan Khan
            </Link>
          </p>
          <p>Maintained by Arhaan Khan</p>
          <p className="pt-2">© 2026 Arhio. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
