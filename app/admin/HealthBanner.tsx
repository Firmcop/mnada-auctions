import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';

/** Red Health alerts from the last 6 hours, shown on every admin page until marked handled. */
export default async function HealthBanner() {
  const supabase = await createClient();
  const { data } = await supabase.from('auction_health_alerts').select('id, message').eq('level', 'red').is('resolved_at', null)
    .gt('at', new Date(Date.now() - 6 * 3600e3).toISOString()).order('at', { ascending: false }).limit(1);
  const a = data?.[0];
  if (!a) return null;
  return (
    <Link href="/admin/health" className="card row" style={{ padding: '10px 14px', marginBottom: 16, background: '#FDECEA', color: '#9B1C13', gap: 8, textDecoration: 'none' }}>
      <strong aria-hidden>●</strong><span><strong>Site alert:</strong> {a.message.replace(/^Mnada: /, '')}</span><span className="small" style={{ marginLeft: 'auto' }}>Open Site health →</span>
    </Link>
  );
}
