// Mnada load test: a busy auction close.
//   - BROWSE: up to 1,000 visitors loading the home, search, auction and lot pages
//   - WATCH:  up to 1,000 people watching the lot live (Supabase Realtime)
//   - BID:    100 approved test bidders bidding against each other
//
// Run (see README.md):
//   k6 run -e SITE=https://mnadaauctions.co.ke -e SUPABASE_URL=https://<ref>.supabase.co \
//          -e ANON_KEY=<publishable key> -e LOT_ID=<from seed.sql> closing.js
import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const SITE = __ENV.SITE;
const SB = __ENV.SUPABASE_URL;
const KEY = __ENV.ANON_KEY;
const LOT = __ENV.LOT_ID;
const SLUG = __ENV.AUCTION_SLUG || 'load-test';
const PASSWORD = __ENV.PASSWORD || 'LoadTest-2026!';
const BIDDERS = Number(__ENV.BIDDERS || 100);
const PEAK = Number(__ENV.PEAK || 1000);

const pageTime = new Trend('page_load_ms', true);
const bidTime = new Trend('bid_confirm_ms', true);
const bidAccepted = new Counter('bids_accepted');
const bidOutpaced = new Counter('bids_outpaced'); // someone else bid first: normal at a busy close
const bidFailed = new Rate('bid_failed');          // real failures: errors, timeouts, 5xx
const liveJoined = new Rate('live_join_ok');
const liveMsgs = new Counter('live_messages');
const liveLag = new Trend('live_update_lag_ms', true);

export const options = {
  scenarios: {
    browse: { executor: 'ramping-vus', exec: 'browse', startVUs: 0,
      stages: [{ duration: '2m', target: PEAK }, { duration: '5m', target: PEAK }, { duration: '1m', target: 0 }] },
    watch: { executor: 'ramping-vus', exec: 'watch', startVUs: 0,
      stages: [{ duration: '2m', target: PEAK }, { duration: '5m', target: PEAK }, { duration: '1m', target: 0 }] },
    bid: { executor: 'constant-vus', exec: 'bid', vus: BIDDERS, duration: '6m', startTime: '2m' },
  },
  thresholds: {
    page_load_ms: ['p(95)<2000'],
    bid_confirm_ms: ['p(95)<1000'],
    bid_failed: ['rate<0.01'],
    live_join_ok: ['rate>0.99'],
    live_update_lag_ms: ['p(95)<2000'],
    http_req_failed: ['rate<0.01'],
  },
};

// Sign in every test bidder once, slowly, so the sign-in limits aren't hit.
export function setup() {
  const tokens = [];
  for (let i = 1; i <= BIDDERS; i++) {
    const r = http.post(`${SB}/auth/v1/token?grant_type=password`, JSON.stringify({ email: `loadtest+${i}@mnada.test`, password: PASSWORD }),
      { headers: { apikey: KEY, 'Content-Type': 'application/json' } });
    if (r.status === 200) tokens.push(r.json('access_token'));
    sleep(1.5);
  }
  if (tokens.length < BIDDERS / 2) throw new Error(`Only ${tokens.length} test bidders could sign in — check seed.sql ran and the sign-in rate limit.`);
  return { tokens };
}

export function browse() {
  const pages = ['/', '/search', `/auctions/${SLUG}`, `/lots/${LOT}`];
  for (const p of pages) {
    const r = http.get(`${SITE}${p}`, { tags: { page: p.split('/')[1] || 'home' } });
    pageTime.add(r.timings.duration);
    check(r, { 'page 200': (x) => x.status === 200 });
    sleep(3 + Math.random() * 7);
  }
}

export function watch() {
  const url = `${SB.replace('https', 'wss')}/realtime/v1/websocket?apikey=${KEY}&vsn=1.0.0`;
  const topic = `realtime:lot:${LOT}`;
  const res = ws.connect(url, null, (socket) => {
    let ref = 1;
    socket.on('open', () => {
      socket.send(JSON.stringify({ topic, event: 'phx_join', ref: String(ref++),
        payload: { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, private: false } } }));
      socket.setInterval(() => socket.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(ref++) })), 25000);
    });
    socket.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.event === 'phx_reply' && m.ref === '1') liveJoined.add(m.payload && m.payload.status === 'ok');
      if (m.event === 'broadcast') {
        liveMsgs.add(1);
        const p = m.payload && m.payload.payload;
        if (p && p.created_at) liveLag.add(Date.now() - Date.parse(p.created_at));
      }
    });
    socket.setTimeout(() => socket.close(), 120000 + Math.random() * 60000); // watch 2–3 minutes, then a new watcher joins
  });
  check(res, { 'live connected': (r) => r && r.status === 101 });
}

export function bid(data) {
  const token = data.tokens[(__VU - 1) % data.tokens.length];
  const h = { apikey: KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const lot = http.get(`${SB}/rest/v1/auction_lots?id=eq.${LOT}&select=current_bid,bid_count,start_bid`, { headers: h });
  const l = lot.json()[0];
  const cur = Number(l.current_bid || 0);
  const inc = cur < 50000 ? 1000 : cur < 200000 ? 5000 : cur < 1000000 ? 20000 : cur < 5000000 ? 50000 : 100000; // the site's bid steps
  const amount = l.bid_count > 0 ? cur + inc : Number(l.start_bid);
  const r = http.post(`${SB}/rest/v1/rpc/auction_place_bid`, JSON.stringify({ p_lot: LOT, p_amount: amount, p_is_max: false, p_terms_version: 'loadtest' }), { headers: h });
  bidTime.add(r.timings.duration);
  if (r.status === 200) { bidAccepted.add(1); bidFailed.add(false); }
  else {
    const msg = String((r.json() || {}).message || '');
    const normal = /minimum bid|already the highest|Too many bids/i.test(msg);
    if (normal) bidOutpaced.add(1);
    bidFailed.add(!normal);
  }
  sleep(2 + Math.random() * 6);
}
