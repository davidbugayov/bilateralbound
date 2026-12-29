'use strict'

/**
 * Language Selector Manager with i18n Integration
 * Handles multi-language switching and page content translation
 * Uses shared constants from constants/i18n-constants.js
 */

const LanguageSelector = (function () {
  // Use shared constants or fallback to inline values (for backwards compatibility)
  const constants = globalThis.I18nConstants || {
    LANGUAGE_NAMES: {
      en: 'English',
      ru: 'Русский',
      es: 'Español',
      fr: 'Français',
      de: 'Deutsch',
      pt: 'Português',
      ja: '日本語',
      zh: '中文'
    },
    SUPPORTED_LANGUAGES: ['en', 'ru', 'es', 'fr', 'de', 'pt', 'ja', 'zh'],
    STORAGE_KEY: 'emdr-language',
    isSupported: (lang) => constants.SUPPORTED_LANGUAGES.includes(lang),
    saveLanguage: (lang) => {
      try {
        localStorage.setItem(constants.STORAGE_KEY, lang)
      } catch {
        /* ignore */
      }
    }
  }

  const languageNames = constants.LANGUAGE_NAMES
  const supportedLanguages = new Set(constants.SUPPORTED_LANGUAGES)

  function init() {
    const btn = document.getElementById('languageSelectorBtn')
    const dropdown = document.getElementById('languageDropdown')
    const options = dropdown?.querySelectorAll('.language-option')

    if (!btn || !dropdown || options.length === 0) {
      return
    }

    const currentLang = detectCurrentLanguage()
    updateCurrentLanguage(currentLang)

    function setOpen(open) {
      dropdown.hidden = !open
      btn.setAttribute('aria-expanded', String(open))
      if (open) {
        const selected = dropdown.querySelector('[aria-selected="true"]')
        ;(selected || options[0]).focus()
      }
    }

    btn.addEventListener('click', () => setOpen(dropdown.hidden))
    btn.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        setOpen(true)
      }
    })

    for (const option of options) {
      option.setAttribute('role', 'option')
      option.tabIndex = -1
      option.addEventListener('click', () => {
        setOpen(false)
        btn.focus()
        changeLanguage(option.dataset.lang)
      })
    }

    dropdown.addEventListener('keydown', (event) => {
      const current = Array.from(options).indexOf(event.target)
      if (current < 0) return
      const last = options.length - 1
      const destination = {
        ArrowDown: current === last ? 0 : current + 1,
        ArrowUp: current === 0 ? last : current - 1,
        Home: 0,
        End: last
      }
      if (Object.hasOwn(destination, event.key)) {
        event.preventDefault()
        options[destination[event.key]].focus()
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        event.target.click()
      } else if (event.key === 'Escape' || event.key === 'Tab') {
        setOpen(false)
        btn.focus()
      }
    })

    document.addEventListener('click', (event) => {
      if (!dropdown.contains(event.target) && !btn.contains(event.target)) {
        setOpen(false)
      }
    })
  }

  function detectCurrentLanguage() {
    const params = new URLSearchParams(globalThis.location.search)
    const langParam = params.get('lang')
    if (langParam && supportedLanguages.has(langParam)) {
      _persistLang(langParam)
      return langParam
    }

    const savedLang = _getPersistedLang()
    if (savedLang && supportedLanguages.has(savedLang)) {
      return savedLang
    }

    // Domain default comes before browser language: .ru → ru, .online → en
    const hostname = globalThis.location?.hostname || ''
    if (hostname.includes('emdrbilateral.ru')) {
      _persistLang('ru')
      return 'ru'
    }
    if (hostname.includes('emdrbilateral.online')) {
      _persistLang('en')
      return 'en'
    }

    const browserLang = navigator.language.split('-')[0].toLowerCase()
    if (supportedLanguages.has(browserLang)) {
      _persistLang(browserLang)
      return browserLang
    }

    // Default to English if no match found
    _persistLang('en')
    return 'en'
  }

  function _storageKey() {
    const hostname = globalThis.location?.hostname || ''
    if (hostname.includes('emdrbilateral.ru')) return 'emdr-language-ru'
    if (hostname.includes('emdrbilateral.online')) return 'emdr-language-online'
    return 'emdr-language'
  }

  function _getPersistedLang() {
    try {
      return localStorage.getItem(_storageKey())
    } catch (_e) {
      return null
    }
  }

  function _persistLang(lang) {
    try {
      localStorage.setItem(_storageKey(), lang)
    } catch (_e) {
      // Ignore storage errors
    }
  }

  function updateCurrentLanguage(lang) {
    const label = document.getElementById('currentLanguageLabel')
    const options = document.querySelectorAll('.language-option')

    if (label) {
      // Получаем название языка из i18n, если доступно и перевод существует
      const langNameKey = `common.lang.${lang}`
      let translatedName = null
      if (globalThis.i18n?.t) {
        const result = globalThis.i18n.t(langNameKey)
        // Проверяем, что перевод не вернул сам ключ (что означает отсутствие перевода)
        if (result && result !== langNameKey) {
          translatedName = result
        }
      }
      // Используем перевод или fallback на hardcoded languageNames
      label.textContent = translatedName || languageNames[lang] || lang
    }

    for (const option of options) {
      const optionLang = option.dataset.lang
      if (optionLang === lang) {
        option.classList.add('language-option--active')
        option.setAttribute('aria-selected', 'true')
      } else {
        option.classList.remove('language-option--active')
        option.setAttribute('aria-selected', 'false')
      }
    }

    document.documentElement.lang = lang
  }

  /**
   * Safe setter for i18n language across different implementations.
   * Tries async changeLanguage(lang) -> sync setLanguage(lang) -> direct assignment.
   * Returns a Promise that resolves to true/false depending on success.
   */
  async function safeSetI18nLanguage(lang) {
    const ii = globalThis?.i18n
    if (!ii) return false

    // Prefer async changeLanguage if available
    if (typeof ii.changeLanguage === 'function') {
      try {
        const res = await Promise.resolve(ii.changeLanguage(lang))
        return !!res
      } catch {
        // Fallback to next option
      }
    }

    // Fallback: if a legacy synchronous setLanguage exists, call it but guard errors
    if (typeof ii.setLanguage === 'function') {
      try {
        const res = ii.setLanguage(lang)
        return !!res
      } catch {
        // Fallback to next option
      }
    }

    // Last resort: set property directly if present
    if (ii.currentLanguage !== undefined) {
      try {
        ii.currentLanguage = lang
        if (typeof ii.applyTranslations === 'function') {
          try {
            ii.applyTranslations()
          } catch {
            /* ignore */
          }
        }
        // Emit language change event for fallback path
        try {
          if (typeof CustomEvent === 'function') {
            globalThis.dispatchEvent(
              new CustomEvent('i18nLanguageChanged', { detail: { lang } })
            )
          } else if (typeof Event === 'function') {
            // eslint-disable-next-line no-undef
            globalThis.dispatchEvent(new Event('i18nLanguageChanged'))
          }
        } catch {
          /* ignore event dispatch errors */
        }
        return true
      } catch {
        return false
      }
    }

    return false
  }

  function changeLanguage(lang) {
    if (!supportedLanguages.has(lang)) {
      return
    }

    // Сохраняем выбор (per-domain)
    _persistLang(lang)

    // Обновляем UI селектора языка
    updateCurrentLanguage(lang)
    const guide = document.querySelector('[data-answer-links]')
    if (guide) {
      const [href, label] = JSON.parse(guide.dataset.answerLinks)[lang]
      guide.href = href
      guide.textContent = label
    }

    // Обновляем i18n - это автоматически обновит все элементы с data-i18n
    safeSetI18nLanguage(lang)
      .then((ok) => {
        if (ok) {
          // Обновляем title страницы
          if (globalThis.i18n?.t) {
            document.title = globalThis.i18n.t('home.title')
          }
        }
      })
      .catch(() => {
        // Silently fail
      })

    // Обновляем URL
    const url = new URL(globalThis.location.href)
    url.searchParams.set('lang', lang)
    globalThis.history.replaceState({}, '', url)

    // Синхронизируем язык с Viewer через API (только для Controller)
    if (globalThis.location.pathname.includes('/c/')) {
      const sessionId =
        globalThis.getSessionIdFromUrl?.() || extractSessionIdFromUrl()
      if (sessionId) {
        syncLanguageToViewer(sessionId, lang).catch((err) => {
          console.warn(
            '[LanguageSelector] Failed to sync language to Viewer:',
            err.message
          )
        })
      }
    }
  }

  /**
   * Extract sessionId from URL path
   */
  function extractSessionIdFromUrl() {
    const match = globalThis.location.pathname.match(/\/[cv]\/([a-f0-9]+)/)
    return match ? match[1] : null
  }

  /**
   * Sync language to Viewer via API
   */
  async function syncLanguageToViewer(sessionId, language) {
    try {
      const response = await globalThis.csrfFetch(
        `/api/session/${sessionId}/language`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ language })
        }
      )

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const data = await response.json()
      console.log(
        '[LanguageSelector] ✅ Language synced to Viewer:',
        data.language
      )
    } catch (error) {
      console.error('[LanguageSelector] ❌ Failed to sync language:', error)
      throw error
    }
  }

  return {
    init
  }
})()

// Инициализируем после готовности i18n и DOM
;(function () {
  if (globalThis?.window === undefined) return

  let initialized = false
  let domListenerAdded = false

  const initSelector = () => {
    if (initialized) return
    initialized = true
    LanguageSelector.init()
  }

  // Если i18n уже готов, инициализируем сразу
  if (globalThis.i18n?.isReady) {
    if (document.readyState === 'loading') {
      if (!domListenerAdded) {
        domListenerAdded = true
        document.addEventListener('DOMContentLoaded', initSelector, {
          once: true
        })
      }
    } else {
      initSelector()
    }
  } else {
    // Ждем события i18nReady
    globalThis.addEventListener(
      'i18nReady',
      () => {
        if (document.readyState === 'loading') {
          if (!domListenerAdded) {
            domListenerAdded = true
            document.addEventListener('DOMContentLoaded', initSelector, {
              once: true
            })
          }
        } else {
          initSelector()
        }
      },
      { once: true }
    )

    // Fallback на случай если событие не сработает
    setTimeout(() => {
      if (!initialized) {
        if (document.readyState === 'loading') {
          if (!domListenerAdded) {
            domListenerAdded = true
            document.addEventListener('DOMContentLoaded', initSelector, {
              once: true
            })
          }
        } else {
          initSelector()
        }
      }
    }, 2000)
  }
})()

// Expose globally for debugging
if (typeof globalThis !== 'undefined') {
  globalThis.LanguageSelector = LanguageSelector
}

module.exports = LanguageSelector
