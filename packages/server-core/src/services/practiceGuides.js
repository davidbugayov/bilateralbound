'use strict'
const guideAnalytics = require('../services/guideAnalytics')

const domains = {
  ru: 'https://emdrbilateral.ru',
  en: 'https://emdrbilateral.online',
  es: 'https://emdrbilateral.online'
}
const labels = {
  en: [
    'Open timer',
    'Breathing exercises',
    'Meditations',
    'Before you start',
    'Try another practice'
  ],
  ru: [
    'Открыть таймер',
    'Дыхательные упражнения',
    'Медитации',
    'Перед началом',
    'Другие практики'
  ],
  es: [
    'Abrir el temporizador',
    'Ejercicios de respiración',
    'Meditaciones',
    'Antes de empezar',
    'Otras prácticas'
  ]
}

// Each translation has its own slug, title, summary and setup instructions.
const guides = [
  {
    method: 'box',
    en: [
      'box-breathing-timer',
      'Box breathing timer',
      'Follow four equal phases with a visual timer and optional sound. At one second per count, a complete square takes 16 seconds.',
      'Inhale for four counts, hold for four, exhale for four and pause for four. Follow the phase labels rather than counting ahead.',
      'For a one-minute break, three full rounds fit with 12 seconds to spare. Four rounds take 64 seconds. If you prefer no holds, choose the 5–5 timer.'
    ],
    ru: [
      'kvadratnoe-dyhanie',
      'Квадратное дыхание с таймером',
      'Четыре одинаковые фазы образуют квадрат. При темпе один счёт в секунду полный цикл занимает 16 секунд.',
      'Вдохните на четыре счёта, сделайте паузу на четыре, выдохните на четыре и снова выдержите четыре счёта. Название фазы меняется на экране.',
      'За минуту помещаются три полных цикла и ещё 12 секунд. Для четырёх циклов нужна минута и четыре секунды. Если паузы неудобны, попробуйте ритм 5–5.'
    ],
    es: [
      'respiracion-cuadrada',
      'Respiración cuadrada con temporizador',
      'Sigue cuatro fases iguales con una guía visual y señales de sonido opcionales. A un segundo por tiempo, cada ciclo dura 16 segundos.',
      'Inhala en cuatro tiempos, mantén el aire durante cuatro, exhala en cuatro y espera otros cuatro. La pantalla indica en qué fase estás.',
      'En un minuto caben tres ciclos completos y sobran 12 segundos. Cuatro ciclos duran 64 segundos. Si prefieres evitar las pausas, elige el ritmo 5–5.'
    ]
  },
  {
    method: '478',
    en: [
      '4-7-8-breathing',
      '4–7–8 breathing timer',
      'Set the number of cycles and follow the changing cue for each part of the 4–7–8 pattern. One round lasts 19 counts.',
      'Breathe in for four counts, pause for seven and breathe out for eight. The longest phase is the exhale. The next inhale follows immediately.',
      'At one second per count, two cycles take 38 seconds and four take 76. Choose a comfortable pace. Stop and breathe normally if the hold feels uncomfortable.'
    ],
    ru: [
      'dyhanie-4-7-8',
      'Дыхание 4–7–8 с таймером',
      'Выберите число циклов и следуйте подсказкам на экране. Один круг дыхания 4–7–8 длится 19 счётов.',
      'На вдох отведено четыре счёта, на задержку семь, на выдох восемь. Выдох здесь самый длинный. Следующий вдох начинается сразу после него.',
      'При темпе один счёт в секунду два круга займут 38 секунд, четыре — 76. Выберите удобный темп. Если задержка вызывает дискомфорт, остановитесь и дышите как обычно.'
    ],
    es: [
      'respiracion-4-7-8',
      'Respiración 4–7–8 con temporizador',
      'Elige el número de ciclos y sigue las indicaciones visuales de la técnica 4–7–8. Cada ciclo tiene 19 tiempos.',
      'Inhala en cuatro tiempos, retén el aire durante siete y exhala en ocho. La exhalación es la fase más larga. Después empieza la siguiente inhalación.',
      'A un segundo por tiempo, dos ciclos duran 38 segundos y cuatro duran 76. Elige un ritmo cómodo. Si sientes molestias, para y respira con normalidad.'
    ]
  },
  {
    method: 'equal',
    en: [
      'coherent-breathing',
      'Coherent breathing timer for a 5–5 rhythm',
      'Follow a continuous rhythm of five counts in and five counts out. There are no breath holds between phases.',
      'At one second per count, a cycle takes ten seconds. That gives six cycles per minute or thirty in five minutes. Changing the pace changes the count duration.',
      'Choose sound cues if you want to look away. For a longer exhale with the same total count, try the 4–6 option in the timer.'
    ],
    ru: [
      'kogerentnoe-dyhanie',
      'Когерентное дыхание 5–5 онлайн',
      'Ритм без пауз и задержек. На вдох и выдох приходится по пять счётов, одна фаза плавно переходит в другую.',
      'При темпе один счёт в секунду цикл занимает десять секунд. За минуту получится шесть циклов, за пять минут — тридцать. При смене темпа длительность цикла меняется.',
      'Включите звук, чтобы следить за сменой фаз без экрана. Если хочется удлинить выдох, в таймере есть вариант 4–6 с той же суммой счётов.'
    ],
    es: [
      'respiracion-coherente',
      'Respiración coherente 5–5 online',
      'Alterna cinco tiempos de inhalación y cinco de exhalación. El ritmo es continuo, sin pausas entre las dos fases.',
      'A un segundo por tiempo, cada ciclo dura diez segundos. Eso equivale a seis ciclos por minuto o treinta en cinco minutos. Al ajustar el ritmo cambia la duración.',
      'Activa las señales de sonido para seguir el ejercicio sin mirar la pantalla. Para alargar la exhalación, prueba la opción 4–6 con el mismo total de tiempos.'
    ]
  },
  {
    method: 'shavasana',
    meditation: true,
    en: [
      'shavasana',
      'Shavasana with a guided timer',
      'Choose 3, 5, 10 or 20 minutes for Shavasana. Morning at the Lake offers Russian narration or a soundscape without speech.',
      'Settle into a comfortable resting position. Let your arms rest and notice where your body meets the surface beneath you. Let your breathing find its own rhythm.',
      'For a quiet practice, turn off narration before starting. Adjust the background volume separately and leave a little time to sit up after the timer ends.'
    ],
    ru: [
      'shavasana-s-golosom',
      'Шавасана с голосовым сопровождением',
      '«Утро у озера» — шавасана на 3, 5, 10 или 20 минут. Выберите мужской или женский голос на русском языке либо оставьте только фоновый звук.',
      'Устройтесь удобно лёжа, дайте рукам свободно лежать вдоль тела. Обратите внимание на точки опоры. Дышите в собственном ритме без счёта.',
      'До старта отрегулируйте громкость фона отдельно от голоса. Для практики без слов выключите сопровождение. После сигнала оставьте немного времени, чтобы спокойно сесть.'
    ],
    es: [
      'savasana',
      'Savasana con temporizador',
      'Elige 3, 5, 10 o 20 minutos para la postura de descanso. Mañana en el lago permite escuchar una narración en ruso o solo sonidos ambientales.',
      'Túmbate en una posición cómoda. Deja descansar los brazos y observa dónde se apoya tu cuerpo. Respira a tu propio ritmo, sin contar.',
      'Para practicar sin palabras, desactiva la narración antes de empezar. Ajusta el volumen de fondo por separado y reserva unos instantes para incorporarte al final.'
    ]
  },
  {
    method: 'night',
    meditation: true,
    en: [
      'sleep-meditation',
      'Sleep meditation and nature sounds',
      'Set a sleep timer for 10, 20, 30 or 60 minutes. Night Bay pairs a ten-minute story in Russian with background sounds, or plays the sounds alone.',
      'Choose the background first and adjust its volume. For a wordless session, disable the voice. If you keep the story on, the background continues after it ends on longer timers.',
      'For example, a 30-minute session with narration gives you ten minutes of story followed by twenty minutes of sound alone.'
    ],
    ru: [
      'meditaciya-dlya-sna',
      'Медитация для сна и звуки природы',
      'В «Ночной бухте» можно включить рассказ на русском языке или оставить только звуки природы. Таймер рассчитан на 10, 20, 30 или 60 минут.',
      'Сначала выберите фон и настройте его громкость. Для медитации без слов отключите голос. Если оставить рассказ, на длинных интервалах фон продолжит звучать после последней фразы.',
      'Например, при таймере на 30 минут первые десять минут звучит рассказ, затем ещё двадцать минут остаётся только фон.'
    ],
    es: [
      'meditacion-para-dormir',
      'Meditación para dormir y sonidos de la naturaleza',
      'Programa 10, 20, 30 o 60 minutos. Bahía de noche combina un relato de diez minutos en ruso con sonidos ambientales. También puedes escuchar solo el fondo.',
      'Elige el ambiente y ajusta el volumen. Para escuchar sin palabras, desactiva la voz. En las sesiones largas el sonido de fondo continúa cuando termina el relato.',
      'Por ejemplo, con el temporizador de 30 minutos escucharás diez minutos de narración y después veinte minutos de ambiente sin voz.'
    ]
  }
]
const languages = Object.keys(labels)
const url = (guide, lang) => domains[lang] + '/' + guide[lang][0]
function links(lang, path, current) {
  if (!languages.includes(lang)) return ''
  const related = guides.filter(
    (g) => g !== current && Boolean(g.meditation) === (path === '/meditation')
  )
  return (
    '<nav class="practice-guides" aria-label="' +
    labels[lang][4] +
    '"><ul>' +
    related
      .map(
        (g) => '<li><a href="/' + g[lang][0] + '">' + g[lang][1] + '</a></li>'
      )
      .join('') +
    '</ul></nav>'
  )
}

function render(g, lang, isRu) {
  const [, title, summary, steps, tip] = g[lang]
  const [open, breath, med, before, other] = labels[lang]
  const suffix = lang === (isRu ? 'ru' : 'en') ? '' : '?lang=' + lang
  const timer =
    '/breathing?lang=' + lang + '&amp;technique=' + g.method + '#practice'
  const schema = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: title,
    description: summary,
    inLanguage: lang,
    url: url(g, lang),
    isPartOf: {
      '@type': 'WebSite',
      name: 'BilateralBound',
      url: domains[lang] + '/'
    }
  }).replaceAll('<', '\\u003c')
  const alternatives = [...languages, 'x-default']
    .map(
      (l) =>
        '<link rel="alternate" hreflang="' +
        l +
        '" href="' +
        url(g, l === 'x-default' ? 'en' : l) +
        '">'
    )
    .join('\n')
  return `<!doctype html><html lang="${lang}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | BilateralBound</title><meta name="description" content="${summary}">
<link rel="canonical" href="${url(g, lang)}">${alternatives}
<script type="application/ld+json">${schema}</script>
<style>
*{box-sizing:border-box}body{margin:0;background:#091628;color:#f0f7ff;font:1.07rem/1.65 system-ui,sans-serif}
main{width:min(90%,42rem);margin:auto;padding:2rem 0 4rem}a{color:#93e5dc;text-underline-offset:.24em}
header{display:flex;flex-wrap:wrap;gap:.45rem 1rem;font-size:.95rem}h1{font-size:clamp(2rem,6vw,3rem);line-height:1.15;letter-spacing:-.03em}
p{color:#ccdae9}.timer{display:inline-block;background:#93e5dc;color:#092738;font-weight:650;padding:.75rem 1.4rem;border-radius:1.6rem;text-decoration:none}
aside{padding:.1rem 1.2rem;background:#122942;border-radius:1rem;margin:2rem 0}h2{font-size:1.24rem}ul{padding-left:1.2rem}li a{display:inline-block;padding:.55rem 0}
</style>${guideAnalytics(lang)}</head><body><main>
<header><a href="/${suffix}">BilateralBound</a><a href="/breathing${suffix}">${breath}</a><a href="/meditation${suffix}">${med}</a></header>
<h1>${title}</h1><p>${summary}</p><a class="timer" href="${timer}">${open} →</a>
<aside><h2>${before}</h2><p>${steps}</p><p>${tip}</p></aside>
<h2>${other}</h2>${links(lang, g.meditation ? '/meditation' : '/breathing', g)}
</main></body></html>`
}

function register(app) {
  for (const g of guides)
    for (const lang of languages) {
      app.get('/' + g[lang][0], (req, res) => {
        const isRu = req.hostname.endsWith('.ru')
        if (
          (lang === 'ru') !== isRu &&
          ['emdrbilateral.ru', 'emdrbilateral.online'].includes(req.hostname)
        )
          return res.redirect(301, url(g, lang))
        res.type('html').send(render(g, lang, isRu))
      })
    }
}
function sitemap(isRu) {
  return guides
    .flatMap((g) =>
      languages
        .filter((l) => (l === 'ru') === isRu)
        .map((l) => '<url><loc>' + url(g, l) + '</loc></url>')
    )
    .join('\n')
}
function directory(isRu) {
  return (isRu ? ['ru'] : ['en', 'es'])
    .flatMap((lang) =>
      guides.map((g) => '- [' + g[lang][1] + '](' + url(g, lang) + ')')
    )
    .join('\n')
}

module.exports = { register, links, sitemap, directory }
