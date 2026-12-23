/**
 * Runs `work` on every item with up to `limit` going at once. The next one starts as soon as any finishes, so one slow
 * answer never holds up the rest. After a failure that `stopOn` recognizes, nothing new is started; what is already
 * going is waited for. Results line up with the items, and an item that was never started has none.
 */
export async function pooled<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>, stopOn: (reason: unknown) => boolean = () => false): Promise<(PromiseSettledResult<R> | undefined)[]> {
  const results: (PromiseSettledResult<R> | undefined)[] = new Array(items.length).fill(undefined);
  let next = 0;
  let stopped = false;
  const lane = async () => {
    while (!stopped && next < items.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await work(items[i]) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
        if (stopOn(reason)) stopped = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}
