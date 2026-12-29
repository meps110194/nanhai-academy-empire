import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.env.PAGES_LIVE_P2P_URL || 'https://polik18.github.io/nanhai-academy-empire/?test-christmas=off'
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), headless: true, args: ['--no-sandbox'] })
const contexts = []

async function makePage() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  contexts.push(context)
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  await page.addInitScript(() => {
    const NativePeerConnection = window.RTCPeerConnection
    const tracked = new WeakSet()
    window.__pagesLiveChannels = []
    const track = channel => {
      if (tracked.has(channel)) return
      tracked.add(channel)
      const report = { label: channel.label, open: channel.readyState === 'open', sent: 0, received: 0 }
      window.__pagesLiveChannels.push(report)
      channel.addEventListener('open', () => { report.open = true })
      channel.addEventListener('message', () => { report.received++ })
      const send = channel.send.bind(channel)
      channel.send = data => { report.sent++; return send(data) }
    }
    window.RTCPeerConnection = new Proxy(NativePeerConnection, {
      construct(Target, args) {
        const peer = new Target(...args)
        peer.addEventListener('datachannel', event => track(event.channel))
        const createDataChannel = peer.createDataChannel.bind(peer)
        peer.createDataChannel = (label, options) => {
          const channel = createDataChannel(label, options)
          track(channel)
          return channel
        }
        return peer
      }
    })
  })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('#art-loading').waitFor({ state: 'hidden', timeout: 60_000 })
  const advanced = page.locator('#intro-advanced-settings')
  if (await advanced.count() && !(await advanced.evaluate(element => element.open))) await advanced.locator('summary').click()
  return page
}

try {
  const [host, guest] = await Promise.all([makePage(), makePage()])
  await host.locator('#create-room').click()
  await host.waitForFunction(() => /房間代碼：/.test(document.querySelector('#network-status')?.textContent || ''), undefined, { timeout: 20_000 })
  const roomCode = (await host.locator('#network-status').textContent()).match(/[A-Z0-9]{6}/)?.[0]
  assert.ok(roomCode, 'public Pages host did not display a six-character room code')

  await guest.locator('#join-room-open').click()
  await guest.locator('#room-code').fill(roomCode)
  await guest.locator('#join-room').click()
  await host.waitForFunction(() => /真人 2\/2/.test(document.querySelector('#network-status')?.textContent || ''), undefined, { timeout: 20_000 })
  await Promise.all([host, guest].map(page => page.locator('#ready-online').click()))
  await host.waitForFunction(() => !document.querySelector('#start-online')?.disabled, undefined, { timeout: 10_000 })
  await host.locator('#start-online').click()

  for (const page of [host, guest]) {
    await page.locator('#top-hud').waitFor({ state: 'visible', timeout: 20_000 })
    await page.waitForFunction(() => document.querySelector('#battle-info')?.textContent?.startsWith('地圖 '), undefined, { timeout: 20_000 })
    await page.waitForFunction(() => window.__pagesLiveChannels?.some(channel => channel.label.startsWith('game-') && channel.open && channel.sent > 0 && channel.received > 0), undefined, { timeout: 20_000 })
  }

  const channels = await Promise.all([host, guest].map(page => page.evaluate(() => window.__pagesLiveChannels)))
  assert.ok(channels.every(rows => rows.some(channel => channel.label.startsWith('game-') && channel.open && channel.sent > 0 && channel.received > 0)), 'both published Pages clients must exchange P2P game packets')
  console.log(`Published Pages P2P smoke passed for room ${roomCode}: both clients entered battle and exchanged game DataChannel packets.`)
} finally {
  for (const context of contexts) await context.close().catch(() => {})
  await browser.close()
}
