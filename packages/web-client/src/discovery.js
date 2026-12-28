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
function localize(event) {
  const lang = [
    event?.detail?.lang,
    globalThis.i18n?.currentLanguage,
    document.documentElement.lang,
    'en'
  ].find((l) => Object.hasOwn(copy, l))
  words = copy[lang].demo
  demo.querySelector('summary').textContent = words[0]
  demo.querySelector('span').textContent = words[3]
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
    motion = dot.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }],
      { duration: 1600, iterations: Infinity, direction: 'alternate' }
    )
    motion.playbackRate = Number(speed.value)
  }
  motion.play()
  toggle.textContent = words[2]
  globalThis.bbMeasure?.('demo')
})
speed.addEventListener('input', () =>
  motion?.updatePlaybackRate(Number(speed.value))
)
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
