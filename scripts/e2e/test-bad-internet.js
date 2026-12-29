/**
 * Stress test for bad internet conditions
 * Checks ball movement at different emulated network latencies.
 */

const puppeteer = require('puppeteer')
const { linearMotionAt } = require('../../packages/shared/linear-motion')

// Get base URL from command line or use default
const BASE_URL = process.argv[2] || 'http://localhost:3000'

/**
 * Check if server is available
 */
// eslint-disable-next-line no-unused-vars
async function checkServerAvailable(url) {
  try {
    const http = require('http')
    const https = require('https')
    const urlObj = new URL(url)
    const client = urlObj.protocol === 'https:' ? https : http

    return new Promise((resolve) => {
      const req = client.get(url, { timeout: 5000 }, (res) => {
        resolve(res.statusCode < 500)
      })
      req.on('error', () => resolve(false))
      req.on('timeout', () => {
        req.destroy()
        resolve(false)
      })
    })
  } catch {
    return false
  }
}

const TEST_CONFIG = {
  duration: 10000,
  networkProfiles: [
    { name: 'Good', latency: 20 },
    { name: 'Moderate', latency: 100 },
    { name: 'Poor', latency: 300 },
    { name: 'Very Poor', latency: 500 }
  ]
}

async function simulateNetworkConditions(page, profile) {
  const client = await page.target().createCDPSession()

  // Simulate network conditions
  await client.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: profile.latency,
    downloadThroughput: -1, // unlimited
    uploadThroughput: -1
  })

  console.log(`🌐 Network profile: ${profile.name}`)
  console.log(`   Latency: ${profile.latency}ms`)
}

async function measureBallJitter(page, duration) {
  await page.bringToFront()
  await page.waitForFunction(
    () =>
      !(globalThis.physicsEngine || globalThis.__previewPhysics).state.paused,
    { timeout: 8000 }
  )
  const positions = await page.evaluate(async (ms) => {
    const engine = globalThis.physicsEngine || globalThis.__previewPhysics
    const samples = []
    const start = performance.now()
    while (performance.now() - start < ms) {
      await new Promise((resolve) => globalThis.requestAnimationFrame(resolve))
      if (document.hidden || engine.state.paused)
        throw new Error('Playback interrupted')
      const { x, y, vx, vy, radius } = engine.ball
      samples.push({
        x,
        y,
        vx,
        vy,
        at: performance.now(),
        minX: radius,
        minY: radius,
        maxX: engine.options.worldWidth - radius,
        maxY: engine.options.worldHeight - radius
      })
    }
    return samples
  }, duration)
  if (
    positions.length < 2 ||
    positions.every((p) => p.x === positions[0].x && p.y === positions[0].y)
  )
    throw new Error('No ball movement sampled')

  let totalJitter = 0
  let maxJitter = 0

  for (let i = 1; i < positions.length; i++) {
    // At an edge a straight extrapolation outside the screen mistakes a bounce for a jump.
    const { x: expectedX, y: expectedY } = linearMotionAt(
      positions[i - 1],
      positions[i].at
    )
    const actualJitter = Math.hypot(
      positions[i].x - expectedX,
      positions[i].y - expectedY
    )

    totalJitter += actualJitter
    maxJitter = Math.max(maxJitter, actualJitter)
  }

  return {
    avgJitter: totalJitter / (positions.length - 1),
    maxJitter,
    samples: positions.length
  }
}

async function testNetworkProfile(browser, profile) {
  console.log(`\n${'='.repeat(60)}`)
  console.log(`Testing: ${profile.name}`)
  console.log('='.repeat(60))

  // Create a new session by clicking the create button
  const homePage = await browser.newPage()
  await homePage.goto(BASE_URL, { waitUntil: 'networkidle2', timeout: 30000 })

  // Click "Start EMDR Session" button
  await homePage.waitForSelector('#createSessionBtn', { timeout: 15000 })
  await Promise.all([
    homePage.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }),
    homePage.click('#createSessionBtn')
  ])

  // Extract session ID from URL (should be /c/{sessionId})
  const sessionId = homePage.url().match(/\/c\/([^/]+)/)?.[1]
  if (!sessionId) {
    throw new Error('Failed to get session ID from URL: ' + homePage.url())
  }

  // The home page is now the controller page
  const controllerPage = homePage
  await controllerPage.waitForSelector('#playPauseBtn', { timeout: 15000 })

  // Open viewer page
  const viewerPage = await browser.newPage()
  await viewerPage.goto(`${BASE_URL}/s/${sessionId}`, {
    waitUntil: 'networkidle2',
    timeout: 30000
  })
  await viewerPage.waitForSelector('#viewerCanvas', { timeout: 15000 })

  // Wait for connection
  await new Promise((resolve) => setTimeout(resolve, 2000))

  // Simulate network conditions on viewer
  await simulateNetworkConditions(viewerPage, profile)

  // Start the ball
  await controllerPage.bringToFront()
  await controllerPage.click('#playPauseBtn')
  await new Promise((resolve) => setTimeout(resolve, 1000))

  // Measure jitter for 10 seconds
  console.log('\n📊 Measuring ball jitter...')
  const viewerMetrics = await measureBallJitter(
    viewerPage,
    TEST_CONFIG.duration
  )
  const controllerMetrics = await measureBallJitter(
    controllerPage,
    TEST_CONFIG.duration
  )

  console.log('\n📈 Results:')
  console.log('   Viewer:')
  console.log(`     Avg Jitter: ${viewerMetrics.avgJitter.toFixed(2)}px`)
  console.log(`     Max Jitter: ${viewerMetrics.maxJitter.toFixed(2)}px`)
  console.log(`     Samples: ${viewerMetrics.samples}`)
  console.log('   Controller:')
  console.log(`     Avg Jitter: ${controllerMetrics.avgJitter.toFixed(2)}px`)
  console.log(`     Max Jitter: ${controllerMetrics.maxJitter.toFixed(2)}px`)
  console.log(`     Samples: ${controllerMetrics.samples}`)

  // Check for ball "jumping" (sudden position changes)
  const hasJumping =
    Math.max(viewerMetrics.maxJitter, controllerMetrics.maxJitter) > 100
  console.log(
    '\n' + (hasJumping ? '❌' : '✅') + ' Ball jumping detected: ' + hasJumping
  )

  // Stop the ball
  await controllerPage.bringToFront()
  await controllerPage.click('#playPauseBtn')

  // Cleanup
  await controllerPage.close()
  await viewerPage.close()

  return {
    profile: profile.name,
    viewerMetrics,
    controllerMetrics,
    hasJumping
  }
}

async function runStressTest() {
  console.log('🚀 Starting Bad Internet Stress Test')
  console.log(`Duration: ${TEST_CONFIG.duration / 1000}s per profile\n`)

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  })

  const results = []

  try {
    for (const profile of TEST_CONFIG.networkProfiles) {
      const result = await testNetworkProfile(browser, profile)
      results.push(result)

      // Wait between tests
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }

    // Print summary
    console.log('\n' + '='.repeat(60))
    console.log('SUMMARY')
    console.log('='.repeat(60))

    for (const result of results) {
      console.log(`\n${result.profile}:`)
      console.log(
        `  Viewer Avg Jitter: ${result.viewerMetrics.avgJitter.toFixed(2)}px`
      )
      console.log(
        `  Viewer Max Jitter: ${result.viewerMetrics.maxJitter.toFixed(2)}px`
      )
      console.log(`  Ball Jumping: ${result.hasJumping ? 'YES ❌' : 'NO ✅'}`)
    }

    // Check if all tests passed
    const allPassed = results.every((r) => !r.hasJumping)
    if (!allPassed) process.exitCode = 1
    console.log(
      `\n${allPassed ? '✅ ALL TESTS PASSED' : '❌ SOME TESTS FAILED'}`
    )
  } finally {
    await browser.close()
  }
}

// Run the test
runStressTest().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
