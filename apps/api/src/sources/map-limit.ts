// Like Promise.all(items.map(fn)), but at most `limit` calls run at once:
// a list of 50 links becomes 5 requests at a time to the job boards, not 50.
// Results keep the order of the items. The first rejection rejects the whole
// call, as Promise.all does.
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  // Once a call fails the whole result is a rejection: starting more calls
  // would only send requests nobody will read
  let failed = false;
  // Each worker takes the next item until none are left. JS runs one piece
  // of code at a time, so `next++` never hands one item to two workers.
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i], i);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}
