'use client';
import { useEffect } from 'react';
import { perf, sampled } from '@/lib/perf-client';

/** Records how long the first page took to open on this visitor's phone or computer (sampled). */
export default function PerfBeacon() {
  useEffect(() => {
    if (!sampled()) return;
    const report = () => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      if (!nav) return;
      const ms = Math.round((nav.loadEventEnd || nav.domContentLoadedEventEnd || nav.responseEnd) - nav.startTime);
      if (ms > 0) perf('page', { ms });
    };
    if (document.readyState === 'complete') setTimeout(report, 0);
    else window.addEventListener('load', () => setTimeout(report, 0), { once: true });
  }, []);
  return null;
}
