/** Turns the Health readings into plain-language advice. Pure functions: no database calls here. */

export type HealthSettings = {
  spend_cap_on: boolean; realtime_limit: number; db_compute: string; db_size_limit_gb: number;
  amber: number; red: number; page_target_ms: number; bid_target_ms: number;
  brake_bids: number; brake_seconds: number; alert_email: string | null; alert_phone: string | null;
};
export type Sample = { at: string; watchers: number; top_lot: string | null; top_lot_watchers: number; bids: number; bidders: number; db_conn: number; db_max_conn: number; db_size: number; cache_hit: number | null; p95_page: number | null; p95_bid: number | null };
export type Report = {
  settings: HealthSettings;
  now: Sample | null;
  series: { t: string; w: number; b: number; c: number; pb: number | null; pp: number | null }[];
  daily: { d: string; w: number; b: number; bids_total: number; c: number }[];
  peak7: { w: number; b: number; c: number };
  peak30: { w: number; b: number; c: number; size: number | null; cache: number | null };
  growth: { w_this: number; w_prev: number; b_this: number; b_prev: number };
  network: { net: string; n: number; p50: number; p95: number }[];
  pages: { path: string; n: number; p95: number }[];
  bids: { n: number; p95: number | null; errors: number; brakes: number; brake_users: number; joins: number; drops: number };
  slow_queries: { query: string; calls: number; mean_ms: number; total_s: number }[];
  forecast: { id: string; title: string; slug: string; status: string; first_close_at: string; lots: number; watches: number }[];
  history: { sales: number; ratio: number | null; best: number | null };
  approved_bidders: number;
  alerts: { id: number; at: string; level: string; code: string; message: string; sent_at: string | null; resolved_at: string | null }[];
};

export type Level = 'red' | 'amber' | 'green' | 'info';
export type Advice = { level: Level; title: string; detail: string; who: 'you' | 'claude' | 'nothing' };

/** Supabase compute sizes: direct DB connections and approximate monthly price (USD). Check current prices before changing. */
export const COMPUTE: { name: string; conn: number; usd: number }[] = [
  { name: 'Micro', conn: 60, usd: 10 }, { name: 'Small', conn: 90, usd: 15 }, { name: 'Medium', conn: 120, usd: 60 },
  { name: 'Large', conn: 160, usd: 110 }, { name: 'XL', conn: 240, usd: 210 }, { name: '2XL', conn: 380, usd: 410 },
];
const nextCompute = (name: string) => COMPUTE[Math.min(COMPUTE.findIndex((c) => c.name === name) + 1, COMPUTE.length - 1)] ?? COMPUTE[1];
const perHour = (usd: number) => (usd / 730).toFixed(2);

/** How many people to expect watching live at a sale's busiest moment. */
export function expectedPeak(r: Report, watches: number) {
  const ratio = r.history.ratio && r.history.sales >= 2 ? Number(r.history.ratio) : 3;   // 3 live viewers per watch-list save until we have our own history
  const base = Math.round(watches * ratio);
  return { expected: base, safe: Math.round(base * 1.5), basis: r.history.sales >= 2 ? `your last ${r.history.sales} sales` : 'a starting estimate (3 viewers per watch-list save)' };
}

export function share(v: number, limit: number) { return limit > 0 ? v / limit : 0; }
export function levelFor(ratio: number, s: HealthSettings): Level { return ratio >= s.red ? 'red' : ratio >= s.amber ? 'amber' : 'green'; }

const pct = (x: number) => `${Math.round(x * 100)}%`;
const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const date = (iso: string) => new Date(iso).toLocaleString('en-KE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' });

export function advise(r: Report): Advice[] {
  const s = r.settings; const out: Advice[] = [];
  const maxConn = r.now?.db_max_conn ?? 60;
  const up = nextCompute(s.db_compute);

  // 1. Live viewers vs the limit
  const liveRatio = share(r.peak30.w, s.realtime_limit);
  const liveLvl = levelFor(liveRatio, s);
  if (liveLvl !== 'green') {
    out.push({ level: liveLvl, who: 'you',
      title: `Live viewers peaked at ${r.peak30.w} — ${pct(liveRatio)} of your ${s.realtime_limit.toLocaleString()} limit`,
      detail: s.spend_cap_on
        ? 'Turn off the spend cap in Supabase (Organization → Billing → Spend cap). That lifts the limit to 10,000. Extra cost is about $10 per 1,000 viewers above 500 at the busiest moment of the month. Then untick "Spend cap on" below.'
        : 'You are near 10,000 live viewers. Contact Supabase about a higher limit before the next big sale.' });
  }

  // 2. Upcoming sales
  for (const f of r.forecast) {
    const e = expectedPeak(r, f.watches);
    const lvl = levelFor(share(e.safe, s.realtime_limit), s);
    if (lvl === 'green') continue;
    out.push({ level: lvl, who: 'you',
      title: `“${f.title}” (${date(f.first_close_at)}) may bring about ${e.expected.toLocaleString()} live viewers`,
      detail: `${f.watches} watch-list saves on ${f.lots} lots. Allowing 50% extra, plan for ${e.safe.toLocaleString()} against your limit of ${s.realtime_limit.toLocaleString()}. Based on ${e.basis}. ${s.spend_cap_on ? 'Turn off the Supabase spend cap at least a day before.' : ''} For the closing evening, consider moving the database to ${up.name} (about $${perHour(up.usd)} an hour), then back the next morning.` });
  }

  // 3. Bid speed
  if (r.bids.p95 != null && r.bids.n >= 10) {
    if (r.bids.p95 > s.bid_target_ms) out.push({ level: r.bids.p95 > 2 * s.bid_target_ms ? 'red' : 'amber', who: 'you',
      title: `Bids take ${sec(r.bids.p95)} to confirm for the slowest 5% (target ${sec(s.bid_target_ms)})`,
      detail: `Move the database from ${s.db_compute} to ${up.name} for sale days (Supabase → Project settings → Compute; about $${perHour(up.usd)} an hour, ${'$'}${up.usd}/month if left on). If it is still slow after that, send me this page.` });
  }
  if (r.bids.n >= 20 && r.bids.errors / r.bids.n > 0.01) out.push({ level: 'red', who: 'claude',
    title: `${r.bids.errors} bids failed with an unexpected error this week`, detail: 'Not "outbid" or "minimum bid" — real failures. Send me this page and I will find the cause.' });

  // 4. Database connections, memory, size
  const connLvl = levelFor(share(r.peak30.c, maxConn), s);
  if (connLvl !== 'green') out.push({ level: connLvl, who: 'you',
    title: `Database connections peaked at ${r.peak30.c} of ${maxConn}`,
    detail: `Moving to ${up.name} raises the limit to ${up.conn}. About $${up.usd}/month, or switch it on just for sale days.` });
  if (r.peak30.cache != null && r.peak30.cache < 99) out.push({ level: r.peak30.cache < 95 ? 'red' : 'amber', who: 'you',
    title: `The database is reading from disk more than it should (${r.peak30.cache}% from memory, aim for 99%+)`,
    detail: `It needs more memory. Move to ${up.name}.` });
  if (r.peak30.size) {
    const gb = r.peak30.size / 1e9; const lvl = levelFor(gb / s.db_size_limit_gb, s);
    if (lvl !== 'green') out.push({ level: lvl, who: 'you', title: `Database is ${gb.toFixed(1)} GB of the ${s.db_size_limit_gb} GB included`,
      detail: 'Extra space is charged per GB. Ask me to archive old monitoring readings and closed-sale data first.' });
  }

  // 5. Page speed
  const fast = r.network.filter((n) => n.net === '4g' && n.n >= 10);
  const slowFast = fast.find((n) => n.p95 > s.page_target_ms);
  if (slowFast) out.push({ level: slowFast.p95 > 2 * s.page_target_ms ? 'red' : 'amber', who: 'claude',
    title: `Pages are slow even on 4G (${sec(slowFast.p95)} for the slowest 5%)`,
    detail: 'That points at the site, not the network. Send me this page and I will speed up the slowest pages listed below.' });
  const slow3 = r.network.find((n) => ['3g', '2g', 'slow-2g'].includes(n.net) && n.n >= 10 && n.p95 > 2 * s.page_target_ms);
  if (slow3 && !slowFast) out.push({ level: 'amber', who: 'claude',
    title: `Visitors on ${slow3.net.toUpperCase()} wait ${sec(slow3.p95)} for pages`,
    detail: `${slow3.n} page loads on slower networks this week. Smaller photos and lighter pages would help them; ask me to do a "slow network" pass.` });
  for (const p of r.pages.filter((p) => p.p95 > s.page_target_ms).slice(0, 2)) {
    out.push({ level: 'amber', who: 'claude', title: `${p.path} is the slowest page (${sec(p.p95)})`, detail: `${p.n} visits this week. I can cache or slim this page.` });
  }

  // 6. Slow database queries
  for (const q of r.slow_queries.slice(0, 2)) out.push({ level: q.mean_ms > 500 ? 'red' : 'amber', who: 'claude',
    title: `A database query averages ${Math.round(q.mean_ms)} ms (${q.calls.toLocaleString()} runs)`,
    detail: 'Usually fixed with an index, which costs nothing. Ask me: "fix the slow query on the Health page".' });

  // 7. Bid brake tuning
  if (r.bids.brakes > 0) {
    const perUser = r.bids.brakes / Math.max(r.bids.brake_users, 1);
    if (perUser > 20) out.push({ level: 'amber', who: 'you',
      title: `${r.bids.brake_users === 1 ? 'One account' : `${r.bids.brake_users} accounts`} hit the bid limit ${r.bids.brakes} times`,
      detail: 'That looks like a script or someone hammering the button. Keep the limit as it is and check those bidders in Admin → Bidders.' });
    else if (r.bids.brake_users >= 5) out.push({ level: 'amber', who: 'you',
      title: `${r.bids.brake_users} real bidders were told to wait this week`,
      detail: `They hit ${s.brake_bids} bids in ${s.brake_seconds} seconds. Loosen it to ${s.brake_bids + 3} in ${s.brake_seconds} seconds below, so keen bidders aren't slowed at the close.` });
  }

  // 8. Live connection drops
  if (r.bids.joins >= 50 && r.bids.drops / r.bids.joins > 0.05) out.push({ level: 'amber', who: 'claude',
    title: `${pct(r.bids.drops / r.bids.joins)} of live connections dropped this week`,
    detail: 'Some drops are normal on mobile. Above 5% send me this page; if it happened during one sale, check status.supabase.com for that time.' });

  // 9. Growth
  if (r.growth.w_prev >= 20 && r.growth.w_this >= 1.5 * r.growth.w_prev) {
    const g = r.growth.w_this / r.growth.w_prev;
    const weeks = Math.max(0, Math.ceil(Math.log(s.realtime_limit * s.red / r.growth.w_this) / Math.log(g)));
    out.push({ level: weeks <= 3 ? 'amber' : 'info', who: 'nothing',
      title: `Peak live viewers grew ${g.toFixed(1)}× on last week (${r.growth.w_prev} → ${r.growth.w_this})`,
      detail: weeks > 0 ? `If that continues you reach the red line in about ${weeks} week${weeks === 1 ? '' : 's'}.` : 'You are already at the red line.' });
  }

  // 10. Scale back down
  if (s.db_compute !== 'Micro' && r.peak30.c < 0.4 * 60 && (r.bids.p95 ?? 0) < s.bid_target_ms / 2 && r.peak30.w < 0.3 * s.realtime_limit) {
    const cur = COMPUTE.find((c) => c.name === s.db_compute);
    out.push({ level: 'info', who: 'you', title: `You could move the database back to Micro`,
      detail: `The last 30 days were quiet for ${s.db_compute}. That saves about $${(cur?.usd ?? 10) - 10}/month. Move it up again before a big sale.` });
  }

  if (!r.now) out.push({ level: 'info', who: 'nothing', title: 'Collecting readings', detail: 'The first readings appear within a minute. Speed timings build up as visitors arrive (1 visitor in 10 is timed).' });
  if (!out.some((a) => a.level === 'red' || a.level === 'amber')) out.unshift({ level: 'green', who: 'nothing', title: 'All clear', detail: 'Nothing needs changing. This page keeps watching and will flag anything before it becomes a problem.' });
  const order: Record<Level, number> = { red: 0, amber: 1, info: 2, green: 3 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
