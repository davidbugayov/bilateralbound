'use strict'
const { onCLS, onINP, onLCP } = require('web-vitals')
const copy = require('./i18n/discovery.json')
const demo = document.getElementById('dotDemo')
const toggle = demo.querySelector('button')
const speed = demo.querySelector('input')
const dot = demo.querySelector('i')
const guide = demo.querySelector('a')
let words
let motion
let numberFormat

function updateSpeed() {
  const value = Number(speed.value)
  const label = numberFormat.format(value) + '×'
  speed.setAttribute('aria-valuetext', label)
  demo.querySelector('output').value = label
  motion?.updatePlaybackRate(value)
}

function localize(event) {
  const lang = [
    event?.detail?.lang,
    globalThis.i18n?.currentLanguage,
    document.documentElement.lang,
    'en'
  ].find((l) => Object.hasOwn(copy, l))
  words = copy[lang].demo
  numberFormat = new Intl.NumberFormat(lang)
  updateSpeed()
  demo.querySelector('.demo-caption').textContent = words[0]
  demo.querySelector('label').textContent = words[3]
  demo.querySelector('small').textContent = words[4]
  guide.textContent = copy[lang].first + ' →'
  guide.href =
    'https://emdrbilateral.' +
    (lang === 'ru' ? 'ru' : 'online') +
    '/emdr/' +
    lang +
    '/client-link'
  toggle.textContent = words[motion?.playState === 'running' ? 2 : 1]
}
function pause() {
  motion?.pause()
  toggle.textContent = words[1]
}
toggle.addEventListener('click', () => {
  if (motion?.playState === 'running') return pause()
  if (!motion) {
    const duration = 1600
    motion = dot.animate(
      [
        { transform: 'translateX(0)' },
        { transform: 'translateX(calc(90cqw - 100%))' }
      ],
      { duration, iterations: Infinity, direction: 'alternate' }
    )
    motion.currentTime = duration / 2
    motion.playbackRate = Number(speed.value)
  }
  motion.play()
  toggle.textContent = words[2]
  globalThis.bbMeasure?.('demo')
})
speed.addEventListener('input', updateSpeed)
demo.querySelector('summary').addEventListener('click', () => {
  if (demo.open) return pause()
  requestAnimationFrame(() => {
    if (!demo.open) return
    const banner = document.querySelector('.cookie-consent--visible')
    const edge = banner?.getBoundingClientRect().top ?? window.innerHeight
    const bottom = demo.getBoundingClientRect().bottom
    if (bottom > edge) {
      const top = demo.getBoundingClientRect().top
      window.scrollBy(0, Math.min(bottom - edge + 8, Math.max(top - 8, 0)))
    }
  })
})
demo.addEventListener('toggle', () => {
  if (!demo.open) pause()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
})
globalThis.addEventListener('i18nLanguageChanged', localize)
globalThis.addEventListener('i18nReady', localize)
localize()

let measuring = false
function start() {
  const group = globalThis.bbVisitHeaders?.()['X-BB-Group']
  if (!group || measuring) return
  measuring = true
  if (group[1] === 'B') demo.open = true
  const measure = ({ name, rating }) =>
    globalThis.bbMeasure(name + '_' + rating)
  for (const collect of [onCLS, onINP, onLCP]) collect(measure)
}
globalThis.addEventListener('bb_cookie_consent_accepted', start)
start()
