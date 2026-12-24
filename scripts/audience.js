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
      '/api/analytics | python3 -c \'import json,sys;r=json.load(sys.stdin);print(json.dumps({k:r[k] for k in ("aiByDay","audienceByDay","funnelByCreationDay","setupByCreationDay")}))\''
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
  console.table(rows)
  console.log(
    'ИИ — визиты с согласием на публичных страницах по первому источнику. Старт требует подключения обеих сторон. Ноль визитов означает отсутствие зарегистрированных переходов.'
  )
  console.table(aiReport(sites, from, to))
  console.log(
    'Все серверные сессии по дате создания UTC, включая тесты. Этап проверки для первого старта. unobserved — данных о проверке нет.'
  )
  console.table(sessions)
  console.log(
    'firstStarts и repeatStarts — первые и повторные запуски всех сессий по дате создания, включая тесты. Rejoins — повторные подключения. Сумма доменов не является числом уникальных людей.'
  )
}
module.exports = report
module.exports.aiReport = aiReport
