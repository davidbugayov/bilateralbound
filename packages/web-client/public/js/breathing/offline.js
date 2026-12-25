'use strict'
async function cachePractice() {
  const script = document.querySelector(
    'script[src^="/js/breathing/practice.js"]'
  )
  const version = new window.URL(script.src).search
  await navigator.serviceWorker.register('/sw.js' + version)
  await navigator.serviceWorker.ready
  const cache = await window.caches.open('practice-shell-v1')
  const lang = document.documentElement.lang
  const assets = [
    ...document.querySelectorAll(
      'script[src^="/"],link[rel="stylesheet"],link[rel="manifest"],link[rel="icon"]'
    )
  ].map((node) => node.src || node.href)
  assets.push('/breathing-lake.webp', '/calmflow.png')
  const page = await fetch('/breathing?lang=' + lang, { cache: 'no-store' })
  if (
    !page.ok ||
    !(await page.clone().text()).includes(script.getAttribute('src'))
  )
    throw Error('version')
  await cache.addAll(assets)
  await cache.put('/breathing', page)
  const keep = new Set(
    assets.map((asset) => new window.URL(asset, location.href).href)
  )
  await Promise.all(
    (await cache.keys()).map((request) => {
      const url = new window.URL(request.url)
      if (url.pathname !== '/breathing' && !keep.has(request.url))
        return cache.delete(request)
    })
  )
}

window.practiceDownloads = function ({ copy, options, save, snapshot, play }) {
  const t = copy.offline
  const el = (id) => document.getElementById(id)
  const vault = window.practiceVault
  const queue = options.sequence
  let files = [],
    busy = false,
    autoPending = false,
    lastAuto = ''
  const unique = (steps) => [...new Set(steps.flatMap((step) => step.files))]
  function audioLabel(file) {
    if (file.endsWith('.mp3')) return copy.mixer[file.slice(0, -4)] || file
    if (file.startsWith('sleep-'))
      return (
        copy.sleepRain +
        ' · ' +
        (file === 'sleep-soft.m4a' ? copy.voiceOnly : copy.withRain)
      )
    const voice = file.includes('-male') ? copy.male : copy.female
    if (file.startsWith('body-scan-')) return copy.bodyScan + ' · ' + voice
    const [, method, duration] =
      file.match(/^([a-z]+)(?:-male)?-(\d+)\.m4a$/) || []
    return method
      ? copy[method] + ' · ' + duration + ' ' + copy.unit + ' · ' + voice
      : file
  }
  const name = (step) =>
    (step.method === '478' ? '4–7–8' : copy[step.method]) + ' · ' + step.time
  const status = (text) => {
    el('downloadStatus').textContent = text
  }
  function row(parent, text, remove) {
    const item = document.createElement('li')
    const button = document.createElement('button')
    button.textContent = '×'
    button.setAttribute('aria-label', t.remove + ' · ' + text)
    button.onclick = remove
    item.append(text, button)
    parent.append(item)
  }
  function render() {
    const current = snapshot()
    const ready = current.files.every((file) => files.includes(file))
    el('downloadPractice').disabled = ready || busy
    el('downloadPractice').textContent =
      (ready ? '✓ ' + t.ready : '↓ ' + t.download) + ' · ' + name(current)
    el('downloadSequence').disabled =
      busy ||
      !queue.length ||
      unique(queue).every((file) => files.includes(file))
    el('playSequence').disabled = !queue.length
    el('steps').replaceChildren()
    queue.forEach((step, i) =>
      row(el('steps'), name(step), () => {
        queue.splice(i, 1)
        save()
      })
    )
    el('downloaded').replaceChildren()
    for (const file of files)
      row(el('downloaded'), audioLabel(file), async () => {
        try {
          await vault.remove(file)
          files = await vault.list()
          status('')
          render()
        } catch {
          status(t.error)
        }
      })
  }
  async function download(requested) {
    if (busy) return
    const missing = requested.filter((file) => !files.includes(file))
    if (!missing.length) return
    busy = true
    render()
    const progress = el('downloadProgress')
    progress.hidden = false
    progress.value = 0
    progress.max = missing.length
    try {
      // Limit peak memory to one recording per batch.
      /* eslint-disable no-await-in-loop */
      for (const [i, file] of missing.entries()) {
        status(i + 1 + ' / ' + missing.length + ' · ' + audioLabel(file))
        await vault.load(file, (value) => {
          progress.value = i + value
        })
        progress.value = i + 1
        files = await vault.list()
      }
      /* eslint-enable no-await-in-loop */
      status('✓ ' + t.ready)
    } catch {
      status(t.error)
    } finally {
      busy = false
      progress.hidden = true
      render()
      if (autoPending) refresh()
    }
  }
  function refresh() {
    render()
    const wanted = options.autoDownload
      ? unique(options.favorites.map((m) => snapshot(m)))
      : []
    if (busy) {
      autoPending = true
      return
    }
    autoPending = false
    const signature = wanted.join(',')
    if (lastAuto !== signature) {
      lastAuto = signature
      download(wanted)
    }
  }
  for (const id of [
    'offlineTitle',
    'autoLabel',
    'addStep',
    'downloadSequence',
    'playSequence',
    'library'
  ])
    el(id).textContent = t[id]
  el('autoDownload').checked = options.autoDownload
  el('autoDownload').onchange = () => {
    options.autoDownload = el('autoDownload').checked
    save()
  }
  function saveLocally(files) {
    navigator.storage?.persist?.().catch(() => false)
    download(files)
  }
  el('downloadPractice').onclick = () => saveLocally(snapshot().files)
  el('addStep').onclick = () => {
    queue.push(snapshot())
    save()
  }
  el('downloadSequence').onclick = () => saveLocally(unique(queue))
  el('playSequence').onclick = () => play(queue.slice())
  async function prepare() {
    try {
      await cachePractice()
      el('shellStatus').textContent = '✓ ' + t.ready
    } catch {
      el('shellStatus').textContent = (await window.caches
        ?.match('/breathing')
        .catch(() => null))
        ? '✓ ' + t.ready
        : t.error
    }
  }
  window.addEventListener('online', () => {
    lastAuto = ''
    refresh()
    prepare()
  })
  render()
  prepare()
  vault
    .list()
    .then((saved) => {
      files = saved
      refresh()
    })
    .catch(() => status(t.error))
  return refresh
}
