/**
 * opencode 用量悬浮 HUD — Host half.
 *
 * Owns the usage collector, the persisted preferences and the same-origin
 * `/api/opencode-usage/*` routes. The browser half only reads the cached
 * snapshot; every network call and the OpenCode credential stay in this
 * process.
 *
 * Binding is zero-config: each collection cycle reads the active OpenCode
 * OAuth credential from `~/.local/share/opencode/opencode.db` (read-only),
 * then calls the official Go usage meter. Nothing is written back to the
 * OpenCode database and the access token is never persisted or logged.
 */
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Cordis plugin name of the Host half. */
export const name = 'opencode-usage-hud'

/** Cordis services required before this plugin activates. */
export const inject = ['connection']

const USAGE_URL = 'https://opencode.ai/zen/go/v1/usage'
const BUDGETS_URL = 'https://opencode.ai/console/api/policies/current-budgets'
const SUMMARY_URL = 'https://opencode.ai/console/api/usage/summary'
const REQUEST_TIMEOUT_MS = 15000
const SQLITE_TIMEOUT_MS = 10000
const STATE_FILE_MAX_BYTES = 256 * 1024

/** Refresh choices exposed by the card; 0 means "manual only". */
export const REFRESH_OPTIONS = [
  { ms: 60000, label: '1m' },
  { ms: 120000, label: '2m' },
  { ms: 300000, label: '5m' },
  { ms: 900000, label: '15m' },
  { ms: 1800000, label: '30m' },
  { ms: 3600000, label: '60m' },
  { ms: 0, label: 'manual' },
]

const DEFAULT_CONFIG = {
  /** Collection cadence in milliseconds; 0 disables the timer. */
  refreshIntervalMs: 300000,
  /** Distance from a window edge that triggers snapping. */
  snapEdgePx: 48,
  /** Slide the docked pill out of the window after idle. */
  autoHide: true,
  /** Fetch today/month spend counters from the console API. */
  showExtras: true,
  /** Persisted pill position `{ x, y, edge }`, relative to the window. */
  position: null,
}

const CREDENTIAL_SQL =
  "SELECT value FROM credential WHERE active = 1 AND integration_id = 'opencode' ORDER BY time_updated DESC LIMIT 1"

/** One recoverable collector failure with an error code the UI understands. */
class HudError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code)
    this.code = code
  }
}

// ---------------------------------------------------------------------------
// paths
// ---------------------------------------------------------------------------

function hudDir() {
  const override = process.env.OPENCODE_USAGE_HUD_DIR
  if (typeof override === 'string' && override.trim() !== '') return override
  const home = process.env.DSH_HOME
  const base = typeof home === 'string' && home.trim() !== '' ? home : join(homedir(), '.dsh')
  return join(base, 'opencode-usage-hud')
}

function configFile() {
  return join(hudDir(), 'config.json')
}

function stateFile() {
  return join(hudDir(), 'state.json')
}

function opencodeDataDir() {
  const xdg = process.env.XDG_DATA_HOME
  const base = typeof xdg === 'string' && xdg.trim() !== '' ? xdg : join(homedir(), '.local', 'share')
  return join(base, 'opencode')
}

async function readJsonFile(file) {
  try {
    const raw = await fs.readFile(file, 'utf8')
    return JSON.parse(raw)
  } catch {
    return null
  }
}

async function writeJsonFile(file, value, { maxBytes } = {}) {
  const text = `${JSON.stringify(value, null, 2)}\n`
  if (maxBytes && Buffer.byteLength(text) > maxBytes) return false
  await fs.mkdir(hudDir(), { recursive: true })
  await fs.writeFile(file, text, { mode: 0o600 })
  return true
}

// ---------------------------------------------------------------------------
// credential (read-only)
// ---------------------------------------------------------------------------

/**
 * Parse the credential JSON stored by OpenCode.
 *
 * @param raw - one `credential.value` JSON string, or `null`.
 * @returns the subset this plugin needs, or `null` when unusable.
 */
export function parseOpencodeCredential(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (value === null || typeof value !== 'object') return null
  const access = typeof value.access === 'string' ? value.access : ''
  const refresh = typeof value.refresh === 'string' ? value.refresh : ''
  if (access === '' && refresh === '') return null
  const metadata = value.metadata !== null && typeof value.metadata === 'object' ? value.metadata : {}
  return {
    accessToken: access,
    refreshToken: refresh,
    expiresAt: Number.isFinite(value.expires) ? value.expires : null,
    orgID: typeof metadata.orgID === 'string' ? metadata.orgID : null,
    orgName: typeof metadata.orgName === 'string' ? metadata.orgName : null,
    email: typeof metadata.email === 'string' ? metadata.email : null,
    server: typeof metadata.server === 'string' ? metadata.server : null,
  }
}

async function readCredentialViaNodeSqlite(dbPath) {
  const sqlite = await import('node:sqlite')
  if (sqlite === null || typeof sqlite !== 'object' || typeof sqlite.DatabaseSync !== 'function') {
    throw new Error('node:sqlite is unavailable')
  }
  const db = new sqlite.DatabaseSync(dbPath, { readOnly: true })
  try {
    const row = db.prepare(CREDENTIAL_SQL).get()
    return row === undefined || row === null ? null : row.value
  } finally {
    db.close()
  }
}

function readCredentialViaCli(dbPath) {
  return new Promise((resolve, reject) => {
    execFile(
      'sqlite3',
      ['-readonly', '-json', dbPath, CREDENTIAL_SQL],
      { timeout: SQLITE_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          reject(error)
          return
        }
        try {
          const rows = JSON.parse(stdout.trim() === '' ? '[]' : stdout)
          resolve(Array.isArray(rows) && rows.length > 0 ? rows[0].value : null)
        } catch (parseError) {
          reject(parseError)
        }
      },
    )
  })
}

/** Copy the database (plus WAL sidecars) so a locked live file stays readable. */
async function readCredentialFromCopy(dbPath) {
  const dir = join(hudDir(), 'tmp-db')
  await fs.mkdir(dir, { recursive: true })
  const copy = join(dir, `opencode-${process.pid}.db`)
  for (const suffix of ['', '-wal', '-shm']) {
    const source = `${dbPath}${suffix}`
    try {
      await fs.copyFile(source, `${copy}${suffix}`)
    } catch {
      // A missing sidecar is normal; a missing main file is handled below.
      if (suffix === '') throw new HudError('DB_UNAVAILABLE', source)
    }
  }
  try {
    try {
      return await readCredentialViaNodeSqlite(copy)
    } catch {
      return await readCredentialViaCli(copy)
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * Read the active OpenCode credential. Only the access token is needed; the
 * token never leaves this process.
 */
export async function readOpencodeCredential() {
  const dbPath = join(opencodeDataDir(), 'opencode.db')
  const backends = [readCredentialViaNodeSqlite, readCredentialViaCli]
  for (const backend of backends) {
    try {
      const raw = await backend(dbPath)
      if (raw === null || raw === undefined) return null
      return parseOpencodeCredential(raw)
    } catch {
      // Try the next backend; both failing falls through to the copy path.
    }
  }
  try {
    const raw = await readCredentialFromCopy(dbPath)
    return raw === null || raw === undefined ? null : parseOpencodeCredential(raw)
  } catch (error) {
    if (error instanceof HudError) throw error
    throw new HudError('DB_UNAVAILABLE')
  }
}

// ---------------------------------------------------------------------------
// network
// ---------------------------------------------------------------------------

function headersFor(cred) {
  /** @type {Record<string, string>} */
  const headers = {
    authorization: `Bearer ${cred.accessToken}`,
    accept: 'application/json',
  }
  if (cred.orgID) {
    headers['x-opencode-org-id'] = cred.orgID
    headers['x-org-id'] = cred.orgID
  }
  return headers
}

async function requestJson(url, headers) {
  const fetchImpl = globalThis.fetch
  if (typeof fetchImpl !== 'function') throw new HudError('NO_FETCH')
  const response = await fetchImpl(url, {
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const text = await response.text()
  let body = null
  if (text.trim() !== '') {
    try {
      body = JSON.parse(text)
    } catch {
      body = null
    }
  }
  return { status: response.status, body }
}

/** Keep the last good rollups when a console call fails. */
export function mergeExtras(previous, next) {
  const fallback = previous !== null && typeof previous === 'object' ? previous : {}
  const fresh = next !== null && typeof next === 'object' ? next : {}
  function pick(key) {
    const value = fresh[key]
    if (Number.isFinite(value)) return value
    const old = fallback[key]
    return Number.isFinite(old) ? old : null
  }
  const budget = fresh.budget && Number.isFinite(fresh.budget.limitUsd) ? fresh.budget : fallback.budget ?? null
  const merged = {
    todayRequests: pick('todayRequests'),
    monthRequests: pick('monthRequests'),
    monthCostUsd: pick('monthCostUsd'),
    budget,
  }
  const empty = merged.todayRequests === null && merged.monthRequests === null && merged.monthCostUsd === null && budget === null
  return empty ? null : merged
}

function normalizeWindow(value) {
  if (value === null || typeof value !== 'object') return null
  const percent = Number(value.percent)
  if (!Number.isFinite(percent)) return null
  const resetsAt = typeof value.resetsAt === 'string' ? Date.parse(value.resetsAt) : NaN
  return {
    percent: Math.max(0, Math.min(100, Math.round(percent))),
    resetsAt: Number.isFinite(resetsAt) ? resetsAt : null,
    limited: value.status === 'rate-limited',
  }
}

/** Normalize the `/zen/go/v1/usage` payload. */
export function normalizeUsage(usage) {
  if (usage === null || typeof usage !== 'object') return null
  const rolling = normalizeWindow(usage.rolling)
  const weekly = normalizeWindow(usage.weekly)
  const monthly = normalizeWindow(usage.monthly)
  if (rolling === null && weekly === null && monthly === null) return null
  return { rolling, weekly, monthly }
}

async function fetchUsage(cred) {
  let result
  try {
    result = await requestJson(USAGE_URL, headersFor(cred))
  } catch {
    throw new HudError('NETWORK')
  }
  if (result.status === 200) {
    const windows = normalizeUsage(result.body && result.body.usage)
    if (windows === null) throw new HudError('API_CHANGED')
    return windows
  }
  if (result.status === 401) throw new HudError('TOKEN_EXPIRED')
  if (result.status === 403) throw new HudError('NOT_SUBSCRIBED')
  throw new HudError('API_ERROR', String(result.status))
}

function localDateString(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function dollars(microCents) {
  const value = Number(microCents)
  if (!Number.isFinite(value)) return null
  return Math.round((value / 1e8) * 10000) / 10000
}

async function summaryFor(cred, from, to) {
  const url = new URL(SUMMARY_URL)
  url.searchParams.set('from', from)
  url.searchParams.set('to', to)
  const result = await requestJson(url.toString(), headersFor(cred))
  if (result.status !== 200 || result.body === null || typeof result.body !== 'object') return null
  return {
    requests: Number(result.body.totalRequests),
    costUsd: dollars(result.body.totalCostMicroCents),
  }
}

async function summaryWithRetry(cred, from, to) {
  const first = await summaryFor(cred, from, to).catch(() => null)
  if (first !== null) return first
  return summaryFor(cred, from, to).catch(() => null)
}

async function fetchExtras(cred) {
  const now = new Date()
  const today = localDateString(now)
  const monthStart = localDateString(new Date(now.getFullYear(), now.getMonth(), 1))
  // Sequential on purpose: two concurrent rollups plus budgets tripped the
  // console rate limit and silently blanked the monthly chip.
  const todayResult = await summaryWithRetry(cred, today, today)
  const monthResult = await summaryWithRetry(cred, monthStart, today)
  const budgetResult = await requestJson(BUDGETS_URL, headersFor(cred)).catch(() => null)
  let budget = null
  if (budgetResult && budgetResult.status === 200 && Array.isArray(budgetResult.body)) {
    const first = budgetResult.body.find(
      (entry) => entry && Number.isFinite(Number(entry.limitDollars)),
    )
    if (first) {
      budget = {
        spentUsd: Number(first.spentDollars),
        limitUsd: Number(first.limitDollars),
        resetsAt: typeof first.resetsAt === 'string' ? Date.parse(first.resetsAt) : null,
      }
    }
  }
  return {
    todayRequests: todayResult && Number.isFinite(todayResult.requests) ? todayResult.requests : null,
    monthRequests: monthResult && Number.isFinite(monthResult.requests) ? monthResult.requests : null,
    monthCostUsd: monthResult && Number.isFinite(monthResult.costUsd) ? monthResult.costUsd : null,
    budget,
  }
}

/** Local request counts used instead of invented percentages when offline. */
async function readLocalUsage() {
  const dbPath = join(opencodeDataDir(), 'opencode.db')
  const sql = [
    'SELECT',
    "  COALESCE(SUM(CASE WHEN time_created >= strftime('%s','now','-5 hours')*1000 THEN 1 ELSE 0 END), 0) AS rolling_requests,",
    "  COALESCE(SUM(CASE WHEN time_created >= strftime('%s','now','-7 days')*1000 THEN 1 ELSE 0 END), 0) AS weekly_requests,",
    '  COUNT(*) AS monthly_requests,',
    '  ROUND(COALESCE(SUM(json_extract(data, \'$.cost\')), 0), 4) AS monthly_cost',
    'FROM session_message',
    "WHERE json_extract(data, '$.tokens') IS NOT NULL",
    "  AND time_created >= strftime('%s','now','-30 days')*1000",
  ].join('\n')
  let rows = null
  try {
    rows = await readSqliteJson(dbPath, sql)
  } catch {
    return null
  }
  if (!Array.isArray(rows) || rows.length === 0) return null
  const row = rows[0]
  return {
    rollingRequests: Number(row.rolling_requests) || 0,
    weeklyRequests: Number(row.weekly_requests) || 0,
    monthlyRequests: Number(row.monthly_requests) || 0,
    monthlyCostUsd: Number(row.monthly_cost) || 0,
  }
}

async function readSqliteJson(dbPath, sql) {
  try {
    const sqlite = await import('node:sqlite')
    if (typeof sqlite.DatabaseSync !== 'function') throw new Error('unavailable')
    const db = new sqlite.DatabaseSync(dbPath, { readOnly: true })
    try {
      return db.prepare(sql).all()
    } finally {
      db.close()
    }
  } catch {
    return await new Promise((resolve, reject) => {
      execFile(
        'sqlite3',
        ['-readonly', '-json', dbPath, sql],
        { timeout: SQLITE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 },
        (error, stdout) => {
          if (error) {
            reject(error)
            return
          }
          try {
            resolve(JSON.parse(stdout.trim() === '' ? '[]' : stdout))
          } catch (parseError) {
            reject(parseError)
          }
        },
      )
    })
  }
}

// ---------------------------------------------------------------------------
// collector
// ---------------------------------------------------------------------------

function describeError(code) {
  switch (code) {
    case 'NO_CREDENTIAL':
      return 'No OpenCode credential found. Sign in with OpenCode once, then refresh.'
    case 'TOKEN_EXPIRED':
      return 'The OpenCode credential expired. Open OpenCode once to refresh it, then retry.'
    case 'NOT_SUBSCRIBED':
      return 'This OpenCode workspace has no Go subscription.'
    case 'DB_UNAVAILABLE':
      return 'The OpenCode database could not be read.'
    case 'NETWORK':
      return 'Could not reach opencode.ai.'
    case 'API_CHANGED':
      return 'The usage response did not match the expected shape.'
    default:
      return 'Usage could not be collected right now.'
  }
}

function clampConfig(raw) {
  const next = { ...DEFAULT_CONFIG }
  if (raw === null || typeof raw !== 'object') return next
  if (REFRESH_OPTIONS.some((option) => option.ms === Number(raw.refreshIntervalMs))) {
    next.refreshIntervalMs = Number(raw.refreshIntervalMs)
  }
  if (typeof raw.snapEdgePx === 'number' && Number.isFinite(raw.snapEdgePx)) {
    next.snapEdgePx = Math.max(8, Math.min(96, Math.round(raw.snapEdgePx)))
  }
  if (typeof raw.autoHide === 'boolean') next.autoHide = raw.autoHide
  if (typeof raw.showExtras === 'boolean') next.showExtras = raw.showExtras
  if (raw.position !== null && typeof raw.position === 'object') {
    const x = Number(raw.position.x)
    const y = Number(raw.position.y)
    const edge = raw.position.edge
    if (Number.isFinite(x) && Number.isFinite(y)) {
      next.position = {
        x: Math.round(x),
        y: Math.round(y),
        edge: edge === 'left' || edge === 'right' || edge === 'top' || edge === 'bottom' ? edge : null,
      }
    }
  }
  return next
}

/**
 * Create the collector used by the Host half and by tests.
 *
 * @param options - `now` clock override and `skipNetwork` for offline tests.
 */
export function createCollector(options = {}) {
  const now = typeof options.now === 'function' ? options.now : Date.now
  const net = options.skipNetwork === true ? false : true
  /** @type {ReturnType<typeof clampConfig>} */
  let config = { ...DEFAULT_CONFIG }
  let snapshot = {
    ok: false,
    source: 'none',
    fetchedAt: 0,
    plan: null,
    windows: null,
    extras: null,
    local: null,
    error: { code: 'PENDING', message: 'Waiting for the first collection.' },
    stale: false,
  }
  let nextRefreshAt = 0
  let inFlight = null
  let ready = null
  let restartSchedule = null
  /** @type {Set<() => void>} */
  const listeners = new Set()

  async function loadConfig() {
    const stored = await readJsonFile(configFile()).catch(() => null)
    config = clampConfig(stored)
  }

  async function persistConfig() {
    await writeJsonFile(configFile(), config).catch(() => {})
  }

  async function loadCachedState() {
    const stored = await readJsonFile(stateFile()).catch(() => null)
    if (stored === null || typeof stored !== 'object') return
    if (!stored.windows) return
    snapshot = {
      ok: true,
      source: 'cache',
      fetchedAt: Number(stored.fetchedAt) || 0,
      plan: stored.plan && typeof stored.plan === 'object' ? stored.plan : null,
      windows: stored.windows,
      extras: stored.extras && typeof stored.extras === 'object' ? stored.extras : null,
      local: null,
      error: null,
      stale: true,
    }
  }

  async function persistState() {
    await writeJsonFile(
      stateFile(),
      {
        stateVersion: 2,
        fetchedAt: snapshot.fetchedAt,
        plan: snapshot.plan,
        windows: snapshot.windows,
        extras: snapshot.extras,
      },
      { maxBytes: STATE_FILE_MAX_BYTES },
    ).catch(() => {})
  }

  function notify() {
    for (const listener of listeners) {
      try {
        listener()
      } catch {
        // Observers must not break the collector.
      }
    }
  }

  async function collect() {
    const startedAt = now()
    try {
      const cred = await readOpencodeCredential()
      if (cred === null) throw new HudError('NO_CREDENTIAL')
      if (cred.expiresAt !== null && cred.expiresAt < startedAt) {
        throw new HudError('TOKEN_EXPIRED')
      }
      const windows = await fetchUsage(cred)
      const rawExtras = config.showExtras ? await fetchExtras(cred).catch(() => null) : null
      const extras = config.showExtras ? mergeExtras(snapshot === null ? null : snapshot.extras, rawExtras) : null
      return {
        ok: true,
        source: 'official',
        fetchedAt: now(),
        plan: { orgName: cred.orgName, orgID: cred.orgID, email: cred.email },
        windows,
        extras,
        local: null,
        error: null,
        stale: false,
      }
    } catch (error) {
      const code = error instanceof HudError ? error.code : 'UNKNOWN'
      const local = net ? await readLocalUsage().catch(() => null) : null
      const hasCache = snapshot !== null && snapshot.windows !== null
      return {
        ...snapshot,
        ok: hasCache,
        source: hasCache ? 'cache' : 'none',
        local,
        error: { code, message: describeError(code) },
        stale: hasCache,
      }
    }
  }

  async function refresh(trigger) {
    if (inFlight) return inFlight
    inFlight = (async () => {
      const next = await collect()
      snapshot = next
      await persistState()
      notify()
      return snapshot
    })()
    try {
      return await inFlight
    } finally {
      inFlight = null
      if (trigger !== 'timer' && restartSchedule !== null) restartSchedule()
    }
  }

  async function getState() {
    if (ready !== null) await ready
    return {
      ok: snapshot.ok,
      source: snapshot.source,
      stale: snapshot.stale,
      fetchedAt: snapshot.fetchedAt,
      plan: snapshot.plan,
      windows: snapshot.windows,
      extras: snapshot.extras,
      local: snapshot.local,
      error: snapshot.error,
      config,
      refreshOptions: REFRESH_OPTIONS,
      nextRefreshAt: config.refreshIntervalMs > 0 ? nextRefreshAt : 0,
      serverNow: now(),
    }
  }

  async function updateConfig(patch) {
    const merged = clampConfig({ ...config, ...(patch !== null && typeof patch === 'object' ? patch : {}) })
    const intervalChanged = merged.refreshIntervalMs !== config.refreshIntervalMs
    config = merged
    await persistConfig()
    if (intervalChanged && restartSchedule !== null) restartSchedule()
    notify()
    return config
  }

  async function start() {
    let cancelled = false
    let timer = null
    const schedule = () => {
      if (cancelled) return
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      if (config.refreshIntervalMs <= 0) {
        nextRefreshAt = 0
        return
      }
      nextRefreshAt = now() + config.refreshIntervalMs
      timer = setTimeout(async () => {
        timer = null
        try {
          await refresh('timer')
        } catch {
          // refresh() reports failures through the snapshot.
        }
        schedule()
      }, config.refreshIntervalMs)
    }
    restartSchedule = schedule
    ready = (async () => {
      await loadConfig().catch(() => {})
      await loadCachedState().catch(() => {})
      await refresh('start').catch(() => {})
    })()
    await ready
    schedule()
    return () => {
      cancelled = true
      restartSchedule = null
      if (timer !== null) clearTimeout(timer)
    }
  }

  return {
    start,
    refresh,
    getState,
    updateConfig,
    onStateChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

// ---------------------------------------------------------------------------
// routes
// ---------------------------------------------------------------------------

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

async function readJsonBody(request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

const ROUTES = [
  {
    path: '/api/opencode-usage/state',
    methods: ['GET'],
    label: 'state',
    handler: (collector) => async () => jsonResponse(200, await collector.getState()),
  },
  {
    path: '/api/opencode-usage/refresh',
    methods: ['POST'],
    label: 'refresh',
    handler: (collector) => async () => {
      await collector.refresh('manual').catch(() => {})
      return jsonResponse(200, await collector.getState())
    },
  },
  {
    path: '/api/opencode-usage/config',
    methods: ['POST'],
    label: 'config',
    handler: (collector) => async (request) => {
      const body = await readJsonBody(request)
      if (body === null || typeof body !== 'object') {
        return jsonResponse(400, { ok: false, error: 'invalid-body' })
      }
      const config = await collector.updateConfig(body)
      return jsonResponse(200, { ok: true, config })
    },
  },
]

/** Activate the Host half. */
export function apply(ctx) {
  const collector = createCollector()

  ctx.effect(() => {
    let dispose = null
    let cancelled = false
    void collector.start().then((cleanup) => {
      if (cancelled) {
        cleanup()
        return
      }
      dispose = cleanup
    })
    return () => {
      cancelled = true
      if (dispose !== null) dispose()
    }
  }, 'opencode-usage-hud: collector')

  for (const route of ROUTES) {
    ctx.effect(() => {
      const off = ctx.connection.fetch.register({
        path: route.path,
        methods: route.methods,
        requestBody: 'buffered',
        fetch: route.handler(collector),
      })
      return () => {
        void off()
      }
    }, `opencode-usage-hud: ${route.label} route`)
  }
}
