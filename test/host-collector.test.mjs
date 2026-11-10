/**
 * Host-half checks for the opencode usage HUD.
 *
 * Read-only against the real OpenCode database and the real usage endpoint, so
 * it doubles as the end-to-end binding proof. Everything it writes stays inside
 * this workspace (`test/.tmp`).
 */
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

process.env.OPENCODE_USAGE_HUD_DIR = fileURLToPath(new URL('./.tmp/hud', import.meta.url))

const { createCollector, normalizeUsage, parseOpencodeCredential } = await import(
  '../plugin/opencode-usage-hud/index.js'
)

const results = []
function check(name, fn) {
  try {
    fn()
    results.push({ name, ok: true })
  } catch (error) {
    results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) })
  }
}

check('parseOpencodeCredential accepts the stored oauth shape', () => {
  const parsed = parseOpencodeCredential(
    JSON.stringify({
      type: 'oauth',
      access: 'st_example',
      refresh: 'rt_example',
      expires: 1795441070087,
      metadata: { orgID: 'wrk_1', orgName: 'Go！', email: 'a@b.c', server: 'https://opencode.ai/console' },
    }),
  )
  assert.equal(parsed.accessToken, 'st_example')
  assert.equal(parsed.orgName, 'Go！')
  assert.equal(parsed.expiresAt, 1795441070087)
})

check('parseOpencodeCredential rejects junk', () => {
  assert.equal(parseOpencodeCredential('not json'), null)
  assert.equal(parseOpencodeCredential('{"type":"oauth"}'), null)
})

check('normalizeUsage keeps the three windows and flags rate limits', () => {
  const windows = normalizeUsage({
    rolling: { status: 'ok', percent: 68, resetsAt: '2026-11-10T14:37:20.000Z' },
    weekly: { status: 'rate-limited', percent: 100, resetsAt: '2026-11-16T00:00:00.000Z' },
    monthly: { status: 'ok', percent: 15.4, resetsAt: '2026-11-21T01:13:40.000Z' },
  })
  assert.equal(windows.rolling.percent, 68)
  assert.equal(windows.weekly.limited, true)
  assert.equal(windows.monthly.percent, 15)
  assert.equal(windows.monthly.resetsAt, Date.parse('2026-11-21T01:13:40.000Z'))
})

check('normalizeUsage returns null when no window is usable', () => {
  assert.equal(normalizeUsage({}), null)
  assert.equal(normalizeUsage(null), null)
})

// ---- live collector ----
const collector = createCollector()
const cleanup = await collector.start()
const state = await collector.getState()
cleanup()

check('collector reaches the official usage meter', () => {
  assert.equal(state.ok, true, JSON.stringify(state.error))
  assert.equal(state.source, 'official')
  assert.ok(state.windows, 'windows missing')
  assert.ok(Number.isFinite(state.windows.monthly.percent), 'monthly percent missing')
})

check('collector reports the bound workspace', () => {
  assert.ok(state.plan, 'plan missing')
  assert.equal(typeof state.plan.orgName, 'string')
  assert.ok(state.plan.orgName.length > 0)
})

const config = await collector.updateConfig({ refreshIntervalMs: 60000 })
check('config updates persist and validate', () => {
  assert.equal(config.refreshIntervalMs, 60000)
})
const rejected = await collector.updateConfig({ refreshIntervalMs: 12345 })
check('invalid refresh interval falls back to the default', () => {
  assert.equal(rejected.refreshIntervalMs, 300000)
})
await collector.updateConfig({ refreshIntervalMs: 300000 })

const failing = []
for (const result of results) {
  if (!result.ok) failing.push(result)
  console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}${result.ok ? '' : ` — ${result.detail}`}`)
}

console.log('\n--- live snapshot ---')
console.log(
  JSON.stringify(
    {
      ok: state.ok,
      source: state.source,
      orgName: state.plan?.orgName ?? null,
      windows: state.windows,
      extras: state.extras,
      error: state.error,
    },
    null,
    2,
  ),
)

if (failing.length > 0) {
  console.error(`\n${failing.length} check(s) failed`)
  process.exit(1)
}
console.log('\nall checks passed')
