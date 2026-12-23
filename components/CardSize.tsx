'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Grid2x2, Grid3x3 } from 'lucide-react';

const KEY = 'static:per-row';
const GAP = 16; // the wall's --sp-4
const SMALLEST = 150; // the same floor as .grid.wall in app.css
const NORMAL = 216; // a card's width until he picks a size
const PHONE = 520;

const fits = (room: number, card: number) => Math.max(1, Math.floor((room + GAP) / (card + GAP)));

/** Tells every wall on the page how many videos to put on a row. */
function apply(perRow: number) {
  const root = document.documentElement;
  if (perRow) { root.style.setProperty('--per-row', String(perRow)); root.dataset.wall = perRow === 1 ? 'one' : 'small'; } else delete root.dataset.wall;
}

/** The size slider for a wall of videos: right is bigger, so fewer per row. Kept on this device, since a phone and a monitor want different sizes. */
export default function CardSize() {
  const box = useRef<HTMLLabelElement>(null);
  const [picked, setPicked] = useState(0); // videos per row, 0 until he moves the slider
  const [room, setRoom] = useState(0); // how wide the wall is

  useLayoutEffect(() => {
    let saved = 0;
    try { saved = Math.min(20, Math.max(0, Math.round(Number(localStorage.getItem(KEY))) || 0)); } catch { /* private mode */ }
    setPicked(saved);
    apply(saved);
  }, []);

  useEffect(() => {
    const page = box.current?.closest('.page');
    if (!page) return;
    const watch = new ResizeObserver(([e]) => setRoom(e.contentRect.width)); // without the page's padding
    watch.observe(page);
    return () => watch.disconnect();
  }, []);

  const phone = room < PHONE;
  const most = Math.max(2, fits(room, SMALLEST));
  const fewest = phone ? 1 : 2;
  const now = Math.min(most, Math.max(fewest, picked || (phone ? 1 : fits(room, NORMAL))));

  function change(perRow: number) {
    setPicked(perRow);
    apply(perRow);
    try { localStorage.setItem(KEY, String(perRow)); } catch { /* private mode */ }
  }

  return (
    <label className="cardsize" ref={box} title="Video size">
      <Grid3x3 className="icon" />
      <input type="range" min={0} max={most - fewest} step={1} value={most - now} aria-label="Video size" aria-valuetext={`${now} per row`}
        onChange={(e) => change(most - Number(e.target.value))} onPointerUp={(e) => e.currentTarget.blur()} />
      <Grid2x2 className="icon" />
    </label>
  );
}
