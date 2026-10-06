import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export function AboutPage() {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-neutral-50 px-4">
      <div className="w-full max-w-md text-center">
        <button
          onClick={() => navigate(-1)}
          className="mb-8 inline-flex items-center gap-1 text-sm text-neutral-400 transition hover:text-neutral-700"
        >
          <ArrowLeft size={16} /> Back
        </button>

        <h1 className="text-5xl font-extrabold tracking-tight">
          <span className="text-neutral-900">Ar</span>
          <span className="text-emerald-500">h</span>
          <span className="text-neutral-900">io</span>
        </h1>

        <p className="mt-6 text-lg text-neutral-700">
          A social platform built and designed by Arhaan Khan.
        </p>

        <div className="mt-10 rounded-2xl border border-neutral-200 bg-white p-6 text-left">
          <h2 className="mb-3 text-sm font-semibold text-neutral-900">About Arhio</h2>
          <p className="text-sm leading-relaxed text-neutral-500">
            Arhio is a modern social platform where you can share photos, connect with
            people, and discover new content. Sign up, create your profile, follow
            others, and start sharing your moments.
          </p>
        </div>

        <Link
          to="/"
          className="mt-8 inline-block rounded-xl bg-neutral-900 px-6 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800"
        >
          Get started
        </Link>

        <p className="mt-12 text-xs text-neutral-400">
          © 2026 Arhio · Made by Arhaan Khan
        </p>
      </div>
    </div>
  );
}
