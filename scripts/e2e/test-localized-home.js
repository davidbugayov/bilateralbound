'use strict'

const assert = require('node:assert/strict')
const {
  siteUrl,
  SUPPORTED_LANGUAGES
} = require('../../packages/server-core/src/services/bot-translations')

const base = process.argv[2] || 'http://localhost:3000'

async function verifyHome(lang) {
  const response = await fetch(base + '/?lang=' + lang)
  assert.equal(response.status, 200, lang)
  const html = await response.text()
  assert.match(html, new RegExp('<html lang="' + lang + '"'))
  assert.match(html, /<title[^>]*>[^<]+<\/title>/)

  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1]
  const international = lang === 'ru' && !new URL(base).hostname.endsWith('.ru')
  const russianOnline = 'https://emdrbilateral.online/?lang=ru'
  assert.equal(canonical, international ? russianOnline : siteUrl(lang))
  assert.ok(html.includes('href="' + russianOnline + '">Русский</a>'))
  assert.ok(
    html.includes('href="https://emdrbilateral.ru/">Русский (Россия)</a>')
  )
  const links = [
    ...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)
  ]
  assert.equal(links.length, 10)
  assert.equal(new Set(links.map((m) => m[1])).size, 10)
  for (const [, alternate, url] of links) {
    if (alternate === 'ru') assert.equal(url, russianOnline)
    else if (alternate === 'ru-RU') assert.equal(url, siteUrl('ru'))
    else
      assert.equal(url, siteUrl(alternate === 'x-default' ? 'en' : alternate))
  }

  const metadata = html.match(
    /<meta\s+name="description"[^>]+content="([^"]+)"/
  )?.[1]
  assert.ok(metadata, 'Missing description: ' + lang)
  const json = [
    ...html.matchAll(
      /<script type="application\/ld\+json">([\s\S]+?)<\/script>/g
    )
  ].flatMap(([, body]) => JSON.parse(body))
  const app = json.find((entry) => entry['@type'] === 'WebApplication')
  assert.equal(app.url, canonical)
  assert.ok(app.description)
  assert.equal(html.match(/<h1\b/g)?.length, 1)
  assert.equal(html.match(/<summary data-i18n="(?:faq|emdr)\./g)?.length, 3)
  const locale = require(
    '../../packages/web-client/public/locales/' + lang + '/common.json'
  )
  assert.ok(
    html.includes(
      'https://t.me/emdrbilateral_bot?start=breathe__lang_' + lang + '"'
    )
  )
  if (lang === 'ru') {
    const expected = international ? locale.internationalHome : locale
    assert.ok(html.includes('>' + expected.home.title + '</h1>'))
    assert.ok(html.includes(expected.faq.a7))
    assert.equal(metadata, expected.home.metaDescription)
    assert.equal(app.description, metadata)
    assert.equal(app.alternateName, expected.home.title)
  }
  for (const key of ['nav', 'bot']) {
    assert.ok(
      html.includes(
        'data-i18n="breathing.' + key + '">' + locale.breathing[key]
      )
    )
  }
  assert.match(locale.emdr.heading, /EMDR/)
  assert.ok(html.includes('data-i18n="emdr.heading">' + locale.emdr.heading))
  const defaultLang = new URL(base).hostname.endsWith('.ru') ? 'ru' : 'en'
  const suffix = lang === defaultLang ? '' : '?lang=' + lang
  assert.ok(html.includes('href="/meditation' + suffix + '"'))
  assert.ok(html.includes(locale.features.meditationDesc))
  for (const section of ['about', 'privacy', 'offer', 'breathing']) {
    const path = '/' + section + '?lang=' + lang
    assert.ok(html.includes('href="/' + section + suffix + '"'), path)
    const res = await fetch(base + path)
    assert.equal(res.status, 200, path)
    const page = await res.text()
    const copy = locale[section]
    const link = new URL(siteUrl(lang))
    link.pathname = '/' + section
    assert.ok(page.includes('rel="canonical" href="' + link.href + '"'), path)
    assert.equal(page.match(/hreflang=/g)?.length, 9)
    assert.ok(page.includes('>' + copy.metaTitle + '</title>'), path)
    assert.ok(page.includes('>' + copy.title + '</h1>'), path)
    for (const field of [
      'og:title',
      'og:description',
      'twitter:title',
      'twitter:description'
    ]) {
      const expected = field.endsWith('title')
        ? copy.metaTitle
        : copy.metaDescription
      assert.ok(
        new RegExp(field + '"\\s+content="([^"]+)"').exec(page)?.[1] ===
          expected.replaceAll('"', '&quot;'),
        path + field
      )
    }
    const schema = [
      ...page.matchAll(
        /<script type="application\/ld\+json">([\s\S]+?)<\/script>/g
      )
    ].flatMap(([, body]) => JSON.parse(body))
    const data = schema.find((x) =>
      ['Article', 'WebApplication'].includes(x['@type'])
    )
    assert.equal(data.url, link.href)
    assert.equal(data.description, copy.metaDescription)
    if (section === 'breathing') {
      const manifestPath = page.match(
        /<link\s+rel="manifest"\s+href="([^"]+)"/
      )[1]
      const manifest = await (
        await fetch(base + manifestPath.replace('&amp;', '&'))
      ).json()
      assert.equal(manifest.id, '/breathing')
      assert.equal(manifest.display, 'standalone')
      assert.equal(manifest.lang, lang)
      assert.equal(manifest.start_url, path)
      assert.equal(manifest.short_name, copy.nav)
      assert.equal(manifest.shortcuts[1].url, path + '&technique=grounding')
      assert.ok(page.includes('href="/meditation' + suffix + '"'))
      assert.ok(page.includes(copy.timerIntro))
      const meditation = await (
        await fetch(base + '/meditation?lang=' + lang)
      ).text()
      const canonical = link.href.replace('/breathing', '/meditation')
      assert.ok(
        meditation.includes('rel="canonical" href="' + canonical + '"'),
        canonical
      )
      assert.ok(meditation.includes('>' + copy.meditationTitle + '</title>'))
      assert.equal((meditation.match(/hreflang="/g) || []).length, 9)
      const collection = JSON.parse(
        meditation.match(
          /<script type="application\/ld\+json">([\s\S]+?)<\/script>/
        )[1]
      )
      assert.ok(meditation.includes(copy.voiceAnswer))
      assert.ok(page.includes(copy.timerQuestion))
      assert.equal(collection.url, canonical)
      assert.equal(collection.inLanguage, lang)
      const cards = [...meditation.matchAll(/<article id="([^"]+)">/g)].map(
        ([, id]) => id
      )
      assert.deepEqual(
        [...cards].sort(),
        [...Object.keys(copy.guides), 'bilateral'].sort()
      )
      assert.deepEqual(
        collection.mainEntity.itemListElement,
        cards.map((id, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: copy[id],
          url: canonical + '#' + id
        }))
      )
      assert.ok(collection.description && collection.description.length <= 160)
      for (const attr of [
        'name="description"',
        'name="twitter:description"',
        'property="og:description"'
      ])
        assert.ok(
          meditation.includes(
            attr + ' content="' + collection.description + '"'
          )
        )
      for (const technique of ['478', 'box', 'equal', 'long', 'belly'])
        assert.ok(
          page.includes(
            'href="/breathing?lang=' +
              lang +
              '&amp;technique=' +
              technique +
              '#practice"'
          )
        )
      for (const k of Object.keys(copy.guides)) {
        assert.ok(
          meditation.includes(
            'href="/breathing?lang=' +
              lang +
              '&amp;technique=' +
              k +
              '#practice"'
          ),
          k
        )
        assert.ok(meditation.includes(copy.guides[k][0]))
      }
      const sections = data.mainEntityOfPage.hasPart
      assert.deepEqual(
        sections.map((s) => s.text),
        [
          copy.steps478,
          copy.stepsBox,
          copy.stepsNoHold,
          copy.bellyGuide,
          copy.stepsMeditate
        ]
      )
      for (const s of sections) {
        assert.equal(s.inLanguage, lang)
        assert.ok(page.includes('id="' + new URL(s.url).hash.slice(1) + '"'))
      }
      assert.ok(html.includes('>' + copy.nav + '</span>'))
      assert.ok(page.includes('href="/?lang=' + lang + '" class="home-link"'))
      assert.ok(page.includes('>' + copy.homeLink + '</span>'))
      assert.ok(page.includes('href="#practice"'))
      assert.ok(page.includes('>' + copy.returnLink + '</span>'))
      const article = page.match(
        /<article class="instructions">([\s\S]*?)<\/article>/
      )?.[1]
      for (const field of [
        'how478',
        'steps478',
        'howBox',
        'stepsBox',
        'noHold',
        'stepsNoHold',
        'belly',
        'bellyGuide',
        'howMeditate',
        'stepsMeditate'
      ])
        assert.ok(article?.includes(copy[field]), lang + ' ' + field)
      assert.equal(data.inLanguage, lang)
      for (const feature of [
        copy.box,
        copy.belly,
        copy.meditations,
        copy.sleepTimer
      ])
        assert.ok(data.featureList.includes(feature))
      assert.equal(data.name, copy.metaTitle)
      assert.equal(data.image, link.origin + '/calmflow.png')
      assert.ok(
        article.includes('https://t.me/emdrbilateral_bot?startapp=breathing')
      )
    }
    const crumbs = schema.find(
      (x) => x['@type'] === 'BreadcrumbList'
    ).itemListElement
    assert.equal(crumbs[0].item, siteUrl(lang))
    assert.equal(crumbs[1].item, link.href)
  }
  if (lang === 'en') {
    const {
      home,
      faq
    } = require('../../packages/web-client/public/locales/en/common.json')
    assert.equal(
      html.match(/<title[^>]*>([^<]+)<\/title>/)?.[1],
      home.pageTitle
    )
    assert.equal(metadata, home.metaDescription)
    assert.equal(app.description, metadata)
    assert.equal(app.alternateName, home.title)
    assert.ok(html.includes('>' + home.title + '</h1>'))
    assert.ok(html.includes(home.subtitle))
    assert.ok(html.includes(faq.a7))
    for (const tag of ['og', 'twitter']) {
      for (const [field, value] of [
        ['title', home.pageTitle],
        ['description', metadata]
      ]) {
        const pattern = new RegExp(
          tag + ':' + field + '"[^>]+content="([^"]+)"'
        )
        assert.equal(html.match(pattern)?.[1], value)
      }
    }
  }
  assert.ok(
    !json.some((entry) =>
      ['FAQPage', 'MedicalWebPage'].includes(entry['@type'])
    )
  )
  assert.equal(
    new URL(siteUrl(lang, 'client-a')).searchParams.get('client'),
    'client-a'
  )
  console.log(
    lang +
      ' — canonical, alternates, snippet, structured data and Telegram return link'
  )
}

async function verifyGuides() {
  const directory = await (await fetch(base + '/llms.txt')).text()
  assert.ok(directory.includes('/meditation)'))
  const rules = await (await fetch(base + '/robots.txt')).text()
  for (const agent of [
    'OAI-SearchBot',
    'Googlebot',
    'Yandex',
    'PerplexityBot'
  ]) {
    const group = rules
      .split(/\n\s*\n/)
      .find((s) => s.split('\n').includes('User-agent: ' + agent))
    for (const path of ['/s/', '/c/', '/api/'])
      assert.ok(group?.includes('Disallow: ' + path))
    assert.ok(group.includes('Allow: /'))
  }
  const xml = await (await fetch(base + '/sitemap.xml')).text()
  assert.ok(!xml.includes('<lastmod>'))
  assert.ok(
    xml.includes('hreflang="x-default" href="https://emdrbilateral.online/"')
  )
  const ru = new URL(base).hostname.endsWith('.ru')
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  assert.equal(new Set(urls).size, urls.length)
  for (const lang of SUPPORTED_LANGUAGES) {
    for (const path of [
      '/',
      '/about',
      '/privacy',
      '/offer',
      '/meditation',
      '/breathing'
    ]) {
      const expected = new URL(siteUrl(lang))
      expected.pathname = path
      assert.equal(
        urls.includes(expected.href),
        (lang === 'ru') === ru,
        expected.href
      )
    }
  }
  assert.equal(urls.includes('https://emdrbilateral.online/?lang=ru'), !ru)
  assert.ok(xml.includes('hreflang="ru-RU" href="https://emdrbilateral.ru/"'))
  assert.ok(
    xml.includes('hreflang="ru" href="https://emdrbilateral.online/?lang=ru"')
  )
  const russianBall = 'https://emdrbilateral.ru/dpdg-sharik'
  assert.equal(urls.includes(russianBall), ru)
  const guide = await fetch(base + '/dpdg-sharik', { redirect: 'manual' })
  if (base === 'https://emdrbilateral.online') {
    assert.equal(guide.status, 301)
    assert.equal(guide.headers.get('location'), russianBall)
  } else {
    assert.equal(guide.status, 200)
    const page = await guide.text()
    assert.ok(page.includes('rel="canonical" href="' + russianBall + '"'))
    assert.ok(
      page.includes(
        'hreflang="en" href="https://emdrbilateral.online/emdr-ball"'
      )
    )
    if (ru)
      assert.ok(
        (await (await fetch(base)).text()).includes('href="/dpdg-sharik"')
      )
  }
  const breathingUrls = [
    ...xml.matchAll(/<loc>([^<]+\/breathing[^<]*)<\/loc>/g)
  ].map((m) => m[1])
  const expected = SUPPORTED_LANGUAGES.filter(
    (lang) => (lang === 'ru') === ru
  ).map((lang) => {
    const url = new URL(siteUrl(lang))
    url.pathname = '/breathing'
    return url.href
  })
  assert.deepEqual(breathingUrls.sort(), expected.sort())
  assert.deepEqual(
    [...xml.matchAll(/<loc>([^<]+\/meditation[^<]*)<\/loc>/g)]
      .map((m) => m[1])
      .sort(),
    expected.map((u) => u.replace('/breathing', '/meditation'))
  )
  const production = ['emdrbilateral.ru', 'emdrbilateral.online'].includes(
    new URL(base).hostname
  )
  const guideLanguages = production
    ? ru
      ? ['ru']
      : ['en', 'es']
    : ['en', 'es', 'ru']
  const allPaths = new Set()
  for (const lang of guideLanguages) {
    const domain = new URL(siteUrl(lang)).origin
    for (const hub of ['breathing', 'meditation']) {
      const html = await (
        await fetch(base + '/' + hub + '?lang=' + lang)
      ).text()
      const nav = html.match(
        /<nav class="practice-guides"[^>]*>(.*?)<\/nav>/s
      )?.[1]
      assert.ok(nav, hub + ' ' + lang)
      const paths = [...nav.matchAll(/href="(\/[^"]+)"/g)].map((m) => m[1])
      assert.equal(paths.length, hub === 'breathing' ? 3 : 2)
      const methods = new Set()
      for (const path of paths) {
        assert.ok(!allPaths.has(path), 'Duplicate practice path ' + path)
        allPaths.add(path)
        if ((lang === 'ru') === ru) {
          assert.ok(xml.includes('<loc>' + domain + path + '</loc>'))
          assert.ok(directory.includes('(' + domain + path + ')'))
        }
        const res = await fetch(base + path)
        assert.equal(res.status, 200)
        const guide = await res.text()
        assert.ok(guide.includes('<html lang="' + lang + '">'))
        assert.ok(
          guide.includes('rel="canonical" href="' + domain + path + '"')
        )
        assert.equal(guide.match(/hreflang=/g)?.length, 4)
        const data = JSON.parse(
          guide.match(
            /<script type="application\/ld\+json">([^<]+)<\/script>/
          )[1]
        )
        assert.equal(data.url, domain + path)
        assert.equal(data.inLanguage, lang)
        const timer = new URL(
          guide
            .match(/class="timer" href="([^"]+)"/)[1]
            .replaceAll('&amp;', '&'),
          base
        )
        assert.equal(timer.pathname, '/breathing')
        assert.equal(timer.searchParams.get('lang') || (ru ? 'ru' : 'en'), lang)
        methods.add(timer.searchParams.get('technique'))
      }
      assert.deepEqual(
        methods,
        new Set(
          hub === 'breathing' ? ['478', 'box', 'equal'] : ['night', 'shavasana']
        )
      )
    }
  }
  if (ru) return
  const domain = 'https://emdrbilateral.online'
  const home = await (await fetch(base + '/?lang=en')).text()
  const headings = new Set()
  for (const path of [
    '/emdr-ball',
    '/emdr-light-bar',
    '/bilateral-stimulation-online'
  ]) {
    assert.ok(home.includes('href="' + path + '"'))
    assert.ok(xml.includes('<loc>' + domain + path + '</loc>'))
    const res = await fetch(base + path)
    assert.equal(res.status, 200)
    const html = await res.text()
    assert.ok(html.includes('rel="canonical" href="' + domain + path + '"'))
    assert.ok(html.includes('href="/?lang=en#createSessionBtn"'))
    assert.match(html, /<meta name="description" content="[^"]+"/)
    headings.add(html.match(/<h1>([^<]+)<\/h1>/)[1])
  }
  assert.equal(headings.size, 3)
  const ball = '/pelota-emdr'
  assert.ok(xml.includes('<loc>' + domain + ball + '</loc>'))
  for (const path of [ball, '/emdr-ball']) {
    const page = await (await fetch(base + path)).text()
    assert.ok(page.includes('hreflang="es" href="' + domain + ball + '"'))
    assert.ok(page.includes('hreflang="en" href="' + domain + '/emdr-ball"'))
    if (path === ball) {
      assert.ok(page.includes('href="/?lang=es#createSessionBtn"'))
      assert.ok(page.includes('href="/estimulacion-bilateral-online"'))
    }
  }
  for (const [es, en] of [
    ['/estimulacion-bilateral-online', '/bilateral-stimulation-online'],
    ['/barra-de-luz-emdr', '/emdr-light-bar']
  ]) {
    assert.ok(xml.includes('<loc>' + domain + es + '</loc>'))
    assert.ok(
      (await (await fetch(base + '/?lang=es')).text()).includes(
        'href="' + es + '"'
      )
    )
    for (const path of [es, en]) {
      const page = await (await fetch(base + path)).text()
      assert.ok(page.includes('hreflang="es" href="' + domain + es + '"'))
      assert.ok(page.includes('hreflang="en" href="' + domain + en + '"'))
      if (path === es)
        assert.ok(page.includes('href="/?lang=es#createSessionBtn"'))
    }
  }
  console.log('English and Spanish guide pages, links and sitemap passed')
}
Promise.all([...SUPPORTED_LANGUAGES.map(verifyHome), verifyGuides()]).catch(
  (error) => {
    console.error(error)
    process.exitCode = 1
  }
)
