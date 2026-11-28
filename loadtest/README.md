# Mnada load test — will the site hold 1,000 people at a busy close?

This simulates the worst ten minutes of a sale: 1,000 people browsing, 1,000 watching one lot live, and 100 bidders fighting over it.

## Before you start (once)

1. **Remove the Supabase spend cap** (Supabase → Organization → Billing → Spend cap → off). With the cap on, live updates stop at 500 people. Do this before the test, or the "live" part will fail at 500 by design.
2. **Pick a quiet hour** (e.g. 2am EAT). The test runs against the real site; it uses its own test auction and test accounts and touches nothing else.
3. **Install k6** on any laptop: <https://grafana.com/docs/k6/latest/set-up/install-k6/> (Windows: `winget install k6`; Mac: `brew install k6`).
   One laptop on good Wi-Fi can open 1,000 live connections. If yours struggles, use k6 Cloud (free tier) instead — see the bottom.

## Run it

1. Supabase → SQL Editor → paste `seed.sql` → Run. Copy the **lot_id** it prints.
2. In a terminal, in this folder:

```
k6 run -e SITE=https://mnadaauctions.co.ke -e SUPABASE_URL=https://fjhlqtqqopewasalcemu.supabase.co -e ANON_KEY=<publishable key from Supabase → Settings → API> -e LOT_ID=<lot_id> closing.js
```

   (Use `https://mnada-auctions.vercel.app` for SITE until the .co.ke domain is live.)
   First ~2.5 minutes: it signs in the 100 test bidders slowly. Then 8 minutes of load.
3. When it finishes: SQL Editor → paste `cleanup.sql` → Run (confirm the delete prompt).

Start small if you like: add `-e PEAK=200 -e BIDDERS=20` for a 200-person rehearsal (seed still makes 100 accounts; that's fine).

## Pass marks

k6 prints a summary; each line has a ✓ or ✗. All must be ✓:

| What | Line in the summary | Pass |
|---|---|---|
| Pages load fast | `page_load_ms` p(95) | under 2 s |
| Bids confirm fast | `bid_confirm_ms` p(95) | under 1 s |
| Bids don't break | `bid_failed` | under 1% |
| Live joins work | `live_join_ok` | over 99% |
| Live prices arrive fast | `live_update_lag_ms` p(95) | under 2 s |
| No server errors | `http_req_failed` | under 1% |

`bids_outpaced` is **not** a failure — it counts bids where someone else got in first ("minimum bid is now…") or the per-account brake kicked in. That's normal at a busy close.

## Then check bids are exact (no lost or doubled bids)

Run in SQL Editor (before cleanup):

```sql
select l.bid_count, count(b.*) as bids_rows, l.current_bid, max(b.amount) as top_bid,
       count(*) - count(distinct b.amount) as duplicate_amounts
from auction_lots l join auction_bids b on b.lot_id = l.id
where l.title = 'LOAD TEST lot — not for sale' group by l.id;
```

Pass: `bid_count = bids_rows`, `current_bid = top_bid`, `duplicate_amounts = 0`.

## If something fails

- `live_join_ok` stops at ~500 → the spend cap is still on.
- `page_load_ms` high → send me the summary; usually a page that isn't cached yet.
- `bid_confirm_ms` high → database is the bottleneck; next step is a bigger Supabase compute size (Settings → Compute), for sale days only.
- Sign-in error in the first minutes → seed.sql wasn't run, or wait 5 minutes and retry (sign-in rate limit).

## k6 Cloud (if one laptop isn't enough)

Sign up at grafana.com (free), `k6 cloud login`, then replace `k6 run` with `k6 cloud run` in the command above. It runs from their servers and gives you a shareable report.
