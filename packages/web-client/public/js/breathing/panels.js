/* global BreathingEngine */
'use strict'
/* exported practicePanels */
function practicePanels(ctx) {
  const { copy: l, options: o, methods, names, tg, save, clock } = ctx
  const lang = document.documentElement.lang
  const el = (id) => document.getElementById(id)
  const sheet = el('sheet'),
    panel = el('panel')
  const name = (m) => names[methods.indexOf(ctx.currentMethod(m))]
  function add(parent, tag, text = '', attrs = {}) {
    const node = document.createElement(tag)
    node.textContent = text
    Object.assign(node, attrs)
    parent.append(node)
    return node
  }
  const button = (parent, text, onclick) =>
    add(parent, 'button', text, { onclick })
  function select(parent, items, value, format = (x) => x) {
    const node = add(parent, 'select')
    for (const item of items)
      add(node, 'option', format(item), {
        value: item,
        selected: item === value
      })
    return node
  }
  const row = (text, parent = panel) => add(parent, 'label', text)
  function theme() {
    const light =
      o.theme === 'light' ||
      (o.theme === 'auto' &&
        (tg
          ? tg.colorScheme === 'light'
          : window.matchMedia('(prefers-color-scheme: light)').matches))
    document.documentElement.classList.toggle('light', light)
    if (tg?.isVersionAtLeast('6.9')) {
      tg.setHeaderColor(light ? '#f2f6ff' : '#0f172a')
      tg.setBackgroundColor(light ? '#f2f6ff' : '#0f172a')
    }
  }
  theme()
  tg?.onEvent('themeChanged', theme)
  window
    .matchMedia('(prefers-color-scheme: light)')
    .addEventListener?.('change', theme)
  const more = el('moreFavorites')
  const bar = el('favoritesList')
  el('favoritesTitle').textContent = l.favorite
  more.setAttribute('aria-label', l.favorite)
  more.onclick = () =>
    expandFavorites(more.getAttribute('aria-expanded') !== 'true')
  function expandFavorites(expanded) {
    more.setAttribute('aria-expanded', expanded)
    more.textContent = expanded
      ? '−'
      : '+' + (o.favorites.length - 2).toLocaleString(lang)
    Array.from(bar.children).forEach((item, index) => {
      item.hidden = !expanded && index >= 2
    })
  }
  function shortcuts() {
    el('shortcuts').hidden = !o.favorites.length
    bar.replaceChildren()
    const { method } = ctx.current
    const liked = o.favorites.includes(method)
    const star = el('favorite')
    star.textContent = liked ? '★' : '☆'
    star.onclick = () => {
      o.favorites = liked
        ? o.favorites.filter((m) => m !== method)
        : [method, ...o.favorites]
      save()
      shortcuts()
    }
    star.setAttribute('aria-label', l.favorite + ' · ' + name(method))
    star.setAttribute('aria-pressed', liked)
    for (const m of o.favorites) {
      const shortcut = button(bar, name(m), () => ctx.run(m))
      if (m === method) shortcut.setAttribute('aria-current', 'true')
    }
    more.hidden = o.favorites.length <= 2
    if (!more.hidden)
      expandFavorites(more.getAttribute('aria-expanded') === 'true')
    const repeat = el('repeatPractice')
    repeat.hidden = !o.last
    if (o.last) {
      repeat.textContent = '↻ ' + l.last + ' · ' + name(o.last.method)
      repeat.onclick = () => ctx.run(o.last.method, o.last)
    }
  }
  function timer() {
    const { method, engine, minutes } = ctx.current
    const limit = ctx.maxMinutes
    const unit = new Intl.NumberFormat(lang, {
      style: 'unit',
      unit: 'minute',
      unitDisplay: 'long'
    })
    const rhythm = engine.pattern?.filter(Boolean).join('–')
    add(
      panel,
      'strong',
      engine.steps || method === '478' || method === 'belly'
        ? name(method)
        : name(method) + ' · ' + rhythm
    )
    const face = add(panel, 'div', '', { className: 'time-face' })
    const wheel = add(face, 'div', '', { id: 'minuteWheel', tabIndex: 0 })
    wheel.setAttribute('role', 'spinbutton')
    wheel.setAttribute('aria-label', l.timer)
    wheel.setAttribute('aria-valuemin', 1)
    wheel.setAttribute('aria-valuemax', limit)
    const preview = add(panel, 'p', '', { id: 'timePreview' })
    const fit =
      !engine.steps && l.fitTime
        ? add(row(l.fitTime), 'input', '', {
            type: 'checkbox',
            id: 'fitTime',
            checked: engine.fitTime
          })
        : null
    if (fit) fit.onchange = () => render(selected, true)
    const step = 52
    wheel.style.setProperty('--step', step + 'px')
    let selected
    function render(value, force = false) {
      if (!force && value === selected) return
      if (selected) wheel.children[selected - 1].classList.remove('chosen')
      selected = value
      wheel.children[value - 1].classList.add('chosen')
      wheel.setAttribute('aria-valuenow', value)
      wheel.setAttribute('aria-valuetext', unit.format(value))
      if (engine.steps) {
        preview.textContent = clock(value * 60000)
        return
      }
      if (fit) {
        fit.disabled = engine.cycle > value * 60000
        if (fit.disabled) fit.checked = false
      }
      const total = engine.cyclesFor(value, fit?.checked)
      preview.textContent =
        l.cycles + ': ' + total + ' · ' + clock(total * engine.cycle)
    }
    function choose(value) {
      const next = Math.max(1, Math.min(limit, value))
      wheel.scrollTop = (next - 1) * step
      render(next)
    }
    for (let n = 1; n <= limit; n++) {
      const item = add(wheel, 'div', unit.format(n))
      item.setAttribute('aria-hidden', 'true')
      item.onclick = () => choose(n)
    }
    wheel.onscroll = () =>
      render(
        Math.min(limit, Math.max(1, 1 + Math.round(wheel.scrollTop / step)))
      )
    wheel.onkeydown = (e) => {
      const delta = {
        ArrowDown: 1,
        ArrowUp: -1,
        PageDown: 5,
        PageUp: -5,
        Home: 1 - selected,
        End: limit - selected
      }
      if (!Object.hasOwn(delta, e.key)) return
      e.preventDefault()
      choose(selected + delta[e.key])
    }
    choose(minutes || Math.round(engine.duration / 60000))
    if (method === '478') add(panel, 'small', l.guide)
    const actions = add(panel, 'div', '', { className: 'timer-actions' })
    button(actions, l.save, () => {
      ctx.selectMinutes(selected)
      if (fit) o.fitTime[method] = fit.checked
      ctx.refresh()
      sheet.close()
    })
    wheel.focus({ preventScroll: true })
  }
  function sound(preview) {
    const { audio, changeSound } = ctx
    const mix = ctx.mix()
    const labels = l.mixer
    const grid = add(panel, 'div', '', { className: 'sound-grid' })
    const choices = ['', ...audio.tracks]
    const buttons = choices.map((track) => {
      const b = button(grid, labels[track || 'none'], () => {
        mix.track = track
        if (track && !mix.background) mix.background = 45
        update()
        changeSound(true)
      })
      b.dataset.track = track
      return b
    })
    const controls = []
    function slider(key, text) {
      const values = key === 'cues' ? o : mix
      const setting = key === 'cues' ? ctx.cueKey() : key
      const group = row(text)
      const value = add(group, 'span')
      const input = add(group, 'input', '', {
        type: 'range',
        min: 0,
        max: 100,
        step: 1,
        id: key + 'Volume'
      })
      controls.push(() => {
        input.value = values[setting]
        input.disabled = key === 'background' && !mix.track
        value.textContent = input.disabled ? '—' : input.value + '%'
      })
      input.oninput = () => {
        const muted = !values[setting]
        values[setting] = Number(input.value)
        update()
        changeSound(
          key === 'background' && (muted || !values[setting]),
          key === 'cues' && muted
        )
      }
    }
    function update() {
      buttons.forEach((b, i) =>
        b.setAttribute('aria-pressed', choices[i] === mix.track)
      )
      controls.forEach((render) => render())
    }
    slider('background', labels.background)
    if (!['night', 'sleepRain', 'bodyScan'].includes(ctx.current.method))
      slider('cues', labels.cues)
    add(panel, 'small', '', { id: 'audioStatus', role: 'status' })
    button(panel, l.save, () => sheet.close())
    update()
    if (preview && !ctx.running && mix.track) changeSound(true)
  }
  function settings() {
    const { method, engine } = ctx.current
    add(panel, 'strong', name(method))
    if (!engine.steps) {
      const cycles = add(row(l.cycles), 'input', '', {
        type: 'number',
        min: 1,
        required: true,
        max: engine.maxCycles,
        value: engine.cycles
      })
      cycles.onchange = () => {
        if (!cycles.reportValidity()) return
        o.cycles[method] = Number(cycles.value)
        ctx.refresh()
      }
    }
    const mode = select(
      row(l.theme),
      ['auto', 'light', 'dark'],
      o.theme,
      (m) => l[m]
    )
    mode.onchange = () => {
      o.theme = mode.value
      theme()
      save()
    }
    const language = select(
      row(l.languageLabel),
      Object.keys(l.languages),
      lang,
      (k) => l.languages[k]
    )
    language.onchange = () => {
      o.language = language.value
      save()
      const url = new URL(location.href)
      url.search = '?lang=' + language.value
      location.replace(url)
    }
    if (tg?.isVersionAtLeast('6.1') || navigator.vibrate) {
      const haptic = add(row(l.vibration), 'input', '', {
        type: 'checkbox',
        checked: !!o.haptic
      })
      haptic.onchange = () => {
        o.haptic = haptic.checked
        save()
      }
    }
  }
  function custom() {
    const fields = [l.inhale, l.hold, l.exhale, l.hold].map((title, i) =>
      add(row(title), 'input', '', {
        type: 'number',
        required: true,
        min: i % 2 ? 0 : 1,
        max: 12,
        value: o.custom[i]
      })
    )
    add(panel, 'small', l.safety)
    button(panel, l.save, () => {
      if (!fields.every((field) => field.reportValidity())) return
      o.custom = fields.map((f) => Number(f.value))
      delete o.cycles.custom
      ctx.refresh()
      sheet.close()
    })
  }
  const key = (date) =>
    [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')
    ].join('-')
  function record(method, ms) {
    const date = key(new Date())
    let item = o.history.find((h) => h.date === date && h.method === method)
    if (!item) {
      item = { date, method, ms: 0, count: 0 }
      o.history.push(item)
    }
    item.count++
    item.ms += ms
    backgroundSync()
  }
  const dayNames = () =>
    Array.from({ length: 7 }, (_, i) =>
      new Date(2024, 0, i + 1).toLocaleDateString(lang, { weekday: 'short' })
    )
  let others = []
  let pending = Promise.resolve()
  const available =
    tg?.initData && tg.initDataUnsafe?.user?.id && window.crypto?.randomUUID
  function sync(clear = false, confirmedEpoch) {
    const run = async () => {
      if (!available || !o.sync) return
      o.device ??= window.crypto.randomUUID()
      save()
      const request = (entries, reset = false) =>
        post('/api/practice/history', {
          initData: tg.initData,
          device: o.device,
          epoch: reset ? confirmedEpoch : o.epoch,
          entries,
          clear: reset
        })
      function setEpoch(epoch) {
        o.epoch = epoch
      }
      function resetHistory(epoch) {
        setEpoch(epoch)
        o.history = []
        delete o.last
        shortcuts()
        save()
      }
      if (o.epoch === undefined) {
        setEpoch((await request([])).epoch)
        save()
      }
      const rows = o.history.slice()
      async function sendBatch(i) {
        const result = await request(clear ? [] : rows.slice(i, i + 200), clear)
        others = result.others
        if (clear || result.epoch !== o.epoch) {
          if (!result.conflict || result.epoch !== o.epoch)
            resetHistory(result.epoch)
          return result
        }
        if (i + 200 < rows.length) return sendBatch(i + 200)
      }
      return sendBatch(0)
    }
    pending = pending.catch(() => {}).then(run)
    return pending
  }
  function backgroundSync() {
    if (o.sync) sync().catch(() => {})
  }
  backgroundSync()
  async function stats(reconfirm = false) {
    const slot = add(panel, 'div', '', { className: 'sync' })
    if (available) {
      const toggle = button(slot, o.sync ? l.disconnect : l.connect, () => {
        o.sync = !o.sync
        others = []
        save()
        open('stats')
      })
      add(slot, 'small', l.privacy)
      if (o.sync) {
        toggle.disabled = true
        try {
          await sync()
          if (!slot.isConnected) return
          add(slot, 'small', '✓ Telegram')
        } catch {
          if (!slot.isConnected) return
          add(slot, 'small', l.error)
        } finally {
          toggle.disabled = false
        }
      }
    }
    const displayedEpoch = o.epoch
    const history = o.history.concat(o.sync ? others : [])
    const today = new Date()
    const week = new Date()
    week.setDate(today.getDate() - ((today.getDay() + 6) % 7))
    const month = new Date(today.getFullYear(), today.getMonth(), 1)
    const periods = add(panel, 'div', '', { className: 'periods' })
    const metrics = add(panel, 'div', '', { className: 'metrics' })
    metrics.setAttribute('aria-live', 'polite')
    const fields = [l.sessions, l.practiceTime, l.activeDays].map((label) => {
      const field = add(metrics, 'div')
      add(field, 'small', label)
      return add(field, 'strong')
    })
    const choices = ['today', 'week', 'month', 'total']
    const tabs = choices.map((period) =>
      button(periods, l[period], () => {
        if (period !== 'month' && (!next.disabled || period === 'today')) {
          month.setFullYear(today.getFullYear(), today.getMonth(), 1)
          move(0)
        }
        summarize(period)
      })
    )
    function summarize(period) {
      tabs.forEach((tab, i) =>
        tab.setAttribute('aria-pressed', choices[i] === period)
      )
      const start = {
        today: key(today),
        week: key(week),
        month: key(month),
        total: ''
      }[period]
      const entries = history.filter(
        (h) =>
          h.date >= start &&
          h.date <= key(today) &&
          (period !== 'month' || h.date.startsWith(start.slice(0, 7)))
      )
      fields[0].textContent = entries.reduce((n, h) => n + h.count, 0)
      fields[1].textContent = clock(entries.reduce((n, h) => n + h.ms, 0))
      fields[2].textContent = new Set(entries.map((h) => h.date)).size
    }
    const dates = new Set(history.map((h) => h.date))
    const cursor = new Date()
    if (!dates.has(key(cursor))) cursor.setDate(cursor.getDate() - 1)
    let days = 0
    while (dates.has(key(cursor))) {
      days++
      cursor.setDate(cursor.getDate() - 1)
    }
    const bar = add(panel, 'div', '', { className: 'row month-nav' })
    const prev = button(bar, '‹', () => move(-1))
    const title = add(bar, 'strong')
    const next = button(bar, '›', () => move(1))
    const grid = add(panel, 'div', '', { className: 'calendar' })
    const detail = add(panel, 'output', '', { className: 'day-detail' })
    function move(step) {
      month.setMonth(month.getMonth() + step)
      title.textContent = month.toLocaleDateString(lang, {
        month: 'long',
        year: 'numeric'
      })
      next.disabled = key(month).slice(0, 7) >= key(today).slice(0, 7)
      prev.disabled = month.getFullYear() <= 2000
      summarize('month')
      for (const [arrow, delta] of [
        [prev, -1],
        [next, 1]
      ]) {
        const target = new Date(
          month.getFullYear(),
          month.getMonth() + delta,
          1
        )
        arrow.setAttribute(
          'aria-label',
          target.toLocaleDateString(lang, { month: 'long', year: 'numeric' })
        )
      }
      grid.replaceChildren()
      for (const d of dayNames()) add(grid, 'small', d)
      for (let i = 0; i < (month.getDay() + 6) % 7; i++) add(grid, 'span')
      let selected
      for (
        const d = new Date(month);
        d.getMonth() === month.getMonth();
        d.setDate(d.getDate() + 1)
      ) {
        const date = key(d)
        const entries = history.filter((h) => h.date === date)
        const ms = entries.reduce((a, h) => a + h.ms, 0)
        const count = entries.reduce((a, h) => a + h.count, 0)
        const dateLabel = d.toLocaleDateString(lang, {
          day: 'numeric',
          month: 'short'
        })
        const techniques = [
          ...new Set(entries.map((h) => name(h.method)))
        ].join(', ')
        const desc = count
          ? dateLabel + ' · ' + l.sessions + ': ' + count + ' · ' + clock(ms)
          : dateLabel + ' · ' + l.emptyDay
        const cell = button(grid, '', () => {
          grid
            .querySelector('[aria-pressed=true]')
            ?.setAttribute('aria-pressed', false)
          cell.setAttribute('aria-pressed', true)
          detail.textContent = desc
          if (techniques) add(detail, 'small', techniques)
        })
        add(cell, count ? 'mark' : 'span', d.getDate())
        cell.disabled = date > key(today)
        cell.setAttribute('aria-label', cell.disabled ? dateLabel : desc)
        cell.setAttribute('aria-pressed', false)
        if (date === key(today)) cell.setAttribute('aria-current', 'date')
        if (!selected || count || date === key(today)) selected = cell
      }
      selected.click()
    }
    move(0)
    if (days) add(panel, 'p', l.streak + ' · ' + days)
    const score = (m) =>
      history.reduce(
        (n, h) => n + (ctx.currentMethod(h.method) === m ? h.count : 0),
        0
      )
    if (history.length)
      add(
        panel,
        'p',
        '★ ' + name([...methods].sort((a, b) => score(b) - score(a))[0])
      )
    if (!o.sync) add(panel, 'small', l.history)
    panel.append(slot)
    if (history.length || o.sync) {
      const clearButton = button(panel, l.clear, async (event) => {
        if (
          !window.confirm(
            o.sync ? (reconfirm ? l.changed + '\n' : '') + l.erase : l.confirm
          )
        )
          return
        if (o.sync) {
          event.currentTarget.disabled = true
          slot.querySelector('button').disabled = true
          try {
            const result = await sync(true, displayedEpoch)
            if (result?.conflict) {
              if (!slot.isConnected || !sheet.open) return
              panel.replaceChildren()
              await stats(true)
              return
            }
          } catch {
            if (slot.isConnected) {
              slot.querySelector('button').disabled = false
              panel.lastElementChild.disabled = false
              add(slot, 'small', l.error)
            }
            return
          }
        } else {
          delete o.device
          o.history = []
        }
        delete o.last
        save()
        shortcuts()
        if (slot.isConnected) open('stats')
      })
      if (reconfirm && slot.isConnected && sheet.open && o.sync)
        clearButton.click()
    }
  }
  async function post(url, body, retry = true) {
    const csrf = () =>
      document.cookie.match(/(?:^|; )csrfToken=([^;]+)/)?.[1] || ''
    const token = csrf()
    const res = await fetch(url, {
      method: 'POST',
      signal: window.AbortSignal?.timeout?.(15000),
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': token
      },
      body: JSON.stringify(body)
    })
    if (res.status === 403 && retry && csrf() && csrf() !== token)
      return post(url, body, false)
    if (!res.ok) throw new Error()
    return res.json()
  }
  async function emdr() {
    const { sessionId } = await post('/api/session', { language: lang })
    if (panel.dataset.view !== 'emdr') return
    const viewer = location.origin + '/s/' + sessionId + '?lang=' + lang
    for (const [title, url] of [
      [l.controller, location.origin + '/c/' + sessionId + '?lang=' + lang],
      [l.viewer, viewer]
    ]) {
      add(panel, 'a', title + ' ↗', { href: url })
      add(panel, 'input', '', {
        value: url,
        readOnly: true,
        onclick: (event) => event.target.select()
      })
    }
    const share = 'https://t.me/share/url?url=' + encodeURIComponent(viewer)
    add(panel, 'a', l.share, {
      href: share,
      onclick: (event) => {
        if (tg?.isVersionAtLeast('6.1')) {
          event.preventDefault()
          tg.openTelegramLink(share)
        }
      }
    })
  }
  async function reminders() {
    if (!tg?.initData) {
      add(panel, 'a', l.telegram, {
        href: 'https://t.me/emdrbilateral_bot?start=breathe__lang_' + lang
      })
      return
    }
    const request = (prefs) =>
      post('/api/practice/reminders', { initData: tg.initData, prefs })
    const { prefs } = await request()
    if (panel.dataset.view !== 'reminders') return
    const current =
      prefs?.zone || Intl.DateTimeFormat().resolvedOptions().timeZone
    const zones = Intl.supportedValuesOf?.('timeZone') || []
    const zone = select(
      row(l.zone),
      [...new Set([current, 'UTC', ...zones])],
      current
    )
    const fields = [l.morning, l.evening].map((title, i) => {
      const slot = prefs?.slots[i] || {
        enabled: false,
        time: i ? '21:00' : '08:00',
        method: ctx.current.method,
        days: [0, 1, 2, 3, 4, 5, 6]
      }
      const group = add(panel, 'fieldset')
      add(group, 'legend', title)
      const enabled = add(row(l.enable, group), 'input', '', {
        type: 'checkbox',
        checked: slot.enabled
      })
      const controls = add(group, 'div', '', { className: 'schedule' })
      let readTime
      if (lang === 'ru') {
        const [h, m] = slot.time.split(':')
        const digits = (n) =>
          Array.from({ length: n }, (_, i) => String(i).padStart(2, '0'))
        const hours = select(controls, digits(24), h)
        hours.setAttribute('aria-label', title + ' · ' + l.hours)
        add(controls, 'span', ':')
        const minutes = select(controls, digits(60), m)
        minutes.setAttribute('aria-label', title + ' · ' + l.minutes)
        readTime = () => hours.value + ':' + minutes.value
      } else {
        const time = add(controls, 'input', '', {
          type: 'time',
          value: slot.time,
          required: true
        })
        readTime = () => time.value
      }
      const method = select(
        controls,
        methods,
        ctx.currentMethod(slot.method),
        name
      )
      const days = add(group, 'div', '', { className: 'calendar' })
      const choices = dayNames().map((d, j) => {
        const day = (j + 1) % 7
        const b = button(days, d, () =>
          b.setAttribute(
            'aria-pressed',
            b.getAttribute('aria-pressed') !== 'true'
          )
        )
        b.setAttribute('aria-pressed', slot.days.includes(day))
        return b
      })
      return () => ({
        enabled: enabled.checked,
        time: readTime(),
        method: method.value,
        days: choices.flatMap((b, j) =>
          b.getAttribute('aria-pressed') === 'true' ? [(j + 1) % 7] : []
        )
      })
    })
    const submit = button(panel, l.save, async () => {
      submit.disabled = true
      try {
        const slots = fields.map((f) => f())
        if (
          slots.some((s) => s.enabled && !s.days.length) ||
          (slots.every((s) => s.enabled) && slots[0].time === slots[1].time)
        ) {
          status.textContent =
            l.morning + ' ≠ ' + l.evening + ' · ' + dayNames().join(' / ')
          return
        }
        await request({ slots, zone: zone.value, lang })
        status.textContent = '✓ ' + l.saved
      } catch {
        status.textContent = l.error
      } finally {
        submit.disabled = false
      }
    })
    const status = add(panel, 'small', '', { role: 'status' })
  }
  function bilateral() {
    const tracks = [
      ['Joyful Sky', '6:53'],
      ['Corrente Suave', '5:43'],
      ['Omnipresent Grace', '6:38'],
      ['Gentle Breeze', '5:21'],
      ['Sailing the Alpha Wave', '6:12'],
      ['Tysonika', '5:52'],
      ['Bosworth Field', '5:39'],
      ['Compliability', '7:15'],
      ['Whit’s Dream', '7:12'],
      ['Anna', '5:22']
    ]
    add(panel, 'strong', 'Bryan Cumming · Bilateral Music III')
    add(panel, 'small', l.bilateralHint)
    const player = add(panel, 'audio', '', { controls: true, preload: 'none' })
    const status = add(panel, 'span', '', { role: 'status' })
    const list = add(panel, 'div', '', { className: 'album-list' })
    let selected = -1
    function play(index) {
      selected = index
      const title = tracks[index][0]
      status.textContent = title
      player.setAttribute('aria-label', title)
      rows.forEach((row, i) => row.setAttribute('aria-current', i === index))
      player.src =
        '/sounds/bilateral/' + String(index + 1).padStart(2, '0') + '.mp3'
      player.play().catch((error) => {
        if (error.name !== 'AbortError' && selected === index)
          status.textContent = l.mixer.unavailable
      })
    }
    const rows = tracks.map(([title, time], i) => {
      const row = button(list, title, () => play(i))
      add(row, 'small', time)
      return row
    })
    player.onended = () => {
      if (sheet.open && selected + 1 < tracks.length) play(selected + 1)
    }
  }
  sheet.addEventListener('close', () => {
    if (sheet.open) return
    const player = panel.querySelector('audio')
    if (!player) return
    player.pause()
    player.removeAttribute('src')
    player.load()
  })
  const views = {
    bilateral,
    sound,
    timer,
    stats,
    settings,
    custom,
    reminders,
    emdr
  }
  async function open(view, preview = true) {
    if (!Object.hasOwn(views, view)) return
    panel.replaceChildren()
    panel.dataset.view = view
    sheet.scrollTop = 0
    el('heading').textContent = l[view]
    if (!sheet.open) sheet.showModal()
    try {
      if (view === 'sound') sound(preview)
      else await views[view]()
    } catch {
      if (panel.dataset.view === view) add(panel, 'p', l.error)
    }
  }
  const links = [
    ['stats', '▥'],
    ['reminders', '◷'],
    ['settings', '⚙'],
    ['emdr', '●']
  ]
  function navigation(parent) {
    for (const [view, icon] of links)
      button(parent, icon + ' ' + l[view], () => open(view))
  }
  navigation(el('sections'))
  for (const [title, m, cycles, icon] of [
    [l.sleep, '478', 4, '☾'],
    [l.calm, 'long', 12, '≈'],
    [l.focus, 'box', 4, '◎']
  ]) {
    const scenario = button(el('scenarios'), title, () =>
      ctx.run(m, { short: false, cycles })
    )
    add(
      scenario,
      'small',
      icon + '  ' + clock(new BreathingEngine(m, 1000, { cycles }).duration)
    )
  }
  el('menu').setAttribute('aria-label', l.exercises + ' · ' + l.settings)
  el('menu').onclick = () => {
    panel.replaceChildren()
    panel.dataset.view = 'menu'
    el('heading').textContent = 'BilateralBound'
    for (const m of ['belly', ...Object.keys(l.guides)]) {
      button(panel, name(m), () => {
        sheet.close()
        ctx.run(m)
      })
    }
    button(panel, '🌙 ' + l.quick + ' 4–7–8', () => {
      sheet.close()
      ctx.run('478')
    })
    navigation(panel)
    sheet.showModal()
  }
  el('back').setAttribute('aria-label', l.back)
  el('back').textContent = '← ' + l.back
  el('back').onclick = () => sheet.close()
  el('website').textContent = l.site + ' ↗'
  el('website').href = document.querySelector('.home-link').href
  function today() {
    const date = key(new Date())
    return o.history
      .concat(o.sync ? others : [])
      .reduce((ms, row) => (row.date === date ? ms + row.ms : ms), 0)
  }
  return { open, shortcuts, record, today }
}
