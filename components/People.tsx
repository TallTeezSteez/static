'use client';
import { useCallback, useEffect, useState } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { ago, api, get, post } from './api';

type Data = {
  people: { id: string; name: string; createdAt: string; lastSeen: string | null }[];
  invites: { id: string; name: string; reset: boolean; expiresAt: string }[];
};

/** Owner only: invite links, and who has their own Static here. */
export default function People({ toast }: { toast: (m: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [name, setName] = useState('');
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const [removing, setRemoving] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => get<Data>('/api/people').then(setData).catch((e) => toast(e.message)), [toast]);
  useEffect(() => { load(); }, [load]);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (e) { toast((e as Error).message); }
    setBusy(false);
    load();
  };
  const makeLink = (who: string, body: { name?: string; person?: string }) => attempt(async () => {
    const r = await post<{ link: string }>('/api/people/invite', body);
    setLink({ name: who, url: r.link });
    setName('');
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(link!.url); toast('Link copied. Paste it in a text.'); }
    catch { toast('Couldn\u2019t copy. Select the link and copy it by hand.'); }
  };

  return (
    <>
      <h3>People</h3>
      <p className="muted">Send someone a link and they get their own Static, with their own picks, history and settings. They use your YouTube and Twitch keys without seeing them, and can&apos;t see or change anything of yours.</p>
      <h4>Invite someone</h4>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); makeLink(name.trim(), { name }); }}>
        <input type="text" placeholder="Their name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary" disabled={!name.trim() || busy}>Make link</button>
      </form>
      {link && (
        <div className="notice ok spaced"><div className="grow">
          <div>Send this to {link.name}. It works once, for 7 days, and is only shown here now.</div>
          <div className="inline spaced">
            <input type="text" readOnly aria-label="Invite link" value={link.url} onFocus={(e) => e.target.select()} />
            <button className="btn" onClick={copy}><Copy className="icon" /> Copy link</button>
          </div>
        </div></div>
      )}

      {!!data?.invites.length && <h4>Links not used yet</h4>}
      {data?.invites.map((i) => (
        <div className="listrow" key={i.id}>
          <span className="name">{i.name} <span className="muted">· {i.reset ? 'new password' : 'invite'} · good until {new Date(i.expiresAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></span>
          <button className="btn small" disabled={busy} onClick={() => attempt(async () => { await api('DELETE', `/api/people/invite?id=${i.id}`); setLink(null); })}>Cancel link</button>
        </div>
      ))}

      <h4>Who has a Static here</h4>
      {data && data.people.length === 0 && <p className="muted">Just you so far.</p>}
      {data?.people.map((p) => (
        <div key={p.id}>
          <div className="listrow">
            <span className="name">{p.name} <span className="muted">· {p.lastSeen ? `last here ${ago(p.lastSeen)}` : 'not opened yet'}</span></span>
            <button className="btn small" disabled={busy} onClick={() => makeLink(p.name, { person: p.id })}>New password link</button>
            <button className="iconbtn small danger" aria-label={`Remove ${p.name}`} onClick={() => setRemoving(removing === p.id ? '' : p.id)}><Trash2 className="icon" /></button>
          </div>
          {removing === p.id && (
            <div className="notice warn"><div className="grow">
              Remove {p.name}? Their picks, history and settings are deleted for good.
              <div className="inline spaced">
                <button className="btn small danger" disabled={busy} onClick={() => attempt(async () => { await api('DELETE', `/api/people?id=${p.id}`); setRemoving(''); setLink(null); })}>Remove for good</button>
                <button className="btn small" onClick={() => setRemoving('')}>Keep</button>
              </div>
            </div></div>
          )}
        </div>
      ))}
    </>
  );
}
