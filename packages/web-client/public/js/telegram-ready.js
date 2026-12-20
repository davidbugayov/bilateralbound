'use strict'
;(() => {
  let mini =
    /tgWebApp(Data|Version|Platform)=/.test(location.hash) ||
    Boolean(window.TelegramWebviewProxy?.postEvent)
  try {
    // Internal links drop the launch fragment. The SDK restores its own parameters.
    if (mini) sessionStorage.setItem('bb.telegram', '1')
    else mini = sessionStorage.getItem('bb.telegram') === '1'
  } catch {
    // Storage can be disabled in an embedded browser.
  }
  if (!mini) return
  window.telegramReady = new Promise((resolve) => {
    const sdk = document.createElement('script')
    sdk.src = 'https://telegram.org/js/telegram-web-app.js?65'
    sdk.onload = sdk.onerror = resolve
    document.head.append(sdk)
    setTimeout(resolve, 15000)
  })
})()
