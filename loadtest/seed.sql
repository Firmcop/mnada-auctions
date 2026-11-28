-- Mnada load test: creates one clearly-labelled test auction, one lot and 100 approved test bidders.
-- Run in Supabase → SQL Editor at a quiet hour. The lot closes in 24 hours, so no invoices are created during the test.
-- Afterwards run cleanup.sql.

do $$
declare
  v_auction uuid; v_lot uuid; i int; v_uid uuid;
  v_pw text := 'LoadTest-2026!';   -- the k6 script uses this password
begin
  insert into public.auction_auctions (slug, title, description, location, status, first_close_at, premium_pct)
  values ('load-test', 'LOAD TEST — not a real sale', 'Technical test. Do not bid.', 'Test', 'live', now() + interval '1 day', 10)
  returning id into v_auction;

  insert into public.auction_lots (auction_id, lot_no, title, description, location, start_bid, closes_at, status, category)
  values (v_auction, 1, 'LOAD TEST lot — not for sale', 'Technical test lot.', 'Test', 10000, now() + interval '1 day', 'open', 'Machinery')
  returning id into v_lot;

  for i in 1..100 loop
    v_uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', format('loadtest+%s@mnada.test', i),
      extensions.crypt(v_pw, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('app', 'mnada', 'full_name', format('Load Test %s', i), 'phone', '+254700000000'),
      now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_uid, jsonb_build_object('sub', v_uid::text, 'email', format('loadtest+%s@mnada.test', i)), 'email', v_uid::text, now(), now(), now());
  end loop;

  update public.auction_profiles set status = 'approved' where email like 'loadtest+%@mnada.test';
  raise notice 'LOT_ID=%  AUCTION_SLUG=load-test', v_lot;
end $$;

-- Copy the lot id from here into the k6 command:
select id as lot_id from public.auction_lots where title = 'LOAD TEST lot — not for sale';
