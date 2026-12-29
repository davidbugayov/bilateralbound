/* jshint node: true, esversion: 11, strict: true */
'use strict'

/**
 * Subscription routes: check/status + Telegram webhook.
 * All subscription logic lives in SubscriptionService — this is just HTTP glue.
 *
 * Key change: subscriptions are tied to telegramUserId, NOT to customId.
 * After payment, the customId is linked to the user's Telegram account.
 *
 * Bot messages support 8 languages via bot-translations.js.
 */

const {
  t,
  siteUrl,
  dateLocale,
  getCommandsForLang,
  autoRenewText
} = require('../services/bot-translations')
const { labels, language } = require('../services/PracticeReminders')
const crypto = require('node:crypto')

const { validGroup, splitInvoice } = require('../services/acquisition')
function registerSubscriptionRoutes(
  app,
  subscriptionService,
  {
    logger,
    telegramBot,
    reminders,
    access,
    analytics,
    priceStars,
    testMode,
    webhookSecret,
    baseUrl,
    isDev
  },
  linkAccessService
) {
  const STARS_PRICE = priceStars || 75
  if (!subscriptionService) {
    logger.warn(
      'SubscriptionService not provided — subscription routes disabled'
    )
    return
  }

  function account(req, link) {
    return access.account({
      initData: req.body?.initData || req.query.initData,
      link
    })
  }

  // ------------------------------------------------------------------
  // POST /api/subscription/:customId/check
  // Check if a custom ID is linked to an active subscription.
  // Returns { active: boolean, subscription: { expiresAt, ... } | null }
  // ------------------------------------------------------------------
  app.post('/api/subscription/:customId/check', async (req, res) => {
    const { customId } = req.params
    if (!customId || !/^[A-Za-z0-9_-]{3,64}$/.test(customId)) {
      return res.status(400).json({ error: 'Invalid customId format' })
    }

    const subscription = await access.check({ id: customId })
    res.json({ active: Boolean(subscription), subscription })
  })

  // ------------------------------------------------------------------
  // POST /api/subscription/activate-by-telegram
  // Called from main page after payment: links customId to telegramUserId
  // Body: { customId, initData }
  // ------------------------------------------------------------------
  app.post('/api/subscription/activate-by-telegram', async (req, res) => {
    const { customId } = req.body || {}
    if (!customId) {
      return res.status(400).json({ error: 'Missing customId' })
    }

    const grant = await account(req, customId)
    if (grant?.conflict) return res.status(409).json({ error: grant.conflict })
    const userId = grant?.userId
    if (!userId) {
      return res.status(403).json({
        error: 'Proof of Telegram account ownership required',
        hint: 'Send initData from Telegram.WebApp.initData'
      })
    }

    // Check that the user has an active subscription
    if (!grant.status.active) {
      return res.status(402).json({
        error: 'No active subscription',
        message: 'Please subscribe via Telegram first'
      })
    }

    res.json({ success: true, customId, telegramUserId: userId })
  })

  // ------------------------------------------------------------------
  // GET /api/link-access/:sessionId/check
  // Check if the current browser (bb_lk cookie) has unlocked access for this session.
  // Returns { unlocked: boolean, unlockedUntil: number|null }
  // ------------------------------------------------------------------
  app.get('/api/link-access/:sessionId/check', (req, res) => {
    if (!linkAccessService) {
      return res.json({ unlocked: false, unlockedUntil: null })
    }
    const { sessionId } = req.params
    const BROWSER_COOKIE = 'bb_lk'
    const browserId = req.cookies && req.cookies[BROWSER_COOKIE]
    if (!browserId) {
      return res.json({ unlocked: false, unlockedUntil: null })
    }
    const state = linkAccessService.get(browserId, sessionId)
    const now = Date.now()
    const unlocked = !!(state.unlockedUntil && state.unlockedUntil > now)
    res.json({
      unlocked,
      unlockedUntil: unlocked ? state.unlockedUntil : null
    })
  })

  // ------------------------------------------------------------------
  // POST /api/link-access/:sessionId/unlock
  // Unlock repeated access to a session link for the current browser.
  // Requires active subscription — proof of Telegram account ownership via initData.
  // Body: { initData }
  // On success, the browser's bb_lk cookie is marked as unlocked until subscription expiry.
  // ------------------------------------------------------------------
  app.post('/api/link-access/:sessionId/unlock', async (req, res) => {
    if (!linkAccessService) {
      return res
        .status(500)
        .json({ error: 'Link access service not available' })
    }
    const { sessionId } = req.params

    // Validate sessionId format (same constraints as customId)
    if (!sessionId || !/^[A-Za-z0-9_-]{3,64}$/.test(sessionId)) {
      return res.status(400).json({ error: 'Invalid sessionId format' })
    }

    // Verify Telegram account ownership via initData
    const grant = await account(req)
    const userId = grant?.userId
    if (!userId) {
      return res.status(403).json({
        error: 'Proof of Telegram account ownership required',
        i18nKey: 'paywall.proofRequired',
        hint: 'Send initData from Telegram.WebApp.initData or hash from Login Widget'
      })
    }

    // Check active subscription
    if (!grant.status.active) {
      return res.status(402).json({
        error: 'No active subscription',
        i18nKey: 'paywall.noSubscription',
        message:
          'No active subscription found for this Telegram User ID. Please subscribe via @emdrbilateral_bot (75⭐ / 30 days).'
      })
    }

    // Get subscription expiry
    const status = grant.status
    const expiresAt =
      status && status.expiresAt
        ? status.expiresAt
        : Date.now() + subscriptionService.durationMs

    // Get or issue browser cookie
    const BROWSER_COOKIE = 'bb_lk'
    let browserId = req.cookies && req.cookies[BROWSER_COOKIE]
    if (!browserId) {
      browserId = require('node:crypto').randomUUID()
      res.cookie(BROWSER_COOKIE, browserId, {
        httpOnly: true,
        secure: !req.app.get('isDev'),
        sameSite: 'lax',
        maxAge: 365 * 24 * 60 * 60 * 1000 // 1 year
      })
    }

    // Unlock access
    linkAccessService.setUnlocked(browserId, sessionId, expiresAt)

    // Also set a non-httpOnly cookie so the subscription badge can read it client-side
    // without needing an API call. Cookie name: sub_active, value: expiry timestamp.
    res.cookie('sub_active', String(expiresAt), {
      httpOnly: false,
      secure: !req.app.get('isDev'),
      sameSite: 'lax',
      maxAge: 365 * 24 * 60 * 60 * 1000 // 1 year
    })

    logger.info(
      {
        browserId,
        sessionId,
        telegramUserId: userId,
        expiresAt: new Date(expiresAt).toISOString()
      },
      'Link access unlocked via subscription verification'
    )

    res.json({ success: true, unlockedUntil: expiresAt })
  })

  // ------------------------------------------------------------------
  // GET /api/subscription/status/:telegramUserId
  // Check subscription status for a Telegram user.
  // Requires proof of ownership via initData (query param or Authorization header).
  // ------------------------------------------------------------------
  app.get('/api/subscription/status/:telegramUserId', async (req, res) => {
    const paramUserId = Number.parseInt(req.params.telegramUserId, 10)
    if (!paramUserId) {
      return res.status(400).json({ error: 'Invalid telegramUserId' })
    }

    // Require proof of ownership — initData must validate to the same user
    const grant = await account(req)
    const verifiedUserId = grant?.userId
    if (!verifiedUserId) {
      return res
        .status(401)
        .json({ error: 'Proof of Telegram account ownership required' })
    }

    // Ensure the verified user matches the requested user
    if (verifiedUserId !== paramUserId) {
      return res
        .status(403)
        .json({ error: 'Access denied — ownership mismatch' })
    }

    res.json(grant.status)
  })

  // ------------------------------------------------------------------
  function validClientId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9_-]{3,64}$/.test(id)
  }
  function taken(id, userId) {
    const owner = subscriptionService.getCustomIdOwner(id)
    return owner != null && owner !== userId
  }
  function parseInvoice(payload, userId) {
    if (!userId || typeof payload !== 'string') return null
    if (payload === 'renew_' + userId) return { renewal: true, clientId: null }
    if (payload === 'subscription:' + userId) return { clientId: null }
    // Older invoices used the raw client ID.
    const attributed = splitInvoice(payload)
    const clientId = attributed.payload.replace(/^client:/, '')
    return validClientId(clientId)
      ? { clientId, group: attributed.group }
      : null
  }

  function applyLanguage(userId, chatId, lang) {
    subscriptionService.setUserLanguage(userId, lang)
    if (chatId === userId) {
      telegramBot?.setPracticeMenu(chatId, lang)
      telegramBot?.setMyCommands(lang, chatId)
    }
    reminders?.setLanguage(userId, lang)
  }

  function statusMessage(status, lang) {
    if (!status.active) return t('status_inactive', lang)
    return t('status_active', lang, {
      expDate: new Date(status.expiresAt).toLocaleDateString(dateLocale(lang)),
      clients: String(status.customIds?.length || 0),
      autoRenew: autoRenewText(lang, status.autoRenew)
    })
  }

  function detectLanguage(update) {
    let lang = update.message?.from?.language_code || 'en'
    let langFromPayload = null
    if (update.message?.text && update.message.text.startsWith('/start ')) {
      const payloadMatch = update.message.text.match(
        /__lang_([a-z]{2}(?:-[A-Z]{2})?)(?:_client(?:_[a-zA-Z]+)?|_status)?$/
      )
      if (payloadMatch) {
        langFromPayload = language(payloadMatch[1])
        lang = langFromPayload
        const senderId = update.message?.from?.id
        if (senderId) {
          applyLanguage(senderId, update.message.chat.id, lang)
        }
      }
    }
    // Resolve stored language preference (overrides Telegram locale)
    const telegramUserId = update.message?.from?.id
    if (telegramUserId) {
      const storedLang = subscriptionService.getUserLanguage(telegramUserId)
      if (storedLang) lang = storedLang
    }
    return lang
  }

  // ------------------------------------------------------------------
  // POST /api/subscription/test-activate (TEST MODE ONLY)
  // Simulates a successful payment — activates subscription and links customId.
  // Only available when SUBSCRIPTION_TEST_MODE=true AND NODE_ENV=development.
  // Body: { telegramUserId: number, customId: string }
  // ------------------------------------------------------------------
  app.post('/api/subscription/test-activate', (req, res) => {
    // Only available in development — never exposed in production behind nginx
    if (!isDev) {
      return res.status(404).json({ error: 'Not found' })
    }
    if (!testMode) {
      return res.status(404).json({ error: 'Not found' })
    }

    const { telegramUserId, customId } = req.body || {}
    const tgId = Number.parseInt(telegramUserId, 10)
    if (!tgId || !customId) {
      return res
        .status(400)
        .json({ error: 'Missing telegramUserId or customId' })
    }

    // Use a fake charge ID for test
    const testToken = 'test_' + Date.now()
    const result = subscriptionService.activate(tgId, testToken, 75)
    if (!result.success) {
      return res.status(400).json({ error: result.error })
    }

    subscriptionService.linkCustomId(customId, tgId)
    logger.info(
      { telegramUserId: tgId, customId, testToken },
      'TEST: subscription activated'
    )

    res.json({
      success: true,
      customId,
      telegramUserId: tgId,
      expiresAt: new Date(result.expiresAt).toISOString()
    })
  })

  // ------------------------------------------------------------------
  // POST /api/subscription/webhook
  // Telegram Bot webhook endpoint (Telegram Stars payments)
  // Body: Telegram Update object — https://core.telegram.org/bots/api#update
  // ------------------------------------------------------------------
  app.post('/api/subscription/webhook', (req, res) => {
    // Verify webhook authenticity via X-Telegram-Bot-Api-Secret-Token header
    if (!webhookSecret) {
      logger.error(
        'Webhook request rejected: WEBHOOK_SECRET not configured — refusing to process unauthenticated webhook'
      )
      return res.status(503).json({ error: 'Webhook not configured' })
    }
    const receivedToken = req.headers['x-telegram-bot-api-secret-token']
    const receivedBuf = receivedToken
      ? Buffer.from(receivedToken)
      : Buffer.alloc(0)
    const secretBuf = Buffer.from(webhookSecret)
    if (
      receivedBuf.length !== secretBuf.length ||
      !crypto.timingSafeEqual(receivedBuf, secretBuf)
    ) {
      logger.warn(
        { hasToken: !!receivedToken },
        'Webhook request rejected: invalid or missing secret token'
      )
      return res.status(401).json({ error: 'Unauthorized' })
    }

    const update = req.body || {}

    // Acknowledge payments only after the ledger has been saved.
    if (!update.message?.successful_payment) res.status(200).json({ ok: true })

    const callback = update.callback_query
    const action = callback?.data
    let message = update.message
    if (callback) {
      const chat = callback.message?.chat
      const privateChat =
        chat?.id &&
        chat.id === callback.from?.id &&
        (!chat.type || chat.type === 'private')
      const reminder =
        privateChat && /^(later|skip):[a-f0-9-]{36}$/.test(action)
      let feedback
      if (reminder) {
        const [choice, nonce] = action.split(':')
        const changed = reminders?.action(chat.id, nonce, choice === 'later')
        const locale = language(
          subscriptionService.getUserLanguage(chat.id) ||
            callback.from.language_code
        )
        feedback = {
          text: changed
            ? '✓ ' + labels(locale)[choice]
            : t('reminder_done', locale)
        }
        telegramBot?.clearReminder(chat.id, callback.message.message_id)
      }
      telegramBot?.answerCallbackQuery(callback.id, feedback).catch((err) => {
        logger.error({ err }, 'answerCallbackQuery error')
      })
      if (!privateChat || reminder || typeof action !== 'string') return
      if (['menu', 'status', 'lang'].includes(action))
        message = { chat, from: callback.from, text: '/' + action }
    }
    const normalized = message?.successful_payment
      ? null
      : message?.text
          ?.trim()
          .replace(/^(\/\w+)@emdrbilateral_bot(?=\s|$)/i, '$1')
          .replace(/^\/start\s+/, '/start ')
    if (normalized && (!message.chat?.id || !message.from?.id)) return
    const personal =
      message?.chat?.type === 'private' && message.chat.id === message.from?.id
    const lang = language(
      detectLanguage({
        message: personal
          ? { ...message, text: normalized }
          : message && { from: message.from }
      })
    )
    const button = (key, data, locale = lang) => ({
      text: t(key, locale),
      callback_data: data
    })
    const menuButton = (locale = lang) => button('menu_btn', 'menu', locale)
    const keyboard = (...rows) => ({ reply_markup: { inline_keyboard: rows } })
    const support = (active) =>
      button(active ? 'extend_btn' : 'support_button', 'support_renew')
    if (normalized) {
      const { chat, from } = message
      const chatId = chat.id
      const msgText = /^\/start __lang_[a-z]{2}_status$/.test(normalized)
        ? '/status'
        : normalized

      if (msgText === '/help') {
        const commands = getCommandsForLang(lang).map(
          ({ command, description }) => '/' + command + ' — ' + description
        )
        telegramBot?.sendMessage(chatId, commands.join('\n'))
        return
      }
      const siteButton = () => ({
        text: t('open_site_btn', lang),
        url: siteUrl(lang)
      })
      if (
        ['/start', '/menu', '/breathe', '/start breathe'].includes(msgText) ||
        /^\/start breathe__lang_[a-z]{2}(?:-[A-Z]{2})?$/.test(msgText)
      ) {
        const l = labels(lang)
        const open = (text, section = '') => {
          const url = new URL(
            '/breathing',
            (isDev && baseUrl) || 'https://emdrbilateral.online'
          )
          url.searchParams.set('lang', lang)
          if (section === 'quick' || section === 'exercises') {
            url.searchParams.set('technique', '478')
            if (section === 'quick') url.searchParams.set('go', '1')
          } else if (section === 'belly' || section === 'grounding') {
            url.searchParams.set('technique', section)
          } else if (section) url.searchParams.set('view', section)
          return {
            text,
            ...(chat.type === 'private'
              ? { web_app: { url: url.href } }
              : { url: url.href })
          }
        }
        const rows = [
          [
            open('🌊 ' + l.belly, 'belly'),
            open('🪷 ' + l.meditations, 'grounding')
          ],
          [open('🌙 ' + l.quick + ' 4–7–8', 'quick')],
          [open('🌬 ' + l.exercises, 'exercises')],
          [open('🔵 ' + l.emdr, 'emdr')],
          [
            open('📊 ' + l.stats, 'stats'),
            open('⏰ ' + l.reminders, 'reminders')
          ],
          [
            open('⚙️ ' + l.settings, 'settings'),
            { ...siteButton(), text: '🌐 ' + l.site }
          ]
        ]
        if (personal) {
          rows.push([
            button('status_btn', 'status'),
            button('language_btn', 'lang')
          ])
          if (msgText === '/start' && !subscriptionService.isActive(from.id))
            rows.push([support(false)])
        }
        telegramBot?.sendMessage(
          chatId,
          '🔵 <b>BilateralBound</b>\n' +
            l.gentle +
            (chat.type === 'private'
              ? '\n\n💡 ' + t('command_hint', lang)
              : ''),
          { parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } }
        )
        return
      }

      if (!personal) return

      // Handle /start customId deep links from the site
      if (msgText.startsWith('/start ')) {
        const telegramUserId = from.id
        const payload = msgText.slice(7).trim()
        const client = payload.match(
          /^([A-Za-z0-9_-]{3,64})__lang_[a-z]{2}(?:-[A-Z]{2})?_client(?:_([a-zA-Z]+))?$/
        )
        const rest = client
          ? client[1]
          : payload.replace(/__lang_[a-z]{2}(?:-[A-Z]{2})?$/, '')

        // If after stripping lang suffix rest is empty, treat as from site
        if (!rest) {
          // Check if already subscribed before sending invoice
          const isSubscribed = subscriptionService.isActive(telegramUserId)

          if (isSubscribed) {
            telegramBot?.sendMessage(
              chatId,
              statusMessage(
                subscriptionService.getStatus(telegramUserId),
                lang
              ),
              keyboard([support(true)], [menuButton()])
            )
          } else {
            // Not subscribed — send invoice immediately
            telegramBot
              ?.sendInvoice(
                chatId,
                'subscription:' + telegramUserId,
                STARS_PRICE,
                {
                  title: t('invoice_title', lang),
                  description: t('invoice_description_plain', lang),
                  label: t('invoice_label_plain', lang)
                }
              )
              .then(function (resp) {
                if (!resp?.ok) {
                  telegramBot?.sendMessage(chatId, t('invoice_failed', lang))
                }
              })
              .catch(function (err) {
                logger.error(
                  { err, chatId },
                  'sendInvoice failed (site /start)'
                )
              })
          }
          return
        }

        // Check if this is a renewal request (renew_ prefix)
        if (!client && rest.startsWith('renew_')) {
          // Send renewal invoice
          telegramBot
            ?.sendInvoice(
              chatId,
              'renew_' + String(telegramUserId),
              STARS_PRICE,
              {
                title: t('renew_invoice_title', lang),
                description: t('renew_invoice_description', lang),
                label: t('renew_invoice_label', lang)
              }
            )
            .then(function (resp) {
              if (!resp?.ok) {
                telegramBot?.sendMessage(chatId, t('invoice_failed', lang))
              }
            })
            .catch(function (err) {
              logger.error({ err, chatId }, 'sendInvoice failed (renew_)')
            })
          return
        }

        if (!validClientId(rest) || taken(rest, telegramUserId)) {
          telegramBot?.sendMessage(
            chatId,
            t(
              validClientId(rest)
                ? 'client_already_linked'
                : 'pre_checkout_invalid',
              lang
            )
          )
          return
        }

        // Check if already subscribed
        const isSubscribed = subscriptionService.isActive(telegramUserId)

        if (isSubscribed) {
          // Already subscribed — link this customId automatically, then show renewal prompt
          const linkResult = subscriptionService.linkCustomId(
            rest,
            telegramUserId
          )
          const linkMsg = linkResult.success
            ? t('client_linked', lang, { customId: rest })
            : t('client_already_linked', lang)
          const rows = linkResult.success
            ? [
                [
                  {
                    ...siteButton(),
                    url: siteUrl(lang, rest) + '#subscription'
                  }
                ]
              ]
            : []
          telegramBot?.sendMessage(
            chatId,
            linkMsg,
            keyboard(...rows, [button('status_btn', 'status'), menuButton()])
          )
          return
        }

        // Not subscribed — send invoice
        telegramBot
          ?.sendInvoice(
            chatId,
            'client:' + rest + (validGroup(client?.[2]) ? ':' + client[2] : ''),
            STARS_PRICE,
            {
              title: t('invoice_title', lang),
              description: t('invoice_description_custom', lang),
              label: t('invoice_label_custom', lang)
            }
          )
          .then(function (resp) {
            if (!resp?.ok) {
              telegramBot?.sendMessage(chatId, t('invoice_failed', lang))
            }
          })
          .catch(function (err) {
            logger.error({ err, chatId }, 'sendInvoice failed (custom /start)')
          })
        return
      }

      // ---- /status — check subscription status ----
      if (msgText === '/status') {
        const telegramUserId = from.id
        const status = subscriptionService.getStatus(telegramUserId)
        telegramBot?.sendMessage(
          chatId,
          statusMessage(status, lang),
          keyboard(
            [support(status.active)],
            [{ ...siteButton(), url: siteUrl(lang) + '#subscription' }],
            [menuButton()]
          )
        )
        return
      }

      // ---- /renew — send renewal invoice ----
      if (msgText === '/renew') {
        const telegramUserId = from.id

        // Check that user has a subscription to renew
        if (!subscriptionService.isActive(telegramUserId)) {
          telegramBot?.sendMessage(
            chatId,
            t('status_inactive', lang),
            keyboard([support(false)], [menuButton()])
          )
          return
        }

        // Send renewal invoice — payment will extend the subscription
        telegramBot
          ?.sendInvoice(
            chatId,
            'renew_' + String(telegramUserId),
            STARS_PRICE,
            {
              title: t('renew_invoice_title', lang),
              description: t('renew_invoice_description', lang),
              label: t('renew_invoice_label', lang)
            }
          )
          .then(function (resp) {
            if (!resp?.ok) {
              telegramBot?.sendMessage(chatId, t('invoice_failed', lang))
            }
          })
          .catch(function (err) {
            logger.error({ err, chatId }, 'sendInvoice failed (/renew)')
          })
        return
      }

      // ---- /autorenew — toggle auto-renew ----
      if (msgText === '/autorenew') {
        const telegramUserId = from.id
        const status2 = subscriptionService.getStatus(telegramUserId)
        const newVal = !(status2.autoRenew || false)
        const arResult = subscriptionService.setAutoRenew(
          telegramUserId,
          newVal
        )
        let arMsg
        if (arResult.success) {
          arMsg = arResult.autoRenew
            ? t('autorenew_enabled', lang)
            : t('autorenew_disabled', lang)
        } else {
          // Translate known errors from SubscriptionService (always English)
          if (arResult.error?.includes('No subscription')) {
            arMsg = t('autorenew_no_subscription', lang)
          } else {
            arMsg = t('autorenew_failed', lang)
          }
        }
        telegramBot?.sendMessage(
          chatId,
          arMsg,
          keyboard([button('status_btn', 'status'), menuButton()])
        )
        return
      }

      // ---- /lang — choose bot language (inline keyboard) ----
      if (msgText === '/lang' || msgText === '/language') {
        const langOptions = [
          ['ru', '🇷🇺 Русский'],
          ['en', '🇬🇧 English'],
          ['de', '🇩🇪 Deutsch'],
          ['es', '🇪🇸 Español'],
          ['fr', '🇫🇷 Français'],
          ['pt', '🇵🇹 Português'],
          ['ja', '🇯🇵 日本語'],
          ['zh', '🇨🇳 中文']
        ]
        // Rows of 2 for a compact keyboard
        const keyboard = []
        for (let i = 0; i < langOptions.length; i += 2) {
          keyboard.push(
            langOptions.slice(i, i + 2).map(function (opt) {
              return {
                text: (opt[0] === lang ? '✓ ' : '') + opt[1],
                callback_data: 'lang_' + opt[0]
              }
            })
          )
        }
        keyboard.push([menuButton()])
        telegramBot?.sendMessage(chatId, t('lang_prompt', lang), {
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: keyboard }
        })
        return
      }

      // ---- /myid — show user's Telegram User ID ----
      if (msgText === '/myid') {
        const telegramUserId = from.id
        const myIdMsg = t('myid_response', lang, {
          userId: String(telegramUserId)
        })
        telegramBot?.sendMessage(chatId, myIdMsg, keyboard([menuButton()]))
        return
      }
      telegramBot?.sendMessage(
        chatId,
        t('command_hint', lang),
        keyboard([menuButton()])
      )
      return
    }

    if (callback) {
      const chatId = callback.message.chat.id
      const telegramUserId = callback.from.id
      const callbackData = action
      const cbLang = language(
        subscriptionService.getUserLanguage(telegramUserId) ||
          callback.from.language_code
      )
      if (callbackData === 'support_renew') {
        const renew = subscriptionService.isActive(telegramUserId)
        telegramBot
          ?.sendInvoice(
            chatId,
            (renew ? 'renew_' : 'subscription:') + telegramUserId,
            STARS_PRICE,
            {
              title: t(renew ? 'renew_invoice_title' : 'invoice_title', cbLang),
              description: t(
                renew
                  ? 'renew_invoice_description'
                  : 'invoice_description_plain',
                cbLang
              ),
              label: t(
                renew ? 'renew_invoice_label' : 'invoice_label_plain',
                cbLang
              )
            }
          )
          .then(function (resp) {
            if (!resp?.ok) {
              telegramBot?.sendMessage(chatId, t('invoice_failed', cbLang))
            }
          })
          .catch(function (err) {
            logger.error({ err, chatId }, 'sendInvoice failed (support_renew)')
          })
      }

      // ---- lang_XX — user picked a language from the /lang keyboard ----
      if (callbackData && callbackData.startsWith('lang_')) {
        const chosenLang = callbackData.slice(5)
        const supported =
          require('../services/bot-translations').SUPPORTED_LANGUAGES
        if (supported.includes(chosenLang)) {
          applyLanguage(telegramUserId, chatId, chosenLang)
          const langName = {
            ru: 'Русский',
            en: 'English',
            de: 'Deutsch',
            es: 'Español',
            fr: 'Français',
            pt: 'Português',
            ja: '日本語',
            zh: '中文'
          }[chosenLang]
          telegramBot?.sendMessage(
            chatId,
            t('lang_changed', chosenLang, { langName }) +
              '\n\n💡 ' +
              t('command_hint', chosenLang),
            keyboard([
              menuButton(chosenLang),
              button('status_btn', 'status', chosenLang)
            ])
          )
          logger.info(
            { telegramUserId, chosenLang },
            'Bot language changed via /lang'
          )
        }
      }
      return
    }

    // ---- pre_checkout_query — validate ----
    if (update.pre_checkout_query) {
      const { id, from, invoice_payload, currency, total_amount } =
        update.pre_checkout_query
      const qLang =
        subscriptionService.getUserLanguage(from?.id) ||
        from?.language_code ||
        'en'
      const invoice = parseInvoice(invoice_payload, from?.id)
      const conflict = invoice?.clientId && taken(invoice.clientId, from.id)
      const approved =
        !!invoice &&
        !conflict &&
        currency === 'XTR' &&
        total_amount === STARS_PRICE
      telegramBot?.answerPreCheckoutQuery(
        id,
        approved,
        approved
          ? undefined
          : t(
              conflict ? 'client_already_linked' : 'pre_checkout_invalid',
              qLang
            )
      )
      logger.info({ preCheckoutQueryId: id, approved }, 'Pre-checkout decision')
      return
    }

    // ---- successful_payment — activate by telegramUserId ----
    if (update.message?.successful_payment) {
      const chatId = update.message.chat.id
      const telegramUserId = update.message.from.id
      const {
        invoice_payload: payload,
        telegram_payment_charge_id: chargeId,
        total_amount: starsAmount
      } = update.message.successful_payment
      const pLang = subscriptionService.getUserLanguage(telegramUserId) || 'en'

      const invoice = parseInvoice(payload, telegramUserId)
      const customId = invoice?.clientId || null
      const isRenewal = invoice?.renewal

      const result = subscriptionService.activate(
        telegramUserId,
        chargeId,
        starsAmount,
        customId && !taken(customId, telegramUserId) ? customId : null
      )
      if (result.duplicate) return res.status(200).json({ ok: true })
      if (!result.success) {
        logger.error({ error: result.error }, 'Could not record payment')
        return res.sendStatus(503)
      }
      res.status(200).json({ ok: true })
      if (invoice?.group) analytics?.recordPayment(invoice.group)

      logger.info(
        {
          telegramUserId,
          customId,
          expiresAt: new Date(result.expiresAt).toISOString()
        },
        isRenewal
          ? 'Subscription renewed via payment'
          : 'Subscription activated'
      )

      const msg = isRenewal
        ? t('renew_payment_success', pLang, {
            expDate: new Date(result.expiresAt).toLocaleDateString(
              dateLocale(pLang)
            )
          })
        : t('payment_success', pLang, {
            expDate: new Date(result.expiresAt).toLocaleDateString(
              dateLocale(pLang)
            )
          })

      const linkedId =
        customId &&
        subscriptionService.getCustomIdOwner(customId) === telegramUserId
          ? customId
          : null
      const replyMarkup = {
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: t('open_site_btn', pLang),
                url: siteUrl(pLang, linkedId) + '#subscription'
              }
            ],
            [menuButton(pLang), button('status_btn', 'status', pLang)]
          ]
        }
      }

      const notice =
        customId && !linkedId ? '\n\n' + t('client_already_linked', pLang) : ''
      telegramBot?.sendMessage(chatId, msg + notice, replyMarkup)
      return
    }
  })

  // ------------------------------------------------------------------
  // ------------------------------------------------------------------
  // POST /api/admin/set-commands
  // Force-update the bot command list without restart
  // ------------------------------------------------------------------
  app.post('/api/admin/set-commands', (req, res) => {
    // Only available in development — never exposed in production behind nginx
    if (!isDev) {
      return res.status(404).json({ error: 'Not found' })
    }
    if (!telegramBot) {
      return res.status(400).json({ error: 'Telegram bot not configured' })
    }
    const { SUPPORTED_LANGUAGES } = require('../services/bot-translations')
    const results = []
    // Step 1: set English as the default (no language_code) — applies to all users
    telegramBot
      .setMyCommands('en')
      .then((ok) => results.push({ lang: 'en_default', ok }))
      .catch(() => results.push({ lang: 'en_default', ok: false }))
      .then(() => {
        // Step 2: set language-specific overrides (with language_code)
        return Promise.all(
          SUPPORTED_LANGUAGES.filter((l) => l !== 'en').map((lang) =>
            telegramBot
              .setMyCommands(lang)
              .then((ok) => {
                results.push({ lang, ok })
                return ok
              })
              .catch(() => {
                results.push({ lang, ok: false })
              })
          )
        )
      })
      .then(() => {
        logger.info({ results }, 'Admin: bot commands updated')
        res.json({ success: true, results })
      })
      .catch((err) => {
        logger.error({ err }, 'Admin: set commands error')
        res.status(500).json({ error: 'Internal server error' })
      })
  })

  // Auto-renew checker — runs every hour, sends invoices to users
  // with autoRenew=true whose subscription expires within 24 hours
  // ------------------------------------------------------------------
  if (telegramBot) {
    const CHECK_INTERVAL = 60 * 60 * 1000 // 1 hour
    const EXPIRY_THRESHOLD = 24 * 60 * 60 * 1000 // 24 hours
    const COOLDOWN = 24 * 60 * 60 * 1000 // 24 hours

    async function checkAutoRenew() {
      try {
        const expiring = subscriptionService.getExpiringAutoRenewSubscriptions(
          EXPIRY_THRESHOLD,
          COOLDOWN
        )
        if (expiring.length === 0) return

        logger.info(
          { count: expiring.length },
          'Auto-renew checker: sending renewal invoices'
        )

        for (const user of expiring) {
          try {
            const lang =
              subscriptionService.getUserLanguage(user.telegramUserId) || 'en'
            // eslint-disable-next-line no-await-in-loop
            const result = await telegramBot.sendInvoice(
              user.chatId,
              'renew_' + String(user.telegramUserId),
              STARS_PRICE,
              {
                title: t('renew_invoice_title', lang),
                description: t('renew_invoice_description', lang),
                label: t('renew_invoice_label', lang)
              }
            )
            if (result?.ok) {
              subscriptionService.markAutoRenewInvoiceSent(user.telegramUserId)
              logger.info(
                {
                  telegramUserId: user.telegramUserId,
                  expiresAt: new Date(user.expiresAt).toISOString()
                },
                'Auto-renew invoice sent'
              )
            }
          } catch (err) {
            logger.error(
              { err, telegramUserId: user.telegramUserId },
              'Auto-renew invoice failed'
            )
          }
        }
      } catch (err) {
        logger.error({ err }, 'Auto-renew checker error')
      }
    }

    // Run immediately on startup, then every hour
    checkAutoRenew()
    const autoRenewInterval = setInterval(checkAutoRenew, CHECK_INTERVAL)
    autoRenewInterval.unref()
    logger.info({ intervalMs: CHECK_INTERVAL }, 'Auto-renew checker started')
  } else {
    logger.info('No Telegram bot configured — auto-renew checker disabled')
  }
}

module.exports = { registerSubscriptionRoutes }
