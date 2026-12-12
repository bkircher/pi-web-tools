pi-web-tools
============

Adds two tools to the [pi] coding agent:

 -  `web_search`, which uses Brave Search (default) or DuckDuckGo, and
 -  `web_fetch`, which fetches pages.

Brave Search requires an API key but no browser. DuckDuckGo and `web_fetch`
require the [Obscura headless browser] CLI (`obscura`) on `PATH`.

[pi]: https://github.com/earendil-works/pi
[Obscura headless browser]: https://github.com/h4ckf0r0day/obscura


Providers
---------

Choose the provider for `web_search` in `web-search.json` in pi's agent
directory (normally `~/.pi/agent/web-search.json`). The tool reads this file
before every search, including cache hits. To switch providers, change the
`provider` field. No restart is needed.

Only the selected provider receives your query. The tool never retries or
switches providers on an error, a challenge, or an empty result. This setting
does not affect `web_fetch`.

### Brave Search (default)

Create `web-search.json` with your Brave Web Search API key. Keep the directory
private and set the file mode to `0600` because the key is stored in plain text.

~~~~ json
{
  "providers": {
    "brave-search": {
      "apiKey": "<Brave Search API key>"
    }
  }
}
~~~~

Omitting `provider` selects `brave-search`. Without a valid key, the search
fails. Each cache miss sends one request to the [Brave Web Search API] using
[POST] and may incur charges on your Brave account. Queries are limited to
75 words. Only web results are returned.

[Brave Web Search API]: https://api-dashboard.search.brave.com/api-reference/web/search/get/index.html.md
[POST]: https://api-dashboard.search.brave.com/api-reference/web/search/post/index.html.md

### DuckDuckGo HTML

Install [Obscura][Obscura headless browser] and make sure `obscura` is on
`PATH`. No API key is required. Set `web-search.json` to:

~~~~ json
{"provider": "ddg-html-search"}
~~~~

Obscura runs a fixed script on DuckDuckGo's HTML search page. The provider
checks the final host and reports an error if it detects an anti-bot challenge.
DuckDuckGo searches run one at a time, with at least one second between queued
starts.

The provider extracts up to 20 results per search. The tool applies `limit`
after caching, so increasing it for the same query does not trigger another
search while the results are cached.


Tools
-----

### `web_search`

Returns ranked titles, URLs, and optional snippets without fetching the result
pages. Use `web_search` for discovery and `web_fetch` to read a specific page.
See [Providers](#providers) for setup.

Parameters:

 -  `query`: search query, 1–500 characters.
 -  `limit`: optional number of results to return, 1–20. Defaults to 10.

Successful searches are cached in memory for two minutes. The summary shows
the provider, result count, output size, elapsed time, and cache status.

### `web_fetch`

Fetches a specific URL with the [`obscura`] CLI.

Behavior:

 -  Defaults to `--dump markdown`, which keeps headings, lists, and links while
    avoiding most HTML noise.
 -  Uses `--quiet` and `--output` so the tool controls output size consistently.
 -  Supports JavaScript-rendered pages through Obscura. Use `eval` to inspect
    rendered page content.
 -  Uses Obscura's SSRF protection, including in `--stealth` mode. Obscura
    checks destination addresses, DNS results, and redirect targets.
 -  Rejects URLs containing userinfo credentials, query parameters, or fragment
    values that look like credentials or tokens.
 -  Does not expose `--dump original`; binary or raw downloads should be handled
    by a separate download tool.
 -  Always passes `--stealth` to Obscura.
 -  Always passes `--wait` to Obscura. The default post-navigation wait is 5
    seconds; set `wait` to 0 to disable it.
 -  The tool's compact summary includes the output mode, size of the dumped
    output, elapsed time, and truncation status. Obscura's current CLI output
    does not expose the page's HTTP status code.

Parameters:

 -  `url`: required public URL with an `http://` or `https://` scheme. The
    extension rejects userinfo credentials and sensitive query parameters or
    fragment values.
 -  `dump`: optional output format when `eval` is not used:
     -  `markdown` (default)
     -  `text`
     -  `html`
     -  `links`
     -  `assets`: subresource URLs from the rendered page in NDJSON format.
 -  `eval`: optional JavaScript expression evaluated in the rendered page
    instead of dumping page content.
 -  `selector`: optional CSS selector to wait for before dumping output. Not
    valid with `eval`; use `document.querySelector(...)` inside `eval` instead.
 -  `waitUntil`: optional readiness condition: `load` (default),
    `domcontentloaded`, `networkidle0`, or `networkidle2`.
 -  `wait`: optional extra wait after navigation, in seconds. Defaults to 5; the
    valid range is 0–60. Set to 0 to disable the post-navigation wait.
 -  `timeout`: optional navigation timeout in seconds. Defaults to 30; the valid
    range is 1–120.
 -  `proxy`: optional HTTP or SOCKS proxy URL passed to Obscura.

Output limits:

 -  The combined page content and Obscura diagnostics are limited to pi's
    standard output limit: 2000 lines or 50 KB, whichever limit is reached
    first.
 -  If page content is truncated, the full page output is left in a per-user
    temporary file and the path is included in the tool result. Truncated
    diagnostics are not retained.
 -  Obscura page output is scanned from disk using constant memory; only the
    bounded preview returned to the model is retained in memory.

[`obscura`]: https://github.com/h4ckf0r0day/obscura


Known issues
------------

Obscura enforces network-address restrictions for DuckDuckGo HTML and
`web_fetch`, including in `--stealth` mode. The extension checks tool inputs
and limits tool output.

 -  Sensitive URL detection is heuristic. Query and fragment data is inspected
    with a maximum of two URL-form decoding passes; token-like values hidden
    more deeply inside nested URLs may be missed. Complete detection is
    difficult to guarantee.

Run pi under `sandbox-exec(1)` and use Little Snitch, or otherwise isolate pi
from private data and infrastructure, to reduce the risk of exfiltration.


Links
-----

 -  DuckDuckGo URL parameters:
    <https://duckduckgo.com/duckduckgo-help-pages/settings/params>
 -  Obscura headless browser: <https://github.com/h4ckf0r0day/obscura>
