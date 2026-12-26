// Compare mode reads its pages side by side: at most MAX_PARALLEL_PAGES at a time, and pages of
// one host one after another with a rest between them, so no site gets several requests at once.
// The results come back in the order the URLs were given, and a page that fails is one refused
// reading, not the end of the run.

import { READING_SCHEMA } from "./reading.mjs";

export const MAX_PARALLEL_PAGES = 4;
/** The rest between two pages of one host. */
export const SAME_HOST_REST_MS = 500;

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The queue a URL waits in: its host without "www."; an address that does not parse has its own. */
export function hostKey(url) {
  const text = String(url ?? "").trim();
  try {
    return new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`).hostname.replace(/^www\./, "") || text;
  } catch {
    return text;
  }
}

/**
 * Read every URL with `read(url, index)` and return the readings in the order of `urls`.
 * An unexpected error becomes { ok: false, reasonCode: "unreachable", error } for that page only.
 */
export async function readMany(urls, read, { parallel = MAX_PARALLEL_PAGES, restMs = SAME_HOST_REST_MS, sleep = sleepFor } = {}) {
  const results = new Array(urls.length);
  const queues = new Map();
  urls.forEach((url, index) => {
    const key = hostKey(url);
    if (!queues.has(key)) queues.set(key, []);
    queues.get(key).push(index);
  });
  const waiting = [...queues.values()];
  const worker = async () => {
    for (let queue = waiting.shift(); queue; queue = waiting.shift()) {
      for (let i = 0; i < queue.length; i++) {
        if (i) await sleep(restMs);
        const index = queue[i];
        try {
          results[index] = await read(urls[index], index);
        } catch (error) {
          results[index] = { schema: READING_SCHEMA, requestedInput: String(urls[index]), ok: false, reasonCode: "unreachable", error: error?.name || "Error" };
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, waiting.length) }, worker));
  return results;
}
