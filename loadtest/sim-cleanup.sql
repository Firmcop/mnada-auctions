-- Removes everything created by the 4 Dec 2026 system test (the [TEST] marketplace).
-- Run in Supabase → SQL Editor. Supabase will ask you to confirm because it deletes rows — that's expected.
-- Real data is untouched: everything is matched by the test markers (sim.* schema, "sim-" slugs, "[TEST]" titles, @mnada.test emails).

begin;

-- 1. payouts made to test sellers, test firms and test students
delete from public.auction_payouts
 where seller_id in (select id from sim.people)
    or campus_member_id in (select id from sim.people)
    or auctioneer_id in (select id from public.auction_auctioneers where slug like 'sim-%');

-- 2. monitoring readings produced by the test
delete from public.auction_perf_live where session like 'sim-w-%';
delete from public.auction_perf_events where user_id in (select id from sim.people)
   or lot_id in (select l.id from public.auction_lots l join public.auction_auctions a on a.id = l.auction_id where a.slug like 'sim-%');

-- 3. the test auctions (lots, bids, invoices, settlements, allocations, watch-lists and notifications go with them)
delete from public.auction_stock where ref like 'SIM-%';
delete from public.auction_expenses where description like '[TEST]%';
delete from public.auction_campus_gigs where title like '[TEST]%';
delete from public.auction_auctions where slug like 'sim-%';
delete from public.auction_auctioneers where slug like 'sim-%';

-- 4. direct-sale listings (enquiries go with them), valuations
delete from public.auction_listings where slug like 'sim-listing-%';
delete from public.auction_valuations where name like '[TEST]%';

-- 5. the 73 test accounts (profiles, consignments, help requests, storage, wallets, campus records go with them)
delete from auth.users where email like 'sim.%@mnada.test';

-- 6. the test harness itself
drop schema sim cascade;

commit;
