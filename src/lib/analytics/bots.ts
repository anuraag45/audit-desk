// Best-effort bot filter for report views. A match means "do not count". It is a list of well-known crawlers,
// link-preview fetchers, uptime monitors and headless browsers, not a guarantee: unknown bots are still counted
// and the UI says the numbers are estimates. A missing user agent is treated as a bot.
const BOT_PATTERN = new RegExp(
  [
    "bot", "crawl", "spider", "slurp", "facebookexternalhit", "facebot", "whatsapp", "telegram", "slack", "discord", "skype", "linkedin",
    "twitter", "pinterest", "embedly", "quora link preview", "applebot", "bingpreview", "duckduck", "yandex", "baidu", "semrush", "ahrefs",
    "mj12", "dotbot", "petalbot", "bytespider", "gptbot", "claudebot", "perplexity", "ccbot", "headless", "phantomjs", "puppeteer",
    "playwright", "lighthouse", "pagespeed", "chrome-lighthouse", "gtmetrix", "pingdom", "uptimerobot", "statuscake", "curl/", "wget/",
    "python-requests", "python-urllib", "go-http-client", "java/", "okhttp", "libwww", "httpclient", "node-fetch", "axios", "undici",
  ].join("|"),
  "i",
);

export const isBot = (userAgent: string | null | undefined): boolean => !userAgent || !userAgent.trim() || BOT_PATTERN.test(userAgent);
