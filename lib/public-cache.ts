import 'server-only';
import { unstable_cache } from 'next/cache';
import { createClient } from '@supabase/supabase-js';

/**
 * Public catalogue data, shared by every visitor and cached for a few seconds.
 * 1,000 people opening the home or search page then cost about the same as one.
 * Live prices on a lot page come from the bid panel's own live connection, not from here.
 */
const anon = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const SECONDS = 15;

export const homeData = unstable_cache(async () => {
  const db = anon();
  const [{ data: auctions }, { data: lots }, { data: listings }] = await Promise.all([
    db.from('auction_auctions').select('*').eq('status', 'live').order('first_close_at'),
    db.from('auction_lots').select('*, auction_auctions!inner(status)').eq('status', 'open')
      .eq('auction_auctions.status', 'live').gt('closes_at', new Date().toISOString()).order('closes_at').limit(8),
    db.from('auction_listings').select('*').eq('status', 'active').order('featured', { ascending: false }).order('created_at', { ascending: false }).limit(4),
  ]);
  const ids = (auctions ?? []).map((a) => a.id);
  const { data: counts } = ids.length ? await db.from('auction_lots').select('auction_id').in('auction_id', ids) : { data: [] };
  return { auctions: auctions ?? [], lots: lots ?? [], listings: listings ?? [], counts: counts ?? [] };
}, ['home-data'], { revalidate: SECONDS, tags: ['catalogue'] });

export const openLotsAll = unstable_cache(async () => {
  const { data } = await anon().from('auction_lots').select('*, auction_auctions!inner(status, title, slug)')
    .eq('auction_auctions.status', 'live').eq('status', 'open').order('closes_at').limit(1000);
  return data ?? [];
}, ['open-lots-all'], { revalidate: SECONDS, tags: ['catalogue'] });

export const searchListings = unstable_cache(async (cat: string, sub: string, term: string) => {
  let q = anon().from('auction_listings').select('*').in('status', ['active', 'reserved']).order('featured', { ascending: false }).limit(30);
  if (cat) q = q.in('category', cat.split(','));
  if (sub) q = q.in('subcategory', sub.split(','));
  if (term) q = q.or(`title.ilike.%${term}%,description.ilike.%${term}%,category.ilike.%${term}%,subcategory.ilike.%${term}%`);
  const { data } = await q;
  return data ?? [];
}, ['search-listings'], { revalidate: SECONDS, tags: ['catalogue'] });

/** A public (non-draft) auction with its firm and lots. Null when not public: the page then falls back to the viewer's own access (staff previews). */
export const publicAuction = unstable_cache(async (slug: string) => {
  const db = anon();
  const { data: auction } = await db.from('auction_auctions').select('*').eq('slug', slug).maybeSingle();
  if (!auction) return null;
  const [{ data: firm }, { data: lots }] = await Promise.all([
    auction.auctioneer_id ? db.from('auction_auctioneers').select('slug, name, licence_no, logo').eq('id', auction.auctioneer_id).maybeSingle() : Promise.resolve({ data: null }),
    db.from('auction_lots').select('*').eq('auction_id', auction.id).order('lot_no'),
  ]);
  return { auction, firm, lots: lots ?? [] };
}, ['public-auction'], { revalidate: SECONDS, tags: ['catalogue'] });

/** The mega menu's featured items — shown on every page, so this must never hit the database per visitor. */
export const menuData = unstable_cache(async () => {
  const db = anon();
  const [{ data: lots }, { data: listings }] = await Promise.all([
    db.from('auction_lots').select('id, title, category, photos, bid_count, current_bid, start_bid, auction_auctions!inner(status)')
      .eq('status', 'open').eq('auction_auctions.status', 'live').gt('closes_at', new Date().toISOString()).order('closes_at').limit(40),
    db.from('auction_listings').select('slug, title, category, photos, price, price_type').eq('status', 'active').order('featured', { ascending: false }).order('created_at', { ascending: false }).limit(40),
  ]);
  return { lots: lots ?? [], listings: listings ?? [] };
}, ['menu-data'], { revalidate: 60, tags: ['catalogue'] });
