'use strict'

function createViewerSetup(sessionId, { canTestSound, playTestSound }) {
  const panel = document.getElementById('viewerSetup')
  const details = panel.querySelector('details')
  const skip = document.getElementById('viewerSetupSkip')
  let skipped = false
  skip.addEventListener('click', () => {
    skipped = true
    panel.hidden = true
  })
  const sound = document.getElementById('viewerSetupSound')
  const confirm = document.getElementById('viewerSetupConfirm')
  const feedback = document.getElementById('viewerSetupFeedback')
  const success = document.getElementById('viewerSetupSuccess')
  const error = document.getElementById('viewerSetupError')
  let checked = false
  let started = false

  const reported = new Set()
  function reportVisibility() {
    if (panel.hidden || document.hidden || started) return
    const rect = panel.getBoundingClientRect()
    if (
      !rect.width ||
      !rect.height ||
      rect.bottom <= 0 ||
      rect.top >= globalThis.innerHeight
    )
      return
    const stage = details.open ? 'opened' : 'shown'
    if (reported.has(stage)) return
    reported.add('shown')
    reported.add(stage)
    void globalThis
      .csrfFetch(`/api/session/${sessionId}/viewer/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage })
      })
      .catch(() => {})
  }
  details.addEventListener('toggle', reportVisibility)
  document.addEventListener('visibilitychange', reportVisibility)

  sound.addEventListener('click', playTestSound)

  async function notifyTherapist() {
    try {
      const response = await globalThis.csrfFetch(
        `/api/session/${sessionId}/viewer/check`,
        { method: 'POST' }
      )
      return response.ok
    } catch {
      return false
    }
  }

  confirm.addEventListener('click', async () => {
    confirm.disabled = true
    skip.disabled = true
    checked = await notifyTherapist()
    skip.disabled = false
    skip.hidden = checked
    confirm.disabled = checked
    feedback.hidden = false
    success.hidden = !checked
    error.hidden = checked
  })

  return {
    update({ connected, paused }) {
      if (paused === false) started = true
      const wasHidden = panel.hidden
      panel.hidden = !connected || started || skipped
      if (wasHidden && !panel.hidden) requestAnimationFrame(reportVisibility)
      sound.hidden = !canTestSound()
    },
    notifyOnReconnect() {
      if (checked && !started) void notifyTherapist()
    }
  }
}

module.exports = createViewerSetup
