import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';

const STILL_MS = 2500; // how long the buttons stay after the mouse was last seen
const CHECK_MS = 700; // then how long to look for more movement before hiding them

/** In full screen, hides everything but the video until the mouse moves.
 *  The video is another site's page, so mouse moves over it can't be seen from here. While `listening`, a clear layer
 *  lies over it to notice them. It comes off as soon as the mouse moves, so the video's own controls can be clicked. */
export function useQuiet(on: boolean, wrap: RefObject<HTMLDivElement | null>) {
  const [phase, setPhase] = useState<'awake' | 'checking' | 'asleep'>('awake');
  const [woken, setWoken] = useState(0); // counts wake-ups, so each one starts the wait again
  const from = useRef<{ x: number; y: number } | null>(null); // where the mouse was when the layer went on

  function wake() { setPhase('awake'); setWoken((n) => n + 1); }

  useEffect(() => { if (on) wake(); }, [on]);
  useEffect(() => {
    if (!on || phase === 'asleep') return;
    from.current = null;
    const t = setTimeout(() => {
      const busy = wrap.current?.querySelector('.nowbar:hover') || document.querySelector('.menu, .scrim');
      if (busy) wake(); else setPhase(phase === 'awake' ? 'checking' : 'asleep');
    }, phase === 'awake' ? STILL_MS : CHECK_MS);
    return () => clearTimeout(t);
  }, [on, phase, woken, wrap]);

  /** Browsers also report a mouse that hasn't moved when something appears under it, so the first report only marks the spot. */
  function onPointerMove(e: PointerEvent) {
    const at = from.current;
    if (!at) from.current = { x: e.clientX, y: e.clientY };
    else if (Math.hypot(e.clientX - at.x, e.clientY - at.y) > 3) wake();
  }

  return { asleep: on && phase === 'asleep', listening: phase !== 'awake', wake, listen: { onPointerMove, onPointerDown: wake } };
}
