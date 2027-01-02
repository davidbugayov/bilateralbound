/* jshint node: true, esversion: 11, strict: true */
'use strict'

const path = require('node:path')
const trial = require('./trial')
const fs = require('node:fs')

const homeUrls = require('./homeUrls')
const practices = require('./practiceGuides')
const practiceCopy = require('../../../web-client/src/i18n/practice.json')
const SUPPORTED_LANGS = ['en', 'ru', 'de', 'es', 'fr', 'pt', 'ja', 'zh']

const firstPaint = fs.readFileSync(
  path.join(__dirname, '../../../web-client/src/i18n/first-paint.js'),
  'utf8'
)
const viewerMetaMap = [
  { isTitle: true, key: 'viewer.title' },
  { attr: 'name', attrValue: 'description', key: 'viewer.description' },
  { attr: 'property', attrValue: 'og:title', key: 'viewer.title' },
  {
    attr: 'property',
    attrValue: 'og:description',
    key: 'viewer.description'
  }
]

const controllerMetaMap = [
  { isTitle: true, key: 'controller.meta.controllerTitle' },
  {
    attr: 'name',
    attrValue: 'description',
    key: 'controller.meta.controllerDescription'
  },
  {
    attr: 'property',
    attrValue: 'og:title',
    key: 'controller.meta.controllerTitle'
  },
  {
    attr: 'property',
    attrValue: 'og:description',
    key: 'controller.meta.controllerDescription'
  },
  {
    attr: 'name',
    attrValue: 'twitter:title',
    key: 'controller.meta.controllerTitle'
  },
  {
    attr: 'name',
    attrValue: 'twitter:description',
    key: 'controller.meta.controllerDescription'
  }
]

const indexMetaMap = [
  { isTitle: true, key: 'home.pageTitle' },
  { attr: 'name', attrValue: 'description', key: 'home.metaDescription' },
  { attr: 'property', attrValue: 'og:title', key: 'home.pageTitle' },
  {
    attr: 'property',
    attrValue: 'og:description',
    key: 'home.metaDescription'
  },
  { attr: 'name', attrValue: 'twitter:title', key: 'home.pageTitle' },
  {
    attr: 'name',
    attrValue: 'twitter:description',
    key: 'home.metaDescription'
  }
]

// Static pages served through LocalizationService: file → meta map
function pageMetadata(section) {
  return indexMetaMap.map((entry) => ({
    ...entry,
    key:
      section +
      (entry.isTitle || entry.attrValue.endsWith('title')
        ? '.metaTitle'
        : '.metaDescription')
  }))
}

const staticMetaMaps = {
  'about.html': pageMetadata('about'),
  'privacy.html': pageMetadata('privacy'),
  'offer.html': pageMetadata('offer'),
  'breathing.html': pageMetadata('breathing'),
  'meditation.html': pageMetadata('breathing').map((entry) => ({
    ...entry,
    key: entry.key.endsWith('metaTitle')
      ? 'breathing.meditationTitle'
      : 'breathing.meditationSummary'
  })),
  'paywall.html': [
    // Subscription gate page — title and description localized via i18n keys
    { isTitle: true, key: 'paywall.title' },
    { attr: 'name', attrValue: 'description', key: 'paywall.description' }
  ]
}

class LocalizationService {
  /**
   * @param {Object} config - Application config (unused for now, kept for interface consistency)
   * @param {Object} logger - Logger instance
   */
  constructor(config, logger) {
    this._config = config
    this._logger = logger
    this._publicPath = path.join(
      __dirname,
      '..',
      '..',
      '..',
      'web-client',
      'public'
    )
    this._locales = this._loadLocales(this._publicPath)
    this._htmlCache = new Map()
    this._phrases = this._viewerPhrases()
    this._buildHtmlCache()
  }

  /**
   * Returns localized HTML for the given page type.
   * @param {'viewer'|'controller'|'index'} type - Page type
   * @param {Object} req - Express request object
   * @param {Object|null} session - Session object (may be null)
   * @returns {string} Localized HTML with canonical/hreflang injected
   */
  getLocalizedHtml(type, req, session) {
    const lang = this.detectLanguage(
      req,
      type === 'viewer' ? session : null,
      session?.language
    )
    const international =
      type === 'index' && lang === 'ru' && !req.get('host')?.endsWith('.ru')
    const key = international ? 'index_ru_online' : `${type}_${lang}`
    let html = this._htmlCache.get(key) || this._htmlCache.get(`${type}_en`)
    html = this._injectCanonicalHreflang(
      html,
      req.get('host') || '',
      req.path || '/',
      type === 'index' ? lang : null
    )
    return html
  }

  /**
   * Returns localized HTML for a static page (about, privacy, offer, breathing).
   * Reads the file fresh (no cache), localizes meta tags and injects
   * canonical/hreflang based on the request host and path.
   * @param {string} fileName - HTML file name inside web-client/public
   * @param {Object} req - Express request object
   * @returns {string} Localized HTML
   */
  getStaticLocalizedHtml(fileName, req) {
    const metaMap = staticMetaMaps[fileName]
    if (!metaMap) {
      this._logger.warn(`No meta map for static page: ${fileName}`)
      return null
    }
    const lang = this.detectLanguage(req, null)
    const locale = this._locales.get(lang) || this._locales.get('en')
    let html = fs.readFileSync(path.join(this._publicPath, fileName), 'utf8')
    html = this._localizeHtml(html, lang, locale, metaMap)
    html = this._injectCanonicalHreflang(
      html,
      req.get('host') || '',
      req.path || '/',
      lang
    )
    return html
  }

  getPracticeManifest(req, manifest) {
    const lang = this.detectLanguage(req)
    const { breathing } = this._locales.get(lang) || this._locales.get('en')
    const start = '/breathing?lang=' + lang
    return {
      ...manifest,
      lang,
      name: 'BilateralBound · ' + breathing.nav,
      short_name: breathing.nav,
      start_url: start,
      shortcuts: [
        { name: '4–7–8', url: start + '&technique=478' },
        { name: breathing.meditations, url: start + '&technique=grounding' }
      ]
    }
  }

  /**
   * The viewer follows the session. Other pages prefer the local language choice.
   * @param {Object} req - Express request object
   * @param {Object|null} session - Session object
   * @returns {string} Language code
   */
  detectLanguage(req, session, fallback) {
    // 1. Explicit query param
    const queryLang = req.query.lang
    if (queryLang && SUPPORTED_LANGS.includes(queryLang)) return queryLang

    // 2. Session language (set by controller)
    if (session?.language && SUPPORTED_LANGS.includes(session.language))
      return session.language

    const saved = req.cookies?.bb_lang
    if (SUPPORTED_LANGS.includes(saved)) return saved
    if (SUPPORTED_LANGS.includes(fallback)) return fallback

    // 3. Domain-based: .ru → ru, everything else → en
    const host = req.get('host') || ''
    if (host.endsWith('.ru')) return 'ru'

    return 'en'
  }

  /**
   * Loads all locale JSON files from disk.
   * @param {string} publicPath - Path to web-client/public
   * @returns {Map<string, Object>} Map of lang → parsed JSON
   */
  _loadLocales(publicPath) {
    const locales = new Map()
    for (const lang of SUPPORTED_LANGS) {
      const filePath = path.join(publicPath, 'locales', lang, 'common.json')
      try {
        const locale = JSON.parse(fs.readFileSync(filePath, 'utf8'))
        Object.assign(locale.breathing, practiceCopy[lang])
        locales.set(lang, locale)
      } catch (e) {
        this._logger.error(`Failed to load locale ${lang}: ${e.message}`)
      }
    }
    return locales
  }

  /**
   * Resolves nested key like "viewer.title" from locale object.
   * @param {Object} locale - Parsed locale JSON
   * @param {string} key - Dot-separated key
   * @returns {*} Resolved value or undefined
   */
  _getLocaleValue(locale, key) {
    return key.split('.').reduce((obj, k) => obj?.[k], locale)
  }

  /**
   * Replaces the inner content of every element with a data-i18n="key"
   * attribute using the value from the locale (same semantics as the
   * client-side i18n.applyTranslations: full innerHTML replacement).
   * Elements nested inside an already-translated parent are skipped.
   * @param {string} html - Raw HTML string
   * @param {Object} locale - Parsed locale object
   * @returns {string} HTML with localized content
   */
  _localizeContent(html, locale) {
    const VOID_TAGS = new Set([
      'area',
      'base',
      'br',
      'col',
      'embed',
      'hr',
      'img',
      'input',
      'link',
      'meta',
      'param',
      'source',
      'track',
      'wbr'
    ])
    const tagRe = /<(\/)?([a-zA-Z][a-zA-Z0-9-]*)((?:\s[^<>]*?)?)(\/?)>/g
    const stack = []
    const candidates = []
    let m

    while ((m = tagRe.exec(html)) !== null) {
      const isClose = !!m[1]
      const tag = m[2].toLowerCase()
      const attrs = m[3] || ''
      const selfClosing = m[4] === '/'

      // Skip script/style bodies entirely — they may contain '<' and '>'
      if ((tag === 'script' || tag === 'style') && !isClose) {
        const closeIdx = html.indexOf(`</${tag}`, m.index + m[0].length)
        if (closeIdx !== -1) {
          tagRe.lastIndex = closeIdx + `</${tag}>`.length
        }
        continue
      }

      if (isClose) {
        let idx = -1
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].tag === tag) {
            idx = i
            break
          }
        }
        if (idx !== -1) {
          const open = stack[idx]
          if (open.dataI18n) {
            candidates.push({
              innerStart: open.openEnd,
              innerEnd: m.index,
              key: open.dataI18n
            })
          }
          stack.splice(idx)
        }
        continue
      }

      const attributes = attrs.match(/data-i18n-attr="([^"]+)"/)?.[1]
      if (attributes) {
        for (const pair of attributes.split(';')) {
          const [name, key] = pair.trim().split(':')
          if (!['placeholder', 'aria-label', 'title'].includes(name) || !key)
            continue
          const prefix = ' ' + name + '="'
          const start = m[0].replace(/\s/g, ' ').indexOf(prefix)
          if (start === -1) continue
          const innerStart = m.index + start + prefix.length
          candidates.push({
            innerStart,
            innerEnd: html.indexOf('"', innerStart),
            key,
            attribute: true
          })
        }
      }

      if (VOID_TAGS.has(tag) || selfClosing) continue

      const di18n = attrs.match(/data-i18n="([^"]*)"/)
      stack.push({
        tag,
        openEnd: m.index + m[0].length,
        dataI18n: di18n ? di18n[1] : null
      })
    }

    // Apply from outermost to innermost; nested elements inside an already
    // replaced parent are skipped via the cursor check.
    candidates.sort((a, b) => a.innerStart - b.innerStart)
    let out = ''
    let cursor = 0
    for (const c of candidates) {
      if (c.innerStart < cursor) continue
      const value = this._getLocaleValue(locale, c.key)
      if (typeof value === 'string' && value.length > 0) {
        const text = c.attribute
          ? value
              .replaceAll('&', '&amp;')
              .replaceAll('"', '&quot;')
              .replaceAll('<', '&lt;')
          : value
        out += html.slice(cursor, c.innerStart) + text
        cursor = c.innerEnd
      }
    }
    out += html.slice(cursor)
    return out
  }

  /**
   * Replaces meta tags in HTML with localized values and marks the page as
   * server-rendered (data-i18n-rendered) so client cloak scripts don't hide
   * content that is already localized.
   * @param {string} html - Raw HTML string
   * @param {string} lang - Language code
   * @param {Object} locale - Parsed locale object
   * @param {Array} metaMap - Meta tag mapping array
   * @returns {string} Localized HTML
   */
  _localizeHtml(html, lang, locale, metaMap) {
    let result = html
      .replace(
        /<html lang="[^"]*"/,
        `<html lang="${lang}" data-i18n-rendered="true"`
      )
      // Sync data-lang on the <html> element only (some templates have
      // <html lang="en" data-lang="en">). Must NOT touch data-lang on other
      // elements — language selector options use data-lang="en"/"ru"/etc.
      .replace(/(<html[^>]*\bdata-lang=")[^"]*"/, `$1${lang}"`)

    // Match each <meta ... /> or <meta ... > tag
    result = result.replace(/<meta\b[^>]*?\/?>/g, (tag) => {
      for (const entry of metaMap) {
        if (entry.isTitle) continue
        const attrPattern = new RegExp(
          `${entry.attr}=["']${entry.attrValue}["']`
        )
        if (!attrPattern.test(tag)) continue

        const value = this._getLocaleValue(locale, entry.key)
        if (value) {
          const escaped = value.replace(/"/g, '&quot;')
          return tag.replace(/content="[^"]*"/, `content="${escaped}"`)
        }
      }
      return tag
    })

    // Replace <title>...</title>
    const titleEntry = metaMap.find((m) => m.isTitle)
    if (titleEntry) {
      const titleValue = this._getLocaleValue(locale, titleEntry.key)
      if (titleValue) {
        result = result.replace(
          /<title[^>]*>[^<]*<\/title>/,
          `<title data-i18n="${titleEntry.key}">${titleValue}</title>`
        )
      }
    }

    // Localize body content (elements with data-i18n attributes)
    result = this._localizeContent(result, locale)
    result = result.replace(
      '<span id="currentLanguageLabel">English</span>',
      () =>
        '<span id="currentLanguageLabel">' +
        locale.common.lang[lang] +
        '</span>'
    )
    if (metaMap === staticMetaMaps['breathing.html']) {
      const labels = JSON.stringify({
        ...locale.breathing,
        languages: locale.common.lang,
        languageLabel: locale.common.languageSelectorLabel
      }).replace(/</g, '\\u003c')
      result = result.replace(
        /<script id="breath-copy" type="application\/json">\s*{}\s*<\/script>/,
        () =>
          '<script id="breath-copy" type="application/json">' +
          labels +
          '</script>'
      )
    }
    if (metaMap === indexMetaMap) {
      result = result
        .replace('?start=breathe"', '?start=breathe__lang_' + lang + '"')
        .replace(
          /href="\/(about|breathing|meditation|privacy|offer)"/g,
          (_, page) => 'href="/' + page + '?lang=' + lang + '"'
        )
    } else if (metaMap === staticMetaMaps['breathing.html']) {
      result = result
        .replaceAll('href="/"', 'href="/?lang=' + lang + '"')
        .replace(
          '/breathing-manifest.json?',
          '/breathing-manifest.json?lang=' + lang + '&amp;'
        )
        .replaceAll(
          'href="/breathing?technique=',
          'href="/breathing?lang=' + lang + '&amp;technique='
        )
        .replace('href="/meditation"', 'href="/meditation?lang=' + lang + '"')
    } else if (metaMap === staticMetaMaps['meditation.html']) {
      result = result
        .replaceAll(
          'href="/breathing?',
          'href="/breathing?lang=' + lang + '&amp;'
        )
        .replace('href="/breathing"', 'href="/breathing?lang=' + lang + '"')
        .replace('href="/"', 'href="/?lang=' + lang + '"')
    }

    return result
  }

  /**
   * Replaces canonical URL, injects hreflang tags, and fixes domain-specific
   * meta tags based on the request host.
   * @param {string} html - HTML string
   * @param {string} host - Request host header
   * @returns {string} HTML with canonical/hreflang injected
   */
  _injectCanonicalHreflang(html, host, path = '/', lang = null) {
    const ruBase = 'https://emdrbilateral.ru'
    const onlineBase = 'https://emdrbilateral.online'
    const base =
      ['/breathing', '/meditation'].includes(path) && lang
        ? lang === 'ru'
          ? ruBase
          : onlineBase
        : (host || '').endsWith('.ru')
          ? ruBase
          : onlineBase
    const languageUrl = (language, page = path) => {
      if (language === 'ru') return ruBase + page
      if (language === 'en') return onlineBase + page
      return onlineBase + page + '?lang=' + language
    }
    if (lang && ['/', '/breathing', '/meditation'].includes(path)) {
      const isRu = host.endsWith('.ru')
      if (lang === (isRu ? 'ru' : 'en')) {
        html = html
          .replace(
            new RegExp(
              'href="/(about|privacy|offer)\\?lang=' + lang + '"',
              'g'
            ),
            'href="/$1"'
          )
          .replaceAll(
            'href="/breathing?lang=' + lang + '"',
            'href="/breathing"'
          )
          .replaceAll(
            'href="/meditation?lang=' + lang + '"',
            'href="/meditation"'
          )
      }
      if (
        path !== '/' &&
        ((lang === 'ru') === isRu ||
          !['emdrbilateral.ru', 'emdrbilateral.online'].includes(host))
      ) {
        html = html.replace(
          '<!-- practice-guides -->',
          practices.links(lang, path)
        )
      }
    }
    const isHome = path === '/' && Boolean(lang)
    const international = isHome && lang === 'ru' && base === onlineBase
    if (isHome && base === onlineBase)
      html = html
        .replace(
          '<main class="main-wrap">',
          '<main class="main-wrap" data-international-home>'
        )
        .replace(
          '<!-- Answer guide -->',
          () =>
            (international
              ? this._phrases
              : `<template id="viewerPhrasesTemplate">${this._phrases}</template>`) +
            '<!-- Answer guide -->'
        )
    const canonicalUrl = isHome
      ? homeUrls[lang === 'ru' && base === ruBase ? 'ru-RU' : lang]
      : lang
        ? languageUrl(lang)
        : base + path
    const alternatives = isHome
      ? Object.entries(homeUrls)
      : [...SUPPORTED_LANGS, 'x-default'].map((l) => [
          l,
          languageUrl(l === 'x-default' ? 'en' : l)
        ])
    const hreflang = alternatives
      .map(
        ([language, href]) =>
          `<link rel="alternate" hreflang="${language}" href="${href}" />`
      )
      .join('\n    ')

    const canonicalTag = `<link rel="canonical" href="${canonicalUrl}" />`
    if (/<link rel="canonical"[^>]*\/>/.test(html)) {
      html = html.replace(/<link rel="canonical"[^>]*\/>/, canonicalTag)
      html = html.replace(
        /(<link rel="canonical"[^>]*\/>)/,
        `$1\n    ${hreflang}`
      )
    } else {
      // No canonical yet — insert canonical + hreflang right after <head>
      html = html.replace(
        /<head[^>]*>/,
        `$&\n    ${canonicalTag}\n    ${hreflang}`
      )
    }

    // Fix og:url
    html = html.replace(
      /(<meta property="og:url" content=")[^"]*(")/,
      `$1${canonicalUrl}$2`
    )

    // Fix og:image — property and content may be on separate lines
    html = html.replace(
      /(<meta\s+property="og:image"[\s\S]*?content=")https:\/\/emdrbilateral\.(ru|online)([^"]*")/,
      `$1${base}$3`
    )

    // Fix twitter:image — same multi-line issue
    html = html.replace(
      /(<meta\s+name="twitter:image"[\s\S]*?content=")https:\/\/emdrbilateral\.(ru|online)([^"]*")/,
      `$1${base}$3`
    )
    html = html.replace(
      /(<meta\s+property="og:image"\s*>)\s*<[^>]*content="https:\/\/emdrbilateral\.(ru|online)([^"]*)"/,
      (m, p1, _domain, path) =>
        p1.replace(/\s*>$/, '') + `\n      content="${base}${path}">`
    )

    // Fix twitter:image — same multi-line issue
    html = html.replace(
      /(<meta\s+name="twitter:image"\s+content=")https:\/\/emdrbilateral\.(ru|online)([^"]*")/,
      `$1${base}$3`
    )
    html = html.replace(
      /(<meta\s+name="twitter:image"\s*>)\s*<[^>]*content="https:\/\/emdrbilateral\.(ru|online)([^"]*)"/,
      (m, p1, _domain, path) =>
        p1.replace(/\s*>$/, '') + `\n      content="${base}${path}">`
    )

    const locales = {
      en: 'en_US',
      ru: 'ru_RU',
      de: 'de_DE',
      es: 'es_ES',
      fr: 'fr_FR',
      pt: 'pt_PT',
      ja: 'ja_JP',
      zh: 'zh_CN'
    }
    const currentLocale =
      locales[lang] || (base === ruBase ? locales.ru : locales.en)
    const alternates = Object.values(locales)
      .filter((locale) => locale !== currentLocale)
      .map(
        (locale) =>
          `    <meta property="og:locale:alternate" content="${locale}" />`
      )
      .join('\n')
    html = html.replace(
      /(<meta property="og:locale" content=")[^"]*("[^>]*>)/,
      `$1${currentLocale}$2\n${alternates}`
    )

    const locale = this._locales.get(lang)
    const copy = international
      ? locale.internationalHome.home
      : locale?.[path === '/' ? 'home' : path.slice(1)]
    const wrongBase = base === ruBase ? onlineBase : ruBase
    html = html.replace(
      /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g,
      (_, open, contents, close) => {
        let json = contents.split(wrongBase).join(base)
        if (path === '/meditation') {
          const b = locale.breathing
          json = JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            url: canonicalUrl,
            name: b.meditationTitle,
            description: b.meditationSummary,
            inLanguage: lang,
            mainEntity: {
              '@type': 'ItemList',
              itemListElement: Array.from(
                html.matchAll(/<article id="([a-zA-Z]+)">/g),
                ([, key], i) => ({
                  '@type': 'ListItem',
                  position: i + 1,
                  name: b[key],
                  url: canonicalUrl + '#' + key
                })
              )
            }
          }).replace(/</g, '\\u003c')
        } else if (copy?.metaDescription) {
          const schema = JSON.parse(json)
          for (const entry of Array.isArray(schema) ? schema : [schema]) {
            const type = entry['@type']
            if (type === 'WebApplication' || type === 'Article') {
              entry.description = copy.metaDescription
              entry.url = canonicalUrl
              if (type === 'Article') {
                entry.headline = copy.title
                entry.inLanguage = lang
              } else {
                entry.alternateName = copy.title
                if (path === '/breathing') {
                  entry.name = copy.metaTitle
                  entry.inLanguage = lang
                  entry.image = base + '/calmflow.png'
                  entry.mainEntityOfPage = {
                    '@type': 'WebPage',
                    url: canonicalUrl,
                    inLanguage: lang,
                    hasPart: [
                      ['how478', 'steps478'],
                      ['howBox', 'stepsBox'],
                      ['noHold', 'stepsNoHold'],
                      ['belly', 'bellyGuide'],
                      ['howMeditate', 'stepsMeditate']
                    ].map(([heading, steps]) => ({
                      '@type': 'WebPageElement',
                      url:
                        canonicalUrl +
                        '#' +
                        (heading === 'belly' ? 'howBelly' : heading),
                      name: copy[heading],
                      text: copy[steps],
                      inLanguage: lang
                    }))
                  }
                  entry.featureList = [
                    '4–7–8',
                    copy.box,
                    copy.equal,
                    copy.long,
                    copy.belly,
                    copy.meditations,
                    copy.sleepTimer,
                    copy.timer,
                    copy.sound
                  ]
                }
              }
            }
            if (
              type === 'BreadcrumbList' &&
              entry.itemListElement.length === 2
            ) {
              const [home, page] = entry.itemListElement
              home.item = languageUrl(lang, '/')
              home.name = locale.common.breadcrumbsHome
              page.item = canonicalUrl
              page.name = copy.title
            }
          }
          json =
            '\n' +
            JSON.stringify(schema, null, 2).replace(/</g, '\\u003c') +
            '\n'
        }
        return open + json + close
      }
    )

    return html
  }

  _viewerPhrases() {
    const ru = this._locales.get('ru')
    if (!ru) return ''
    const escape = (text) =>
      text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    const rows = [...this._locales].map(
      ([lang, { viewer }]) =>
        `<p lang="${lang}"><strong>${escape(ru.common.lang[lang])}</strong><br>${[viewer.setupTitle, viewer.setupSound, viewer.setupConfirm].map(escape).join(' · ')}</p>`
    )
    return `<details id="viewerPhrases" lang="ru"><summary>${escape(ru.internationalHome.phrases.heading)}</summary><p>${escape(ru.internationalHome.phrases.intro)}</p>${rows.join('')}</details>`
  }

  /**
   * Pre-renders localized HTML for all languages at startup.
   * Reads HTML templates and package.json version, then populates _htmlCache.
   */
  _buildHtmlCache() {
    let cachedViewerHtml = fs.readFileSync(
      path.join(this._publicPath, 'viewer.html'),
      'utf8'
    )
    let cachedControllerHtml = fs.readFileSync(
      path.join(this._publicPath, 'session-controller.html'),
      'utf8'
    )
    let cachedIndexHtml = fs.readFileSync(
      path.join(this._publicPath, 'index.html'),
      'utf8'
    )

    // Read version from package.json
    const packageJsonPath = path.join(
      __dirname,
      '..',
      '..',
      '..',
      '..',
      'package.json'
    )
    const appVersion = JSON.parse(
      fs.readFileSync(packageJsonPath, 'utf8')
    ).version

    // DYNAMIC CACHE-BUSTING: Replace all ?v=... hardcoded strings in all templates
    // Match anything after ?v= until a quote or space.
    const versionRegex = /\?v=[a-zA-Z0-9.\-_]+/g
    const newVersionStr = `?v=${appVersion}`

    cachedViewerHtml = cachedViewerHtml.replace(versionRegex, newVersionStr)
    cachedControllerHtml = cachedControllerHtml.replace(
      versionRegex,
      newVersionStr
    )
    cachedIndexHtml = cachedIndexHtml
      .replace(/⚡ BilateralBound v[\d.]+/, `⚡ BilateralBound v${appVersion}`)
      .replace(versionRegex, newVersionStr)

    // Build per-language HTML cache
    for (const lang of SUPPORTED_LANGS) {
      const locale = this._locales.get(lang) || this._locales.get('en')
      const variants = [
        ['viewer', cachedViewerHtml, viewerMetaMap, locale],
        ['controller', cachedControllerHtml, controllerMetaMap, locale],
        ['index', cachedIndexHtml, indexMetaMap, locale]
      ]
      if (lang === 'ru' && locale.internationalHome) {
        const online = { ...locale }
        for (const [section, values] of Object.entries(
          locale.internationalHome
        ))
          if (locale[section])
            online[section] = { ...locale[section], ...values }
        variants.push(['index', cachedIndexHtml, indexMetaMap, online])
      }
      for (const [type, source, meta, labels] of variants) {
        // Dynamic controls need their labels before the first network round trip.
        const copy = { ...labels }
        delete copy.internationalHome
        for (const section of ['privacy', 'offer', 'about'])
          delete copy[section]
        const { nav, bot, meditations } = locale.breathing
        copy.breathing = { nav, bot, meditations }
        const dictionary = JSON.stringify(copy).replaceAll('<', '\\u003c')
        let html = this._localizeHtml(source, lang, labels, meta)
        if (type === 'index') {
          html = html
            .replace('</head>', () => trial.assets() + '</head>')
            .replace('<!-- trial -->', () => trial.preview(lang, 'home'))
        }
        if (type !== 'viewer') {
          html = html.replace(
            '<meta charset="utf-8" />',
            (charset) =>
              `${charset}<script data-languages="${SUPPORTED_LANGS.join(',')}">${firstPaint}</script>`
          )
        }
        this._htmlCache.set(
          type + '_' + lang + (labels === locale ? '' : '_online'),
          html.replace(
            '</body>',
            () =>
              `<script id="initial-i18n" type="application/json" lang="${lang}">${dictionary}</script></body>`
          )
        )
      }
    }
  }
}

// Expose for external use if needed
LocalizationService.SUPPORTED_LANGS = SUPPORTED_LANGS

module.exports = LocalizationService
