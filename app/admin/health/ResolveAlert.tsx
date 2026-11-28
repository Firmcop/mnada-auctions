'use client';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export default function ResolveAlert({ id }: { id: number }) {
  const router = useRouter();
  return <button className="btn btn-outline btn-sm" onClick={async () => { await createClient().from('auction_health_alerts').update({ resolved_at: new Date().toISOString() }).eq('id', id); router.refresh(); }}>Mark handled</button>;
}
