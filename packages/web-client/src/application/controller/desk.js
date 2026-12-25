'use strict'

const byId = (id) => document.getElementById(id)
const t = (key) => globalThis.i18n?.t('desk.' + key) || key
const connected = () => Boolean(globalThis.__current?.viewerConnected)
function profiles(id, state) {
  const restore = byId('deskRestore')
  const theme = byId('deskTheme')
  const pro = byId('deskPro')
  const access = byId('deskAccess')
  const message = byId('deskMessage')
  const read = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback
    } catch {
      return fallback
    }
  }
  const store = (key, data) => {
    try {
      localStorage.setItem(key, JSON.stringify(data))
      return true
    } catch {
      message.textContent = t('storage')
      return false
    }
  }
  const snapshot = () => {
    const {
      speed,
      radius,
      colorBall,
      colorBg,
      direction,
      trackBand,
      ballEmoji
    } = state()
    return {
      speed,
      size: radius,
      colorBall,
      colorBg,
      direction,
      trackBand,
      ballEmoji,
      soundEnabled: byId('soundEnabledCheckbox').checked,
      soundType: byId('soundTypeSelect').value,
      monitor: byId('controllerMonitorCheckbox').checked,
      volume: Number(byId('controllerVolumeSlider').value),
      passes: Number(byId('autoStopPassesInput').value),
      seconds: Number(byId('autoStopSecondsInput').value)
    }
  }
  const previous = read('bb_last_visual', null)
  const apply = (settings, name) => {
    if (!connected()) {
      message.textContent = t('wait')
      return
    }
    message.textContent = ''
    for (const [id, value] of [
      ['autoStopPassesInput', settings.passes],
      ['autoStopSecondsInput', settings.seconds],
      ['controllerVolumeSlider', settings.volume]
    ]) {
      const field = byId(id)
      if (!Number.isInteger(value) || value < 0 || value > Number(field.max))
        continue
      field.value = String(value)
      field.dispatchEvent(new globalThis.Event('input', { bubbles: true }))
    }
    const monitor = byId('controllerMonitorCheckbox')
    if (
      typeof settings.monitor === 'boolean' &&
      monitor.checked !== settings.monitor
    )
      monitor.click()
    void globalThis.controllerSettingsManager?.applyPreset(settings, name)
  }
  restore.disabled = !previous
  restore.onclick = () => apply(previous)
  let timer
  const remember = () => {
    if (!connected()) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      const current = snapshot()
      if (current.speed > 0 && connected()) store('bb_last_visual', current)
    }, 350)
  }
  document.addEventListener('change', (e) => {
    if (
      e.target.matches(
        '#speedRange,#fsSpeed,#controllerMonitorCheckbox,#controllerVolumeSlider,#soundEnabledCheckbox,#soundTypeSelect,#autoStopPassesInput,#autoStopSecondsInput'
      )
    )
      remember()
  })
  document.addEventListener('click', (e) => {
    if (
      e.target.closest(
        '.pos-btn,.illus-emoji-btn,.dir-btn,.color-btn,.size-btn,#presetControls,#playPauseBtn,#deskRestore,#deskList button:first-child'
      )
    )
      remember()
  })
  let expires = 0
  const items = read('bb_desk_profiles', [])
  let list = Array.isArray(items)
    ? items.filter((item) => item?.name && item.settings)
    : []
  const paint = (value) => {
    theme.value = value
    document.body.dataset.accent = theme.value
  }
  const unlock = () => {
    const ok = Date.now() < expires
    pro.hidden = !ok
    access.hidden = ok
    if (!ok) paint('')
    return ok
  }
  function persist(next) {
    if (!store('bb_desk_profiles', next)) return false
    list = next
    render()
    return true
  }
  const render = () => {
    const menu = byId('controllerPresets')
    const quick = byId('presetControls')
    quick.querySelectorAll('.saved-preset').forEach((button) => button.remove())
    const container = byId('deskList')
    container.replaceChildren()
    for (const item of list) {
      const row = document.createElement('div')
      const select = document.createElement('button')
      select.textContent = item.name
      const usePreset = () => {
        if (unlock() && connected()) {
          paint(item.theme)
          apply(item.settings, item.name)
        } else message.textContent = t('wait')
      }
      select.onclick = usePreset
      const shortcut = document.createElement('button')
      shortcut.className = 'preset-card saved-preset'
      shortcut.textContent = '★ ' + item.name
      shortcut.onclick = () => {
        menu.open = false
        usePreset()
      }
      quick.prepend(shortcut)
      const remove = document.createElement('button')
      remove.textContent = '×'
      remove.setAttribute('aria-label', t('remove') + ' ' + item.name)
      remove.onclick = () => {
        persist(list.filter((entry) => entry !== item))
      }
      row.append(select, remove)
      container.append(row)
    }
  }
  byId('deskSave').onclick = () => {
    if (!unlock()) return
    const input = byId('deskName')
    const name = input.value.trim()
    if (!name) {
      input.focus()
      return
    }
    if (!connected()) {
      message.textContent = t('wait')
      return
    }
    const item = { name, settings: snapshot(), theme: theme.value }
    const index = list.findIndex((entry) => entry.name === name)
    const next = list.slice()
    if (index < 0) next.push(item)
    else next[index] = item
    if (persist(next)) {
      input.value = ''
      message.textContent = t('saved')
    }
  }
  theme.onchange = () => {
    if (unlock()) {
      paint(theme.value)
      store('bb_desk_theme', theme.value)
    }
  }
  async function expiryFor(key) {
    if (!key || !/^[a-zA-Z0-9_-]{3,64}$/.test(key)) return 0
    const response = await globalThis.csrfFetch(
      '/api/subscription/' + encodeURIComponent(key) + '/check',
      { method: 'POST' }
    )
    if (!response.ok) return 0
    const data = await response.json()
    return data.active && data.subscription?.expiresAt > Date.now()
      ? Number(data.subscription.expiresAt)
      : 0
  }
  async function getAccess() {
    const direct = await expiryFor(id)
    if (direct) return direct
    let proof
    try {
      proof = localStorage.getItem('subscriptionProofId')
    } catch {
      proof = null
    }
    if (proof && proof !== id) {
      const inherited = await expiryFor(proof)
      if (inherited) return inherited
    }
    if (!document.cookie.includes('sub_active=')) return 0
    const response = await fetch(
      '/api/link-access/' + encodeURIComponent(id) + '/check'
    )
    const data = await response.json()
    return data.unlocked ? Number(data.unlockedUntil) : 0
  }
  let checking = false
  function check() {
    if (checking) return
    checking = true
    return getAccess()
      .catch(() => 0)
      .then((value) => {
        expires = value
        checking = false
        if (unlock()) {
          paint(read('bb_desk_theme', ''))
          render()
        }
      })
  }
  byId('deskProfiles').ontoggle = () => {
    if (byId('deskProfiles').open && !unlock()) void check()
  }
  byId('controllerPresets').addEventListener('toggle', () => {
    if (!byId('controllerPresets').open || !list.length) return
    if (!unlock()) {
      byId('presetControls')
        .querySelectorAll('.saved-preset')
        .forEach((button) => button.remove())
      void check()
    } else if (!byId('presetControls').querySelector('.saved-preset')) render()
  })
  if (read('bb_desk_theme', '') || list.length) void check()
}

module.exports = function desk(client, id, state) {
  profiles(id, state)
  const tabs = byId('deskTabs')
  const fold = byId('linkFold')
  const status = byId('liveStatus')
  const pause = byId('pauseRequested')
  const main = document.querySelector('.controller-layout')
  const mini = byId('miniPreview')
  const preview = byId('preview')
  const ctx = mini.getContext('2d')
  const compact = globalThis.matchMedia(
    '(max-width:900px) and (orientation:portrait),(max-width:900px) and (max-height:500px)'
  )
  let above = false
  let paired = false
  let remote = {}
  let poor = false
  function select(index) {
    main.classList.toggle('editing', index === 1)
    for (const [i, button] of Array.from(tabs.children).entries()) {
      button.setAttribute('aria-pressed', String(i === index))
    }
  }
  tabs.children[0].onclick = () => select(0)
  tabs.children[1].onclick = () => select(1)
  fold.onclick = () =>
    fold.setAttribute(
      'aria-expanded',
      String(fold.getAttribute('aria-expanded') !== 'true')
    )
  function update() {
    const online = client.isConnected && connected()
    if (online !== paired) {
      paired = online
      fold.setAttribute('aria-expanded', String(!online))
      if (!online) {
        remote = {}
        pause.hidden = true
        select(0)
      }
    }
    const confirmed = !byId('viewerSetupConfirmed').classList.contains('hidden')
    const sound = byId('soundEnabledCheckbox').checked
    const rtt = client.getStats().rttMs
    const line = (id, text, ok) => {
      const node = byId(id)
      const value = (ok ? '✓ ' : '○ ') + text
      if (node.textContent !== value) node.textContent = value
    }
    line(
      'checkConnection',
      (poor || remote.unstable ? t('poor') : t('online')) +
        (rtt > 0 ? ' · ' + t('serverLatency') + ' ' + rtt + ' ' + t('ms') : ''),
      online && !poor && !remote.unstable
    )
    line('checkVisual', t('visual'), confirmed)
    line('checkSound', t(sound ? 'heard' : 'silent'), !sound || confirmed)
    line('checkReady', t('ready'), confirmed)
    const labels = []
    if (online) {
      if (!remote.hidden) labels.push(t('online'))
      if (byId('soundEnabledCheckbox')?.checked)
        labels.push(
          t(globalThis.__current.viewerAudioActivated ? 'audio' : 'mute')
        )
      if (remote.fullscreen) labels.push(t('full'))
      if (remote.hidden) labels.push(t('hidden'))
      if (poor || remote.unstable) labels.push(t('poor'))
    }
    const text = labels.join(' · ')
    if (status.textContent !== text) status.textContent = text
    status.classList.toggle(
      'warning',
      Boolean(remote.hidden || poor || remote.unstable)
    )
    mini.classList.toggle('docked', above && paired && compact.matches)
  }
  client.on('open', () => {
    poor = false
    update()
  })
  client.on('link_quality', (value) => {
    poor = value
    update()
  })
  client.on('viewer_presence', (value) => {
    remote = value
    if (value.pause) pause.hidden = false
    update()
  })
  client.on('state_update', (value) => {
    if (value.paused) pause.hidden = true
  })
  for (const name of [
    'viewer_check',
    'net_metrics',
    'initial_state',
    'viewer_status',
    'state_update',
    'viewer_audio_activated',
    'close'
  ]) {
    client.on(name, () => globalThis.queueMicrotask(update))
  }
  if (compact.addEventListener) compact.addEventListener('change', update)
  else compact.addListener(update)
  if (!globalThis.IntersectionObserver) return undefined
  new globalThis.IntersectionObserver(
    ([entry]) => {
      above = entry.boundingClientRect.bottom <= 57
      update()
    },
    { rootMargin: '-56px 0px 0px' }
  ).observe(byId('previewWrap'))
  return () => {
    if (
      !above ||
      !paired ||
      !compact.matches ||
      !preview.width ||
      !preview.height
    )
      return
    const scale = Math.min(
      mini.width / preview.width,
      mini.height / preview.height
    )
    const w = preview.width * scale,
      h = preview.height * scale
    if (mini.dataset.scene !== preview.dataset.scene) {
      if (preview.dataset.scene) mini.dataset.scene = preview.dataset.scene
      else delete mini.dataset.scene
    }
    ctx.clearRect(0, 0, mini.width, mini.height)
    ctx.drawImage(preview, (mini.width - w) / 2, (mini.height - h) / 2, w, h)
  }
}
