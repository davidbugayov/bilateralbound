/* global BreathingEngine, breathingPatterns */
'use strict'
;(() => {
  const el = (id) => document.getElementById(id)
  const ru = document.documentElement.lang === 'ru'
  const tr = (r, e) => (ru ? r : e)
  const names = tr(
    ['4–7–8', 'Квадрат', 'Ровное', 'Длинный выдох'],
    ['4–7–8', 'Box', 'Balanced', 'Long exhale']
  )
  const phases = tr(
    ['Вдох', 'Задержка', 'Выдох', 'Задержка'],
    ['Inhale', 'Hold', 'Exhale', 'Hold']
  )
  const methods = Object.keys(breathingPatterns)
  const key = 'calmflow.settings.v1'
  let saved = {}
  try {
    saved = JSON.parse(localStorage.getItem(key)) || {}
  } catch {
    /* Storage may be disabled. */
  }
  const requested = new URLSearchParams(location.search).get('technique')
  let method = [requested, saved.method, '478'].find((m) => methods.includes(m))
  let short = saved.short === true
  let sound = saved.sound === true
  const choices = {}
  for (const m of methods)
    choices[m] = [0, 1, 2, 3].includes(saved.choices?.[m])
      ? saved.choices[m]
      : 1
  let engine, frame, started, previousPhase, lock, audio
  let state = 'ready'
  let elapsed = 0

  function save() {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ method, short, sound, choices })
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
      fill: '#53e8ca',
      'fill-opacity': 0.047,
      stroke: '#98ffed',
      'stroke-opacity': 0.31,
      'stroke-width': 0.7
    }))
      petal.setAttribute(attr, value)
    el('flower').append(petal)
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
    })
    const rhythm = document.createElement('span')
    rhythm.textContent = breathingPatterns[m].filter(Boolean).join(' · ')
    b.append(rhythm, i === 0 ? tr('С задержкой', 'With hold') : names[i])
    return b
  })
  const durations = [0, 1, 2, 3].map((i) =>
    button('durations', () => {
      choices[method] = i
    })
  )
  el('pace').onclick = () => {
    short = !short
    state = 'ready'
    save()
    setup()
  }
  function setup() {
    const beat = short ? 750 : 1000
    const done = state === 'done'
    engine = new BreathingEngine(method, beat, choices[method])
    tabs.forEach((b, i) =>
      b.setAttribute('aria-pressed', methods[i] === method)
    )
    durations.forEach((b, i) => {
      const option = new BreathingEngine(method, beat, i)
      b.textContent = clock(option.duration)
      b.setAttribute('aria-pressed', i === choices[method])
    })
    label('timerLabel', tr('Таймер', 'Timer'))
    label(
      'pace',
      tr('Счёт · ', 'Beat · ') +
        (short ? tr('0,75 с', '0.75 s') : tr('1 с', '1 s')) +
        ' ⇄'
    )
    label(
      'phase',
      done ? tr('Готово', 'Complete') : names[methods.indexOf(method)]
    )
    label('count', clock(engine.duration))
    label(
      'pattern',
      engine.pattern
        .map((n, i) => (n ? phases[i] + ' ' + n : ''))
        .filter(Boolean)
        .join(' · ')
    )
    label(
      'summary',
      (done ? tr('Выполнено · ', 'Completed · ') : '') +
        tr('Циклов: ', 'Cycles: ') +
        engine.cycles
    )
    label('startBtn', done ? tr('Повторить', 'Repeat') : tr('Начать', 'Start'))
    label(
      'hint',
      method === '478'
        ? tr(
            'Вдох через нос, выдох через рот. Начните с 2–4 циклов.',
            'In through your nose, out through your mouth. Start with 2–4 cycles.'
          )
        : tr(
            'Дышите спокойно, без усилия.',
            'Breathe gently, without forcing it.'
          )
    )
    el('settings').hidden = false
    el('stop').hidden = true
    el('flower').style.transform = 'scale(1)'
    el('progress').style.strokeDashoffset = done ? 0 : 1
  }
  function enableAudio() {
    if (!sound || !window.AudioContext) return
    try {
      audio ??= new window.AudioContext()
      audio.resume().catch(() => {})
    } catch {
      /* The visual timer also works without audio. */
    }
  }
  function tone(hz) {
    if (!sound || !audio) return
    const t = audio.currentTime
    const oscillator = audio.createOscillator()
    const volume = audio.createGain()
    oscillator.frequency.value = hz
    volume.gain.setValueAtTime(0, t)
    volume.gain.linearRampToValueAtTime(0.09, t + 0.04)
    volume.gain.exponentialRampToValueAtTime(0.0001, t + 0.7)
    oscillator.connect(volume).connect(audio.destination)
    oscillator.start(t)
    oscillator.stop(t + 0.75)
  }
  function showSound() {
    el('sound').setAttribute('aria-pressed', sound)
    el('sound').querySelector('span').textContent = tr('Звук', 'Sound')
  }
  el('sound').onclick = () => {
    sound = !sound
    save()
    showSound()
    enableAudio()
    if (sound) tone(440)
    else audio?.suspend().catch(() => {})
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
    cancelAnimationFrame(frame)
    lock?.release().catch(() => {})
    lock = null
  }
  function finish(done) {
    release()
    state = done ? 'done' : 'ready'
    elapsed = 0
    setup()
    if (done) tone(660)
  }
  function tick() {
    elapsed = performance.now() - started
    const current = engine.at(elapsed)
    if (current.done) {
      finish(true)
      return
    }
    if (current.phase !== previousPhase) {
      previousPhase = current.phase
      label('phase', phases[current.phase])
      tone([523, 392, 294, 392][current.phase])
    }
    label('count', String(current.count))
    label(
      'summary',
      tr('Цикл ', 'Cycle ') +
        (current.completed + 1) +
        ' / ' +
        engine.cycles +
        ' · ' +
        clock(engine.duration - elapsed)
    )
    el('progress').style.strokeDashoffset = 1 - elapsed / engine.duration
    el('flower').style.transform =
      'scale(' + (0.62 + 0.38 * current.expansion) + ')'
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
    label('phase', tr('Пауза', 'Paused'))
    label('count', clock(engine.duration - elapsed))
    label('startBtn', tr('Продолжить', 'Resume'))
  }
  el('startBtn').onclick = () => {
    if (state === 'running') {
      pause()
      return
    }
    if (state !== 'paused') {
      save()
      window.dispatchEvent(
        new CustomEvent('bb_metrika_breathing_started', {
          detail: { minutes: engine.duration / 60000 }
        })
      )
    }
    enableAudio()
    state = 'running'
    started = performance.now() - elapsed
    previousPhase = null
    el('settings').hidden = true
    el('stop').hidden = false
    label('stop', tr('Стоп', 'Stop'))
    label('startBtn', tr('Пауза', 'Pause'))
    label(
      'hint',
      tr(
        'Если некомфортно, остановитесь и дышите как обычно.',
        'If uncomfortable, stop and breathe normally.'
      )
    )
    keepAwake()
    tick()
  }
  el('stop').onclick = () => finish(false)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'running') pause()
  })
  window.addEventListener('pagehide', () => {
    if (state === 'running') pause()
  })
  showSound()
  setup()
})()
