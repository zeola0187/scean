// Fixed input slots and owner-local packets keep completion order out of Director history.
export async function runCharacterSlots(jobs) {
  const results = new Array(jobs.length);
  let next = 0;
  let failed = false;
  async function worker() {
    while (!failed && next < jobs.length) {
      const slot = next++;
      try {
        await jobs[slot].run();
        results[slot] = {ok: true};
      } catch (error) {
        results[slot] = {ok: false, error};
        failed = true;
      }
    }
  }
  await Promise.all([worker(), worker()]);
  return results.find(result => result && !result.ok)?.error;
}

