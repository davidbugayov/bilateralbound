'use strict'

const homeUrls = require('../services/homeUrls')
const practices = require('../services/practiceGuides')
const englishGuides = require('./englishGuides')
const answerGuides = require('./answerGuides')
const discovery = require('./discovery')
function registerSeoRoutes(app) {
  discovery.register(app)
  answerGuides.register(app)
  englishGuides.register(app)
  practices.register(app)
  // Dynamic robots.txt per domain (.ru gets Host directive, .online does not)
  app.get('/robots.txt', (req, res) => {
    const host = req.get('host') || ''
    const isRu = host.endsWith('.ru')
    const base = isRu
      ? 'https://emdrbilateral.ru'
      : 'https://emdrbilateral.online'
    const rules = [
      'Allow: /',
      'Disallow: /admin/',
      'Disallow: /private/',
      'Disallow: /config/',
      'Disallow: /scripts/',
      'Disallow: /test/',
      'Disallow: /tmp/',
      'Disallow: /cache/',
      'Disallow: /logs/',
      'Disallow: /backup/',
      'Disallow: /node_modules/',
      'Disallow: /.git/',
      'Disallow: /.github/',
      'Disallow: /.env',
      'Disallow: /.htaccess',
      'Disallow: /.htpasswd',
      'Disallow: /package.json',
      'Disallow: /package-lock.json',
      'Disallow: /c/',
      'Disallow: /s/',
      'Disallow: /api/'
    ]
    // Named crawler groups do not inherit restrictions from the wildcard.
    const group = (agents, delay) => [
      ...agents.map((agent) => 'User-agent: ' + agent),
      ...rules,
      ...(delay ? ['Crawl-delay: ' + delay] : []),
      ''
    ]
    const lines = [
      ...group([
        '*',
        'facebookexternalhit',
        'Twitterbot',
        'TelegramBot',
        'vkShare',
        'OAI-SearchBot',
        'GPTBot',
        'Claude-Web',
        'ClaudeBot',
        'PerplexityBot',
        'Google-Extended'
      ]),
      ...group(['Googlebot', 'Yandex', 'Bingbot', 'DuckDuckBot'], 1),
      ...group(['Googlebot-Image', 'YandexImages'], 2),
      ...(isRu ? [`Host: ${base}`] : []),
      `Sitemap: ${base}/sitemap.xml`
    ]
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.send(lines.join('\n'))
  })

  // Dynamic sitemap.xml per domain
  app.get('/sitemap.xml', (req, res) => {
    const host = req.get('host') || ''
    const isRu = host.endsWith('.ru')
    const base = isRu
      ? 'https://emdrbilateral.ru'
      : 'https://emdrbilateral.online'
    const imageTitle = isRu
      ? 'BilateralBound - EMDR терапия онлайн'
      : 'BilateralBound - Online EMDR Therapy Platform'
    const imageCaption = isRu
      ? 'Профессиональная платформа EMDR терапии с билатеральной стимуляцией'
      : 'Professional EMDR therapy platform with bilateral stimulation'

    const languages = ['ru', 'en', 'de', 'es', 'fr', 'pt', 'ja', 'zh']
    function pageUrl(lang, path) {
      if (path === '/') return homeUrls[lang]
      const domain =
        lang === 'ru'
          ? 'https://emdrbilateral.ru'
          : 'https://emdrbilateral.online'
      const suffix = ['ru', 'en', 'x-default'].includes(lang)
        ? ''
        : '?lang=' + lang
      return domain + path + suffix
    }
    const buildHreflang = (path) =>
      (path === '/' ? Object.keys(homeUrls) : [...languages, 'x-default'])
        .map(
          (lang) =>
            `    <xhtml:link rel="alternate" hreflang="${lang}" href="${pageUrl(lang, path)}" />`
        )
        .join('\n')
    const siteLanguages = languages.filter((lang) => (lang === 'ru') === isRu)
    const homeLanguages = isRu ? ['ru-RU'] : languages
    const pages = [
      '/',
      '/about',
      '/privacy',
      '/offer',
      '/breathing',
      '/meditation'
    ]
    const toolGuides = englishGuides.guides.filter(
      (g) => (g.lang === 'ru') === isRu
    )
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${pages
  .flatMap((path) =>
    (path === '/' ? homeLanguages : siteLanguages).map(
      (lang) => `  <url>
    <loc>${pageUrl(lang, path)}</loc>${
      path === '/' && (lang === 'en' || lang === 'ru-RU')
        ? `
    <image:image>
      <image:loc>${base}/emdr-eye.png</image:loc>
      <image:title>${imageTitle}</image:title>
      <image:caption>${imageCaption}</image:caption>
    </image:image>`
        : ''
    }
${buildHreflang(path)}
  </url>`
    )
  )
  .join('\n')}
${practices.sitemap(isRu)}
${answerGuides.sitemap(isRu)}
${discovery.listing(isRu, false)}
${toolGuides.map((g) => '<url><loc>' + base + '/' + g.slug + '</loc></url>').join('\n')}
</urlset>`
    res.setHeader('Content-Type', 'application/xml; charset=utf-8')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.send(xml.trim())
  })

  // Public product directory for clients that read llms.txt.
  // Spec: https://llmstxt.org/ — must be valid Markdown with H1 + links
  // Returns locale-specific content: Russian for .ru, English for .online
  app.get('/llms.txt', (req, res) => {
    const host = req.get('host') || ''
    const isRu = host.endsWith('.ru')
    const base = isRu
      ? 'https://emdrbilateral.ru'
      : 'https://emdrbilateral.online'

    const content = isRu
      ? `# BilateralBound — инструмент для ДПДГ онлайн

> Терапевт управляет движением шарика и чередованием звука. Клиент открывает отдельную ссылку в браузере. Для обычной сессии регистрация не нужна. Сервис предоставляет инструмент для работы с терапевтом.

- [Создать сессию](${base}/)
- [Как проходит сессия](${base}/about)
- [Дыхательные упражнения с таймером](${base}/breathing) — выбор ритма, темпа и звуковых подсказок.
- [Медитации и звуки для сна](${base}/meditation) — практики с русской озвучкой или фоновым звуком.
- [Политика конфиденциальности](${base}/privacy)
- [Условия использования](${base}/offer)
- [Telegram](https://t.me/emdrbilateral_bot)

- [Шарик для ДПДГ онлайн](${base}/dpdg-sharik)

## Практики
${practices.directory(true)}
`
      : `# BilateralBound — online EMDR tool for therapists

> A therapist controls a moving dot and alternating audio. The client follows a separate viewer link in a browser. Standard sessions are free without registration. The software is a tool for therapist-led sessions.

- [Create a session](${base}/)
- [How sessions work](${base}/about)
- [Free breathing timer](${base}/breathing) — choose a rhythm, pace and sound cues.
- [Meditations and sleep sounds](${base}/meditation) — Russian narration or ambient sounds alone.
- [Программа для ДПДГ онлайн на восьми языках](${homeUrls.ru})
- [EMDR online en español](${base}/?lang=es)
- [Respiración](${base}/breathing?lang=es)
- [Meditaciones](${base}/meditation?lang=es)
- [Privacy](${base}/privacy)
- [Terms](${base}/offer)
- [Telegram](https://t.me/emdrbilateral_bot)

${englishGuides.guides
  .filter((g) => g.lang !== 'ru')
  .map((g) => `- [${g.label}](${base}/${g.slug})`)
  .join('\n')}

## Practice guides in English and Spanish
${practices.directory(false)}
`
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.send(
      content +
        '\n## FAQ\n' +
        answerGuides.directory(isRu) +
        '\n\n## BilateralBound\n' +
        discovery.listing(isRu, true) +
        '\n'
    )
  })

  // RSS feed
  app.get('/rss.xml', (req, res) => {
    const baseUrl = `${req.protocol}://${req.get('host')}`
    const isRu = baseUrl.endsWith('.ru')
    const now = new Date().toUTCString()
    const rss = isRu
      ? `
<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>ДПДГ онлайн — бесплатный EMDR тренажёр | BilateralBound</title>
  <link>${baseUrl}</link>
  <description>Бесплатный инструмент для ДПДГ онлайн с движущимся шариком и двусторонним звуком.</description>
  <language>ru</language>
  <lastBuildDate>${now}</lastBuildDate>
  <atom:link href="${baseUrl}/rss.xml" rel="self" type="application/rss+xml" />
  <item>
    <title>ДПДГ онлайн — бесплатный EMDR тренажёр билатеральной стимуляции</title>
    <link>${baseUrl}/</link>
    <description>Бесплатный ДПДГ (EMDR) тренажёр онлайн: билатеральная стимуляция движущимся шариком для сессий с терапевтом. Без регистрации. 8 языков.</description>
    <pubDate>${now}</pubDate>
    <guid>${baseUrl}/</guid>
  </item>
  <item>
    <title>О ДПДГ (EMDR) терапии | BilateralBound</title>
    <link>${baseUrl}/about</link>
    <description>Что такое ДПДГ (EMDR) терапия и билатеральная стимуляция. Бесплатный онлайн-инструмент для сессий EMDR: движение шарика, билатеральный звук, синхронизация в реальном времени.</description>
    <pubDate>${now}</pubDate>
    <guid>${baseUrl}/about</guid>
  </item>
</channel>
</rss>
    `.trim()
      : `
<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>BilateralBound — Free Online EMDR Therapy Platform</title>
  <link>${baseUrl}</link>
  <description>Free online EMDR (bilateral stimulation) tool for therapist-led sessions. No registration. 8 languages.</description>
  <language>en</language>
  <lastBuildDate>${now}</lastBuildDate>
  <atom:link href="${baseUrl}/rss.xml" rel="self" type="application/rss+xml" />
  <item>
    <title>Free Online EMDR Tool — Bilateral Stimulation Light Bar</title>
    <link>${baseUrl}/</link>
    <description>Free online EMDR tool with bilateral stimulation light bar for therapist-led sessions. No registration. 8 languages.</description>
    <pubDate>${now}</pubDate>
    <guid>${baseUrl}/</guid>
  </item>
  <item>
    <title>About EMDR Therapy | BilateralBound</title>
    <link>${baseUrl}/about</link>
    <description>What is EMDR therapy and bilateral stimulation. Free online tool for EMDR sessions: moving ball, bilateral audio, real-time sync.</description>
    <pubDate>${now}</pubDate>
    <guid>${baseUrl}/about</guid>
  </item>
</channel>
</rss>
    `.trim()
    res.type('application/xml').send(rss)
  })
}

module.exports = { registerSeoRoutes }
