Read this when you explain a finding to the user or cite a check code in `plan.json`.

# The checks and the AI crawlers

The scripts run these checks on every page. Each finding has a code, a severity, its passages and the evidence. Thresholds are named constants, with reasons, in `scripts/lib/checks.mjs`.

## Checks

| Code | Severity | Fires when | Tell the user |
|---|---|---|---|
| `robots_unreachable` | high | robots.txt answered 5xx or not at all | Say this first: under RFC 9309 a crawler then assumes it may fetch nothing. |
| `ai_search_blocked` | high | robots.txt disallows this path for a search or user-request crawler (see *AI crawler tokens*) | **Say this first:** for those assistants the rest of the report does not matter until the rule changes. |
| `noindex` | high | meta robots says noindex | Search indexes that assistants answer from drop the page. |
| `header_noindex` | high | `X-Robots-Tag` says noindex or none | Same effect as meta noindex; say which one said it. Skipped for a saved page. |
| `js_dependent` | high | with `--render`, JavaScript adds at least 50% more words, and at least 150 | A retriever without JavaScript reads the smaller number. |
| `cap_overflow` | high | all 26 slots filled, text left over | Name what fell past the cap; it can never be retrieved. |
| `lost_faq_questions` | high | at least 3 sentences open with "Yes."/"No." (or similar), with fewer "?" than half of them | The questions were in buttons and were lost; each answer has lost its address. Fix: each question in the `<summary>` of a `<details>` (no heading inside the summary), or the question as visible text and only the answer folded with `hidden="until-found"`. Both stay in the page for find-in-page and text-fragment links (modern-web-guidance: [search-hidden-content](https://github.com/GoogleChrome/modern-web-guidance/blob/4dd968349e54ca45a05dd5c818fb035c9054b022/skills/modern-web-guidance/guides/ui-behaviors/search-hidden-content.md), [accordion](https://github.com/GoogleChrome/modern-web-guidance/blob/4dd968349e54ca45a05dd5c818fb035c9054b022/skills/modern-web-guidance/guides/ui-components/accordion.md)). |
| `dominant_heading` | medium | 1 heading holds over 30% of the text | The chunker splits only at h2 (since 2.103, only at a line where the h2s, in their order, can be; a later line that repeats an earlier h2 is text). The subheadings there are h3 or styled text. |
| `mid_sentence_start` | medium | a passage opens lowercase or on punctuation | The window cut a section over 2,000 characters. |
| `nav_in_content` | medium | at least 4 consecutive lines of 1 or 2 words in the main text | Menus, tag lists or label tables became passage text. |
| `canonical_other` | medium | the canonical names another URL | Indexes prefer that URL. |
| `canonical_multiple` | medium | more than 1 canonical | Conflicting canonicals are ignored. |
| `jsonld_invalid` | medium | a JSON-LD block does not parse | The whole block is ignored. |
| `ai_training_blocked` | low | only training crawlers (GPTBot, ClaudeBot, Google-Extended, Applebot-Extended, meta-externalagent, Amazonbot, MistralAI-Training, CCBot) blocked | Usually deliberate; it does not stop an assistant citing the page today. |
| `thin_section` | low | a heading has under 150 characters under it | Too short to answer anything alone. |
| `truncated_teaser` | low (medium at 3 or more) | lines end in "…" or "..." (code excluded) | A cut-off teaser gives half a claim. |
| `repeated_claim` | low | the same 4-word phrase (with grammar words, not code) in at least half the groups | Repetition spends passages on what was said. |
| `canonical_missing`, `canonical_relative` | low | no canonical, or a relative one | Add 1 absolute canonical. |
| `jsonld_none` | low | no JSON-LD | Optional; FAQPage, HowTo, Product or Article markup states what the page is. |
| `meta_description_missing`, `meta_description_short`, `meta_description_long` | low | missing, under 70 or over 160 characters | The chunker puts the description into passage #0. |
| `cache_control_no_store` | low | `Cache-Control` says no-store | Caches keep no copy; a crawler that obeys it reads fresh each time. |
| `img_missing_alt` | low | an `<img>` has no alt | Retrievers and screen readers read the alt. Describe the image, or set `alt=""` if decorative. |
| `img_filename_alt` | low | an alt is only a file name | Write what the image shows. |
| `heading_skip` | low | a heading skips a level (h1 → h3, h2 → h4) | Keep heading levels consecutive. |
| `multiple_h1` | low | more than 1 h1 | Keep 1 h1 for the main subject. |
| `robots_not_checked` | info | a saved page was read | Run on the live URL to check the crawlers. |

## robots.txt rules

The check reads `/robots.txt` on the page's origin and follows RFC 9309 (https://www.rfc-editor.org/rfc/rfc9309):

- User-agent lines are grouped. A group that names the token (case-insensitive) replaces `*`; groups that name the same token are combined.
- Applebot obeys the group for Googlebot when no group names Applebot (Apple's documentation).
- The longest matching Allow or Disallow pattern wins (`*` and `$` supported). Allow wins a tie.
- 4xx: no rules. 5xx or no answer: everything disallowed.
- A user-fetch crawler that ignores robots.txt can still be blocked at the server. Tell a user who wants to block it.

## AI crawler tokens

Every name here is in its vendor's own documentation (checked December 2026). *robots.txt name only* means that no crawler visits under that name, so it never shows in a server log; it only tells the vendor what it may do with the pages.

| Token | Vendor | Purpose | Source |
|---|---|---|---|
| OAI-SearchBot | OpenAI | search: ChatGPT search results | https://developers.openai.com/api/docs/bots |
| ChatGPT-User | OpenAI | user request; OpenAI says robots.txt may not apply | same |
| GPTBot | OpenAI | training | same |
| Claude-SearchBot | Anthropic | search: search result quality | https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler |
| Claude-User | Anthropic | user request | same |
| ClaudeBot | Anthropic | training | same |
| PerplexityBot | Perplexity | search: Perplexity search results | https://docs.perplexity.ai/guides/bots |
| Perplexity-User | Perplexity | user request; Perplexity says it generally ignores robots.txt | same |
| Googlebot | Google | search: Google Search | https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers |
| Google-Agent | Google | user request: Google's agents act for a person; generally ignores robots.txt | https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers |
| Google-GeminiNotebook | Google | user request: sources a person adds to a notebook (before: Google-NotebookLM); generally ignores robots.txt | same |
| Google-Extended | Google | training and grounding for Gemini; robots.txt name only; does not affect Search | https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers |
| Bingbot | Microsoft | search: Bing's index | https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0 (token `bingbot`; the page needs JavaScript) |
| Applebot | Apple | search: Spotlight, Siri and Safari; not named in robots.txt, it obeys the rules for Googlebot | https://support.apple.com/en-us/119829 |
| Applebot-Extended | Apple | training; robots.txt name only | same |
| meta-webindexer | Meta | search: Meta AI search results | https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/ |
| meta-externalfetcher | Meta | user request; Meta says it may bypass robots.txt | same |
| meta-externalagent | Meta | training, and indexing content directly | same |
| Amzn-SearchBot | Amazon | search in Amazon's products, such as Alexa; not training. Amazon says that, not named in robots.txt, it obeys the rules given to other search bots; the report then shows the `*` rules | https://developer.amazon.com/amazonbot |
| Amzn-User | Amazon | user request; Amazon says it may not follow every robots.txt rule | same |
| Amazonbot | Amazon | improves Amazon's products; may be used for training | same |
| DuckAssistBot | DuckDuckGo | user request: AI-assisted answers; not training | https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot |
| MistralAI-Index | Mistral AI | search | https://docs.mistral.ai/robots |
| MistralAI-User | Mistral AI | user request | same |
| MistralAI-Training | Mistral AI | training | same |
| YouBot | You.com | search | https://you.com/docs/youbot |
| CCBot | Common Crawl | training: the open web crawl that many model makers use | https://commoncrawl.org/ccbot |

Not in the list, because no vendor page confirms the name and what it does with robots.txt: Bytespider, cohere-training-data-crawler, AI2Bot, and any crawler of xAI. Also left out: crawlers for ads and link previews (OAI-AdsBot, facebookexternalhit), GoogleOther (no AI purpose stated) and Google-CloudVertexBot (runs only for a site's own owner).
