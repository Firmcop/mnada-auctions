'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { COMPUTE, type HealthSettings as S } from '@/lib/health';

export default function HealthSettings({ initial }: { initial: S }) {
  const router = useRouter();
  const [s, setS] = useState<S>(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const set = <K extends keyof S>(k: K, v: S[K]) => setS((p) => ({ ...p, [k]: v }));
  const num = (k: keyof S) => (e: React.ChangeEvent<HTMLInputElement>) => set(k, Number(e.target.value) as never);

  async function save() {
    setMsg(null);
    const { error } = await createClient().from('auction_health_settings').update({
      spend_cap_on: s.spend_cap_on, realtime_limit: s.spend_cap_on ? Math.min(s.realtime_limit, 500) : s.realtime_limit,
      db_compute: s.db_compute, db_size_limit_gb: s.db_size_limit_gb, page_target_ms: s.page_target_ms, bid_target_ms: s.bid_target_ms,
      brake_bids: s.brake_bids, brake_seconds: s.brake_seconds, alert_email: s.alert_email || null, alert_phone: s.alert_phone || null,
      updated_at: new Date().toISOString(),
    }).eq('id', 1);
    setMsg(error ? error.message : 'Saved.');
    if (!error) router.refresh();
  }

  return (
    <section className="card stack" style={{ padding: 18, gap: 14 }}>
      <div className="stack" style={{ gap: 2 }}>
        <h2 style={{ fontSize: 20 }}>Limits & alerts</h2>
        <p className="small muted">Tell the page what you&apos;ve changed in Supabase, so its advice stays right. The bid limit takes effect straight away.</p>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 14 }}>
        <label className="stack" style={{ gap: 4 }}><span className="small"><strong>Supabase spend cap</strong></span>
          <select className="input" value={s.spend_cap_on ? 'on' : 'off'} onChange={(e) => { const on = e.target.value === 'on'; setS((p) => ({ ...p, spend_cap_on: on, realtime_limit: on ? 500 : 10000 })); }}>
            <option value="on">On (500 live viewers max)</option><option value="off">Off (10,000 live viewers)</option>
          </select></label>
        <label className="stack" style={{ gap: 4 }}><span className="small"><strong>Live viewer limit</strong></span>
          <input className="input" type="number" min={100} value={s.realtime_limit} onChange={num('realtime_limit')} /></label>
        <label className="stack" style={{ gap: 4 }}><span className="small"><strong>Database size (compute)</strong></span>
          <select className="input" value={s.db_compute} onChange={(e) => set('db_compute', e.target.value)}>
            {COMPUTE.map((c) => <option key={c.name} value={c.name}>{c.name} · {c.conn} connections · ~${c.usd}/mo</option>)}
          </select></label>
        <label className="stack" style={{ gap: 4 }}><span className="small"><strong>Storage included (GB)</strong></span>
          <input className="input" type="number" min={1} value={s.db_size_limit_gb} onChange={num('db_size_limit_gb')} /></label>
        <label className="stack" style={{ gap: 4 }}><span className="small"><strong>Page speed target (ms)</strong></span>
          <input className="input" type="number" min={500} step={100} value={s.page_target_ms} onChange={num('page_target_ms')} /></label>
        <label className="stack" style={{ gap: 4 }}><span className="small"><strong>Bid confirm target (ms)</strong></span>
          <input className="input" type="number" min={200} step={100} value={s.bid_target_ms} onChange={num('bid_target_ms')} /></label>
        <label className="stack" style={{ gap: 4 }}><span className="small"><strong>Bid limit per account</strong></span>
          <span className="row" style={{ gap: 6 }}>
            <input className="input" type="number" min={2} max={50} value={s.brake_bids} onChange={num('brake_bids')} style={{ width: 80 }} />
            <span className="small">bids in</span>
            <input className="input" type="number" min={2} max={120} value={s.brake_seconds} onChange={num('brake_seconds')} style={{ width: 80 }} />
            <span className="small">seconds</span></span></label>
        <label className="stack" style={{ gap: 4 }}><span className="small"><strong>Alert email(s)</strong> · comma-separated</span>
          <input className="input" type="email" multiple value={s.alert_email ?? ''} onChange={(e) => set('alert_email', e.target.value)} placeholder="you@company.co.ke" /></label>
        <label className="stack" style={{ gap: 4 }}><span className="small"><strong>Alert phone (SMS)</strong></span>
          <input className="input" value={s.alert_phone ?? ''} onChange={(e) => set('alert_phone', e.target.value)} placeholder="+2547…" /></label>
      </div>
      <div className="row" style={{ gap: 12 }}>
        <button className="btn btn-primary" onClick={save}>Save</button>
        {msg && <span className="small">{msg}</span>}
      </div>
    </section>
  );
}
