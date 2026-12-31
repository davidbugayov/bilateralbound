'use strict'
const words = require('../../../web-client/src/i18n/trial.json')
const version = require('../../package.json').version

function assets() {
  return `<link rel="stylesheet" href="/css/trial.css?v=${version}">
  <script defer src="/js/create-session.js?v=${version}"></script>
  <script defer src="/js/trial.js?v=${version}"></script>`
}

function preview(lang, mode = 'guide') {
  const audio = mode === 'audio'
  const t = words[lang]
  const labels = mode === 'home' ? words : { [lang]: t }
  return `<script type="application/json" id="trial-labels">${JSON.stringify(labels).replaceAll('<', '\\u003c')}</script>
  ${audio ? '' : `<button type="button" class="trial-open" aria-haspopup="dialog" hidden>${t.open}</button>`}
  <${audio ? 'section hidden' : 'dialog'} class="trial" aria-labelledby="trial-heading">
  <div class="trial-top"><strong id="trial-heading" data-word="${audio ? 'audioTitle' : 'open'}"></strong>
  ${audio ? '' : '<button type="button" class="trial-close" data-word="close"></button>'}</div>
  <div class="trial-track" aria-hidden="true"><i></i></div>
  <div class="trial-controls">
  <label><span data-word="speed"></span><input type="range" min="1" max="9" value="4"></label>
  <label><span data-word="direction"></span><select><option data-word="horizontal"></option><option data-word="vertical"></option></select></label>
  <label><span data-word="color"></span><input type="color" value="#60a5fa"></label>
  <label><input type="checkbox" ${audio ? 'checked' : ''}><span data-word="stereo"></span></label>
  </div>
  <p data-word="hint"></p><p role="status"></p>
  <button type="button" class="trial-play" data-word="play"></button>
  ${audio ? '' : '<button type="button" class="trial-create" data-word="create"></button>'}
  </${audio ? 'section' : 'dialog'}>`
}
module.exports = { assets, preview, words }
