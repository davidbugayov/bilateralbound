'use strict'
const guideAnalytics = require('../services/guideAnalytics')

const domain = 'https://emdrbilateral.online'
const guides = [
  {
    slug: 'emdr-ball',
    alternate: 'pelota-emdr',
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
    alternate: 'estimulacion-bilateral-online',
    label: 'Bilateral stimulation online',
    title: 'Bilateral stimulation website for online EMDR sessions',
    description:
      'Set up visual bilateral stimulation and optional alternating audio in two browsers. Start free with a link, no client account or installation needed.',
    intro:
      'Use the controller to run a shared visual or audio exercise during a remote appointment. Keep your usual call open for conversation. The session link opens the stimulus in a separate tab.',
    question: 'How do we check sound and connection?',
    steps: [
      'Create a session. Use Share to send the client link privately, or let the client scan the QR code on your screen if you are in the same room.',
      'Wait for the connected indicator. If you choose sound, ask the client to activate audio in their browser and confirm they can hear it.',
      'Check the preview and agree how to pause. The client can request a pause on screen. The therapist pauses movement from the controller.'
    ],
    tip: 'If the client switches tabs, check that they have returned before resuming. A connected browser alone cannot tell you whether someone is watching or hearing the stimulus.'
  },
  {
    slug: 'emdr-light-bar',
    alternate: 'barra-de-luz-emdr',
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
  },
  {
    lang: 'es',
    slug: 'pelota-emdr',
    alternate: 'emdr-ball',
    label: 'Pelota EMDR online',
    title: 'Pelota EMDR online para terapeutas',
    description:
      'Prueba la pelota de estimulación bilateral en otra pestaña. Aprende a ajustar el recorrido, el tamaño y el contraste antes de compartir el enlace con tu cliente.',
    intro:
      'La pelota se mueve en la pantalla del cliente. Desde tu panel puedes cambiar la velocidad y la dirección sin compartir la pantalla de la videollamada.',
    question: '¿Cómo pruebo la pelota en un solo dispositivo?',
    steps: [
      'Crea una sesión gratuita y elige «Abrir la pantalla del cliente en otra pestaña».',
      'Vuelve al panel, pulsa Iniciar y cambia a la pestaña del cliente para ver el recorrido. Usa Pausa antes de cambiar de pantalla si lo necesitas.',
      'Ajusta el tamaño y el color de la pelota. Comprueba que se distingue del fondo y se ve en los dos extremos del recorrido.',
      'Detén el movimiento y cierra la prueba. Envía únicamente el enlace del cliente, nunca la dirección de tu panel.'
    ],
    tip: 'La distancia que recorre la pelota depende del tamaño de la pantalla. Pide al cliente que confirme la visibilidad en su propio dispositivo antes de empezar.'
  },
  {
    lang: 'es',
    slug: 'estimulacion-bilateral-online',
    alternate: 'bilateral-stimulation-online',
    label: 'Guía de estimulación bilateral online',
    title: 'Estimulación bilateral online para sesiones EMDR',
    description:
      'Cómo compartir la pelota de EMDR con el cliente, comprobar la conexión y probar el sonido alterno desde dos dispositivos sin instalar aplicaciones.',
    intro:
      'Puedes controlar la pelota desde el móvil mientras el cliente la ve en el ordenador. Mantén abierta la videollamada habitual para hablar. El enlace de BilateralBound abre el ejercicio en otra pestaña.',
    question: '¿Cómo compruebo la conexión y el sonido?',
    steps: [
      'Crea una sesión y conserva el panel de control abierto. Envía al cliente solo su enlace por un canal privado.',
      'Espera a que el panel indique que el cliente se ha conectado. Si sigue en espera, pídele que abra el enlace completo en el navegador y vuelva a la pestaña del ejercicio.',
      'Comprueba que el cliente ve la pelota. Si vas a usar sonido, pídele que active el audio del navegador y confirme que lo oye.',
      'Acordad cómo hacer una pausa. El cliente puede solicitarla en pantalla y tú puedes detener el movimiento desde el panel.'
    ],
    tip: 'La vista previa se adapta al panel de control. Si el cliente gira el teléfono, comprueba de nuevo que ve ambos extremos del recorrido.'
  },
  {
    lang: 'es',
    slug: 'barra-de-luz-emdr',
    alternate: 'emdr-light-bar',
    label: 'Barra de luz EMDR',
    title: 'Barra de luz EMDR virtual para ordenador y tableta',
    description:
      'Usa la pantalla como barra de luz para EMDR. Ajusta el recorrido horizontal desde el móvil y comprueba los extremos con el cliente antes de empezar.',
    intro:
      'La pelota recorre la pantalla del cliente de lado a lado. Puedes controlar la velocidad desde otro dispositivo sin compartir la pantalla de la videollamada.',
    question: '¿Cómo configuro el recorrido horizontal?',
    steps: [
      'Crea una sesión y usa Compartir para enviar el enlace del cliente por un canal privado. Si estáis en la misma sala, el cliente puede escanear el código QR.',
      'Coloca la tableta en horizontal y abre la pantalla completa si el navegador lo permite.',
      'Elige el movimiento horizontal y ajusta el contraste entre la pelota y el fondo. Comprueba con el cliente que ve los dos extremos del recorrido.'
    ],
    tip: 'La anchura de la pantalla cambia la distancia que recorre la pelota. Si cambias de dispositivo, vuelve a comprobar el recorrido y la velocidad.'
  }
]

function links(exclude, lang = 'en') {
  const related = guides.filter(
    (g) => g !== exclude && (g.lang || 'en') === lang
  )
  if (!related.length) return ''
  const label = lang === 'es' ? 'Guías de uso' : 'Tool guides'
  return (
    '<nav lang="' +
    lang +
    '" aria-label="' +
    label +
    '" style="display:flex;flex-wrap:wrap;justify-content:center;gap:1rem;padding:1rem">' +
    related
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
      const lang = guide.lang || 'en'
      const es = lang === 'es'
      const other = domain + '/' + guide.alternate
      const variants = guide.alternate
        ? ['en', 'es', 'x-default']
            .map(
              (code) =>
                '<link rel="alternate" hreflang="' +
                code +
                '" href="' +
                ((code === 'es') === es ? url : other) +
                '">'
            )
            .join('')
        : ''
      const html = `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${guide.title} | BilateralBound</title>
<meta name="description" content="${guide.description}"><link rel="canonical" href="${url}">${variants}
<meta property="og:title" content="${guide.title}"><meta property="og:description" content="${guide.description}"><meta property="og:url" content="${url}">
<style>
body{background:#0f172a;color:#e2e8f0;font:1.08rem/1.65 system-ui;margin:0 auto;max-width:42rem;padding:clamp(1rem,4vw,3rem)}
a{color:#67e8f9}h1,h2{line-height:1.15;text-wrap:balance;color:#f8fafc}h1{font-size:clamp(2rem,6vw,3.3rem)}h2{font-size:1.45rem;margin-top:2rem}
.start{display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:.75rem 1.25rem;border-radius:.85rem;font-weight:600}
li{margin-block:.65rem}aside{border-left:3px solid #22d3ee;padding:1rem;background:#1e293b}footer{margin-top:2rem;border-top:1px solid #475569}
</style>${guideAnalytics(lang)}</head>
<body><a href="/?lang=${lang}">BilateralBound</a>
<main><h1>${guide.title}</h1><p>${guide.intro}</p>
<a class="start" href="/?lang=${lang}#createSessionBtn">${es ? 'Abrir la herramienta gratuita' : 'Open the free tool'}</a>
<h2>${guide.question}</h2><ol>${guide.steps.map((step) => '<li>' + step + '</li>').join('')}</ol>
<aside>${guide.tip}</aside><p>${es ? 'Las sesiones estándar son gratuitas y no requieren registro. La suscripción permite reutilizar enlaces y guardar ajustes personales.' : 'Standard sessions are free without registration. A subscription adds reusable links and personal presets.'}</p>
</main><footer>${links(guide, lang)}</footer></body></html>`
      return res.type('html').send(html)
    })
  }
}
module.exports = { register, links, guides }
