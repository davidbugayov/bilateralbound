'use strict'
const { onCLS, onINP, onLCP } = require('web-vitals')

let measuring = false
function start() {
  const group = globalThis.bbVisitHeaders?.()['X-BB-Group']
  if (!group || measuring) return
  measuring = true
  const measure = ({ name, rating }) =>
    globalThis.bbMeasure(name + '_' + rating)
  for (const collect of [onCLS, onINP, onLCP]) collect(measure)
}
globalThis.addEventListener('bb_cookie_consent_accepted', start)
start()
