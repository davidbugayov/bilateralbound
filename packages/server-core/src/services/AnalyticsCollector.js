/* jshint node: true, esversion: 11, strict: true */
'use strict'
const fs = require('node:fs')

const { validGroup } = require('./acquisition')
const languages = Object.keys(
  require('../../../web-client/src/i18n/discovery.json')
)
const publicPaths = new Set([
  '/',
  '/about',
  '/breathing',
  '/meditation',
  ...languages.map((l) => '/emdr-faq/' + l),
  ...require('../controllers/englishGuides').guides.map((g) => '/' + g.slug),
  ...require('../controllers/discovery').paths,
  ...require('./practiceGuides').paths
])
function pageBucket(page, source) {
  if (typeof page !== 'string') return
  const [path, lang, layout] = page.split('|')
  if (
    publicPaths.has(path) &&
    languages.includes(lang) &&
    ['narrow', 'wide'].includes(layout)
  )
    return [path, lang, layout, source].join('|')
}
class AnalyticsCollector {
  constructor(logger) {
    this.logger = logger
    this.startedAt = Date.now()
    // Counters (current session, reset on restart)
    this.currentWsViewers = 0
    this.currentWsControllers = 0
    // Persisted totals
    this.totalSessionsCreated = 0
    this.peakConcurrentSessions = 0
    this.totalViewerConnections = 0
    this.totalControllerConnections = 0
    this.totalHttpRequests = 0
    this.errors4xx = 0
    this.errors5xx = 0
    this.errors4xxPaths = {} // path -> count, top 50 kept
    this.completedSessionDurations = [] // last 200 durations in ms
    this.languageStats = {}
    this.totalPairedSessions = 0 // sessions where both viewer + controller connected
    this.totalPairTimeMs = 0 // cumulative ms from controller connect -> viewer connect
    this.pairedWithTimeCount = 0 // how many paired sessions have timing data
    // Timestamps of session creations for today/week/month breakdown (last 90 days kept)
    this.setupByCreationDay = {}
    this.funnelByCreationDay = {}
    this.aiByDay = {}
    this.excludedByDay = {}
    this.pagesByDay = {}
    this.entriesByDay = {}
    this.channelsByDay = {}
    this.audienceByDay = {}
    this._visits = new Map()
    this.sessionTimestamps = []
    // In-memory session tracking
    // Role flags track milestones. Live counts determine whether the roles overlap.
    this._sessionMeta = new Map()
    // Session error tracking
    this.sessionErrors = 0
    this.recentSessionErrors = [] // last 50: { ts, sessionId, type }
    // Stale sessions: controller created but viewer never connected
    this.totalStaleSessions = 0
    // Physics tick jitter tracking (circular buffer, last 120 intervals)
    this._physicsTickIntervals = new Array(120).fill(0)
    this._physicsTickHead = 0
    this._physicsTickCount = 0
    // Persist every N requests to reduce I/O
    this._requestsSinceLastPersist = 0
    this._persistDirty = false
    this._persistTimer = null
    this._persistPath = this._resolvePersistPath()
    this._loadPersistedData()
  }

  _resolvePersistPath() {
    const port = process.env.NODE_PORT || process.env.PORT || '3000'
    // Use persistent path to survive reboots (/tmp may be tmpfs)
    return `/var/lib/emdrbilateral/analytics-${port}.json`
  }

  _loadPersistedData() {
    try {
      if (fs.existsSync(this._persistPath)) {
        const data = JSON.parse(fs.readFileSync(this._persistPath, 'utf8'))
        this.totalSessionsCreated = data.totalSessionsCreated || 0
        this.peakConcurrentSessions = data.peakConcurrentSessions || 0
        this.totalViewerConnections = data.totalViewerConnections || 0
        this.totalControllerConnections = data.totalControllerConnections || 0
        this.totalHttpRequests = data.totalHttpRequests || 0
        this.errors4xx = data.errors4xx || 0
        this.errors5xx = data.errors5xx || 0
        this.errors4xxPaths = data.errors4xxPaths || {}
        this.completedSessionDurations = data.completedSessionDurations || []
        this.languageStats = data.languageStats || {}
        this.totalPairedSessions = data.totalPairedSessions || 0
        this.totalPairTimeMs = data.totalPairTimeMs || 0
        this.pairedWithTimeCount = data.pairedWithTimeCount || 0
        this.sessionErrors = data.sessionErrors || 0
        this.totalStaleSessions = data.totalStaleSessions || 0
        this.recentSessionErrors = data.recentSessionErrors || []
        this.funnelByCreationDay = data.funnelByCreationDay || {}
        this.channelsByDay = data.channelsByDay || {}
        this.aiByDay = data.aiByDay || {}
        this.excludedByDay = data.excludedByDay || {}
        this.pagesByDay = data.pagesByDay || {}
        this.entriesByDay = data.entriesByDay || {}
        this.audienceByDay = data.audienceByDay || {}
        this.setupByCreationDay = data.setupByCreationDay || {}
        this.sessionTimestamps = data.sessionTimestamps || []
      }
    } catch {
      /* ignore — fresh start */
    }
  }

  _persist() {
    this._persistDirty = true
    if (this._persistTimer) return
    this._persistTimer = setTimeout(() => {
      this._persistTimer = null
      if (!this._persistDirty) return
      this._persistDirty = false
      try {
        const data = {
          totalSessionsCreated: this.totalSessionsCreated,
          peakConcurrentSessions: this.peakConcurrentSessions,
          totalViewerConnections: this.totalViewerConnections,
          totalControllerConnections: this.totalControllerConnections,
          totalHttpRequests: this.totalHttpRequests,
          errors4xx: this.errors4xx,
          errors5xx: this.errors5xx,
          errors4xxPaths: this.errors4xxPaths,
          completedSessionDurations: this.completedSessionDurations.slice(-200),
          languageStats: this.languageStats,
          totalPairedSessions: this.totalPairedSessions,
          totalPairTimeMs: this.totalPairTimeMs,
          pairedWithTimeCount: this.pairedWithTimeCount,
          sessionErrors: this.sessionErrors,
          totalStaleSessions: this.totalStaleSessions,
          recentSessionErrors: this.recentSessionErrors.slice(-50),
          sessionTimestamps: this._trimTimestamps(
            Date.now() - 90 * 24 * 3600 * 1000
          ),
          channelsByDay: this.channelsByDay,
          aiByDay: this.aiByDay,
          excludedByDay: this.excludedByDay,
          pagesByDay: this.pagesByDay,
          entriesByDay: this.entriesByDay,
          audienceByDay: this.audienceByDay,
          funnelByCreationDay: this.funnelByCreationDay,
          setupByCreationDay: this.setupByCreationDay,
          savedAt: Date.now()
        }
        fs.writeFileSync(this._persistPath, JSON.stringify(data), 'utf8')
      } catch {
        /* ignore */
      }
    }, 2000)
    if (this._persistTimer.unref) this._persistTimer.unref()
  }

  _trimTimestamps(cutoffMs) {
    this.sessionTimestamps = this.sessionTimestamps.filter(
      (ts) => ts >= cutoffMs
    )
    return this.sessionTimestamps
  }

  _countSessionsSince(sinceMs) {
    return this.sessionTimestamps.filter((ts) => ts >= sinceMs).length
  }

  // Only aggregated counters persist. Visit keys stay in memory for up to 30 minutes.
  channelRow(group, day) {
    const groups = (this.channelsByDay[day] ??= {})
    return (groups[group] ??= {})
  }

  recordPayment(group) {
    if (!validGroup(group)) return
    const row = this.channelRow(group, new Date().toISOString().slice(0, 10))
    row.paid = (row.paid || 0) + 1
    this._persist()
  }

  recordMetric(key, metric) {
    const visit = this._visits.get(key)
    if (
      !visit ||
      (!visit.channel &&
        !(
          ['trial', 'shared', 'qrShown', 'tagLoaded', 'tagError'].includes(
            metric
          ) && visit.entry
        )) ||
      visit.until <= Date.now() ||
      typeof metric !== 'string' ||
      (!visit.created && (metric === 'shared' || metric === 'qrShown')) ||
      !/^(tagLoaded|tagError|shared|qrShown|demo|trial|checkout|D0|D7|D30|(CLS|INP|LCP)_(good|poor|needs-improvement))$/.test(
        metric
      )
    )
      return false
    this._milestone({ visit }, metric)
    this._persist()
    return true
  }

  recordVisit(key, sessionId, source, landing = false, group, page) {
    const ai = [
      'chatgpt',
      'perplexity',
      'gemini',
      'copilot',
      'alice',
      'claude'
    ].includes(source)
    if (landing && !ai && !validGroup(group)) return false
    if (
      typeof key !== 'string' ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key)
    )
      return false
    const now = Date.now()
    for (const [id, visit] of this._visits) {
      if (visit.until > now) break
      this._visits.delete(id)
    }
    let visit = this._visits.get(key)
    if (!visit) {
      const day = new Date(now).toISOString().slice(0, 10)
      visit = { day, until: now + 1800000 }
      if (validGroup(group)) {
        const sources = (this.entriesByDay[day] ??= {})
        visit.entry = sources[group.slice(2)] ??= { visits: 0 }
        visit.entry.visits++
        const bucket = pageBucket(page, group.slice(2))
        if (bucket) {
          const pages = (this.pagesByDay[day] ??= {})
          visit.pageRow = pages[bucket] ??= { visits: 0 }
          visit.pageRow.visits++
        }
      }
      if (ai) {
        const sources = (this.aiByDay[day] ??= {})
        visit.ai = sources[source] ??= { visits: 0 }
        visit.ai.visits++
      }
      if (this._visits.size >= 10000)
        this._visits.delete(this._visits.keys().next().value)
      this._visits.set(key, visit)
      const cutoff = new Date(now - 90 * 86400000).toISOString().slice(0, 10)
      for (const history of [
        this.audienceByDay,
        this.aiByDay,
        this.entriesByDay,
        this.pagesByDay,
        this.channelsByDay
      ])
        for (const date of Object.keys(history))
          if (date < cutoff) delete history[date]
    }
    if (!landing && !visit.channel && validGroup(group)) {
      visit.channel = this.channelRow(group, visit.day)
      visit.channel.visits = (visit.channel.visits || 0) + 1
    }
    if (!landing && !visit.row) {
      visit.row = this.audienceByDay[visit.day] ??= {
        visits: 0,
        created: 0,
        paired: 0,
        started: 0,
        confirmed: 0,
        returning: 0
      }
      visit.row.visits++
      for (const row of [visit.entry, visit.pageRow])
        if (row) row.home = (row.home || 0) + 1
    }
    const meta = this._sessionMeta.get(sessionId)
    if (meta && !meta.visit) {
      meta.visit = visit
      this._milestone(meta, 'created')
    }
    this._persist()
    return true
  }

  _milestone(meta, stage) {
    const visit = meta.visit
    if (!visit || visit.until <= Date.now() || visit[stage]) return
    visit[stage] = true
    for (const row of [
      visit.row,
      visit.channel,
      visit.entry,
      visit.ai,
      visit.pageRow
    ]) {
      if (row) row[stage] = (row[stage] || 0) + 1
    }
  }

  recordCopy(key) {
    const visit = this._visits.get(key)
    if (!visit?.created || visit.until <= Date.now() || visit.copied) return
    this._milestone({ visit }, 'copied')
    this._persist()
  }

  recordViewerRequest(sessionId, preview) {
    const meta = this._sessionMeta.get(sessionId)
    if (!meta) return
    if (!meta.viewers) {
      meta.preview = preview
    }
    this._milestone(meta, preview ? 'previewed' : 'viewerRequested')
    this._persist()
  }

  recordSessionCreated(sessionId, synthetic = false) {
    if (synthetic) {
      const day = new Date().toISOString().slice(0, 10)
      const row = (this.excludedByDay[day] ??= { synthetic: 0 })
      row.synthetic++
      const cutoff = new Date(Date.now() - 90 * 86400000)
        .toISOString()
        .slice(0, 10)
      for (const date of Object.keys(this.excludedByDay))
        if (date < cutoff) delete this.excludedByDay[date]
      this._persist()
      return
    }
    this.totalSessionsCreated++
    this.sessionTimestamps.push(Date.now())
    // Trim entries older than 90 days to cap memory
    if (this.sessionTimestamps.length > 5000) {
      this._trimTimestamps(Date.now() - 90 * 24 * 3600 * 1000)
    }
    // Cap _sessionMeta to prevent leak when sessions are LRU-evicted
    // without going through recordSessionEnded (e.g. _enforceSessionLimit)
    if (this._sessionMeta.size > 1200) {
      const oldestKey = this._sessionMeta.keys().next().value
      if (oldestKey) this._sessionMeta.delete(oldestKey)
    }
    // Keep the denominator and all later milestones in the same UTC cohort.
    const day = new Date().toISOString().slice(0, 10)
    const cohort = (this.setupByCreationDay[day] ??= {
      created: 0,
      shown: 0,
      opened: 0,
      confirmed: 0,
      firstStart: { confirmed: 0, opened: 0, shown: 0, unobserved: 0 }
    })
    cohort.created++
    const funnel = (this.funnelByCreationDay[day] ??= {
      created: 0,
      controllers: 0,
      paired: 0,
      started: 0,
      endedBeforePair: 0,
      endedAfterPairBeforeStart: 0,
      startDelayMs: 0,
      within30s: 0,
      within120s: 0,
      over120s: 0,
      returningBrowser: 0,
      firstBrowser: 0
    })
    funnel.created++
    const cutoff = new Date(Date.now() - 90 * 86400000)
      .toISOString()
      .slice(0, 10)
    for (const key of Object.keys(this.setupByCreationDay)) {
      if (key < cutoff) {
        delete this.setupByCreationDay[key]
        delete this.funnelByCreationDay[key]
      }
    }
    this._sessionMeta.set(sessionId, {
      cohort,
      funnel,
      startTs: Date.now(),
      viewerConnected: false,
      controllerConnected: false,
      hasPair: false,
      viewers: 0,
      controllers: 0
    })
    this._persist()
  }

  recordSetup(sessionId, stage) {
    const meta = this._sessionMeta.get(sessionId)
    if (!meta || meta.started || meta.preview) return
    const stages = ['shown', 'opened', 'confirmed']
    const index = stages.indexOf(stage)
    if (index < 0) return
    // An open or successful confirmation can arrive before the display beacon.
    for (const step of stages.slice(0, index + 1)) {
      if (!meta[step]) meta.cohort[step]++
      meta[step] = true
    }
    if (stage === 'confirmed') meta.currentConfirmed = true
    this._persist()
  }

  recordFirstStart(sessionId) {
    const meta = this._sessionMeta.get(sessionId)
    if (!meta || meta.preview) return
    if (meta.started) {
      meta.funnel.repeatStarts = (meta.funnel.repeatStarts || 0) + 1
      this._persist()
      return
    }
    meta.started = true
    const delay = Math.max(0, Date.now() - meta.startTs)
    meta.funnel.started++
    this._milestone(meta, 'started')
    if (meta.currentConfirmed) this._milestone(meta, 'confirmed')
    meta.funnel.startDelayMs += delay
    meta.funnel[
      delay <= 30000 ? 'within30s' : delay <= 120000 ? 'within120s' : 'over120s'
    ]++
    let stage = 'unobserved'
    if (meta.currentConfirmed) stage = 'confirmed'
    else if (meta.opened) stage = 'opened'
    else if (meta.shown) stage = 'shown'
    meta.cohort.firstStart[stage]++
    this._persist()
  }

  recordStartKind(sessionId, returning) {
    const meta = this._sessionMeta.get(sessionId)
    if (!meta?.started) return false
    if (!meta.classified) {
      meta.classified = true
      if (returning) this._milestone(meta, 'returning')
      meta.funnel[returning ? 'returningBrowser' : 'firstBrowser']++
      this._persist()
    }
    return true
  }

  recordSessionEnded(sessionId) {
    const meta = this._sessionMeta.get(sessionId)
    if (meta) {
      if (!meta.started && meta.controllerConnected)
        meta.funnel[
          meta.hasPair ? 'endedAfterPairBeforeStart' : 'endedBeforePair'
        ]++
      const duration = Date.now() - meta.startTs
      this.completedSessionDurations.push(duration)
      if (this.completedSessionDurations.length > 200) {
        this.completedSessionDurations.shift()
      }
      // Track sessions where viewer never connected (stale/funnel drop)
      if (meta.controllerConnected && !meta.viewerConnected) {
        this.totalStaleSessions++
      }
      this._sessionMeta.delete(sessionId)
      this._persist()
    }
  }

  _connected(sessionId, role) {
    const meta = this._sessionMeta.get(sessionId)
    if (!meta) return
    const viewer = role === 'viewer'
    const flag = viewer ? 'viewerConnected' : 'controllerConnected'
    const side = viewer ? 'viewers' : 'controllers'
    if (viewer && meta.preview) {
      meta.viewers++
      return
    }
    if (meta[flag]) {
      const repeat = viewer ? 'viewerRejoins' : 'controllerRejoins'
      meta.funnel[repeat] = (meta.funnel[repeat] || 0) + 1
    } else if (!viewer) meta.funnel.controllers++
    if (viewer) {
      meta.currentConfirmed = false
      this._milestone(meta, 'viewerJoined')
    }
    meta[flag] = true
    if (!meta.viewers && !meta.controllers) meta.waitingSince = Date.now()
    meta[side]++
    if (meta.viewers && meta.controllers && !meta.hasPair && !meta.preview) {
      meta.hasPair = true
      meta.funnel.paired++
      this._milestone(meta, 'paired')
      this.totalPairedSessions++
      this.totalPairTimeMs += Math.max(0, Date.now() - meta.waitingSince)
      this.pairedWithTimeCount++
    }
    this._persist()
  }

  recordViewerConnected(sessionId) {
    this.totalViewerConnections++
    this.currentWsViewers++
    this._connected(sessionId, 'viewer')
  }

  recordViewerDisconnected(sessionId) {
    this.currentWsViewers = Math.max(0, this.currentWsViewers - 1)
    const meta = this._sessionMeta.get(sessionId)
    if (meta) meta.viewers = Math.max(0, meta.viewers - 1)
  }

  recordControllerConnected(sessionId) {
    this.totalControllerConnections++
    this.currentWsControllers++
    this._connected(sessionId, 'controller')
  }

  recordControllerDisconnected(sessionId) {
    this.currentWsControllers = Math.max(0, this.currentWsControllers - 1)
    const meta = this._sessionMeta.get(sessionId)
    if (meta) meta.controllers = Math.max(0, meta.controllers - 1)
  }

  recordHttpRequest() {
    this.totalHttpRequests++
    this._requestsSinceLastPersist++
    if (this._requestsSinceLastPersist >= 100) {
      this._requestsSinceLastPersist = 0
      this._persist()
    }
  }

  recordHttpError(statusCode, path) {
    if (statusCode >= 500) {
      this.errors5xx++
    } else if (statusCode >= 400) {
      this.errors4xx++
      if (path) {
        this.errors4xxPaths[path] = (this.errors4xxPaths[path] || 0) + 1
        // Keep only top 50 paths to cap memory
        const entries = Object.entries(this.errors4xxPaths)
        if (entries.length > 50) {
          entries.sort((a, b) => b[1] - a[1])
          this.errors4xxPaths = Object.fromEntries(entries.slice(0, 50))
        }
      }
    }
    this._persist()
  }

  recordSessionError(sessionId, type) {
    this.sessionErrors++
    this.recentSessionErrors.push({ ts: Date.now(), sessionId, type })
    if (this.recentSessionErrors.length > 50) this.recentSessionErrors.shift()
    this._persist()
  }

  recordPhysicsTick(actualIntervalMs) {
    this._physicsTickIntervals[this._physicsTickHead] = actualIntervalMs
    this._physicsTickHead = (this._physicsTickHead + 1) % 120
    if (this._physicsTickCount < 120) this._physicsTickCount++
  }

  recordLanguage(lang) {
    if (!lang || typeof lang !== 'string') return
    this.languageStats[lang] = (this.languageStats[lang] || 0) + 1
    const total = Object.values(this.languageStats).reduce((a, b) => a + b, 0)
    if (total % 20 === 0) this._persist()
  }

  updatePeak(currentCount) {
    if (currentCount > this.peakConcurrentSessions) {
      this.peakConcurrentSessions = currentCount
      this._persist()
    }
  }

  /**
   * Compute percentile from sorted array
   */
  _percentile(sorted, p) {
    if (sorted.length === 0) return 0
    const idx = Math.ceil((p / 100) * sorted.length) - 1
    return sorted[Math.max(0, idx)]
  }

  getStats(currentSessionCount = 0) {
    const now = Date.now()
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)
    const uptimeSec = Math.floor((now - this.startedAt) / 1000)
    const durations = this.completedSessionDurations
    const sortedDurations =
      durations.length > 0 ? [...durations].sort((a, b) => a - b) : []
    const avgDurationMs =
      durations.length > 0
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : 0
    const maxDurationMs = durations.length > 0 ? Math.max(...durations) : 0
    const sortedLangs = Object.entries(this.languageStats)
      .sort((a, b) => b[1] - a[1])
      .reduce((obj, [k, v]) => {
        obj[k] = v
        return obj
      }, {})

    const ticks =
      this._physicsTickCount > 0
        ? this._physicsTickIntervals.slice(0, this._physicsTickCount)
        : []
    const TARGET_TICK_MS = 1000 / 60
    const avgTickMs = ticks.length
      ? Math.round((ticks.reduce((a, b) => a + b, 0) / ticks.length) * 10) / 10
      : 0
    const maxTickMs = ticks.length
      ? Math.round(Math.max(...ticks) * 10) / 10
      : 0
    const jitterMs = ticks.length
      ? Math.round(
          Math.max(...ticks.map((t) => Math.abs(t - TARGET_TICK_MS))) * 10
        ) / 10
      : 0

    const avgPairTimeMs =
      this.pairedWithTimeCount > 0
        ? Math.round(this.totalPairTimeMs / this.pairedWithTimeCount)
        : 0

    const sorted4xxPaths = Object.entries(this.errors4xxPaths)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .reduce((obj, [k, v]) => {
        obj[k] = v
        return obj
      }, {})

    return {
      server: {
        startedAt: new Date(this.startedAt).toISOString(),
        uptimeSec,
        uptimeHuman: this._formatUptime(uptimeSec)
      },
      channelsByDay: this.channelsByDay,
      aiByDay: this.aiByDay,
      excludedByDay: this.excludedByDay,
      pagesByDay: this.pagesByDay,
      entriesByDay: this.entriesByDay,
      audienceByDay: this.audienceByDay,
      funnelByCreationDay: this.funnelByCreationDay,
      setupByCreationDay: this.setupByCreationDay,
      sessions: {
        totalCreated: this.totalSessionsCreated,
        today: this._countSessionsSince(startOfToday.getTime()),
        last7days: this._countSessionsSince(now - 7 * 24 * 3600 * 1000),
        last30days: this._countSessionsSince(now - 30 * 24 * 3600 * 1000),
        currentActive: currentSessionCount,
        peakConcurrent: this.peakConcurrentSessions,
        completedCount: durations.length,
        pairedSessions: this.totalPairedSessions,
        pairRate:
          this.totalSessionsCreated > 0
            ? `${Math.round((this.totalPairedSessions / this.totalSessionsCreated) * 100)}%`
            : '0%',
        avgTimeToViewerMs: avgPairTimeMs,
        avgTimeToViewerHuman: this._formatDuration(avgPairTimeMs),
        avgDurationMs,
        maxDurationMs,
        p50DurationMs: this._percentile(sortedDurations, 50),
        p90DurationMs: this._percentile(sortedDurations, 90),
        p99DurationMs: this._percentile(sortedDurations, 99),
        avgDurationHuman: this._formatDuration(avgDurationMs),
        maxDurationHuman: this._formatDuration(maxDurationMs),
        p50DurationHuman: this._formatDuration(
          this._percentile(sortedDurations, 50)
        ),
        p90DurationHuman: this._formatDuration(
          this._percentile(sortedDurations, 90)
        ),
        staleSessions: this.totalStaleSessions,
        staleRate:
          this.totalSessionsCreated > 0
            ? `${Math.round((this.totalStaleSessions / this.totalSessionsCreated) * 100)}%`
            : '0%'
      },
      connections: {
        totalViewers: this.totalViewerConnections,
        totalControllers: this.totalControllerConnections,
        currentWsViewers: this.currentWsViewers,
        currentWsControllers: this.currentWsControllers
      },
      http: {
        totalRequests: this.totalHttpRequests,
        errors4xx: this.errors4xx,
        errors5xx: this.errors5xx,
        errors4xxPaths: sorted4xxPaths
      },
      physics: {
        avgTickMs,
        maxTickMs,
        jitterMs,
        sampleCount: ticks.length
      },
      languages: sortedLangs,
      sessionErrors: {
        total: this.sessionErrors,
        recent: this.recentSessionErrors.slice(-20)
      }
    }
  }

  _formatUptime(sec) {
    const d = Math.floor(sec / 86400)
    const h = Math.floor((sec % 86400) / 3600)
    const m = Math.floor((sec % 3600) / 60)
    const s = sec % 60
    if (d > 0) return `${d}d ${h}h ${m}m`
    if (h > 0) return `${h}h ${m}m`
    if (m > 0) return `${m}m ${s}s`
    return `${s}s`
  }

  _formatDuration(ms) {
    if (ms === 0) return 'n/a'
    const sec = Math.floor(ms / 1000)
    const min = Math.floor(sec / 60)
    const s = sec % 60
    if (min > 0) return `${min}m ${s}s`
    return `${sec}s`
  }
}

module.exports = AnalyticsCollector
