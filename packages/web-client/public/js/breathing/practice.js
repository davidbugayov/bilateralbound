/* global sleepSoftCues, bodyScanCues, sleepRainCues, BreathingEngine, breathingPatterns, practicePanels, practiceAudio */
'use strict'
;(async () => {
  const install = document.getElementById('installPractice')
  if (
    !window.telegramReady &&
    !window.matchMedia('(display-mode: standalone)').matches
  ) {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault()
      install.hidden = false
      install.onclick = () => {
        install.hidden = true
        install.onclick = null
        event.prompt()
      }
    })
    window.addEventListener('appinstalled', () => {
      install.hidden = true
      install.onclick = null
    })
  }
  await window.telegramReady
  const el = (id) => document.getElementById(id)
  const copy = JSON.parse(el('breath-copy').textContent)
  // During a rolling release the server may still have the previous locales in memory.
  if (!copy.voiceOnly) {
    delete copy.guides.shavasanaGuide
    try {
      const lang = document.documentElement.lang
      const response = await fetch('/locales/' + lang + '/common.json', {
        cache: 'no-store'
      })
      if (response.ok) {
        const { breathing } = await response.json()
        if (breathing?.guides?.night) Object.assign(copy, breathing)
      }
    } catch {
      // Keep the embedded translations offline.
    }
  }
  const tg = window.Telegram?.WebApp
  const query = new URLSearchParams(location.search)
  if (tg) {
    tg.ready()
    tg.expand()
  }
  const opened = new Set()
  function trackPractice(action) {
    if (
      tg ||
      query.has('client') ||
      window.CookieConsent?.getConsent() !== 'accepted'
    )
      return
    const feature = courses.includes(method) ? 'meditation' : 'breathing'
    if (action === 'opened' && opened.has(feature)) return
    opened.add(feature)
    window.dispatchEvent(
      new CustomEvent('bb_metrika_feature_used', {
        detail: { feature, action, site: location.hostname }
      })
    )
  }
  const phases = [copy.inhale, copy.hold, copy.exhale, copy.hold]
  const format = new Intl.NumberFormat(document.documentElement.lang)
  const courses = Object.keys(copy.guides)
  const methods = Object.keys(breathingPatterns).concat('custom', courses)
  const names = methods.map((m) => (m === '478' ? '4–7–8' : copy[m]))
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
    sequence: [],
    autoDownload: false,
    cycles: {},
    fitTime: {},
    cues: saved.sound === undefined ? 45 : saved.sound ? 60 : 0,
    meditationCues: saved.options?.cues ?? 45,
    background: 45,
    track: '',
    history: [],
    theme: 'auto',
    language: undefined,
    haptic: false,
    narrator: 'male',
    voiceOnly: false,
    rainMix: { track: '', background: 35 },
    nightMix: { track: 'waves', background: 35 },
    narrated: true,
    speed: 1,

    rhythm: 'moderate',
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
    navigator.onLine &&
    preferred !== document.documentElement.lang &&
    query.get('lang') !== preferred
  ) {
    query.set('lang', preferred)
    location.replace(location.pathname + '?' + query + location.hash)
    return
  }
  const currentMethod = (m) => (m === 'shavasanaGuide' ? 'shavasana' : m)
  options.favorites = [...new Set(options.favorites.map(currentMethod))].filter(
    (m) => methods.includes(m)
  )
  if (options.last) options.last.method = currentMethod(options.last.method)
  if (options.narrator !== 'female') options.narrator = 'male'
  const requested = currentMethod(query.get('technique'))
  let method = [requested, currentMethod(saved.method), '478'].find((m) =>
    methods.includes(m)
  )
  window.addEventListener('bb_cookie_consent_accepted', () =>
    trackPractice('opened')
  )
  if (!window.MetrikaEvents && document.readyState !== 'complete')
    document.addEventListener(
      'DOMContentLoaded',
      () => trackPractice('opened'),
      {
        once: true
      }
    )
  else trackPractice('opened')
  const recordings = {
    bodyScan: {
      get file() {
        return options.narrator === 'male' ? 'body-scan-male' : 'body-scan-soft'
      },
      duration: 837000,
      cues: bodyScanCues
    },
    get sleepRain() {
      return options.voiceOnly
        ? { file: 'sleep-soft', duration: 1140000, cues: sleepSoftCues }
        : { file: 'sleep-rain', duration: 1140000, cues: sleepRainCues }
    }
  }
  const dryVoice = () =>
    method === 'sleepRain' && options.voiceOnly && options.narrated
  const silentMix = { track: '', background: 0 }
  const sleep = () => method === 'night' || method === 'sleepRain'
  const mix = (m = method) => {
    if (m === 'sleepRain')
      return options.voiceOnly && options.narrated ? silentMix : options.rainMix
    return m === 'night' ? options.nightMix : options
  }
  const storyMs = 600000
  let ambientOnly = false
  let short = saved.short === true
  const presets = [1, 3, 5, 10]
  const rhythms = Object.keys(BreathingEngine.rhythms)
  if (!rhythms.includes(options.rhythm)) options.rhythm = 'moderate'
  function durationsForMethod() {
    if (method === 'night') return [10, 20, 30, 60]
    if (method === 'shavasana') return [3, 5, 10, 20]
    return method === 'belly' ? [1, 2, 3, 5] : presets
  }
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
    minutes[m] =
      m === 'night' ? 30 : m === 'shavasana' ? 20 : presets[index] || 3
    if (m === '478') options.cycles[m] ??= [2, 4, 6, 8][index] || 4
  }
  let engine, frame, started, previousPhase, lock
  let state = 'ready'
  let elapsed = 0

  let refreshDownloads
  function save() {
    refreshDownloads?.()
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
  const orb = el('orb')
  function breatheOrb(expansion, turns) {
    const size = 0.39 + (0.61 * (1 - Math.cos(Math.PI * expansion))) / 2
    orb.style.transform = 'rotate(' + turns + 'turn) scale(' + size + ')'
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
  const voice = el('voice')
  const recording = el('recording')
  const seek = el('seek')
  const speed = el('speed')
  const transcript = el('transcript')
  const rates = [0.75, 0.9, 1, 1.1, 1.25, 1.5]
  if (!rates.includes(options.speed)) options.speed = 1
  for (const rate of rates) {
    const option = document.createElement('option')
    option.value = rate
    option.textContent = format.format(rate) + '×'
    speed.append(option)
  }
  speed.value = options.speed
  speed.setAttribute('aria-label', copy.speed)
  seek.setAttribute('aria-label', copy.position)
  transcript.querySelector('summary').textContent = copy.transcript + ' · RU'
  transcript.ontoggle = () => {
    const list = transcript.querySelector('div')
    if (!transcript.open || list.childElementCount) return
    for (const [seconds, text] of recordings[method].cues) {
      const line = document.createElement('p')
      line.textContent = clock(Math.floor(seconds) * 1000) + '  ' + text
      list.append(line)
    }
  }
  const rate = () => (engine.steps && method !== 'night' ? options.speed : 1)
  const mediaActive = () => narrated() && !ambientOnly
  let practiced = 0
  function updatePosition() {
    const next = position()
    if (engine.steps)
      practiced +=
        Math.max(0, Math.min(engine.duration, next) - elapsed) / rate()
    elapsed = next
  }
  function showProgress() {
    const seconds = Math.floor(elapsed / 1000)
    const total = engine.duration / 1000
    if (Number(seek.max) !== total) seek.max = total
    seek.value = elapsed / 1000
    const time = clock(seconds * 1000)
    if (
      el('played').textContent === time &&
      el('length').textContent === clock(engine.duration)
    )
      return
    label('played', time)
    label('length', clock(engine.duration))
    seek.setAttribute('aria-valuetext', time + ' / ' + clock(engine.duration))
  }
  function moveTo(ms) {
    elapsed = ms
    if (mediaActive()) recording.currentTime = ms / 1000
    else started = performance.now() - ms / rate()
  }
  seek.oninput = () => {
    const ms = Number(seek.value) * 1000
    if (state === 'running') updatePosition()
    if (method === 'night' && narrated()) {
      ambientOnly = ms >= storyMs
      if (ambientOnly) recording.pause()
      else if (state === 'running' && recording.paused) playRecording()
    }
    moveTo(ms)
    previousPhase = null
    showProgress()
    const current = engine.at(ms)
    if (!current.done)
      label('pattern', ambientOnly ? copy.ambientOnly : current.prompt)
  }
  seek.onchange = () => {
    if (state !== 'running' && state !== 'paused') return
    if (elapsed >= engine.duration) finish(true)
    else if (state === 'running') audio.play(remaining)
  }
  speed.onchange = () => {
    if (state === 'running') updatePosition()
    options.speed = Number(speed.value)
    if (mediaActive()) recording.playbackRate = rate()
    else moveTo(elapsed)
    save()
    if (state === 'running') audio.play(remaining)
  }
  function hasRecording() {
    if (recordings[method]) return true
    return (
      courses.includes(method) &&
      (method === 'night' || durationsForMethod().includes(minutes[method]))
    )
  }
  function narrated() {
    return hasRecording() && options.narrated
  }
  function position() {
    return mediaActive()
      ? recording.currentTime * 1000
      : (performance.now() - started) * rate()
  }
  function playbackError() {
    if (state !== 'running' || !narrated()) return
    pause()
    label('hint', copy.recordingError || copy.mixer.unavailable)
  }
  recording.onloadedmetadata = () => {
    if (
      mediaActive() &&
      method !== 'night' &&
      Number.isFinite(recording.duration)
    ) {
      engine.duration = Math.round(recording.duration * 1000)
      showProgress()
    }
  }
  recording.onerror = playbackError
  recording.onended = () => {
    if (state !== 'running' || !mediaActive() || !recording.ended) return
    updatePosition()
    if (method === 'night' && engine.duration > storyMs) {
      ambientOnly = true
      started = performance.now() - storyMs
      label('pattern', mix().track ? copy.ambientOnly : copy.night)
    } else finish(true)
  }
  recording.onwaiting = () => {
    if (state === 'running' && narrated()) label('hint', copy.mixer.loading)
  }
  recording.onplaying = () => {
    if (state === 'running' && narrated()) label('hint', copy.safety)
  }
  function recordingFile(m) {
    if (recordings[m]) return recordings[m].file + '.m4a'
    return (
      m +
      (options.narrator === 'male' ? '-male' : '') +
      '-' +
      (m === 'night' ? 10 : minutes[m]) +
      '.m4a'
    )
  }
  let loadingRecording
  async function playRecording() {
    try {
      if (recording.error || !recording.src) {
        loadingRecording?.abort()
        const request = new window.AbortController()
        loadingRecording = request
        label('hint', copy.mixer.loading)
        const bytes = await window.practiceVault.load(
          recordingFile(method),
          null,
          request.signal
        )
        if (request.signal.aborted || state !== 'running') return
        if (recording.src) window.URL.revokeObjectURL(recording.src)
        recording.src = window.URL.createObjectURL(
          new window.Blob([bytes], { type: 'audio/mp4' })
        )
        recording.currentTime = elapsed / 1000
      }
      recording.playbackRate = rate()
      await recording.play()
    } catch (error) {
      if (error.name !== 'AbortError') playbackError()
    }
  }
  function setNarration(enabled) {
    options.narrated = enabled
    if (enabled && !hasRecording())
      selectMinutes(method === 'shavasana' ? 20 : 3)
    state = 'ready'
    setup()
    save()
  }
  voice.onchange = () => setNarration(voice.checked)
  const editions = ['withRain', 'voiceOnly']
  for (const id of editions) {
    label(id, copy[id])
    el(id).onclick = () => {
      options.voiceOnly = id === 'voiceOnly'
      setNarration(true)
    }
  }
  const narrators = ['male', 'female']
  for (const id of narrators) {
    label(id, copy[id] || (id === 'male' ? '♂' : '♀'))
    el(id).onclick = () => {
      options.narrator = id
      setNarration(true)
    }
  }
  const sounds = ['waves', 'rain', 'forest', ''].map((track) => {
    const b = button('nightSounds', () => {
      options.nightMix.track = track
      if (track && !options.nightMix.background)
        options.nightMix.background = 35
    })
    b.dataset.scene = track
    b.textContent = copy.mixer[track || 'none']
    return b
  })
  el('withHold').setAttribute('aria-label', '4–7–8 · ' + copy.withHold)
  el('withHold').onclick = () => selectMethod('478')
  label('meditations', copy.meditations)
  function selectMethod(value) {
    method = value
    state = 'ready'
    save()
    setup()
  }
  const catalogs = { rhythms: 'methods', meditations: 'courses' }
  function showCatalog(active) {
    for (const [trigger, list] of Object.entries(catalogs)) {
      el(list).hidden = active !== trigger
      el(trigger).setAttribute('aria-expanded', active === trigger)
    }
  }
  for (const [trigger, list] of Object.entries(catalogs)) {
    el(trigger).onclick = () => showCatalog(el(list).hidden ? trigger : null)
  }
  el('practice').addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || el('sheet').open) return
    const trigger = el('practiceModes').querySelector('[aria-expanded="true"]')
    if (trigger) {
      showCatalog(null)
      trigger.focus()
    }
  })
  const tabs = methods.map((m, i) => {
    const meditation = courses.includes(m)
    const b = button(meditation ? 'courses' : 'methods', () => {
      method = m
      el(meditation ? 'meditations' : 'rhythms').focus()
      if (m === 'custom') panels.open('custom')
    })
    if (meditation) {
      b.textContent = names[i]
      b.dataset.course = m
      return b
    }
    if (m === 'belly') b.id = 'breaths'
    const rhythm = document.createElement('span')
    rhythm.textContent = (breathingPatterns[m] || options.custom)
      .filter(Boolean)
      .join(' · ')
    b.append(rhythm, i === 0 ? copy.withHold : names[i])
    return b
  })
  const album = document.createElement('button')
  album.id = 'album'
  album.textContent = '♫  ' + copy.bilateral
  album.setAttribute('aria-haspopup', 'dialog')
  album.onclick = () => panels.open('bilateral')
  el('courses').append(album)
  function selectMinutes(value) {
    delete options.cycles[method]
    minutes[method] = value
  }
  const durations = presets.map((_, i) =>
    button('durations', () => selectMinutes(durationsForMethod()[i]))
  )
  const more = document.createElement('button')
  more.id = 'moreTime'
  more.onclick = () => panels.open('timer')
  more.setAttribute('aria-haspopup', 'dialog')
  el('durations').append(more)
  const rhythmSelect = el('rhythm')
  rhythmSelect.setAttribute('aria-label', copy.belly + ' · ' + copy.beat)
  for (const rhythm of rhythms) {
    const option = document.createElement('option')
    option.value = rhythm
    const rate = 30000 / BreathingEngine.rhythms[rhythm]
    const formatted = new Intl.NumberFormat(document.documentElement.lang, {
      maximumFractionDigits: 1
    }).format(rate)
    option.textContent =
      copy[rhythm] + ' · ' + formatted + ' ' + (copy.breathsPerMinute || '/min')
    rhythmSelect.append(option)
  }
  rhythmSelect.onchange = () => {
    options.rhythm = rhythmSelect.value
    state = 'ready'
    save()
    setup()
  }
  el('pace').onclick = () => {
    short = !short
    state = 'ready'
    save()
    setup()
  }
  const homeLink = document.querySelector('.home-link')
  const practiceBack = el('practiceBack')
  practiceBack.textContent = '← ' + copy.back
  function setup() {
    el('offline').hidden = !copy.offline
    homeLink.hidden = false
    practiceBack.hidden = true
    if (window.MetrikaEvents) trackPractice('opened')
    const belly = method === 'belly'
    const meditation = courses.includes(method)
    el('practice').classList.toggle('meditating', meditation)
    el('practiceModes').hidden = false
    el('withHold').setAttribute('aria-pressed', method === '478')
    el('rhythms').setAttribute('aria-pressed', !meditation && method !== '478')
    el('meditations').setAttribute('aria-pressed', meditation)
    showCatalog(null)
    el('quickStart').hidden = meditation
    const night = method === 'night'
    const track = recordings[method]
    el('player').hidden = true
    el('count').hidden = false
    el('pattern').removeAttribute('lang')
    transcript.hidden = !track
    transcript.querySelector('div').replaceChildren()
    transcript.open = false
    el('durations').hidden = Boolean(track)
    el('timerLabel').hidden = Boolean(track)
    if (meditation && !night && !track && !hasRecording())
      minutes[method] = method === 'shavasana' ? 20 : 3
    if (night && !durationsForMethod().includes(minutes[method]))
      minutes[method] = 30
    el('practice').classList.toggle('night', sleep())
    el('nightSounds').hidden = !night
    sounds.forEach((b) =>
      b.setAttribute('aria-pressed', b.dataset.scene === options.nightMix.track)
    )
    el('narration').hidden = el('voices').hidden = !meditation
    if (method === 'sleepRain') el('voices').hidden = true
    el('sleepVoices').hidden = method !== 'sleepRain'
    el('sound').hidden = dryVoice()
    for (const id of editions)
      el(id).setAttribute(
        'aria-pressed',
        narrated() && options.voiceOnly === (id === 'voiceOnly')
      )
    voice.checked = narrated()
    for (const id of narrators)
      el(id).setAttribute('aria-pressed', narrated() && options.narrator === id)
    label(
      'voiceLabel',
      copy.voice +
        ' · RU' +
        (hasRecording()
          ? ''
          : ' · ' + (method === 'shavasana' ? 20 : 3) + ' ' + copy.unit)
    )
    const choices = durationsForMethod()
    const beat = short ? 750 : 1000
    const done = state === 'done'
    engine = meditation
      ? new BreathingEngine.Meditation(
          copy.guides[method],
          minutes[method],
          method
        )
      : new BreathingEngine(method, beat, {
          minutes: minutes[method],
          custom: options.custom,
          rhythm: options.rhythm,
          fitTime: options.fitTime[method],
          cycles: options.cycles[method]
        })
    if (track) {
      engine.duration = track.duration
      engine.starts = track.cues.map(([seconds]) => Math.round(seconds * 1000))
      engine.steps = track.cues.map(([, text]) => text)
      if (engine.starts[0] > 0) {
        engine.starts.unshift(0)
        engine.steps.unshift('')
      }
    }
    showSound()
    tabs[methods.indexOf('belly')].firstChild.textContent = copy[options.rhythm]
    tabs[methods.indexOf('custom')].firstChild.textContent =
      options.custom.join(' · ')
    el('favorite').hidden = false
    el('menu').hidden = false
    el('sections').hidden = false
    panels.shortcuts()
    tabs.forEach((b, i) =>
      b.setAttribute('aria-pressed', methods[i] === method)
    )
    const selected =
      !meditation && options.cycles[method]
        ? choices.find((n) => engine.cyclesFor(n) === engine.cycles)
        : minutes[method]
    durations.forEach((b, i) => {
      const duration = choices[i] * 60000
      const actual = meditation
        ? duration
        : engine.cyclesFor(choices[i]) * engine.cycle
      b.textContent = meditation ? choices[i] + ' ' + copy.unit : clock(actual)
      b.setAttribute('aria-pressed', selected === choices[i])
    })
    const other = selected && !choices.includes(selected)
    more.textContent = other ? clock(engine.duration) : '•••'
    more.setAttribute('aria-pressed', Boolean(other))
    more.setAttribute(
      'aria-label',
      copy.timer + ' · 1–' + BreathingEngine.maxMinutes + ' ' + copy.unit
    )
    more.hidden = meditation
    label(
      'timerLabel',
      night ? copy.sleepTimer : meditation ? copy.version : copy.timer
    )
    const durationHint = el('durationHint')
    durationHint.hidden = !night && method !== 'shavasana'
    durationHint.textContent = night
      ? narrated()
        ? copy.nightHint
        : copy.nightBackgroundHint
      : method === 'shavasana'
        ? copy.lakeHint
        : ''
    rhythmSelect.hidden = !belly
    rhythmSelect.value = options.rhythm
    el('pace').hidden = belly || meditation
    label(
      'pace',
      copy.beat +
        ' · ' +
        (short ? format.format(0.75) + ' ' + copy.second : '1 ' + copy.second) +
        ' ⇄'
    )
    label('phase', done ? copy.complete : names[methods.indexOf(method)])
    label('count', clock(engine.duration))
    let pattern
    if (track && !narrated()) pattern = copy.textOnly
    else if (method === 'bodyScan') pattern = copy.bodyIntro
    else if (dryVoice()) pattern = copy.softDescription
    else if (meditation) pattern = copy.guides[method][0]
    else if (belly) pattern = copy.bellyGuide
    else
      pattern = engine.pattern
        .map((n, i) => (n ? phases[i] + '\u00a0' + n : ''))
        .filter(Boolean)
        .join(' · ')
    label('pattern', done ? copy.done : pattern)
    label(
      'summary',
      done
        ? copy.today + ': ' + clock(panels.today())
        : meditation
          ? ''
          : copy.cycles + ': ' + engine.cycles
    )
    label('startBtn', done ? copy.repeat : copy.start)
    label(
      'hint',
      meditation
        ? ''
        : method === '478'
          ? copy.guide
          : method === 'equal'
            ? copy.butterfly + ' · ' + copy.instruction
            : copy.gentle
    )
    el('timerSettings').hidden = el('settings').hidden = false
    refreshDownloads?.()
    el('stop').hidden = true
    breatheOrb(0.75, 0)
  }
  const cueKey = () => (courses.includes(method) ? 'meditationCues' : 'cues')
  const audio = practiceAudio(options, mix, cueKey, (status) => {
    const message = status ? copy.mixer[status] : ''
    if (el('audioStatus')) label('audioStatus', message)
    if (state === 'running' && status !== 'loading')
      label('hint', message || copy.safety)
  })
  function showSound() {
    el('sound').classList.toggle(
      'audible',
      Boolean(
        narrated() ||
        (!sleep() && options[cueKey()]) ||
        (mix().track && mix().background)
      )
    )
    el('sound').querySelector('span').textContent = copy.sound
  }
  const remaining = () =>
    state === 'running' ? (engine.duration - position()) / 1000 / rate() : 15
  function changeSound(restart = false, resumeCue = false) {
    if (!engine.steps && resumeCue && state === 'running' && elapsed >= 0) {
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
    el('practice').classList.remove('running')
    loadingRecording?.abort()
    if (narrated()) recording.pause()

    audio.stop()
    cancelAnimationFrame(frame)
    lock?.release().catch(() => {})
    lock = null
  }
  function finish(done) {
    release()
    if (recording.src) {
      window.URL.revokeObjectURL(recording.src)
      recording.removeAttribute('src')
      recording.load()
    }
    state = done ? 'done' : 'ready'
    elapsed = 0
    if (done) {
      trackPractice('completed')
      const duration = engine.steps ? Math.round(practiced) : engine.duration
      if (duration > 0) panels.record(method, duration)
      save()
    }
    if (!done) remainingSteps = []
    if (done && remainingSteps.length) return playSequence(remainingSteps)
    if (done && engine.steps) {
      elapsed = engine.duration
      showProgress()
      seek.disabled = true
      speed.hidden = true
      el('stop').hidden = true
      el('pattern').removeAttribute('lang')
      label('phase', copy.complete)
      label('pattern', copy.done)
      label('summary', copy.today + ' · ' + clock(panels.today()))
      label('startBtn', copy.repeat)
      label('hint', copy[method])
      breatheOrb(0.75, 1)
    } else setup()
    if (done && !sleep() && method !== 'bodyScan') audio.tone(660)
  }
  function tick() {
    updatePosition()
    if (elapsed < 0) {
      if (!engine.steps) breatheOrb(-elapsed / 4000, elapsed / 12000 + 0.25)
      label('phase', copy.prepare)
      label('count', String(Math.ceil(-elapsed / 1000)))
      frame = requestAnimationFrame(tick)
      return
    }
    const current = engine.at(elapsed)
    if (current.done) {
      if (mediaActive()) {
        frame = requestAnimationFrame(tick)
        return
      }
      finish(true)
      return
    }
    if (engine.steps) {
      if (current.phase !== previousPhase) {
        previousPhase = current.phase
        label('phase', copy[method])
        label(
          'pattern',
          ambientOnly && mix().track ? copy.ambientOnly : current.prompt
        )
        if (!narrated() && !sleep() && !recordings[method]) audio.tone(440)
      }
      showProgress()
      breatheOrb(0.75, elapsed / engine.duration)
      frame = requestAnimationFrame(tick)
      return
    }
    if (current.phase !== previousPhase) {
      previousPhase = current.phase
      label('phase', phases[current.phase])
      if (options.haptic) {
        if (tg?.isVersionAtLeast('6.1'))
          tg.HapticFeedback.impactOccurred('light')
        else navigator.vibrate?.(100)
      }
      audio.guide(current)
    }
    const belly = method === 'belly'
    label(
      'count',
      String(belly ? Math.ceil(current.remainingMs / 1000) : current.count)
    )
    label(
      'summary',
      belly
        ? Math.floor((100 * elapsed) / engine.duration) +
            '% · ' +
            clock(engine.duration - elapsed)
        : copy.cycle +
            ' ' +
            (current.completed + 1) +
            ' / ' +
            engine.cycles +
            ' · ' +
            clock(engine.duration - elapsed)
    )
    audio.breathe(current.expansion)
    const turn =
      current.phase < 2 ? current.expansion / 2 : 1 - current.expansion / 2
    breatheOrb(current.expansion, turn + 0.25)
    frame = requestAnimationFrame(tick)
  }
  function pause() {
    updatePosition()
    if (elapsed >= engine.duration) {
      finish(true)
      return
    }
    release()
    state = 'paused'
    label('phase', copy.pause)
    if (engine.steps) showProgress()
    else label('count', clock(engine.duration - elapsed))
    label('startBtn', copy.resume)
  }
  function focusPractice() {
    el('offline').hidden = true
    homeLink.hidden = true
    practiceBack.hidden = false
    el('favorite').hidden = el('shortcuts').hidden = true
    showCatalog(null)
    el('practiceModes').hidden = true
    el('repeatPractice').hidden = true
    el('menu').hidden = true
    el('sections').hidden = true
    el('timerSettings').hidden = el('settings').hidden = true
    el('practice').scrollIntoView()
    el('stop').hidden = state !== 'running'
  }
  el('startBtn').onclick = () => {
    if (state === 'running') {
      pause()
      return
    }
    if (state !== 'paused') {
      if (state === 'done') {
        state = 'ready'
        setup()
      }
      ambientOnly = false
      practiced = 0
      elapsed = engine.steps ? 0 : -3000
      options.last = {
        method,
        rhythm: options.rhythm,
        short,
        minutes: minutes[method],
        cycles: options.cycles[method],
        custom: options.custom.slice()
      }
      save()
      trackPractice('started')
      if (
        !courses.includes(method) &&
        !tg &&
        window.CookieConsent?.getConsent() === 'accepted'
      )
        window.dispatchEvent(
          new CustomEvent('bb_metrika_breathing_started', {
            detail: { minutes: engine.duration / 60000 }
          })
        )
    }
    if (!dryVoice() && (options[cueKey()] || mix().track)) audio.unlock()
    state = 'running'
    el('practice').classList.add('running')
    started = performance.now() - elapsed / rate()
    if (engine.steps) {
      el('count').hidden = true
      label('summary', '')
      seek.disabled = false
      el('player').hidden = false
      speed.hidden = method === 'night'
      if (recordings[method]) el('pattern').lang = 'ru'
      transcript.hidden = true
      showProgress()
    }
    previousPhase = null
    focusPractice()
    showSound()
    label('stop', copy.stop)
    label('startBtn', copy.pause)
    label('hint', copy.safety)
    if (narrated() && !ambientOnly) playRecording()
    if (engine.steps) audio.breathe(narrated() ? 0 : 1)
    audio.play(remaining)
    keepAwake()
    tick()
  }
  function returnToPracticeMenu() {
    finish(false)
    el('startBtn').focus({ preventScroll: true })
    el('actions').scrollIntoView({ block: 'nearest' })
  }
  practiceBack.onclick = el('stop').onclick = returnToPracticeMenu
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) backgrounded()
  })
  window.addEventListener('pagehide', backgrounded)
  const panels = practicePanels({
    audio,
    mix,
    currentMethod,
    cueKey,
    changeSound,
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
      state = 'ready'
      method = m
      if (last) {
        if (m === 'belly' && rhythms.includes(last.rhythm))
          options.rhythm = last.rhythm
        short = last.short
        minutes[m] = last.minutes || presets[last.choice] || 3
        options.cycles[m] =
          last.cycles ||
          (!last.minutes && m === '478' ? [2, 4, 6, 8][last.choice] : undefined)
        if (m === 'custom') options.custom = last.custom.slice()
      }
      setup()
      focusPractice()
    }
  })
  if (
    tg?.isVersionAtLeast('8.0') &&
    tg.checkHomeScreenStatus &&
    tg.addToHomeScreen
  ) {
    const shortcutKey = key + '.homeScreen'
    let installed = false
    try {
      installed = localStorage.getItem(shortcutKey) === '1'
    } catch {
      /* Storage may be disabled. */
    }
    function rememberShortcut(added) {
      installed = added
      install.hidden = added
      try {
        if (added) localStorage.setItem(shortcutKey, '1')
        else localStorage.removeItem(shortcutKey)
      } catch {
        /* Keep the status in memory. */
      }
    }
    let checkId = 0
    function checkShortcut() {
      const id = ++checkId
      tg.checkHomeScreenStatus((status) => {
        if (id !== checkId) return
        if (status === 'added' || status === 'missed')
          rememberShortcut(status === 'added')
        else install.hidden = installed || status !== 'unknown'
      })
    }
    tg.onEvent('homeScreenAdded', () => {
      checkId++
      rememberShortcut(true)
    })
    tg.onEvent('activated', checkShortcut)
    checkShortcut()
    install.onclick = () => tg.addToHomeScreen()
  }
  tg?.onEvent('deactivated', backgrounded)
  tg?.BackButton.onClick(() => {
    if (el('sheet').open) el('sheet').close()
    else if (!practiceBack.hidden) returnToPracticeMenu()
    else tg.close()
  })
  if (tg?.isVersionAtLeast('6.1')) tg.BackButton.show()
  setup()
  const stepSettings = [
    'narrated',
    'narrator',
    'voiceOnly',
    'track',
    'background',
    'nightMix',
    'rainMix',
    'rhythm',
    'custom',
    'speed',
    'cues',
    'meditationCues',
    'haptic'
  ]
  function snapshot(m = method) {
    const files = []
    if (courses.includes(m) && options.narrated) files.push(recordingFile(m))
    const sound = mix(m)
    if (sound.track && sound.background) files.push(sound.track + '.mp3')
    const settings = Object.fromEntries(
      stepSettings.map((k) => [k, options[k]])
    )
    return {
      method: m,
      minutes: minutes[m],
      short,
      time: clock(engine.duration),
      cycles: options.cycles[m],
      fitTime: options.fitTime[m],
      settings: JSON.parse(JSON.stringify(settings)),
      files
    }
  }
  let remainingSteps = []
  function playSequence(steps) {
    const [step, ...rest] = steps
    remainingSteps = rest
    method = step.method
    short = step.short
    minutes[method] = step.minutes
    options.cycles[method] = step.cycles
    options.fitTime[method] = step.fitTime
    for (const k of stepSettings)
      options[k] = JSON.parse(JSON.stringify(step.settings[k]))
    state = 'ready'
    setup()
    el('startBtn').click()
  }
  if (copy.offline)
    refreshDownloads = window.practiceDownloads({
      copy,
      options,
      save,
      snapshot,
      play: playSequence
    })
  else el('offline').hidden = true
  const quick = query.get('go') === '1' && methods.includes(requested)
  if (quick) focusPractice()
  else panels.open(query.get('view'), false)
})()
