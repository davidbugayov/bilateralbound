void (function () {
  'use strict'
  const root = document.querySelector('.trial')
  const labels = document.getElementById('trial-labels')
  const copy = labels && JSON.parse(labels.textContent)
  const words = () => copy?.[document.documentElement.lang] || copy?.en
  let stop = () => {}
  function create(button) {
    stop()
    globalThis.bbCreateSession(button, words().retry)
  }
  for (const link of document.querySelectorAll('a.start')) {
    link.addEventListener('click', (event) => {
      if (
        !globalThis.bbCreateSession ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      event.preventDefault()
      create(link)
    })
  }
  if (!root) return
  const get = (selector) => root.querySelector(selector)
  const open = document.querySelector('.trial-open')
  const play = get('.trial-play')
  const speed = get('input[type=range]')
  const direction = get('select')
  const color = get('input[type=color]')
  const sound = get('input[type=checkbox]')
  const dot = get('i')
  const status = get('[role=status]')
  let frame = 0,
    last = 0,
    phase = 0,
    audio
  function translate() {
    const t = words()
    if (open) open.textContent = t.open
    for (const node of root.querySelectorAll('[data-word]'))
      node.textContent = t[node.dataset.word]
    play.textContent = frame ? t.pause : t.play
  }
  translate()
  globalThis.addEventListener('i18nReady', translate)
  globalThis.addEventListener('i18nLanguageChanged', translate)
  if (open) {
    open.hidden = false
    open.onclick = () => root.showModal()
    get('.trial-close').onclick = () => root.close()
    const start = get('.trial-create')
    start.onclick = () => create(start)
  } else root.hidden = false

  function paint() {
    const position = (1 - Math.cos(phase * Math.PI)) * 50 + '%'
    dot.style.left = direction.selectedIndex ? '50%' : position
    dot.style.top = direction.selectedIndex ? position : '50%'
    dot.style.backgroundColor = color.value
  }
  color.oninput = direction.onchange = paint
  paint()
  function tone(side) {
    if (!audio || audio.state !== 'running') return
    const now = audio.currentTime
    const wave = audio.createOscillator()
    const gain = audio.createGain()
    const pan = audio.createStereoPanner()
    wave.frequency.value = 440
    pan.pan.value = side
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(0.055, now + 0.012)
    gain.gain.linearRampToValueAtTime(0, now + 0.14)
    wave.connect(gain).connect(pan).connect(audio.destination)
    wave.start(now)
    wave.stop(now + 0.15)
  }
  function tick(now) {
    const before = Math.floor(phase)
    phase +=
      (Math.max(0, Math.min(80, now - last)) * (Number(speed.value) + 1)) / 5000
    last = now
    if (Math.floor(phase) !== before) tone(Math.floor(phase) % 2 ? 1 : -1)
    paint()
    frame = requestAnimationFrame(tick)
  }
  stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
    audio?.close().catch(() => {})
    audio = null
    play.textContent = words().play
  }
  root.addEventListener('close', stop)
  globalThis.addEventListener('pagehide', stop)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  sound.onchange = stop
  play.onclick = async () => {
    if (frame || audio) return stop()
    status.textContent = ''
    if (sound.checked) {
      try {
        const context = new AudioContext()
        audio = context
        if (!context.createStereoPanner) throw new Error('Stereo unavailable')
        play.textContent = words().pause
        await context.resume()
        if (audio !== context) return
        tone(-1)
      } catch {
        stop()
        status.textContent = words().unavailable
        return
      }
    }
    begin()
  }
  function begin() {
    phase = 0
    last = performance.now()
    play.textContent = words().pause
    frame = requestAnimationFrame(tick)
    globalThis.bbMeasure?.('trial')
  }
})()
