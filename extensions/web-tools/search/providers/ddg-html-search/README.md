DuckDuckGo
==========

[Install Obscura] and make sure `obscura` is on `PATH`. No API key is needed.
Set `provider` in `web-tools.json`:

~~~~ json
{ "provider": "ddg-html-search" }
~~~~

The provider reads DuckDuckGo's HTML results, checks the final host and
reports anti-bot challenges as errors. Searches run one at a time, with at
least one second between queued starts.

The tool caches up to 20 results before applying `limit`, so increasing
`limit` can reuse the same cached search.

[DuckDuckGo URL parameters]

[Install Obscura]: https://github.com/h4ckf0r0day/obscura#install
[DuckDuckGo URL parameters]: https://duckduckgo.com/duckduckgo-help-pages/settings/params
