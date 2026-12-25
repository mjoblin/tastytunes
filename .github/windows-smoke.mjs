// Windows install smoke: drives the INSTALLED app (the NSIS build, installed
// silently by the workflow) on a real x64 Windows runner — install, boot,
// demo-mode connect, transport round-trip. This is the packaged-app proof the
// dev harness can't give: it exercises the installer, the packaged resources
// (the `?asset` path trap), and the release chunks, none of which exist in a
// dev run.
//
// Demo mode on purpose: the runner has no streamer and no LAN, and the demo
// server ships in the app precisely so it can be exercised with neither.
//
//   TT_EXE=<installed TastyTunes.exe> node .github/windows-smoke.mjs
import { _electron } from 'playwright-core'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const exe = process.env.TT_EXE
if (!exe || !existsSync(exe)) {
  console.error(`TT_EXE missing or not found: ${exe}`)
  process.exit(1)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const ok = (name, cond, detail = '') => {
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${cond || !detail ? '' : ` — ${detail}`}`)
  if (!cond) failed++
  return cond
}

// Sandboxed userData plus sunk external URLs: the smoke must neither touch a
// real settings file nor reach any real service from CI. (The installed build
// ignores the ListenBrainz override, and a fresh profile has no token to send.)
// TASTYTUNES_NOWPLAYING_DEMO: the app never claims the system's Now Playing
// for the built-in demo, but the demo is all a runner has, so the smoke asks
// for the claim to prove the helper (app/nowPlaying).
const ud = mkdtempSync(join(tmpdir(), 'tt-smoke-'))
const sink = 'http://127.0.0.1:9/'
// TT_ARGS: the arguments the README tells an owner to launch with (the Linux leg's --no-sandbox)
const args = (process.env.TT_ARGS ?? '').split(' ').filter(Boolean)
const app = await _electron.launch({
  executablePath: exe,
  args,
  env: {
    ...process.env,
    TASTYTUNES_USER_DATA: ud,
    TASTYTUNES_SSDP_TARGET: '127.0.0.1:1',
    TASTYTUNES_UPDATE_URL: sink,
    TASTYTUNES_LYRICS_URL: sink,
    TASTYTUNES_RADIO_URL: sink,
    TASTYTUNES_ARTIST_URL: sink,
    TASTYTUNES_MB_URL: sink,
    TASTYTUNES_NOWPLAYING_DEMO: '1'
  }
})

try {
  const page = await app.firstWindow({ timeout: 60000 })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('  [renderer error]', m.text().slice(0, 200))
  })
  await sleep(4000)
  ok('the installed app boots to a window', true)

  // No streamer on the runner, so the app opens on the connect gate; the demo
  // door is the whole point of that screen.
  // a fresh install is a first run, where the demo is a button beside Find streamers
  // (data-gate-demo, 0.10.0); a later visit keeps the "Try the built-in demo" line
  const demoBtn = page.locator('[data-gate-demo]').or(page.locator('text=Try the built-in demo'))
  await demoBtn.waitFor({ timeout: 30000 })
  ok('the connect gate offers the demo', true)
  await demoBtn.click()

  // Demo connects and plays: Demo Track N / The Amber Collective, state play.
  let body = ''
  for (let i = 0; i < 40; i++) {
    body = await page.evaluate(() => document.body.innerText)
    if (body.includes('Demo Track') && body.includes('The Amber Collective')) break
    await sleep(500)
  }
  ok(
    'demo mode connects and shows the playing track',
    body.includes('Demo Track') && body.includes('The Amber Collective'),
    body.slice(0, 120).replace(/\n/g, ' · ')
  )

  // Transport round-trip through the app's own IPC, wire and back: the bar's
  // play/pause hero flips its label when the demo streamer honours the verb.
  const pause = page.locator('[aria-label="Pause (space)"]')
  await pause.waitFor({ timeout: 15000 })
  ok('transport shows Pause while playing', true)
  await pause.click()
  await page.locator('[aria-label="Play (space)"]').waitFor({ timeout: 15000 })
  ok('togglePlayback round-trips (Pause → Play)', true)

  // THE NOW PLAYING HELPER (0.17.0, Windows only): the installed app finds the helper beside its
  // exe, the helper answers in its protocol, and the app claims Windows' media controls for the
  // demo's track (the helper's own session listing is proven on the same runners by its check)
  if (process.platform === 'win32') {
    let np = []
    for (let i = 0; i < 40; i++) {
      np = await page.evaluate(async () =>
        (await window.tastytunes.getSnapshot()).logs.filter((l) => l.scope === 'nowplaying').map((l) => l.text))
      if (np.some((t) => t.startsWith('claimed Now Playing'))) break
      await sleep(500)
    }
    ok('the Now Playing helper is up and claims the demo track', np.includes('the helper is up') && np.some((t) => t.startsWith('claimed Now Playing')), np.join(' | '))
    // the claim is logged as its message goes out, before Windows has taken it: the helper's own
    // error lines, which the app logs as "the helper says: error ...", say whether it did, given a
    // moment to come back
    await sleep(3000)
    np = await page.evaluate(async () =>
      (await window.tastytunes.getSnapshot()).logs.filter((l) => l.scope === 'nowplaying').map((l) => l.text))
    const errors = np.filter((t) => t.startsWith('the helper says: error'))
    ok('the Now Playing helper reports no error', errors.length === 0, errors.join(' | '))
  }

  // LINUX'S MEDIA CONTROLS (0.19.0): the installed app shows itself to the desktop as a player on
  // the session's bus, asked here as a desktop would with playerctl (the leg gives the smoke a bus
  // of its own): the demo's track by name, and its play button reaching the streamer
  if (process.platform === 'linux') {
    const ctl = (...args) =>
      spawnSync('playerctl', ['-p', 'tastytunes', ...args], { encoding: 'utf8' })
    let title = ''
    for (let i = 0; i < 40; i++) {
      title = ctl('metadata', 'title').stdout?.trim() ?? ''
      if (title) break
      await sleep(500)
    }
    ok("the desktop's media controls show the demo track", title.includes('Demo Track'), title || 'no player found')
    ok('they say it is paused', ctl('status').stdout?.trim() === 'Paused', ctl('status').stdout)
    ctl('play-pause')
    await page.locator('[aria-label="Pause (space)"]').waitFor({ timeout: 15000 })
    ok("their play button plays the streamer", true)
  }

  // The boot also proves the packaged resources: the tray is ON by default,
  // and a missing resources/ dir (the ?asset trap) breaks tray creation in
  // release builds only. Reaching this line with a live window means the main
  // process survived it; assert the window really is alive.
  ok('the window is still alive at the end', !page.isClosed())
} catch (e) {
  failed++
  console.error('  ✗ smoke threw:', String(e).slice(0, 400))
} finally {
  await app.close().catch(() => {})
}

const leg = { linux: 'LINUX', darwin: 'MAC' }[process.platform] ?? 'WINDOWS'
console.log(failed === 0 ? `${leg} SMOKE: PASS` : `${leg} SMOKE: ${failed} FAILURE(S)`)
process.exit(failed === 0 ? 0 : 1)
