'use client';
import { useState } from 'react';

/** A streamer's profile picture, or their first letter when there isn't one. */
export default function Face({ url, name }: { url?: string; name: string }) {
  const [broken, setBroken] = useState(false);
  return <span className="face" aria-hidden="true">{url && !broken ? <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} /> : name.slice(0, 1).toUpperCase()}</span>;
}
