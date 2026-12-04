import {checkAbort, SceanError} from './contracts.mjs';

// Model work runs outside the queue. Siblings only take turns for short
// transactions against the same non-blocking run or route-pin lock.
export function transactionQueue() {
  let tail = Promise.resolve();
  return operation => {
    const result = tail.then(operation);
    tail = result.catch(() => {});
    return result;
  };
}

// Stop starting work after a failure and drain admitted peers before allowing
// recovery to mark the owner terminal. Keep results in input order.
export async function chapterWorkers(items, limit, work, signal) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 3) throw new SceanError('INVALID_CHAPTER_CONCURRENCY');
  const results = new Array(items.length);
  let next = 0;
  let firstError;
  async function consume() {
    while (!firstError && next < items.length) {
      const index = next++;
      try {
        checkAbort(signal);
        results[index] = await work(items[index], index);
      } catch (error) {
        firstError ??= error;
      }
    }
  }
  await Promise.all(Array.from({length: Math.min(items.length, limit)}, consume));
  if (firstError) throw firstError;
  return results;
}
