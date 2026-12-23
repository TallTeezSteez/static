'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useSlide } from './Row';

export type TabItem = { id: string; name: string; logo?: string; count?: number };

/** The row of places within a page. It stays in reach under the search bar, and slides when there are more than fit. `children` go at the right end. */
export default function Tabs({ label, items, value, onPick, children }: { label: string; items: TabItem[]; value: string; onPick: (id: string) => void; children?: ReactNode }) {
  const strip = useRef<HTMLElement>(null);
  const { ends, look, slide } = useSlide(strip, items.length);

  // Brings the open tab into view when it's off the edge, without moving the page itself.
  useEffect(() => {
    const el = strip.current;
    const on = el?.querySelector<HTMLElement>('.on');
    if (!el || !on) return;
    const left = on.offsetLeft - 48, right = on.offsetLeft + on.offsetWidth + 48;
    if (left < el.scrollLeft) el.scrollTo({ left, behavior: 'smooth' });
    else if (right > el.scrollLeft + el.clientWidth) el.scrollTo({ left: right - el.clientWidth, behavior: 'smooth' });
  }, [value]);

  return (
    <div className="tabsbar">
      <div className={`strip${ends.left ? '' : ' more-left'}${ends.right ? '' : ' more-right'}`}>
        {!ends.left && <button className="iconbtn nudge left" onClick={() => slide(-1)} tabIndex={-1} aria-label={`${label}: back`}><ChevronLeft className="icon" /></button>}
        <nav ref={strip} onScroll={look} aria-label={label}>
          {items.map((t) => (
            <button key={t.id} className={value === t.id ? 'on' : ''} aria-current={value === t.id ? 'true' : undefined} onClick={() => onPick(t.id)}>
              {t.logo && <img src={t.logo} alt="" />}{t.name}{!!t.count && <span className="n">{t.count}</span>}
            </button>
          ))}
        </nav>
        {!ends.right && <button className="iconbtn nudge right" onClick={() => slide(1)} tabIndex={-1} aria-label={`${label}: more`}><ChevronRight className="icon" /></button>}
      </div>
      {children}
    </div>
  );
}
