// robots.txt for the page's own origin: fetched once, parsed per RFC 9309, and asked whether
// each AI and search crawler may fetch the page's path. A layer around the reading; the
// chunker never sees any of it.

import { judgePublicUrl } from "./guards.mjs";
import { CRAWLER_UA, FETCH_TIMEOUT_MS, MAX_REDIRECTS } from "./fetchPage.mjs";

// RFC 9309 asks crawlers to parse at least 500 KiB; anything past it is ignored, not refused.
export const MAX_ROBOTS_BYTES = 500 * 1024;

/**
 * The crawlers the report checks, with their robots.txt product tokens as each vendor documents
 * them (sources in references/checks.md). `kind`: "search" builds an assistant's search index,
 * "user" fetches a page when a person asks, "training" collects model-training data, "index" is a
 * web search engine whose index assistants answer from.
 * `honours`: false where the vendor says robots.txt may not apply to that fetcher.
 * `tokenOnly`: true where the name exists only in robots.txt: no crawler sends it, so it is never
 * in a server log.
 * `follows`: the token whose rules the vendor says it obeys when robots.txt does not name it.
 */
export const AI_BOTS = [
  { token: "OAI-SearchBot", vendor: "OpenAI", kind: "search", honours: true },
  { token: "ChatGPT-User", vendor: "OpenAI", kind: "user", honours: false },
  { token: "GPTBot", vendor: "OpenAI", kind: "training", honours: true },
  { token: "Claude-SearchBot", vendor: "Anthropic", kind: "search", honours: true },
  { token: "Claude-User", vendor: "Anthropic", kind: "user", honours: true },
  { token: "ClaudeBot", vendor: "Anthropic", kind: "training", honours: true },
  { token: "PerplexityBot", vendor: "Perplexity", kind: "search", honours: true },
  { token: "Perplexity-User", vendor: "Perplexity", kind: "user", honours: false },
  { token: "Googlebot", vendor: "Google", kind: "index", honours: true },
  { token: "Google-Agent", vendor: "Google", kind: "user", honours: false },
  { token: "Google-GeminiNotebook", vendor: "Google", kind: "user", honours: false },
  { token: "Google-Extended", vendor: "Google", kind: "training", honours: true, tokenOnly: true },
  { token: "Bingbot", vendor: "Microsoft", kind: "index", honours: true },
  { token: "Applebot", vendor: "Apple", kind: "index", honours: true, follows: "Googlebot" },
  { token: "Applebot-Extended", vendor: "Apple", kind: "training", honours: true, tokenOnly: true },
  { token: "meta-webindexer", vendor: "Meta", kind: "search", honours: true },
  { token: "meta-externalfetcher", vendor: "Meta", kind: "user", honours: false },
  { token: "meta-externalagent", vendor: "Meta", kind: "training", honours: true },
  { token: "Amzn-SearchBot", vendor: "Amazon", kind: "search", honours: true },
  { token: "Amzn-User", vendor: "Amazon", kind: "user", honours: false },
  { token: "Amazonbot", vendor: "Amazon", kind: "training", honours: true },
  { token: "DuckAssistBot", vendor: "DuckDuckGo", kind: "user", honours: true },
  { token: "MistralAI-Index", vendor: "Mistral AI", kind: "search", honours: true },
  { token: "MistralAI-User", vendor: "Mistral AI", kind: "user", honours: true },
  { token: "MistralAI-Training", vendor: "Mistral AI", kind: "training", honours: true },
  { token: "YouBot", vendor: "You.com", kind: "search", honours: true },
  { token: "CCBot", vendor: "Common Crawl", kind: "training", honours: true },
];

/** Parse robots.txt into groups: [{ agents: [lowercase tokens], rules: [{ allow, pattern }] }]. */
export function parseRobots(text) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  const lines = String(text ?? "").slice(0, MAX_ROBOTS_BYTES).replace(/^﻿/, "").split(/\r\n|\r|\n/);
  for (const raw of lines) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      // Consecutive user-agent lines share one group; a user-agent after a rule opens a new one.
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      // "GPTBot/1.0" names the product token GPTBot.
      current.agents.push(value.split("/")[0].trim().toLowerCase());
      lastWasAgent = true;
    } else if (key === "allow" || key === "disallow") {
      lastWasAgent = false;
      if (!current) continue; // A rule before any user-agent belongs to nobody.
      current.rules.push({ allow: key === "allow", pattern: value });
    } else {
      // Sitemap, crawl-delay and other extensions neither open nor close a group.
      lastWasAgent = false;
    }
  }
  return groups;
}

/**
 * The rules that apply to one product token: every group naming it (case-insensitively),
 * combined; else the groups of the token it `follows`, when its vendor documents one; else every
 * "*" group, combined; else none. `group` is the name whose rules were used.
 */
export function rulesFor(groups, token, follows = null) {
  for (const name of [token, follows, "*"]) {
    if (!name) continue;
    const chosen = groups.filter((group) => group.agents.includes(name.toLowerCase()));
    if (chosen.length) return { group: name, rules: chosen.flatMap((group) => group.rules) };
  }
  return { group: null, rules: [] };
}

/** Normalise percent-encoding so "/caf%C3%A9" and "/café" compare equal. */
function normalisePath(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Whether a robots pattern ("*" any run, "$" end) matches a path. */
export function patternMatches(pattern, path) {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const regex = body
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${regex}${anchored ? "$" : ""}`).test(path);
}

/**
 * Whether a path is allowed by a rule list: the longest matching pattern wins; on a tie, allow
 * wins (RFC 9309 2.2.2: the least restrictive). An empty Disallow matches nothing.
 * Returns { allowed, rule } with the winning rule, or rule null when nothing matched.
 */
export function judgePath(rules, rawPath) {
  const path = normalisePath(rawPath || "/");
  if (path === "/robots.txt") return { allowed: true, rule: null };
  let best = null;
  for (const rule of rules) {
    if (!rule.pattern) continue;
    const pattern = normalisePath(rule.pattern);
    if (!patternMatches(pattern, path)) continue;
    const length = pattern.length;
    if (!best || length > best.length || (length === best.length && rule.allow && !best.rule.allow)) {
      best = { length, rule };
    }
  }
  return best ? { allowed: best.rule.allow, rule: `${best.rule.allow ? "Allow" : "Disallow"}: ${best.rule.pattern}` } : { allowed: true, rule: null };
}

/** The path and query a crawler asks for. */
export function pathOf(url) {
  const parsed = new URL(url);
  return `${parsed.pathname || "/"}${parsed.search}`;
}

/** Every bot's verdict for one URL against parsed robots.txt text. */
export function judgeBots(text, url, bots = AI_BOTS) {
  const groups = parseRobots(text);
  const path = pathOf(url);
  return bots.map((bot) => {
    const { group, rules } = rulesFor(groups, bot.token, bot.follows);
    const verdict = judgePath(rules, path);
    return { ...bot, allowed: verdict.allowed, rule: verdict.rule, group };
  });
}

/**
 * Fetch robots.txt for a page's origin. Returns
 *   { status: "ok", url, httpStatus, text }        2xx, parsed
 *   { status: "none", url, httpStatus }            4xx: no rules, everything allowed (RFC 9309 2.3.1.3)
 *   { status: "unreachable", url, httpStatus? }    5xx or network: RFC 9309 says assume complete disallow
 */
export async function fetchRobots(pageUrl) {
  const origin = new URL(pageUrl).origin;
  let current = `${origin}/robots.txt`;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const verdict = judgePublicUrl(current);
    if (!verdict.ok) return { status: "unreachable", url: current };
    current = verdict.url;
    let response;
    try {
      response = await fetch(current, {
        headers: { "User-Agent": CRAWLER_UA, Accept: "text/plain" },
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch {
      return { status: "unreachable", url: current };
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return { status: "unreachable", url: current, httpStatus: response.status };
      current = new URL(location, current).toString();
      continue;
    }
    if (response.status >= 400 && response.status < 500) return { status: "none", url: current, httpStatus: response.status };
    if (!response.ok) return { status: "unreachable", url: current, httpStatus: response.status };
    let text;
    try {
      text = await response.text();
    } catch {
      return { status: "unreachable", url: current, httpStatus: response.status };
    }
    return { status: "ok", url: current, httpStatus: response.status, text: text.slice(0, MAX_ROBOTS_BYTES) };
  }
  return { status: "unreachable", url: current };
}

/** The robots block a reading carries: the fetch outcome and one verdict per bot. */
export function robotsReport(fetched, pageUrl) {
  const base = { url: fetched.url ?? null, status: fetched.status, httpStatus: fetched.httpStatus ?? null };
  if (fetched.status === "not_checked") return { ...base, bots: [] };
  if (fetched.status === "ok") return { ...base, bots: judgeBots(fetched.text, pageUrl) };
  // No file: everything allowed. Unreachable: RFC 9309 says a crawler assumes it may fetch nothing.
  const allowed = fetched.status === "none";
  return {
    ...base,
    bots: AI_BOTS.map((bot) => ({ ...bot, allowed, rule: null, group: null })),
  };
}
