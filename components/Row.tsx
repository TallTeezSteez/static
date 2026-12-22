'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** A heading over one sideways row of cards, with arrows for a mouse. `onOpen` makes the heading a link to the whole shelf. */
export default function Row({ name, onOpen, children }: { name: string; onOpen?: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ left: true, right: false });

  const look = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const left = el.scrollLeft < 8, right = el.scrollLeft + el.clientWidth > el.scrollWidth - 8;
    setEnds((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, []);
  useEffect(look, [look, children]);
  useEffect(() => {
    window.addEventListener('resize', look);
    return () => window.removeEventListener('resize', look);
  }, [look]);
  const slide = (way: 1 | -1) => box.current?.scrollBy({ left: way * box.current.clientWidth * 0.9, behavior: 'smooth' });

  return (
    <section>
      <div className="rowhead">
        <h2>{onOpen ? <button className="shelfname" onClick={onOpen}>{name}</button> : name}</h2>
        {onOpen && <button className="btn ghost small" onClick={onOpen}>See all</button>}
        <span className="grow" />
        {!(ends.left && ends.right) && (
          <div className="arrows">
            <button className="iconbtn" onClick={() => slide(-1)} disabled={ends.left} aria-label={`${name}: back`}><ChevronLeft className="icon" /></button>
            <button className="iconbtn" onClick={() => slide(1)} disabled={ends.right} aria-label={`${name}: more`}><ChevronRight className="icon" /></button>
          </div>
        )}
      </div>
      <div className="scroller" ref={box} onScroll={look}>{children}</div>
    </section>
  );
}
