import { Link } from 'react-router-dom';

export function Footer() {
  return (
    <footer className="border-t border-neutral-100 py-6">
      <div className="mx-auto max-w-xl px-4 text-center">
        <p className="text-xs text-neutral-400">
          © 2026 Arhio · Made by{' '}
          <Link to="/about" className="font-medium text-neutral-600 transition hover:text-neutral-900">
            Arhaan Khan
          </Link>
        </p>
      </div>
    </footer>
  );
}
