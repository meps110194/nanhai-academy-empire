import { spawn } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const port = 15745
const publicUrl = process.env.PAGES_SMOKE_URL?.trim()
const url = publicUrl || `http://127.0.0.1:${port}/?test-christmas=off`
let server
if (!publicUrl) server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  cwd: process.cwd(),
  stdio: 'pipe',
  env: process.env
})
let browser
const errors = []

async function waitForPreview() {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (!server || server.exitCode !== null) throw new Error(`vite preview exited early (${server?.exitCode})`)
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error(`Pages preview did not start: ${url}`)
}

try {
  if (publicUrl) {
    const legacyResponse = await fetch(new URL('legacy.html', url), { redirect: 'manual' })
    assert.equal(legacyResponse.status, 404, `published Pages must not expose the removed legacy game entry (${legacyResponse.status})`)
  }
  if (server) {
    server.stdout.on('data', data => process.stdout.write(`[preview] ${data}`))
    server.stderr.on('data', data => process.stderr.write(`[preview] ${data}`))
    await waitForPreview()
  }
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('#art-loading').waitFor({ state: 'hidden', timeout: 60000 })
  assert.equal(await page.locator('#nuclear-era-enabled').isChecked(), true, 'new game should enable nuclear era rules by default')
  await page.locator('#play').click()
  await page.locator('#intro').waitFor({ state: 'hidden', timeout: 15000 })
  await page.locator('#top-hud').waitFor({ state: 'visible', timeout: 15000 })
  await page.locator('#bottom-hud').waitFor({ state: 'visible', timeout: 15000 })
  const nuclearStatus = await page.locator('#nuclear-era-hud-status').textContent()
  assert.match(nuclearStatus ?? '', /核能規則已開啟/, 'the started match should carry nuclear-era rules into the game simulation')
  await page.locator('#nuclear-era-open').click()
  assert.ok((await page.locator('.tab[data-tab="era"]').getAttribute('class'))?.includes('active'), 'the nuclear HUD action should open the era requirements')
  assert.match((await page.locator('.nuclear-era-status').textContent()) ?? '', /先逐級升至新能源時代/, 'the era panel should explain the next nuclear prerequisite')
  await page.waitForTimeout(500)
  const firstFrame = await page.locator('#world').evaluate(canvas => {
    const context = canvas.getContext('2d', { willReadFrequently: true })
    const center = context?.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data
    return { width: canvas.width, height: canvas.height, centerAlpha: center?.[3] ?? 0 }
  })
  assert.ok(firstFrame.width > 0 && firstFrame.height > 0 && firstFrame.centerAlpha > 0, `first battlefield frame should be painted: ${JSON.stringify(firstFrame)}`)
  assert.deepEqual(errors, [], `browser page errors: ${errors.join('; ')}`)
  console.log(`Pages smoke PASS (${publicUrl ? 'published URL' : 'production dist'}): ${firstFrame.width}×${firstFrame.height} battlefield frame; nuclear era enabled`)
} catch (error) {
  await mkdir('test-results', { recursive: true })
  if (browser) await browser.contexts()[0]?.pages()[0]?.screenshot({ path: 'test-results/pages-smoke-failure.png' }).catch(() => {})
  console.error(error)
  process.exitCode = 1
} finally {
  await browser?.close()
  server?.kill()
}
