pi-web-tools
============

Adds two tools to the [pi] coding agent:

 -  `web_search` finds pages using your chosen search provider.
 -  `web_fetch` reads pages with [Obscura].

[pi]: https://github.com/earendil-works/pi
[Obscura]: https://github.com/h4ckf0r0day/obscura


Configuration
-------------

The shared configuration file is `web-tools.json` in pi's agent directory
(normally `~/.pi/agent/web-tools.json`).

Example using [Brave Search], the default provider:

~~~~ json
{
  "providers": {
    "brave-search": { "apiKey": "<your key>" }
  }
}
~~~~

[Brave Search]: extensions/web-tools/search/providers/brave-search/README.md

### Search providers

Follow the setup guide for your provider:

 -  [Brave Search] (default) — API key
 -  [DuckDuckGo] — Obscura CLI, no API key
 -  [Perplexity Fast Search] — API key

`web_search` reads `provider` and `providers` before every search, including
cache hits. Change `provider` to switch without restarting pi.

Only the selected provider receives your query. The tool never retries or
switches providers automatically. This setting does not affect `web_fetch`.

[DuckDuckGo]: extensions/web-tools/search/providers/ddg-html-search/README.md
[Perplexity Fast Search]: extensions/web-tools/search/providers/perplexity-fast-search/README.md


Tools
-----

### `web_search`

Returns ranked titles, URLs, and optional snippets without fetching the result
pages. Use `web_search` for discovery and `web_fetch` to read a specific page.
See [Search providers](#search-providers) for setup.

Parameters:

 -  `query`: search query, 1–500 characters.
 -  `limit`: optional number of results to return, 1–20. Defaults to 10.

### `web_fetch`

Fetches a specific URL. Requires the [Obscura] CLI (`obscura`) on `PATH`.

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
