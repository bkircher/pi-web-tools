# Perplexity Fast Search

[Create an API key] and select `perplexity-fast-search` in `web-tools.json`:

~~~~ json
{
  "provider": "perplexity-fast-search",
  "providers": {
    "perplexity-fast-search": { "apiKey": "<Perplexity API key>" }
  }
}
~~~~

The tool uses [Fast Search] and requests up to 128 tokens per snippet.

[Search API] · [Pricing]

[Create an API key]: https://docs.perplexity.ai/docs/admin/api-key-management
[Fast Search]: https://docs.perplexity.ai/docs/search/fast-search
[Search API]: https://docs.perplexity.ai/api-reference/search-post
[Pricing]: https://docs.perplexity.ai/docs/getting-started/pricing#search-api-pricing
