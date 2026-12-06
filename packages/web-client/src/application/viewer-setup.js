'use strict'

function createViewerSetup(sessionId, { canTestSound, playTestSound }) {
  const panel = document.getElementById('viewerSetup')
  const sound = document.getElementById('viewerSetupSound')
  const confirm = document.getElementById('viewerSetupConfirm')
  const feedback = document.getElementById('viewerSetupFeedback')
  const success = document.getElementById('viewerSetupSuccess')
  const error = document.getElementById('viewerSetupError')
  let checked = false
  let started = false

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
    checked = await notifyTherapist()
    confirm.disabled = checked
    feedback.hidden = false
    success.hidden = !checked
    error.hidden = checked
  })

  return {
    update({ connected, paused }) {
      if (paused === false) started = true
      panel.hidden = !connected || started
      sound.hidden = !canTestSound()
    },
    notifyOnReconnect() {
      if (checked && !started) void notifyTherapist()
    }
  }
}

module.exports = createViewerSetup
