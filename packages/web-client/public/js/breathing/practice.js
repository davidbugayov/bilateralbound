/* global BreathingEngine, breathingPatterns, practicePanels, practiceAudio */
'use strict'
;(async () => {
  await window.telegramReady
  const el = (id) => document.getElementById(id)
  const copy = JSON.parse(el('breath-copy').textContent)
  const tg = window.Telegram?.WebApp
  const query = new URLSearchParams(location.search)
  if (tg) {
    tg.ready()
    tg.expand()
  }
  let opened = false
  function track(action) {
    if (
      tg ||
      query.has('client') ||
      window.CookieConsent?.getConsent() !== 'accepted'
    )
      return
    if (action === 'opened' && opened) return
    opened = true
    window.dispatchEvent(
      new CustomEvent('bb_metrika_feature_used', {
        detail: { feature: 'breathing', action, site: location.hostname }
      })
    )
  }
  window.addEventListener('bb_cookie_consent_accepted', () => track('opened'))
  if (!window.MetrikaEvents && document.readyState !== 'complete')
    document.addEventListener('DOMContentLoaded', () => track('opened'), {
      once: true
    })
  else track('opened')
  const names = ['4–7–8', copy.box, copy.equal, copy.long, copy.custom]
  const phases = [copy.inhale, copy.hold, copy.exhale, copy.hold]
  const format = new Intl.NumberFormat(document.documentElement.lang)
  const methods = Object.keys(breathingPatterns).concat('custom')
  const key =
    'calmflow.settings.v1' +
    (tg?.initDataUnsafe?.user?.id ? '.' + tg.initDataUnsafe.user.id : '')
  let saved = {}
  try {
    saved = JSON.parse(localStorage.getItem(key)) || {}
  } catch {
    /* Storage may be disabled. */
  }
  const options = {
    custom: [4, 0, 6, 0],
    favorites: [],
    cycles: {},
    cues: saved.sound === undefined ? 45 : saved.sound ? 60 : 0,
    background: 45,
    track: '',
    history: [],
    theme: 'auto',
    language: undefined,
    haptic: false,
    last: undefined,
    device: undefined,
    epoch: undefined,
    sync: undefined
  }
  for (const setting of Object.keys(options)) {
    if (Object.hasOwn(saved.options || {}, setting))
      options[setting] = saved.options[setting]
  }
  const telegramLanguage =
    tg?.initDataUnsafe?.user?.language_code?.split('-')[0]
  const preferred =
    options.language ||
    (query.has('mini') && !query.has('lang') ? telegramLanguage : null)
  if (
    (tg || !query.has('lang')) &&
    Object.hasOwn(copy.languages, preferred) &&
    preferred !== document.documentElement.lang
  ) {
    query.set('lang', preferred)
    location.replace(location.pathname + '?' + query + location.hash)
    return
  }
  const requested = new URLSearchParams(location.search).get('technique')
  let method = [requested, saved.method, '478'].find((m) => methods.includes(m))
  let short = saved.short === true
  const presets = [1, 3, 5, 10]
  const minutes = {}
  for (const m of methods) {
    const value = saved.minutes?.[m]
    if (
      Number.isInteger(value) &&
      value >= 1 &&
      value <= BreathingEngine.maxMinutes
    ) {
      minutes[m] = value
      continue
    }
    // Older versions stored a preset index. For 4–7–8 it represented cycles.
    const index = saved.choices?.[m] ?? 1
    minutes[m] = presets[index] || 3
    if (m === '478') options.cycles[m] ??= [2, 4, 6, 8][index] || 4
  }
  let engine, frame, started, previousPhase, lock
  let state = 'ready'
  let elapsed = 0

  function save() {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ method, short, minutes, options })
      )
    } catch {
      /* Keep the in-memory settings. */
    }
  }
  function clock(ms) {
    const seconds = Math.ceil(ms / 1000)
    return (
      Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
    )
  }
  function label(id, text) {
    if (el(id).textContent !== text) el(id).textContent = text
  }
  for (let i = 0; i < 10; i++) {
    const petal = document.createElementNS(
      'http://www.w3.org/2000/svg',
      'ellipse'
    )
    for (const [attr, value] of Object.entries({
      cx: 100,
      cy: 76,
      rx: 46,
      ry: 65,
      transform: 'rotate(' + i * 36 + ' 100 100)',
      fill: '#428aff',
      'fill-opacity': 0.047,
      stroke: '#94d5ff',
      'stroke-opacity': 0.31,
      'stroke-width': 0.7
    }))
      petal.setAttribute(attr, value)
    el('flower').append(petal)
  }
  const flower = el('flower')
  const halo = flower.cloneNode(true)
  halo.id = 'halo'
  flower.before(halo)
  function bloom(expansion) {
    const t = (1 - Math.cos(Math.PI * expansion)) / 2
    flower.style.transform =
      'scale(' + (0.62 + 0.38 * t) + ') rotate(' + 30 * t + 'deg)'
    halo.style.transform =
      'scale(' + (0.78 + 0.21 * t) + ') rotate(' + (18 - 24 * t) + 'deg)'
  }
  function button(parent, action) {
    const b = document.createElement('button')
    b.onclick = () => {
      action()
      state = 'ready'
      save()
      setup()
    }
    el(parent).append(b)
    return b
  }
  const tabs = methods.map((m, i) => {
    const b = button('methods', () => {
      method = m
      if (m === 'custom') panels.open('custom')
    })
    const rhythm = document.createElement('span')
    rhythm.textContent = (breathingPatterns[m] || options.custom)
      .filter(Boolean)
      .join(' · ')
    b.append(rhythm, i === 0 ? copy.withHold : names[i])
    return b
  })
  function selectMinutes(value) {
    delete options.cycles[method]
    minutes[method] = value
  }
  const durations = presets.map((value) =>
    button('durations', () => selectMinutes(value))
  )
  const more = document.createElement('button')
  more.id = 'moreTime'
  more.onclick = el('editTime').onclick = () => panels.open('timer')
  more.setAttribute('aria-haspopup', 'dialog')
  el('durations').append(more)
  el('pace').onclick = () => {
    short = !short
    state = 'ready'
    save()
    setup()
  }
  function setup() {
    const beat = short ? 750 : 1000
    const done = state === 'done'
    engine = new BreathingEngine(method, beat, {
      minutes: minutes[method],
      custom: options.custom,
      cycles: options.cycles[method]
    })
    tabs[4].firstChild.textContent = options.custom.join(' · ')
    el('favorite').hidden = el('shortcuts').hidden = false
    el('menu').hidden = false
    el('sections').hidden = false
    panels.shortcuts()
    tabs.forEach((b, i) =>
      b.setAttribute('aria-pressed', methods[i] === method)
    )
    const selected = options.cycles[method]
      ? presets.find((n) => engine.cyclesFor(n) === engine.cycles)
      : minutes[method]
    durations.forEach((b, i) => {
      b.textContent = presets[i] + ' ' + copy.unit
      b.setAttribute('aria-pressed', selected === presets[i])
    })
    const other = selected && !presets.includes(selected)
    more.textContent = other ? selected + ' ' + copy.unit : '•••'
    more.setAttribute('aria-pressed', Boolean(other))
    more.setAttribute(
      'aria-label',
      copy.timer + ' · 1–' + BreathingEngine.maxMinutes + ' ' + copy.unit
    )
    el('editTime').setAttribute(
      'aria-label',
      copy.timer + ' · ' + clock(engine.duration)
    )
    el('editTime').hidden = false
    label('timerLabel', copy.timer)
    label(
      'pace',
      copy.beat +
        ' · ' +
        (short ? format.format(0.75) + ' ' + copy.second : '1 ' + copy.second) +
        ' ⇄'
    )
    label('phase', done ? copy.complete : names[methods.indexOf(method)])
    label('count', clock(engine.duration))
    label(
      'pattern',
      engine.pattern
        .map((n, i) => (n ? phases[i] + '\u00a0' + n : ''))
        .filter(Boolean)
        .join(' · ')
    )
    label(
      'summary',
      (done ? copy.complete + ' · ' : '') + copy.cycles + ': ' + engine.cycles
    )
    label('startBtn', done ? copy.repeat : copy.start)
    label(
      'hint',
      method === '478'
        ? copy.guide
        : method === 'equal'
          ? copy.butterfly + ' · ' + copy.instruction
          : copy.gentle
    )
    el('timerSettings').hidden = el('settings').hidden = false
    el('stop').hidden = true
    bloom(1)
    el('progress').style.strokeDashoffset = done ? 0 : 1
  }
  const audio = practiceAudio(options, (status) => {
    const message = status ? copy.mixer[status] : ''
    if (el('audioStatus')) label('audioStatus', message)
    if (state === 'running' && status !== 'loading')
      label('hint', message || copy.safety)
  })
  function showSound() {
    el('sound').classList.toggle(
      'audible',
      Boolean(options.cues || (options.track && options.background))
    )
    el('sound').querySelector('span').textContent = copy.sound
  }
  const remaining = () =>
    state === 'running'
      ? (engine.duration - (performance.now() - started)) / 1000
      : 15
  function changeSound(restart = false, enableCues = false) {
    if (enableCues && state === 'running' && elapsed >= 0) {
      audio.guide(engine.at(elapsed))
    }
    showSound()
    save()
    if (restart) audio.play(remaining)
    else audio.setLevel()
  }
  el('sound').onclick = () => {
    const ctx = audio.unlock()
    if (state === 'running' && ctx && ctx.state !== 'running')
      audio.play(remaining)
    panels.open('sound')
  }
  el('sheet').addEventListener('close', () => {
    if (state !== 'running') audio.stop()
  })
  function backgrounded() {
    if (state === 'running') pause()
    else audio.stop()
  }
  async function keepAwake() {
    if (!navigator.wakeLock) return
    try {
      const screenLock = await navigator.wakeLock.request('screen')
      if (state === 'running' && !lock) lock = screenLock
      else await screenLock.release()
    } catch {
      /* Low battery or browser policy can prevent a wake lock. */
    }
  }
  function release() {
    audio.stop()
    cancelAnimationFrame(frame)
    lock?.release().catch(() => {})
    lock = null
  }
  function finish(done) {
    release()
    state = done ? 'done' : 'ready'
    elapsed = 0
    if (done) {
      track('completed')
      panels.record(method, engine.duration)
      save()
    }
    setup()
    if (done) audio.tone(660)
  }
  function tick() {
    elapsed = performance.now() - started
    if (elapsed < 0) {
      label('phase', copy.prepare)
      label('count', String(Math.ceil(-elapsed / 1000)))
      frame = requestAnimationFrame(tick)
      return
    }
    const current = engine.at(elapsed)
    if (current.done) {
      finish(true)
      return
    }
    if (current.phase !== previousPhase) {
      previousPhase = current.phase
      label('phase', phases[current.phase])
      if (options.haptic && tg?.isVersionAtLeast('6.1'))
        tg.HapticFeedback.impactOccurred('light')
      audio.guide(current)
    }
    label('count', String(current.count))
    label(
      'summary',
      copy.cycle +
        ' ' +
        (current.completed + 1) +
        ' / ' +
        engine.cycles +
        ' · ' +
        clock(engine.duration - elapsed)
    )
    el('progress').style.strokeDashoffset = 1 - elapsed / engine.duration
    audio.breathe(current.expansion)
    bloom(current.expansion)
    frame = requestAnimationFrame(tick)
  }
  function pause() {
    elapsed = performance.now() - started
    if (elapsed >= engine.duration) {
      finish(true)
      return
    }
    release()
    state = 'paused'
    label('phase', copy.pause)
    label('count', clock(engine.duration - elapsed))
    label('startBtn', copy.resume)
  }
  el('startBtn').onclick = () => {
    if (state === 'running') {
      pause()
      return
    }
    if (state !== 'paused') {
      elapsed = -3000
      options.last = {
        method,
        short,
        minutes: minutes[method],
        cycles: options.cycles[method],
        custom: options.custom.slice()
      }
      save()
      track('started')
      if (!tg && window.CookieConsent?.getConsent() === 'accepted')
        window.dispatchEvent(
          new CustomEvent('bb_metrika_breathing_started', {
            detail: { minutes: engine.duration / 60000 }
          })
        )
    }
    if (options.cues || options.track) audio.unlock()
    state = 'running'
    started = performance.now() - elapsed
    previousPhase = null
    el('favorite').hidden = el('shortcuts').hidden = true
    el('menu').hidden = true
    el('sections').hidden = true
    el('timerSettings').hidden = el('settings').hidden = true
    el('editTime').hidden = true
    el('practice').scrollIntoView()
    el('stop').hidden = false
    label('stop', copy.stop)
    label('startBtn', copy.pause)
    label('hint', copy.safety)
    audio.play(remaining)
    keepAwake()
    tick()
  }
  el('stop').onclick = () => finish(false)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) backgrounded()
  })
  window.addEventListener('pagehide', backgrounded)
  const panels = practicePanels({
    audio,
    changeSound,
    get inSession() {
      return state === 'running' || state === 'paused'
    },
    get running() {
      return state === 'running'
    },
    copy,
    options,
    methods,
    names,
    tg,
    save,
    clock,
    maxMinutes: BreathingEngine.maxMinutes,
    selectMinutes,
    get current() {
      return {
        method,
        engine,
        minutes: options.cycles[method] ? null : minutes[method]
      }
    },
    refresh() {
      state = 'ready'
      save()
      setup()
    },
    run(m, last) {
      method = m
      if (last) {
        short = last.short
        minutes[m] = last.minutes || presets[last.choice] || 3
        options.cycles[m] =
          last.cycles ||
          (!last.minutes && m === '478' ? [2, 4, 6, 8][last.choice] : undefined)
        if (m === 'custom') options.custom = last.custom.slice()
      }
      setup()
      el('startBtn').click()
    }
  })
  tg?.onEvent('deactivated', backgrounded)
  tg?.BackButton.onClick(() => {
    if (el('sheet').open) el('sheet').close()
    else if (state === 'running' || state === 'paused') finish(false)
    else tg.close()
  })
  if (tg?.isVersionAtLeast('6.1')) tg.BackButton.show()
  showSound()
  setup()
  if (query.get('go') === '1' && methods.includes(requested))
    el('startBtn').click()
  else panels.open(query.get('view'))
})()
