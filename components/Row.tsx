'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** For anything that scrolls sideways: which ends it's at, and a way to slide it by nearly a screenful. `content` changing makes it look again. */
export function useSlide(box: RefObject<HTMLElement | null>, content: unknown) {
  const [ends, setEnds] = useState({ left: true, right: true });
  const look = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const left = el.scrollLeft < 8, right = el.scrollLeft + el.clientWidth > el.scrollWidth - 8;
    setEnds((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, [box]);
  useEffect(look, [look, content]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const sized = new ResizeObserver(look); // the window, the folding menu, or the letters arriving
    sized.observe(el);
    return () => sized.disconnect();
  }, [box, look]);
  const slide = (way: 1 | -1) => box.current?.scrollBy({ left: way * box.current.clientWidth * 0.9, behavior: 'smooth' });
  return { ends, look, slide };
}

type Props = { name: string; count?: number; onOpen?: () => void; children: ReactNode };

/** A heading over one sideways row of cards, with arrows for a mouse. `onOpen` makes the heading a link to the whole shelf. */
export default function Row({ name, count, onOpen, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const { ends, look, slide } = useSlide(box, children);
  return (
    <section className="shelf">
      <div className="rowhead">
        <h2>{onOpen ? <button className="shelfname" onClick={onOpen}>{name} <ChevronRight className="icon" /></button> : name}</h2>
        {!!count && <span className="muted">{count}</span>}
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
