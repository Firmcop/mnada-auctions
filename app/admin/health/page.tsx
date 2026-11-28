import { requireArea } from '@/lib/require-area';
import { createClient } from '@/lib/supabase/server';
import { advise, expectedPeak, levelFor, share, type Level, type Report } from '@/lib/health';
import HealthSettings from './HealthSettings';
import ResolveAlert from './ResolveAlert';

export const dynamic = 'force-dynamic';

const TONE: Record<Level, { bg: string; ink: string; icon: string; label: string }> = {
  red: { bg: '#FDECEA', ink: '#9B1C13', icon: '●', label: 'Act now' },
  amber: { bg: 'var(--warn-bg)', ink: 'var(--warn)', icon: '▲', label: 'Plan for it' },
  green: { bg: 'var(--green-bg)', ink: 'var(--green)', icon: '✓', label: 'Fine' },
  info: { bg: '#EEF3F7', ink: 'var(--navy)', icon: 'i', label: 'Note' },
};
const WHO = { you: 'Your step', claude: 'Ask Claude', nothing: '' } as const;
const sec = (ms: number | null | undefined) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`);
const eat = (iso: string) => new Date(iso).toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' });

function Badge({ level }: { level: Level }) {
  const t = TONE[level];
  return <span className="pill" style={{ background: t.bg, color: t.ink, fontWeight: 600 }}><span aria-hidden>{t.icon}</span> {t.label}</span>;
}

function Tile({ label, value, sub, level }: { label: string; value: string; sub: string; level?: Level }) {
  return (
    <div className="card stack" style={{ padding: 16, gap: 6 }}>
      <div className="row between"><span className="small muted">{label}</span>{level && <Badge level={level} />}</div>
      <strong style={{ fontSize: 26, fontFamily: 'var(--font-head)', color: 'var(--ink)' }}>{value}</strong>
      <span className="small muted">{sub}</span>
    </div>
  );
}

/** One measure per chart (never two scales on one axis). Hover a bar for its value. */
function Bars({ title, unit, points, limit }: { title: string; unit: string; points: { label: string; v: number }[]; limit?: number }) {
  const W = 640, H = 120, pad = 18;
  const max = Math.max(1, limit ?? 0, ...points.map((p) => p.v));
  const bw = points.length ? (W - 8) / points.length : W;
  return (
    <figure className="card stack" style={{ padding: 16, gap: 8, margin: 0 }}>
      <figcaption className="row between"><strong>{title}</strong><span className="small muted">last 24 hours · hover a bar</span></figcaption>
      {points.length === 0 ? <p className="small muted">No readings yet.</p> : (
        <svg viewBox={`0 0 ${W} ${H + pad}`} role="img" aria-label={`${title}: highest ${Math.max(...points.map((p) => p.v))} ${unit}`} style={{ width: '100%', height: 'auto' }}>
          <line x1={0} x2={W} y1={H} y2={H} stroke="var(--line)" />
          {limit != null && limit <= max && (
            <g><line x1={0} x2={W} y1={H - (limit / max) * (H - 10)} y2={H - (limit / max) * (H - 10)} stroke="var(--muted)" strokeDasharray="4 4" />
              <text x={W} y={H - (limit / max) * (H - 10) - 4} textAnchor="end" fontSize="11" fill="var(--muted)">limit {limit.toLocaleString()}</text></g>
          )}
          {points.map((p, i) => {
            const h = Math.max(p.v > 0 ? 2 : 0, (p.v / max) * (H - 10));
            return (
              <g key={i}>
                <rect x={4 + i * bw} y={0} width={bw} height={H} fill="transparent"><title>{`${p.label}: ${p.v.toLocaleString()} ${unit}`}</title></rect>
                <rect x={4 + i * bw + 1} y={H - h} width={Math.max(1, bw - 2)} height={h} rx={Math.min(4, bw / 3)} fill="var(--navy)" pointerEvents="none" />
              </g>
            );
          })}
          <text x={4} y={H + 14} fontSize="11" fill="var(--muted)">{points[0]?.label}</text>
          <text x={W - 4} y={H + 14} fontSize="11" fill="var(--muted)" textAnchor="end">{points[points.length - 1]?.label}</text>
        </svg>
      )}
    </figure>
  );
}

export default async function HealthPage() {
  await requireArea('staff');
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('auction_health_report');
  if (error || !data) return <div className="stack"><h1>Site health</h1><p>Couldn&apos;t load the readings: {error?.message}</p></div>;
  const r = data as Report;
  const s = r.settings;
  const advice = advise(r);
  const maxConn = r.now?.db_max_conn ?? 60;
  const time = (t: string) => new Date(t).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' });
  const openAlerts = r.alerts.filter((a) => a.level === 'red' && !a.resolved_at);

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="stack" style={{ gap: 4 }}>
        <h1 style={{ fontSize: 28 }}>Site health</h1>
        <p className="muted">Readings every minute. Speed timings come from 1 in 10 real visitors; live-viewer counts include everyone. {r.now && <>Last reading {time(r.now.at)}.</>}</p>
      </div>

      {openAlerts.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          {openAlerts.map((a) => (
            <div key={a.id} className="card row between" style={{ padding: 14, background: TONE.red.bg, borderColor: TONE.red.ink }}>
              <span><Badge level="red" /> <span style={{ marginLeft: 8 }}>{a.message}</span> <span className="small muted">· {eat(a.at)}</span></span>
              <ResolveAlert id={a.id} />
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
        <Tile label="Live viewers now" value={(r.now?.watchers ?? 0).toLocaleString()} sub={`Peak 7 days: ${r.peak7.w.toLocaleString()} · limit ${s.realtime_limit.toLocaleString()}`} level={levelFor(share(r.peak30.w, s.realtime_limit), s)} />
        <Tile label="Busiest minute (bids)" value={r.peak7.b.toLocaleString()} sub={`Last 7 days · ${r.growth.b_this.toLocaleString()} bids in total`} />
        <Tile label="Bid confirms in" value={sec(r.bids.p95)} sub={`Slowest 5% · target ${sec(s.bid_target_ms)} · ${r.bids.n} timed`} level={r.bids.p95 == null ? undefined : r.bids.p95 > s.bid_target_ms ? (r.bids.p95 > 2 * s.bid_target_ms ? 'red' : 'amber') : 'green'} />
        <Tile label="Pages open in" value={sec(r.network.length ? Math.max(...r.network.filter((n) => n.n >= 5).map((n) => n.p95), 0) || null : null)} sub={`Slowest 5% on the slowest network · target ${sec(s.page_target_ms)}`} />
        <Tile label="Database connections" value={`${r.peak7.c} / ${maxConn}`} sub={`Peak 7 days · ${s.db_compute} size`} level={levelFor(share(r.peak30.c, maxConn), s)} />
        <Tile label="Database size" value={r.peak30.size ? `${(r.peak30.size / 1e9).toFixed(2)} GB` : '—'} sub={`of ${s.db_size_limit_gb} GB included`} level={r.peak30.size ? levelFor(r.peak30.size / 1e9 / s.db_size_limit_gb, s) : undefined} />
      </div>

      <section className="stack" style={{ gap: 10 }}>
        <h2 style={{ fontSize: 20 }}>What to do</h2>
        {advice.map((a, i) => (
          <div key={i} className="card stack" style={{ padding: 16, gap: 6, borderLeft: `4px solid ${TONE[a.level].ink}` }}>
            <div className="row between" style={{ gap: 10, flexWrap: 'wrap' }}>
              <strong>{a.title}</strong>
              <span className="row" style={{ gap: 8 }}>{WHO[a.who] && <span className="pill pill-grey">{WHO[a.who]}</span>}<Badge level={a.level} /></span>
            </div>
            <span className="small">{a.detail}</span>
          </div>
        ))}
      </section>

      {r.forecast.length > 0 && (
        <section className="stack" style={{ gap: 10 }}>
          <h2 style={{ fontSize: 20 }}>Coming sales</h2>
          <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
            <table className="data">
              <thead><tr><th>Sale</th><th>First lot closes</th><th>Lots</th><th>Watch-list saves</th><th>Expected live viewers</th><th>Plan for</th><th /></tr></thead>
              <tbody>
                {r.forecast.map((f) => { const e = expectedPeak(r, f.watches); const lvl = levelFor(share(e.safe, s.realtime_limit), s); return (
                  <tr key={f.id}><td>{f.title}{f.status === 'draft' && <span className="small muted"> (draft)</span>}</td><td>{eat(f.first_close_at)}</td><td>{f.lots}</td><td>{f.watches}</td><td>{e.expected.toLocaleString()}</td><td>{e.safe.toLocaleString()}</td><td><Badge level={lvl} /></td></tr>
                ); })}
              </tbody>
            </table>
          </div>
          <p className="small muted">Estimate: watch-list saves × {r.history.ratio && r.history.sales >= 2 ? `${r.history.ratio} (from your last ${r.history.sales} sales)` : '3 (a starting figure until a few sales have run)'}, plus 50% extra. It improves after every sale.</p>
        </section>
      )}

      <section className="stack" style={{ gap: 10 }}>
        <h2 style={{ fontSize: 20 }}>Last 24 hours</h2>
        <Bars title="Live viewers (highest in each 15 minutes)" unit="viewers" limit={s.realtime_limit} points={r.series.map((x) => ({ label: time(x.t), v: x.w }))} />
        <Bars title="Bids (per 15 minutes)" unit="bids" points={r.series.map((x) => ({ label: time(x.t), v: x.b }))} />
      </section>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
        <div className="card stack" style={{ padding: 16, gap: 8 }}>
          <strong>Page speed by network (7 days)</strong>
          {r.network.length === 0 ? <p className="small muted">No timings yet.</p> : (
            <table className="data"><thead><tr><th>Network</th><th>Visits timed</th><th>Typical</th><th>Slowest 5%</th></tr></thead>
              <tbody>{r.network.map((n) => <tr key={n.net}><td>{n.net === 'unknown' ? 'Not reported (e.g. iPhone)' : n.net.toUpperCase()}</td><td>{n.n}</td><td>{sec(n.p50)}</td><td>{sec(n.p95)}</td></tr>)}</tbody></table>
          )}
        </div>
        <div className="card stack" style={{ padding: 16, gap: 8 }}>
          <strong>Slowest pages (7 days)</strong>
          {r.pages.length === 0 ? <p className="small muted">Needs at least 5 timed visits per page.</p> : (
            <table className="data"><thead><tr><th>Page</th><th>Visits</th><th>Slowest 5%</th></tr></thead>
              <tbody>{r.pages.map((p) => <tr key={p.path}><td>{p.path}</td><td>{p.n}</td><td>{sec(p.p95)}</td></tr>)}</tbody></table>
          )}
        </div>
        <div className="card stack" style={{ padding: 16, gap: 8 }}>
          <strong>Bidding & live connections (7 days)</strong>
          <table className="data"><tbody>
            <tr><td>Bids timed</td><td>{r.bids.n}</td></tr>
            <tr><td>Unexpected bid errors</td><td>{r.bids.errors}</td></tr>
            <tr><td>Told to wait (bid limit)</td><td>{r.bids.brakes} times · {r.bids.brake_users} accounts</td></tr>
            <tr><td>Live connections opened / dropped</td><td>{r.bids.joins} / {r.bids.drops}</td></tr>
            <tr><td>Approved bidders</td><td>{r.approved_bidders.toLocaleString()}</td></tr>
          </tbody></table>
        </div>
      </section>

      {r.slow_queries.length > 0 && (
        <section className="card stack" style={{ padding: 16, gap: 8 }}>
          <strong>Slow database queries</strong>
          <p className="small muted">For Claude: copy a line into the chat and ask for it to be fixed.</p>
          {r.slow_queries.map((q, i) => <code key={i} className="small" style={{ display: 'block', whiteSpace: 'pre-wrap', background: 'var(--field)', padding: 8, borderRadius: 6 }}>{Math.round(q.mean_ms)} ms avg · {q.calls} runs — {q.query}</code>)}
        </section>
      )}

      <HealthSettings initial={s} />

      <section className="stack" style={{ gap: 8 }}>
        <h2 style={{ fontSize: 20 }}>Alert history</h2>
        {r.alerts.length === 0 ? <p className="small muted">No alerts yet.</p> : (
          <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
            <table className="data"><thead><tr><th>When</th><th>Type</th><th>Message</th><th>Sent</th></tr></thead>
              <tbody>{r.alerts.map((a) => <tr key={a.id}><td>{eat(a.at)}</td><td>{a.level === 'weekly' ? 'Weekly summary' : a.level === 'red' ? 'Alert' : 'Warning'}</td><td>{a.message}</td><td>{a.sent_at ? 'Yes' : '—'}</td></tr>)}</tbody></table>
          </div>
        )}
      </section>
    </div>
  );
}
