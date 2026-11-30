import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Arhio render error:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <main style={{ minHeight: '100vh', padding: '32px 20px', display: 'grid', placeContent: 'center', fontFamily: 'system-ui, sans-serif', background: '#fafafa', color: '#171717' }}>
          <section style={{ width: 'min(100%, 520px)' }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 8 }}>Arhio could not load</h1>
            <p style={{ color: '#525252', marginBottom: 16 }}>The app encountered a startup error. This diagnostic message will help us fix it.</p>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: 16, borderRadius: 12, background: '#fff', border: '1px solid #e5e5e5', fontSize: 13 }}>{this.state.error.message}</pre>
            <button onClick={() => window.location.reload()} style={{ marginTop: 16, padding: '10px 16px', borderRadius: 10, background: '#171717', color: '#fff', fontWeight: 600 }}>Reload Arhio</button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}

const rootElement = document.getElementById('root');

if (!rootElement) {
  document.body.innerHTML = '<main style="padding:24px;font-family:system-ui">Arhio startup error: root element was not found.</main>';
} else {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((error) => {
        console.error('Arhio service worker registration failed:', error);
      });
    });
  }

  createRoot(rootElement).render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </StrictMode>
  );
}
