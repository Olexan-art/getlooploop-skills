// Compare mode reads pages side by side: bounded, one page at a time per host, results in the
// order given, and one failure is one refused page. No network: the reader is a stand-in, and the
// last test replaces fetch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hostKey, MAX_PARALLEL_PAGES, readMany, SAME_HOST_REST_MS } from "../scripts/lib/readMany.mjs";
import { readPage } from "../scripts/lib/reading.mjs";

const tick = (ms) => new Promise((r) => setTimeout(r, ms));

/** A reader that records how many pages were open at once, in total and per host. */
function reader(delay = () => 20) {
  const open = new Map();
  const seen = { max: 0, maxPerHost: 0 };
  const read = async (url, index) => {
    const host = hostKey(url);
    open.set(host, (open.get(host) || 0) + 1);
    seen.max = Math.max(seen.max, [...open.values()].reduce((a, b) => a + b, 0));
    seen.maxPerHost = Math.max(seen.maxPerHost, open.get(host));
    await tick(delay(index));
    open.set(host, open.get(host) - 1);
    return { ok: true, url };
  };
  return { read, seen };
}

test("pages of different hosts are read side by side, and come back in the order given", async () => {
  const urls = [1, 2, 3, 4, 5].map((n) => `https://site-${n}.example/page`);
  const { read, seen } = reader((i) => 60 - i * 10);
  const out = await readMany(urls, read);
  assert.deepEqual(out.map((r) => r.url), urls);
  assert.equal(seen.max, MAX_PARALLEL_PAGES);
});

test("pages of one host wait for each other, with a rest between them", async () => {
  const urls = ["https://example.org/a", "https://www.example.org/b", "http://example.org/c", "https://other.example/d"];
  const { read, seen } = reader();
  const rests = [];
  const out = await readMany(urls, read, { sleep: async (ms) => void rests.push(ms) });
  assert.deepEqual(out.map((r) => r.url), urls);
  assert.equal(seen.maxPerHost, 1);
  assert.equal(seen.max, 2);
  assert.deepEqual(rests, [SAME_HOST_REST_MS, SAME_HOST_REST_MS]);
});

test("one page that throws is one refused reading; the others are read, its host's next page too", async () => {
  const urls = ["https://a.example/1", "https://a.example/2", "https://b.example/1"];
  const out = await readMany(
    urls,
    async (url) => {
      if (url === urls[0]) throw new TypeError("cannot open C:\\Users\\somebody\\page");
      return { ok: true, url };
    },
    { restMs: 0 }
  );
  assert.deepEqual(out.map((r) => r.ok), [false, true, true]);
  assert.equal(out[0].reasonCode, "unreachable");
  assert.equal(out[0].requestedInput, urls[0]);
  assert.ok(!JSON.stringify(out[0]).includes("somebody"), "the error text, which may hold a path, is not kept");
});

test("an address that does not parse gets its own queue", () => {
  assert.equal(hostKey("example.org/page"), "example.org");
  assert.equal(hostKey("https://www.example.org:443/x"), "example.org");
  assert.equal(hostKey("not a url"), "not a url");
});

test("readPage side by side: a dead site does not stop the others", async () => {
  const deps = { lookup: async () => [{ address: "192.0.2.9", family: 4 }], fetch: async () => new Response(JSON.stringify({ country: "US" }), { headers: { "content-type": "application/json" } }) };
  const html = `<!doctype html><html lang="en"><head><title>Page</title></head><body><main><h1>Page</h1><p>${"A sentence that says something plain. ".repeat(20)}</p></main></body></html>`;
  const saved = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("dead.example")) throw new TypeError("fetch failed");
    return new Response(html, { headers: { "content-type": "text/html" } });
  };
  try {
    const urls = ["https://one.example/", "https://dead.example/", "https://three.example/"];
    const out = await readMany(urls, (url) => readPage({ url, robots: "skip", deps }));
    assert.deepEqual(out.map((r) => [r.ok, r.reasonCode]), [[true, "ok"], [false, "unreachable"], [true, "ok"]]);
    assert.equal(out[2].page.url, urls[2]);
  } finally {
    globalThis.fetch = saved;
  }
});
