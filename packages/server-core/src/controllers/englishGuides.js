'use strict'

const domain = 'https://emdrbilateral.online'
const guides = [
  {
    slug: 'emdr-ball',
    label: 'EMDR ball',
    title: 'Free EMDR ball online with therapist controls',
    description:
      'Open an adjustable EMDR ball in a browser. Share a client link and control the dot’s speed, size, colour and direction from your phone or computer.',
    intro:
      'BilateralBound puts a moving dot on the client’s screen and a smaller preview on yours. You can use a phone as the controller while the client watches on a larger display.',
    question: 'How do I check what the client sees?',
    steps: [
      'Choose Create session. Keep the controller page open and send only the client link.',
      'Ask the client to open the link and run the visibility check. Their confirmation appears next to your preview.',
      'Adjust dot size and contrast before pressing Start. Use the percentage beside the speed slider to repeat a setting.'
    ],
    tip: 'The preview fits the client’s screen into your panel. A wide monitor and a phone will show different physical distances, even when the movement follows the same path.'
  },
  {
    slug: 'bilateral-stimulation-online',
    label: 'Bilateral stimulation online',
    title: 'Bilateral stimulation online for remote sessions',
    description:
      'Set up visual bilateral stimulation and optional alternating audio in two browsers. Start free with a link, no client account or installation needed.',
    intro:
      'Use the controller to run a shared visual or audio exercise during a remote appointment. Keep your usual call open for conversation. The session link opens the stimulus in a separate tab.',
    question: 'How do we check sound and connection?',
    steps: [
      'Create a session and share the viewer link through your usual private channel.',
      'Wait for the connected indicator. If you choose sound, ask the client to activate audio in their browser and confirm they can hear it.',
      'Check the preview and agree how to pause. The client can request a pause on screen. The therapist pauses movement from the controller.'
    ],
    tip: 'If the client switches tabs, check that they have returned before resuming. A connected browser alone cannot tell you whether someone is watching or hearing the stimulus.'
  },
  {
    slug: 'emdr-light-bar',
    label: 'EMDR light bar',
    title: 'Virtual EMDR light bar for desktop and tablet',
    description:
      'Use your screen as a virtual EMDR light bar. Choose horizontal movement, open full screen and adjust the moving target from a separate controller.',
    intro:
      'A virtual light bar displays a target travelling across a screen. BilateralBound uses a moving dot, so the client needs a browser and a display, with no external light bar to connect.',
    question: 'How do I set up a horizontal sweep?',
    steps: [
      'Open the client link on the display that will show the dot. Use landscape orientation for a wider path.',
      'Enter full screen on the client device when supported. Check that both ends of the path are visible.',
      'Select horizontal movement on the controller. Adjust the background and target colours for contrast and use Pause to stop the sweep.'
    ],
    tip: 'Screen width determines the physical length of the sweep. After rotating a tablet or changing displays, check the endpoints and speed again.'
  }
]

function links(exclude) {
  return (
    '<nav aria-label="Tool guides" style="display:flex;flex-wrap:wrap;justify-content:center;gap:1rem;padding:1rem">' +
    guides
      .filter((g) => g !== exclude)
      .map(
        (g) =>
          '<a style="color:inherit;text-decoration:underline" href="/' +
          g.slug +
          '">' +
          g.label +
          '</a>'
      )
      .join('') +
    '</nav>'
  )
}

function register(app) {
  for (const guide of guides) {
    app.get('/' + guide.slug, (req, res) => {
      const url = domain + '/' + guide.slug
      if (req.hostname.endsWith('.ru')) return res.redirect(301, url)
      const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${guide.title} | BilateralBound</title>
<meta name="description" content="${guide.description}"><link rel="canonical" href="${url}">
<meta property="og:title" content="${guide.title}"><meta property="og:description" content="${guide.description}"><meta property="og:url" content="${url}">
<style>
body{background:#0f172a;color:#e2e8f0;font:1.08rem/1.65 system-ui;margin:0 auto;max-width:42rem;padding:clamp(1rem,4vw,3rem)}
a{color:#67e8f9}h1,h2{line-height:1.15;text-wrap:balance;color:#f8fafc}h1{font-size:clamp(2rem,6vw,3.3rem)}h2{font-size:1.45rem;margin-top:2rem}
.start{display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:.75rem 1.25rem;border-radius:.85rem;font-weight:600}
li{margin-block:.65rem}aside{border-left:3px solid #22d3ee;padding:1rem;background:#1e293b}footer{margin-top:2rem;border-top:1px solid #475569}
</style></head>
<body><a href="/?lang=en">BilateralBound</a>
<main><h1>${guide.title}</h1><p>${guide.intro}</p>
<a class="start" href="/?lang=en#createSessionBtn">Open the free tool</a>
<h2>${guide.question}</h2><ol>${guide.steps.map((step) => '<li>' + step + '</li>').join('')}</ol>
<aside>${guide.tip}</aside><p>Standard sessions are free without registration. A subscription adds reusable links and personal presets.</p>
</main><footer>${links(guide)}</footer></body></html>`
      return res.type('html').send(html)
    })
  }
}
module.exports = { register, links, guides }
