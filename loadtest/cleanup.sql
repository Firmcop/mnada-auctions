-- Removes everything seed.sql created. Supabase will ask you to confirm because it deletes rows: that is expected.
do $$
declare v_auction uuid; v_lot uuid;
begin
  select id into v_auction from public.auction_auctions where slug = 'load-test';
  select id into v_lot from public.auction_lots where auction_id = v_auction;
  delete from public.auction_notifications where user_id in (select id from public.auction_profiles where email like 'loadtest+%@mnada.test') or lot_id = v_lot;
  delete from public.auction_max_bids where lot_id = v_lot;
  delete from public.auction_bids where lot_id = v_lot;
  delete from public.auction_watch where lot_id = v_lot;
  delete from public.auction_lot_private where lot_id = v_lot;
  delete from public.auction_campus_gigs where lot_id = v_lot;
  delete from public.auction_lots where id = v_lot;
  delete from public.auction_auctions where id = v_auction;
  delete from auth.users where email like 'loadtest+%@mnada.test';   -- profiles go with them
end $$;
