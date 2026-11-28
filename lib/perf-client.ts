'use client';
/**
 * Tiny in-site timer for the admin Health page.
 * Timings are sampled (1 visitor session in 10). "I'm watching this lot" heartbeats are sent by everyone,
 * so the live-viewer count is exact. Everything goes straight to the database, never through our server,
 * and failures are ignored: monitoring must never slow or break the site.
 */
const SAMPLE = 0.1;
type Ev = { kind: string; path?: string; ms?: number; net?: string; lot_id?: string };

let queue: Ev[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function store<T>(get: () => T, fallback: T): T { try { return get(); } catch { return fallback; } }

export function sessionId(): string {
  return store(() => {
    let id = sessionStorage.getItem('mnada.sid');
    if (!id) { id = crypto.randomUUID(); sessionStorage.setItem('mnada.sid', id); }
    return id;
  }, 'nosession-' + Math.random().toString(36).slice(2, 12));
}

export function sampled(): boolean {
  return store(() => {
    let v = sessionStorage.getItem('mnada.perf');
    if (v === null) { v = Math.random() < SAMPLE ? '1' : '0'; sessionStorage.setItem('mnada.perf', v); }
    return v === '1';
  }, false);
}

export function netType(): string {
  const c = (navigator as unknown as { connection?: { effectiveType?: string } }).connection;
  return c?.effectiveType ?? 'unknown';
}

function send(events: Ev[], keepalive = false) {
  if (!events.length) return;
  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/auction_perf_log`;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  fetch(url, {
    method: 'POST', keepalive,
    headers: { apikey: key, Authorization: `Bearer ${perfToken ?? key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_session: sessionId(), p_events: events }),
  }).catch(() => {});
}

let perfToken: string | null = null;
/** Lets bid timings be linked to the bidder (used to tell real bidders hitting the brake from bots). */
export function setPerfToken(t: string | null) { perfToken = t; }

function flush(keepalive = false) {
  if (timer) { clearTimeout(timer); timer = null; }
  const batch = queue; queue = [];
  send(batch, keepalive);
}

/** Record a sampled timing or event. */
export function perf(kind: 'page' | 'bid' | 'bid_error' | 'brake' | 'live_join' | 'live_drop', data: Omit<Ev, 'kind'> = {}) {
  if (typeof window === 'undefined' || !sampled()) return;
  queue.push({ kind, net: netType(), path: location.pathname, ...data });
  if (queue.length >= 20) flush();
  else if (!timer) timer = setTimeout(() => flush(), 10000);
}

/** "I'm watching this lot" — sent by every visitor, once a minute, while the tab is visible. */
export function heartbeat(lotId: string) {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  send([{ kind: 'hb', lot_id: lotId }]);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => flush(true));
}
