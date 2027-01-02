'use strict'
const { execFileSync } = require('node:child_process')

function totals(data, from, to) {
  const sum = {}
  for (const [date, values] of Object.entries(data)) {
    if (date < from || date > to) continue
    for (const [key, value] of Object.entries(values)) {
      if (Number.isFinite(value)) sum[key] = (sum[key] || 0) + value
    }
  }
  return sum
}
function report(sites, from, to) {
  const results = {}
  for (const [domain, stats] of Object.entries(sites)) {
    const a = totals(stats.audienceByDay, from, to)
    const f = totals(stats.funnelByCreationDay, from, to)
    results[domain] = {
      visits: a.visits || 0,
      created: a.created || 0,
      copied: a.copied || 0,
      qrShown: a.qrShown || 0,
      shared: a.shared || 0,
      previewed: a.previewed || 0,
      viewerRequested: a.viewerRequested || 0,
      viewerJoined: a.viewerJoined || 0,
      paired: a.paired || 0,
      started: a.started || 0,
      confirmed: a.confirmed || 0,
      returning: a.returning || 0,
      firstStarts: f.started || 0,
      repeatStarts: f.repeatStarts || 0,
      viewerRejoins: f.viewerRejoins || 0,
      controllerRejoins: f.controllerRejoins || 0
    }
  }
  const combined = {}
  for (const row of Object.values(results)) {
    for (const [key, value] of Object.entries(row))
      combined[key] = (combined[key] || 0) + value
  }
  results.total = combined
  for (const row of Object.values(results))
    row.startRate = row.visits
      ? ((100 * row.started) / row.visits).toFixed(1) + '%'
      : '—'
  return results
}
function entryReport(sites, from, to, byPage = false) {
  const rows = []
  for (const [domain, stats] of Object.entries(sites)) {
    const groups = new Map()
    for (const [day, sources] of Object.entries(
      (byPage ? stats.pagesByDay : stats.entriesByDay) || {}
    )) {
      if (day < from || day > to) continue
      for (const [source, data] of Object.entries(sources)) {
        if (!groups.has(source)) groups.set(source, {})
        groups.get(source)[day] = data
      }
    }
    for (const [source, days] of groups) {
      const row = totals(days, from, to)
      const stages = [
        'visits',
        'home',
        ...(byPage ? ['trial'] : ['tagLoaded', 'tagError']),
        'created',
        'copied',
        'qrShown',
        'shared',
        'paired',
        'started',
        'confirmed'
      ]
      const [path, lang, layout, channel] = source.split('|')
      rows.push({
        domain,
        ...(byPage ? { path, lang, layout, source: channel } : { source }),
        ...Object.fromEntries(stages.map((k) => [k, row[k] || 0])),
        startRate: row.visits
          ? ((100 * (row.started || 0)) / row.visits).toFixed(1) + '%'
          : '—'
      })
    }
  }
  return rows
}
function channelReport(sites, from, to) {
  const groups = {},
    totalsByDay = {}
  for (const stats of Object.values(sites)) {
    for (const [day, buckets] of Object.entries(stats.channelsByDay || {})) {
      for (const [group, counts] of Object.entries(buckets)) {
        const site =
          group[0] === 'r' ? 'emdrbilateral.ru' : 'emdrbilateral.online'
        const daily = (totalsByDay[site] ??= {})
        const row = (daily[day] ??= {})
        for (const [metric, n] of Object.entries(counts))
          row[metric] = (row[metric] || 0) + n
        if (day < from || day > to) continue
        const target = (groups[group] ??= {
          site,
          variant: group[1],
          source: group.slice(2),
          visits: 0,
          created: 0,
          paired: 0,
          started: 0,
          checkout: 0,
          paid: 0
        })
        for (const [metric, n] of Object.entries(counts))
          target[metric] = (target[metric] || 0) + n
      }
    }
  }
  const rows = Object.values(groups).map(
    ({
      site,
      variant,
      source,
      visits,
      demo = 0,
      created,
      paired,
      started,
      checkout,
      paid
    }) => ({
      site,
      variant,
      source,
      visits,
      demo,
      created,
      paired,
      started,
      checkout,
      paid,
      paidPer100: visits ? +((paid * 100) / visits).toFixed(2) : null
    })
  )
  const quality = []
  for (const [site, daily] of Object.entries(totalsByDay)) {
    const sum = totals(daily, from, to)
    const result = { site }
    for (const name of ['CLS', 'INP', 'LCP']) {
      const good = sum[name + '_good'] || 0
      const n =
        good +
        (sum[name + '_poor'] || 0) +
        (sum[name + '_needs-improvement'] || 0)
      result[name] = n ? good + '/' + n : null
    }
    for (const age of [7, 30]) {
      const shift = (date) =>
        new Date(Date.parse(date) - age * 86400000).toISOString().slice(0, 10)
      const base = totals(daily, shift(from), shift(to)).D0
      result['D' + age] = base ? (sum['D' + age] || 0) + '/' + base : null
    }
    quality.push(result)
  }
  return { rows, quality }
}
function aiReport(sites, from, to) {
  const rows = []
  for (const source of [
    'chatgpt',
    'perplexity',
    'gemini',
    'copilot',
    'alice',
    'claude'
  ]) {
    const daily = {}
    for (const [site, stats] of Object.entries(sites)) {
      daily[site] = Object.fromEntries(
        Object.entries(stats.aiByDay || {}).map(([day, sources]) => [
          day,
          sources[source] || {}
        ])
      )
    }
    const selected = Object.fromEntries(
      Object.entries(daily).map(([site, audienceByDay]) => [
        site,
        { audienceByDay, funnelByCreationDay: {} }
      ])
    )
    for (const [
      site,
      { visits, created, paired, started, confirmed, startRate }
    ] of Object.entries(report(selected, from, to))) {
      rows.push({
        site,
        source,
        visits,
        created,
        paired,
        started,
        confirmed,
        startRate
      })
    }
  }
  return rows
}

if (require.main === module) {
  const today = new Date().toISOString().slice(0, 10)
  const [from = today, to = today] = process.argv.slice(2)
  if (
    ![from, to].every(
      (v) =>
        /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v).toISOString().startsWith(v)
    ) ||
    to < from
  )
    throw Error('Use YYYY-MM-DD YYYY-MM-DD (UTC)')
  const sites = {}
  for (const [domain, port] of [
    ['emdrbilateral.online', 8080],
    ['emdrbilateral.ru', 8081]
  ]) {
    const cmd =
      'curl -fsS --max-time 8 http://localhost:' +
      port +
      '/api/analytics | python3 -c \'import json,sys;r=json.load(sys.stdin);print(json.dumps({k:r.get(k,{}) for k in ("entriesByDay","pagesByDay","excludedByDay","channelsByDay","aiByDay","audienceByDay","funnelByCreationDay","setupByCreationDay")}))\''
    sites[domain] = JSON.parse(
      execFileSync('ssh', ['-o', 'BatchMode=yes', 'vps', cmd], {
        encoding: 'utf8'
      })
    )
  }
  console.log(
    from,
    '—',
    to,
    'UTC. Визиты с согласием на главной, 30 минут на вкладку. Этапы считаются один раз за визит.'
  )
  const rows = report(sites, from, to)
  const sessions = {}
  for (const [domain, stats] of Object.entries(sites)) {
    const {
      created = 0,
      controllers = 0,
      paired = 0,
      started = 0,
      repeatStarts = 0
    } = totals(stats.funnelByCreationDay, from, to)
    const starts = totals(
      Object.fromEntries(
        Object.entries(stats.setupByCreationDay).map(([day, row]) => [
          day,
          row.firstStart || {}
        ])
      ),
      from,
      to
    )
    const { confirmed = 0, opened = 0, shown = 0, unobserved = 0 } = starts
    sessions[domain] = {
      excludedTests: totals(stats.excludedByDay || {}, from, to).synthetic || 0,
      created,
      controllers,
      paired,
      started,
      confirmed,
      withoutConfirmation: opened + shown,
      unobserved,
      repeatStarts
    }
    if (!rows[domain].visits)
      console.log(
        domain,
        '— визиты с согласием не зарегистрированы, конверсия неизвестна.'
      )
  }
  const channels = channelReport(sites, from, to)
  console.log(
    'Группы главной. Оплаты за период на 100 визитов, включая оплаты по ранее созданным счетам.'
  )
  console.table(channels.rows)
  console.log(
    'Главная. Хорошие показатели / измерения и возвраты / первые визиты когорты.'
  )
  console.table(channels.quality)
  console.table(rows)
  console.log(
    'Первый источник на публичных страницах. home — дошли до главной. Действия приглашения могут пересекаться.'
  )
  console.table(entryReport(sites, from, to))
  console.log(
    'Страница входа. trial — ручной запуск проверки без создания сессии, started — парный запуск.'
  )
  console.table(entryReport(sites, from, to, true))
  console.log(
    'ИИ — визиты с согласием на публичных страницах по первому источнику. Старт требует подключения обеих сторон. Ноль визитов означает отсутствие зарегистрированных переходов.'
  )
  console.table(aiReport(sites, from, to))
  console.log(
    'Все серверные сессии по дате создания UTC, без распознанных автотестов с версии 2.39.927. Этап проверки для первого старта. unobserved — данных о проверке нет.'
  )
  console.table(sessions)
  console.log(
    'firstStarts и repeatStarts — первые и повторные запуски всех сессий по дате создания, без распознанных автотестов с версии 2.39.927. Rejoins — повторные подключения. Сумма доменов не является числом уникальных людей.'
  )
}
module.exports = report
module.exports.entryReport = entryReport
module.exports.aiReport = aiReport
module.exports.channelReport = channelReport
