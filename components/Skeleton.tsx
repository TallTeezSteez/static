/** Gray stand-ins the shape of video cards, so a page keeps its layout while the real ones load. */
export function CardSkeletons({ n = 8 }: { n?: number }) {
  return (
    <div className="grid skeletons" role="status" aria-label="Loading">
      {Array.from({ length: n }, (_, i) => <div className="pick" key={i}><span className="bone pic" /><span className="bone line" /><span className="bone line short" /></div>)}
    </div>
  );
}
