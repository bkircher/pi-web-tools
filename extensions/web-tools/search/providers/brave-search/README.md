Brave Search
============

[Create an API key] and add it to `web-tools.json`:

~~~~ json
{
  "provider": "brave-search",
  "providers": {
    "brave-search": { "apiKey": "<Brave Search API key>" }
  }
}
~~~~

Brave is the default if you omit `provider`. The tool requests only web
results and rejects queries longer than 75 words.

[Create an API key]: https://api-dashboard.search.brave.com/documentation/quickstart#step-3-create-an-api-key


Links
-----

 -  [Web Search API]
 -  [Pricing]

[Web Search API]: https://api-dashboard.search.brave.com/api-reference/web/search/post
[Pricing]: https://api-dashboard.search.brave.com/documentation/pricing
