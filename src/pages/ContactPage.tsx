import { useState } from 'react';
import { Mail, MessageCircle, Phone, Send, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

const supportEmail = 'khanarhaan19512@gmail.com';
const supportPhone = '+919510405170';

function ticketCode() {
  const year = new Date().getFullYear();
  return `ARH-${year}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

export function ContactPage() {
  const { user } = useAuth();
  const [category, setCategory] = useState('Bug report');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [ticket, setTicket] = useState('');
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (message.trim().length < 5) return setError('Please describe the issue in a little more detail.');
    setSending(true);
    setError('');

    const code = ticketCode();
    const { error: dbError } = await supabase.from('support_tickets').insert({
      ticket_code: code,
      user_id: user.id,
      category,
      message: message.trim(),
    });

    if (dbError) {
      setError('We could not send your request right now. Please try WhatsApp or email.');
      setSending(false);
      return;
    }

    setTicket(code);
    setMessage('');
    setSending(false);
  }

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Contact Arhio</h1>
        <p className="mt-1 text-sm text-neutral-500">Need help? Choose any option or send us a support ticket.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <a href={`mailto:${supportEmail}?subject=%5BARHIO%20SUPPORT%5D%20Help%20request`} className="rounded-2xl border border-neutral-200 p-4 transition hover:bg-neutral-50"><Mail size={20} /><p className="mt-2 font-semibold">Email</p><p className="text-xs text-neutral-500">Send email</p></a>
        <a href={`https://wa.me/${supportPhone.replace('+','')}`} target="_blank" rel="noreferrer" className="rounded-2xl border border-neutral-200 p-4 transition hover:bg-neutral-50"><MessageCircle size={20} /><p className="mt-2 font-semibold">WhatsApp</p><p className="text-xs text-neutral-500">Chat with support</p></a>
        <a href={`tel:${supportPhone}`} className="rounded-2xl border border-neutral-200 p-4 transition hover:bg-neutral-50"><Phone size={20} /><p className="mt-2 font-semibold">Call</p><p className="text-xs text-neutral-500">Call support</p></a>
      </div>

      <form onSubmit={submit} className="mt-6 rounded-2xl border border-neutral-200 p-5">
        <h2 className="font-semibold">Send a support request</h2>
        <p className="mt-1 text-sm text-neutral-500">Your request gets an Arhio ticket ID so it is easy to identify.</p>

        {ticket ? (
          <div className="mt-5 rounded-xl bg-emerald-50 p-4">
            <CheckCircle2 className="text-emerald-600" size={22} />
            <p className="mt-2 font-semibold text-emerald-900">Request received</p>
            <p className="mt-1 text-sm text-emerald-800">Ticket: <strong>{ticket}</strong></p>
            <p className="mt-1 text-xs text-emerald-700">Keep this ID for future support conversations.</p>
            <button type="button" onClick={() => setTicket('')} className="mt-3 text-sm font-semibold text-emerald-900">Send another request</button>
          </div>
        ) : (
          <>
            <label className="mt-5 block text-sm font-medium">Category</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-2 w-full rounded-xl border border-neutral-200 px-4 py-3">
              <option>Bug report</option><option>Account help</option><option>Feature request</option><option>Other</option>
            </select>
            <label className="mt-4 block text-sm font-medium">Message</label>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={6} maxLength={2000} placeholder="Tell us what happened or what you need help with..." className="mt-2 w-full resize-none rounded-xl border border-neutral-200 px-4 py-3 outline-none focus:border-neutral-400" />
            {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
            <button disabled={sending} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-neutral-900 px-4 py-3 font-semibold text-white disabled:opacity-50">
              <Send size={17} /> {sending ? 'Sending…' : 'Send to Arhio Support'}
            </button>
          </>
        )}
      </form>

      <div className="mt-6 rounded-2xl border border-neutral-200 p-5 text-sm text-neutral-500">
        <p><strong className="text-neutral-800">Support email:</strong> {supportEmail}</p>
        <p className="mt-2"><strong className="text-neutral-800">WhatsApp / Call:</strong> +91 9510405170</p>
        <p className="mt-2">Support messages from the form are stored securely in Arhio with their ticket ID and status.</p>
      </div>
    </div>
  );
}
