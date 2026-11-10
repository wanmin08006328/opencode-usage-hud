/**
 * opencode 用量悬浮 HUD — browser half.
 *
 * Registers one entry in the frame-wide `shell.overlay` slot: a collapsed
 * label pill that expands into a detail card on hover, can be dragged
 * anywhere, snaps to window edges and hides itself when left alone.
 *
 * All data comes from the Host half through the same-origin
 * `/api/opencode-usage/*` routes; this module never talks to opencode.ai and
 * never sees a credential.
 */
window.__ModuleLoader__.load({
  id: '@local/opencode-usage-hud',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'opencode-usage-hud'
    const API = {
      state: '/api/opencode-usage/state',
      refresh: '/api/opencode-usage/refresh',
      config: '/api/opencode-usage/config',
    }

    /** Poll cadence for the cached snapshot; cheap same-origin JSON. */
    const POLL_MS = 20000
    /** Hover timers (ms). */
    const HOVER_IN_MS = 120
    const HOVER_OUT_MS = 200
    const HIDDEN_HOVER_MS = 250
    /** Idle time after which a docked pill slides out of the window. */
    const AUTO_HIDE_MS = 2500
    /** Distance from a window edge that triggers snapping. */
    const DEFAULT_SNAP_PX = 48
    /** Visible sliver while hidden. */
    const SLIVER_PX = 10
    /** Pill geometry, horizontal and vertical layouts. */
    const PILL = { w: 86, h: 120 }
    /** Detail card width. */
    const CARD_W = 348

    /** One identity colour per metered window, matching the OpenCode Go plan. */
    const WINDOW_STYLE = {
      rolling: { color: 'var(--dsw-alias-state-warn-primary, #f7ad31)', share: '20%' },
      weekly: { color: 'var(--dsw-alias-brand-primary-new, #5686fe)', share: '50%' },
      monthly: { color: 'var(--dsw-alias-state-success-primary, #4ed17e)', share: '100%' },
    }

    const THEME = {
      bg: 'var(--dsw-alias-bg-layer-2, #2c2c2e)',
      bgLayer1: 'var(--dsw-alias-bg-layer-1, #232324)',
      overlay: 'var(--dsw-alias-bg-overlay, #61666b)',
      border: 'var(--dsw-alias-border-l2, rgba(255,255,255,.12))',
      borderSoft: 'var(--dsw-alias-border-l1, rgba(255,255,255,.06))',
      text: 'var(--dsw-alias-label-primary, #f9fafb)',
      textSecondary: 'var(--dsw-alias-label-secondary, #adb2b8)',
      accent: 'var(--dsw-alias-brand-primary-new, #5686fe)',
      ok: 'var(--dsw-alias-state-success-primary, #4ed17e)',
      warn: 'var(--dsw-alias-state-warn-primary, #f7ad31)',
      bad: 'var(--dsw-alias-state-error-primary, #f2555a)',
    }

    const COPY = {
      zh: {
        title: 'opencode 用量',
        go: 'GO',
        fiveHour: '5 小时',
        weekly: '本周',
        monthly: '本月',
        rollingShort: '5h',
        weeklyShort: '周',
        monthlyShort: '月',
        updated: '更新',
        every: '每',
        manualOnly: '仅手动',
        minutes: '分钟',
        refresh: '立即刷新',
        retry: '重新检测',
        sourceOfficial: '官方额度',
        sourceCache: '缓存数据',
        sourceNone: '未连接',
        openOpencode: '打开 opencode',
        noCredential: '未找到 opencode 凭据',
        noCredentialHint: '先用 opencode 登录一次，再点重新检测。',
        expired: '凭据已过期',
        expiredHint: '打开 opencode 使用一次即可自动续期。',
        notSubscribed: '未订阅 Go',
        notSubscribedHint: '该 workspace 没有 OpenCode Go 订阅。',
        network: '连不上 opencode.ai',
        networkHint: '检查网络后重试。',
        dbUnavailable: '读不到 opencode 数据库',
        dbHint: '确认 opencode 已安装并在本机使用过。',
        apiChanged: '接口返回格式变了',
        unknown: '暂时拿不到用量',
        staleSuffix: '前',
        today: '今日',
        times: '次',
        todayRequests: '今日请求',
        monthSpend: '本月计费',
        requests: '请求',
        budget: '预算',
        resets: '重置',
        resetAt: '重置于',
        resetSuffix: ' 后重置',
        cap: '上限',
        tightest: '占用最高',
        limited: '已限流',
        due: '即将重置',
        hours: '小时',
        days: '天',
        minuteShort: '分',
        pinOn: '已固定展开',
        pinOff: '悬停展开',
      },
      en: {
        title: 'opencode usage',
        go: 'GO',
        fiveHour: '5 hours',
        weekly: 'This week',
        monthly: 'This month',
        rollingShort: '5h',
        weeklyShort: 'w',
        monthlyShort: 'm',
        updated: 'Updated',
        every: 'Every',
        manualOnly: 'Manual only',
        minutes: 'min',
        refresh: 'Refresh now',
        retry: 'Retry',
        sourceOfficial: 'Official',
        sourceCache: 'Cached',
        sourceNone: 'Not connected',
        openOpencode: 'Open opencode',
        noCredential: 'No opencode credential',
        noCredentialHint: 'Sign in with opencode once, then retry.',
        expired: 'Credential expired',
        expiredHint: 'Open opencode once so it can refresh, then retry.',
        notSubscribed: 'Go not subscribed',
        notSubscribedHint: 'This workspace has no OpenCode Go plan.',
        network: 'Cannot reach opencode.ai',
        networkHint: 'Check the network and retry.',
        dbUnavailable: 'opencode database unreadable',
        dbHint: 'Make sure opencode is installed and has been used on this machine.',
        apiChanged: 'Usage response shape changed',
        unknown: 'Usage unavailable',
        staleSuffix: 'ago',
        today: 'Today',
        times: 'reqs',
        todayRequests: 'Today',
        monthSpend: 'Month spend',
        requests: 'reqs',
        budget: 'Budget',
        resets: 'resets',
        resetAt: 'resets',
        resetPrefix: 'resets in ',
        cap: 'cap',
        tightest: 'highest usage',
        limited: 'limited',
        due: 'resetting',
        hours: 'h',
        days: 'd',
        minuteShort: 'm',
        pinOn: 'Pinned open',
        pinOff: 'Hover to expand',
      },
    }

    const CSS = `
.ocuh-root{position:fixed;inset:0;pointer-events:none;z-index:30}
.ocuh-anchor{position:fixed;pointer-events:auto;will-change:transform;transition:transform .26s cubic-bezier(.22,1,.36,1);-webkit-user-select:none;user-select:none;touch-action:none}
.ocuh-anchor.is-dragging{transition:none;cursor:grabbing}
.ocuh-pill{
  width:100%;height:100%;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;gap:0;
  border-radius:14px;cursor:grab;position:relative;
  background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, #2c2c2e) 92%, transparent);
  border:1px solid var(--dsw-alias-border-l2, rgba(255,255,255,.12));
  box-shadow:0 10px 26px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.07);
  -webkit-backdrop-filter:blur(20px) saturate(150%);backdrop-filter:blur(20px) saturate(150%);
  color:var(--dsw-alias-label-primary, #f9fafb);
  font-variant-numeric:tabular-nums;overflow:hidden;
}
.ocuh-segs{display:flex;flex-direction:column;align-items:stretch;justify-content:center;width:100%}
.ocuh-seg{display:flex;align-items:center;gap:5px;height:38px;box-sizing:border-box;padding:0 8px;white-space:nowrap}
.ocuh-seg + .ocuh-seg{border-top:1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.10))}
.ocuh-seg-ring{flex:none;display:block}
.ocuh-seg-label{font-size:9px;font-weight:600;color:var(--dsw-alias-label-secondary,#adb2b8);letter-spacing:.2px}
.ocuh-seg-val{margin-left:auto;font-size:11px;font-weight:700}
.ocuh-pill.is-stale .ocuh-seg-val{opacity:.55}
.ocuh-pill.is-hover{box-shadow:0 0 0 4px color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f7ad31) 12%, transparent),0 12px 30px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.08)}
.ocuh-pill.is-vertical{flex-direction:column;border-radius:12px;gap:6px}
.ocuh-pill-text{font-size:12.5px;font-weight:700;letter-spacing:.2px;white-space:nowrap}
.ocuh-pill.is-vertical .ocuh-pill-text{writing-mode:vertical-rl;text-orientation:mixed;font-size:11.5px;letter-spacing:1.2px}
.ocuh-plan{max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:9.5px;font-weight:700;letter-spacing:.5px;padding:1px 5px;border-radius:4px;border:1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f7ad31) 36%, transparent);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f7ad31) 16%, transparent);color:var(--dsw-alias-state-warn-primary, #f7ad31)}
.ocuh-pill.is-vertical .ocuh-plan{display:none}
.ocuh-bang{font-size:15px;font-weight:700;color:var(--dsw-alias-label-secondary,#adb2b8)}
.ocuh-card-wrap{position:absolute;display:flex;pointer-events:auto}
.ocuh-card-wrap.above{bottom:100%;padding-bottom:14px}
.ocuh-card-wrap.below{top:100%;padding-top:14px}
.ocuh-card-wrap.right{right:0;justify-content:flex-end}
.ocuh-card-wrap.left{left:0;justify-content:flex-start}
.ocuh-card{
  width:348px;box-sizing:border-box;border-radius:16px;padding:14px 15px 11px;
  background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, #2c2c2e) 94%, transparent);
  border:1px solid var(--dsw-alias-border-l2, rgba(255,255,255,.12));
  box-shadow:0 24px 56px rgba(0,0,0,.55), 0 4px 14px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.08);
  -webkit-backdrop-filter:blur(26px) saturate(160%);backdrop-filter:blur(26px) saturate(160%);
  color:var(--dsw-alias-label-primary,#f9fafb);font-variant-numeric:tabular-nums;
  animation:ocuh-in .16s ease-out;
}
@keyframes ocuh-in{from{opacity:0;transform:translateY(4px) scale(.985)}to{opacity:1;transform:none}}
.ocuh-head{display:flex;align-items:center;gap:8px;margin-bottom:12px}
.ocuh-logo{width:20px;height:20px;border-radius:6px;background:linear-gradient(150deg,var(--dsw-alias-state-warn-primary,#f7ad31),#d97706);display:grid;place-items:center;flex:none}
.ocuh-name{font-size:13.5px;font-weight:650;letter-spacing:.1px}
.ocuh-grow{flex:1}
.ocuh-iconbtn{
  width:24px;height:24px;border-radius:6px;border:1px solid transparent;background:none;color:var(--dsw-alias-label-secondary,#adb2b8);
  display:grid;place-items:center;cursor:pointer;padding:0
}
.ocuh-iconbtn:hover{background:color-mix(in srgb, var(--dsw-alias-label-primary,#f9fafb) 8%, transparent)}
.ocuh-hero{display:flex;align-items:center;gap:14px;margin-bottom:12px}
.ocuh-ring{position:relative;width:72px;height:72px;flex:none}
.ocuh-ring-num{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:700;letter-spacing:-.4px}
.ocuh-ring-num small{font-size:10px;font-weight:600;margin-left:1px;opacity:.75}
.ocuh-hero-t1{font-size:12px;color:var(--dsw-alias-label-secondary,#adb2b8);margin-bottom:3px}
.ocuh-hero-t2{font-size:12px;font-weight:600}
.ocuh-hero-t3{font-size:11px;color:var(--dsw-alias-label-secondary,#adb2b8);margin-top:3px}
.ocuh-rows{border-top:1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.06));padding-top:10px;margin-bottom:8px}
.ocuh-row{margin-bottom:11px}
.ocuh-row-dot{width:5px;height:5px;border-radius:99px;flex:none;align-self:center}
.ocuh-row-cap{opacity:.62}
.ocuh-row-top{display:flex;align-items:baseline;gap:8px;margin-bottom:5px}
.ocuh-row-name{font-size:11.5px;color:var(--dsw-alias-label-secondary,#adb2b8)}
.ocuh-row-val{font-size:11.5px;font-weight:700;margin-left:auto}
.ocuh-row-sub{font-size:10px;color:var(--dsw-alias-label-secondary,#adb2b8);opacity:.72}
.ocuh-bar{height:5px;border-radius:99px;background:color-mix(in srgb, var(--dsw-alias-label-primary,#f9fafb) 10%, transparent);overflow:hidden}
.ocuh-bar i{display:block;height:100%;border-radius:99px;transition:width .35s ease}
.ocuh-stats{display:flex;gap:6px;margin:2px 0 10px}
.ocuh-stat{flex:1;display:flex;align-items:baseline;justify-content:space-between;align-items:center;gap:6px;height:26px;padding:0 9px;border-radius:6px;background:color-mix(in srgb, var(--dsw-alias-label-primary,#f9fafb) 5%, transparent);border:1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.06));font-size:10px;color:var(--dsw-alias-label-secondary,#adb2b8);white-space:nowrap;overflow:hidden}
.ocuh-stat b{font-size:11px;font-weight:700;color:var(--dsw-alias-label-primary,#f9fafb)}
.ocuh-stat-label{font-size:10px;color:var(--dsw-alias-label-secondary,#adb2b8)}
.ocuh-stat-value{display:flex;align-items:baseline;gap:3px;margin-left:auto}
.ocuh-unit{font-size:9.5px;opacity:.75}
.ocuh-foot{display:flex;align-items:center;gap:7px;padding-top:9px;border-top:1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.06));font-size:10.5px;color:var(--dsw-alias-label-secondary,#adb2b8)}
.ocuh-foot .ocuh-src{margin-left:auto;display:flex;align-items:center;gap:5px;font-size:10px}
.ocuh-dot{width:5px;height:5px;border-radius:99px;display:block}
.ocuh-select{
  height:22px;border-radius:5px;padding:0 4px;font-size:10.5px;
  background:color-mix(in srgb, var(--dsw-alias-label-primary,#f9fafb) 8%, transparent);
  border:1px solid var(--dsw-alias-border-l2, rgba(255,255,255,.12));color:var(--dsw-alias-label-primary,#f9fafb);
  cursor:pointer;font-variant-numeric:tabular-nums
}
.ocuh-link{border:none;background:none;color:var(--dsw-alias-brand-primary-new,#5686fe);font-size:11px;cursor:pointer;padding:0;font-weight:600}
.ocuh-err{display:flex;flex-direction:column;gap:6px;padding:4px 0 8px}
.ocuh-err-t{font-size:12.5px;font-weight:650}
.ocuh-err-s{font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary,#adb2b8)}
.ocuh-err-actions{display:flex;gap:12px;margin-top:2px}
@media (prefers-reduced-motion: reduce){.ocuh-anchor{transition:none}.ocuh-card{animation:none}.ocuh-bar i{transition:none}}
`

    // -----------------------------------------------------------------------
    // helpers
    // -----------------------------------------------------------------------

    function copyFor(localeId) {
      return localeId && String(localeId).toLowerCase().startsWith('en') ? COPY.en : COPY.zh
    }

    /** Identity colour, escalated to the error colour when nearly exhausted. */
    function windowColor(key, percent, limited) {
      if (limited === true || (Number.isFinite(percent) && percent >= 80)) return THEME.bad
      const style = WINDOW_STYLE[key]
      return style === undefined ? THEME.accent : style.color
    }

    function percentColor(percent) {
      if (!Number.isFinite(percent)) return THEME.textSecondary
      if (percent >= 80) return THEME.bad
      if (percent >= 50) return THEME.warn
      return THEME.ok
    }

    function shortWindowName(key, t) {
      if (key === 'rolling') return t.rollingShort
      if (key === 'weekly') return t.weeklyShort
      return t.monthlyShort
    }

    function windowName(key, t) {
      if (key === 'rolling') return t.fiveHour
      if (key === 'weekly') return t.weekly
      return t.monthly
    }

    function remainingText(resetAt, t) {
      if (!Number.isFinite(resetAt)) return ''
      const ms = resetAt - Date.now()
      if (ms <= 0) return t.due
      const minutes = Math.floor(ms / 60000)
      if (minutes < 60) return `${minutes} ${t.minutes}`
      const hours = Math.floor(minutes / 60)
      const restMinutes = minutes % 60
      if (hours < 24) return `${hours} ${t.hours}${restMinutes > 0 ? ` ${restMinutes} ${t.minuteShort}` : ''}`
      const days = Math.floor(hours / 24)
      const restHours = hours % 24
      return `${days} ${t.days}${restHours > 0 ? ` ${restHours} ${t.hours}` : ''}`
    }

    /** "11-21 09:13" in local time. */
    function formatClock(timestamp) {
      if (!Number.isFinite(timestamp)) return ''
      const value = new Date(timestamp)
      const month = String(value.getMonth() + 1).padStart(2, '0')
      const day = String(value.getDate()).padStart(2, '0')
      const hours = String(value.getHours()).padStart(2, '0')
      const minutes = String(value.getMinutes()).padStart(2, '0')
      return `${month}-${day} ${hours}:${minutes}`
    }

    /** "10 天 11 小时后重置" / "resets in 10d 11h". */
    function resetLabel(remaining, t) {
      if (!remaining) return ''
      if (t.resetPrefix) return `${t.resetPrefix}${remaining}`
      return `${remaining}${t.resetSuffix || ''}`
    }

    function maxWindow(windows) {
      let best = null
      for (const key of ['rolling', 'weekly', 'monthly']) {
        const value = windows ? windows[key] : null
        if (value === null || value === undefined) continue
        if (best === null || value.percent > best.percent) {
          best = { key, percent: value.percent, resetAt: value.resetsAt, limited: value.limited === true }
        }
      }
      return best
    }

    function errorTitle(code, t) {
      switch (code) {
        case 'NO_CREDENTIAL':
          return { title: t.noCredential, hint: t.noCredentialHint }
        case 'TOKEN_EXPIRED':
          return { title: t.expired, hint: t.expiredHint }
        case 'NOT_SUBSCRIBED':
          return { title: t.notSubscribed, hint: t.notSubscribedHint }
        case 'NETWORK':
          return { title: t.network, hint: t.networkHint }
        case 'DB_UNAVAILABLE':
          return { title: t.dbUnavailable, hint: t.dbHint }
        case 'API_CHANGED':
          return { title: t.apiChanged, hint: t.networkHint }
        default:
          return { title: t.unknown, hint: t.networkHint }
      }
    }

    function formatUpdated(fetchedAt, t) {
      if (!Number.isFinite(fetchedAt) || fetchedAt <= 0) return ''
      const minutes = Math.max(0, Math.round((Date.now() - fetchedAt) / 60000))
      const time = new Date(fetchedAt)
      const hh = String(time.getHours()).padStart(2, '0')
      const mm = String(time.getMinutes()).padStart(2, '0')
      if (minutes < 1) return `${t.updated} ${hh}:${mm}`
      return `${t.updated} ${hh}:${mm} · ${minutes}${t.minuteShort}${t.staleSuffix}`
    }

    /** Clamp the pill centre inside the viewport. */
    function clampCentre(centre, dims, viewport) {
      const halfW = dims.w / 2
      const halfH = dims.h / 2
      return {
        cx: Math.min(Math.max(centre.cx, halfW), Math.max(halfW, viewport.w - halfW)),
        cy: Math.min(Math.max(centre.cy, halfH), Math.max(halfH, viewport.h - halfH)),
      }
    }

    /** Return the docked pose when a release lands near an edge. */
    function snapPose(centre, dims, viewport, snapPx) {
      const candidates = [
        { edge: 'left', dist: centre.cx - dims.w / 2 },
        { edge: 'right', dist: viewport.w - (centre.cx + dims.w / 2) },
        { edge: 'top', dist: centre.cy - dims.h / 2 },
        { edge: 'bottom', dist: viewport.h - (centre.cy + dims.h / 2) },
      ]
      let nearest = null
      for (const candidate of candidates) {
        if (nearest === null || candidate.dist < nearest.dist) nearest = candidate
      }
      if (nearest === null || nearest.dist > snapPx) return { edge: null, cx: centre.cx, cy: centre.cy }
      const nextDims = PILL
      const pose = { edge: nearest.edge, cx: centre.cx, cy: centre.cy }
      if (nearest.edge === 'left') pose.cx = nextDims.w / 2
      if (nearest.edge === 'right') pose.cx = viewport.w - nextDims.w / 2
      if (nearest.edge === 'top') pose.cy = nextDims.h / 2
      if (nearest.edge === 'bottom') pose.cy = viewport.h - nextDims.h / 2
      const clamped = clampCentre(pose, nextDims, viewport)
      return { edge: nearest.edge, cx: clamped.cx, cy: clamped.cy }
    }

    function dimsFor() {
      return PILL
    }

    function hiddenOffset(edge, dims) {
      if (edge === 'left') return { x: -(dims.w - SLIVER_PX), y: 0 }
      if (edge === 'right') return { x: dims.w - SLIVER_PX, y: 0 }
      if (edge === 'top') return { x: 0, y: -(dims.h - SLIVER_PX) }
      if (edge === 'bottom') return { x: 0, y: dims.h - SLIVER_PX }
      return { x: 0, y: 0 }
    }

    function ringPath(percent, radius) {
      const circumference = 2 * Math.PI * radius
      const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0))
      return { circumference, dash: (clamped / 100) * circumference }
    }

    // -----------------------------------------------------------------------
    // view
    // -----------------------------------------------------------------------

    function Ring(props) {
      const { percent, size, stroke, text, color } = props
      const radius = size / 2 - stroke
      const { circumference, dash } = ringPath(percent, radius)
      return h(
        'div',
        { className: 'ocuh-ring', style: { width: size, height: size } },
        h(
          'svg',
          { width: size, height: size, viewBox: `0 0 ${size} ${size}`, 'aria-hidden': true },
          h('circle', {
            cx: size / 2,
            cy: size / 2,
            r: radius,
            fill: 'none',
            stroke: 'rgba(255,255,255,.14)',
            strokeWidth: stroke,
            style: { stroke: 'color-mix(in srgb, currentColor 16%, transparent)' },
          }),
          h('circle', {
            cx: size / 2,
            cy: size / 2,
            r: radius,
            fill: 'none',
            stroke: color,
            strokeWidth: stroke,
            strokeLinecap: 'round',
            strokeDasharray: `${dash} ${circumference}`,
            transform: `rotate(-90 ${size / 2} ${size / 2})`,
          }),
        ),
        h('div', { className: 'ocuh-ring-num', style: { color } }, text, h('small', null, '%')),
      )
    }

    function Hud(props) {
      const localeService = props.locale
      const [state, setState] = React.useState(null)
      const [pos, setPos] = React.useState(null)
      const [expanded, setExpanded] = React.useState(false)
      const [hovering, setHovering] = React.useState(false)
      const [pinned, setPinned] = React.useState(false)
      const [hidden, setHidden] = React.useState(false)
      const [dragging, setDragging] = React.useState(false)
      const [localeId, setLocaleId] = React.useState(() => readLocale(localeService))
      const [viewport, setViewport] = React.useState(() => ({
        w: typeof window === 'undefined' ? 1440 : window.innerWidth,
        h: typeof window === 'undefined' ? 900 : window.innerHeight,
      }))

      const uiRef = React.useRef({ expanded, pinned, hidden, dragging })
      uiRef.current = { expanded, pinned, hidden, dragging }
      const timers = React.useRef({})
      const dragRef = React.useRef(null)
      const anchorRef = React.useRef(null)
      const posRef = React.useRef(pos)
      posRef.current = pos
      const saveTimer = React.useRef(null)
      const adoptedRef = React.useRef(false)

      function readLocale(service) {
        try {
          const snapshot = service && typeof service.getLocale === 'function' ? service.getLocale() : null
          if (snapshot && typeof snapshot.id === 'string') return snapshot.id
        } catch {
          // Fall through to the default locale.
        }
        return 'zh'
      }

      const t = copyFor(localeId)

      // --- polling -------------------------------------------------------
      React.useEffect(() => {
        let alive = true
        async function load() {
          try {
            const response = await fetch(API.state, { cache: 'no-store', credentials: 'same-origin' })
            if (!response.ok) return
            const data = await response.json()
            if (!alive || data === null || typeof data !== 'object') return
            setState(data)
            if (!adoptedRef.current) {
              adoptedRef.current = true
              const stored = data.config && data.config.position
              if (stored && Number.isFinite(stored.x) && Number.isFinite(stored.y)) {
                setPos({ cx: stored.x, cy: stored.y, edge: stored.edge ?? null })
              }
            }
          } catch {
            // Keep the previous snapshot on transport errors.
          }
        }
        void load()
        const poll = setInterval(() => {
          if (typeof document !== 'undefined' && document.hidden) return
          void load()
        }, POLL_MS)
        const onVisibility = () => {
          if (typeof document !== 'undefined' && !document.hidden) void load()
        }
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
        return () => {
          alive = false
          clearInterval(poll)
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
        }
      }, [])

      // --- viewport ------------------------------------------------------
      React.useEffect(() => {
        function onResize() {
          setViewport({ w: window.innerWidth, h: window.innerHeight })
        }
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
      }, [])

      // --- locale --------------------------------------------------------
      React.useEffect(() => {
        if (!localeService || typeof localeService.subscribe !== 'function') return undefined
        const unsubscribe = localeService.subscribe(() => setLocaleId(readLocale(localeService)))
        return () => {
          if (typeof unsubscribe === 'function') unsubscribe()
        }
      }, [localeService])

      // --- default position ---------------------------------------------
      React.useEffect(() => {
        if (pos !== null) return
        const dims = PILL
        setPos({
          cx: Math.max(dims.w / 2 + 16, viewport.w - dims.w / 2 - 18),
          cy: Math.max(dims.h / 2 + 16, viewport.h - dims.h / 2 - 18),
          edge: null,
        })
      }, [pos, viewport])

      const dims = dimsFor(pos ? pos.edge : null)
      const clamped = pos ? clampCentre(pos, dims, viewport) : null
      const anchorLeft = clamped ? clamped.cx - dims.w / 2 : 0
      const anchorTop = clamped ? clamped.cy - dims.h / 2 : 0
      const offset = hidden && pos && pos.edge ? hiddenOffset(pos.edge, dims) : { x: 0, y: 0 }

      const windows = state ? state.windows : null
      const best = maxWindow(windows)
      const percent = best ? best.percent : null
      const color = percentColor(percent)
      const config = state && state.config ? state.config : {}
      const snapPx = Number.isFinite(config.snapEdgePx) ? config.snapEdgePx : DEFAULT_SNAP_PX
      const autoHide = config.autoHide !== false
      const intervalMs = Number.isFinite(config.refreshIntervalMs) ? config.refreshIntervalMs : 300000
      const showExtras = config.showExtras !== false
      const errorCode = state && state.error ? state.error.code : null
      const ok = state ? state.ok === true : false
      const source = state ? state.source : 'none'

      // --- interaction helpers -------------------------------------------
      function clearTimer(name) {
        const id = timers.current[name]
        if (id !== undefined) {
          clearTimeout(id)
          delete timers.current[name]
        }
      }

      function scheduleExpand() {
        clearTimer('expand')
        clearTimer('collapse')
        clearTimer('hide')
        const delay = uiRef.current.hidden ? HIDDEN_HOVER_MS : HOVER_IN_MS
        timers.current.expand = setTimeout(() => {
          delete timers.current.expand
          if (!uiRef.current.dragging) setExpanded(true)
        }, delay)
      }

      function scheduleCollapse() {
        clearTimer('expand')
        if (uiRef.current.pinned) return
        clearTimer('collapse')
        timers.current.collapse = setTimeout(() => {
          delete timers.current.collapse
          if (!uiRef.current.pinned) setExpanded(false)
        }, HOVER_OUT_MS)
      }

      // Auto-hide only applies to a docked pill that is not in use.
      React.useEffect(() => {
        if (!autoHide || !pos || !pos.edge || expanded || dragging || hovering) return undefined
        const id = setTimeout(() => {
          if (!uiRef.current.expanded && !uiRef.current.pinned && !uiRef.current.dragging) setHidden(true)
        }, AUTO_HIDE_MS)
        return () => clearTimeout(id)
      }, [autoHide, pos, expanded, dragging, hovering, viewport, state && state.fetchedAt])

      // Safety net: a pointer released outside the window must end the drag.
      React.useEffect(() => {
        function onGlobalUp() {
          if (dragRef.current === null) return
          dragRef.current = null
          setDragging(false)
        }
        window.addEventListener('pointerup', onGlobalUp)
        window.addEventListener('blur', onGlobalUp)
        return () => {
          window.removeEventListener('pointerup', onGlobalUp)
          window.removeEventListener('blur', onGlobalUp)
        }
      }, [])

      // Escape closes a pinned card.
      React.useEffect(() => {
        function onKey(event) {
          if (event.key !== 'Escape') return
          if (!uiRef.current.expanded) return
          setPinned(false)
          setExpanded(false)
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [])

      // Click outside unpins.
      React.useEffect(() => {
        if (!expanded) return undefined
        function onDown(event) {
          const anchor = anchorRef.current
          if (anchor && event.target instanceof Node && anchor.contains(event.target)) return
          setPinned(false)
          setExpanded(false)
        }
        document.addEventListener('pointerdown', onDown, true)
        return () => document.removeEventListener('pointerdown', onDown, true)
      }, [expanded])

      // --- drag ----------------------------------------------------------
      function onPointerDown(event) {
        if (event.button !== undefined && event.button !== 0) return
        const anchor = anchorRef.current
        if (!anchor) return
        const rect = anchor.getBoundingClientRect()
        dragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          offsetX: event.clientX - (rect.left + rect.width / 2),
          offsetY: event.clientY - (rect.top + rect.height / 2),
          moved: false,
        }
        // Capture on the element that owns these handlers: capturing on the
        // wrapper retargets events away from the pill, which would leave a
        // stale drag armed after the button is released.
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Pointer capture is best-effort.
        }
        clearTimer('expand')
        clearTimer('collapse')
        clearTimer('hide')
      }

      function onPointerMove(event) {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== event.pointerId) return
        // Dragging is only valid while the primary button stays pressed; a
        // release that happens outside the window must not leave it armed.
        if (event.pointerType === 'mouse' && event.buttons === 0) {
          dragRef.current = null
          setDragging(false)
          return
        }
        const dx = event.clientX - drag.startX
        const dy = event.clientY - drag.startY
        if (!drag.moved && Math.hypot(dx, dy) < 4) return
        if (!drag.moved) {
          drag.moved = true
          setDragging(true)
          setExpanded(false)
          setHidden(false)
        }
        const next = clampCentre(
          { cx: event.clientX - drag.offsetX, cy: event.clientY - drag.offsetY },
          dims,
          viewport,
        )
        setPos({ ...(posRef.current || {}), cx: next.cx, cy: next.cy, edge: posRef.current ? posRef.current.edge : null })
      }

      function onPointerUp(event) {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== event.pointerId) return
        dragRef.current = null
        setDragging(false)
        try {
          event.currentTarget.releasePointerCapture(event.pointerId)
        } catch {
          // Capture may already be released.
        }
        if (!drag.moved) {
          // A plain click pins the card open (or closes it).
          const next = !uiRef.current.pinned
          setPinned(next)
          setExpanded(next)
          setHidden(false)
          return
        }
        const current = clamped || { cx: viewport.w / 2, cy: viewport.h / 2 }
        const pose = snapPose(current, dims, viewport, snapPx)
        setPos(pose)
        setHidden(false)
        persistPosition(pose)
      }

      function persistPosition(pose) {
        if (saveTimer.current !== null) clearTimeout(saveTimer.current)
        saveTimer.current = setTimeout(() => {
          saveTimer.current = null
          void postConfig({ position: { x: pose.cx, y: pose.cy, edge: pose.edge } })
        }, 350)
      }

      async function postConfig(patch) {
        try {
          const response = await fetch(API.config, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(patch),
            credentials: 'same-origin',
          })
          if (!response.ok) return
          const data = await response.json()
          if (data && data.config) {
            setState((previous) => (previous ? { ...previous, config: data.config } : previous))
          }
        } catch {
          // The next poll reconciles the config.
        }
      }

      async function refreshNow() {
        setState((previous) => (previous ? { ...previous, refreshing: true } : previous))
        try {
          const response = await fetch(API.refresh, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          })
          if (!response.ok) return
          const data = await response.json()
          if (data && typeof data === 'object') setState(data)
        } catch {
          // Keep the current snapshot.
        }
      }

      function onHoverEnter() {
        if (uiRef.current.dragging) return
        setHovering(true)
        if (uiRef.current.hidden) setHidden(false)
        scheduleExpand()
      }

      function onHoverLeave() {
        setHovering(false)
        if (uiRef.current.dragging) return
        scheduleCollapse()
      }

      function changeInterval(event) {
        const next = Number(event.target.value)
        if (!Number.isFinite(next)) return
        void postConfig({ refreshIntervalMs: next })
      }

      // --- render --------------------------------------------------------
      if (pos === null) return null

      const stale = Boolean(state && state.stale)
      const showError = state !== null && !ok
      const ringPercent = Number.isFinite(percent) ? percent : 0
      const cardAbove = clamped ? clamped.cy > viewport.h / 2 : true
      const cardRight = clamped ? clamped.cx >= viewport.w / 2 : true

      const segments = ['rolling', 'weekly', 'monthly'].map((key) => {
        const value = windows ? windows[key] : null
        const segPercent = value ? value.percent : null
        const segColor = windowColor(key, segPercent, value ? value.limited : false)
        const radius = 7
        const circumference = 2 * Math.PI * radius
        const filled = (Math.max(0, Math.min(100, Number.isFinite(segPercent) ? segPercent : 0)) / 100) * circumference
        return h(
          'span',
          { className: 'ocuh-seg', key },
          h(
            'svg',
            { width: 18, height: 18, viewBox: '0 0 18 18', 'aria-hidden': true, className: 'ocuh-seg-ring' },
            h('circle', {
              cx: 9,
              cy: 9,
              r: radius,
              fill: 'none',
              stroke: 'rgba(255,255,255,.16)',
              strokeWidth: 2.2,
              style: { stroke: 'color-mix(in srgb, currentColor 16%, transparent)' },
            }),
            h('circle', {
              cx: 9,
              cy: 9,
              r: radius,
              fill: 'none',
              stroke: segColor,
              strokeWidth: 2.2,
              strokeLinecap: 'round',
              strokeDasharray: `${filled} ${circumference}`,
              transform: 'rotate(-90 9 9)',
            }),
          ),
          h('span', { className: 'ocuh-seg-label' }, shortWindowName(key, t)),
          h(
            'span',
            { className: 'ocuh-seg-val', style: { color: segColor } },
            Number.isFinite(segPercent) ? `${segPercent}%` : '—',
          ),
        )
      })

      const pillSummary =
        errorCode && !ok
          ? h('span', { className: 'ocuh-bang' }, '!')
          : h('span', { className: 'ocuh-segs' }, segments)

      const pill = h(
        'div',
        {
          className: `ocuh-pill${expanded ? ' is-hover' : ''}${stale ? ' is-stale' : ''}`,
          role: 'button',
          tabIndex: 0,
          'aria-label':
            errorCode && !ok
              ? t.title
              : `${t.title}: ${['rolling', 'weekly', 'monthly']
                  .map((key) => {
                    const value = windows ? windows[key] : null
                    return `${shortWindowName(key, t)} ${value ? `${value.percent}%` : '—'}`
                  })
                  .join(', ')}`,
          onPointerDown,
          onPointerMove,
          onPointerUp,
          onPointerCancel: onPointerUp,
          onLostPointerCapture: () => {
            if (dragRef.current === null) return
            dragRef.current = null
            setDragging(false)
          },
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              const next = !uiRef.current.pinned
              setPinned(next)
              setExpanded(next)
            }
          },
        },
        pillSummary,
      )

      let cardBody = null
      if (expanded) {
        const windowRows = ['rolling', 'weekly', 'monthly'].map((key) => {
          const value = windows ? windows[key] : null
          const rowPercent = value ? value.percent : null
          const rowColor = windowColor(key, rowPercent, value ? value.limited : false)
          const share = WINDOW_STYLE[key] === undefined ? '' : WINDOW_STYLE[key].share
          return h(
            'div',
            { className: 'ocuh-row', key },
            h(
              'div',
              { className: 'ocuh-row-top' },
              h('span', { className: 'ocuh-row-dot', style: { background: rowColor } }),
              h('span', { className: 'ocuh-row-name' }, windowName(key, t)),
              h(
                'span',
                { className: 'ocuh-row-val', style: { color: rowColor } },
                Number.isFinite(rowPercent) ? `${rowPercent}%` : '—',
              ),
            ),
            h(
              'div',
              { className: 'ocuh-bar' },
              h('i', {
                style: {
                  width: `${Number.isFinite(rowPercent) ? Math.max(2, rowPercent) : 0}%`,
                  background: `linear-gradient(90deg, color-mix(in srgb, ${rowColor} 55%, transparent), ${rowColor})`,
                },
              }),
            ),
            h(
              'div',
              { className: 'ocuh-row-top', style: { marginTop: '4px' } },
              h(
                'span',
                { className: 'ocuh-row-sub' },
                value && value.resetsAt ? resetLabel(remainingText(value.resetsAt, t), t) : '',
              ),
              h(
                'span',
                { className: 'ocuh-row-sub ocuh-row-cap', style: { marginLeft: 'auto' } },
                value && value.limited ? t.limited : `${t.cap} ${share}`,
              ),
            ),
          )
        })

        const extras = state && state.extras ? state.extras : null
        const statRow =
          showExtras && ok
            ? h(
                'div',
                { className: 'ocuh-stats' },
                h(
                  'div',
                  { className: 'ocuh-stat', key: 'today' },
                  h('span', { className: 'ocuh-stat-label' }, t.todayRequests),
                  h(
                    'span',
                    { className: 'ocuh-stat-value' },
                    h(
                      'b',
                      null,
                      extras && Number.isFinite(extras.todayRequests) ? String(extras.todayRequests) : '—',
                    ),
                    h('span', { className: 'ocuh-unit' }, t.times),
                  ),
                ),
                h(
                  'div',
                  { className: 'ocuh-stat', key: 'cost' },
                  h('span', { className: 'ocuh-stat-label' }, t.monthSpend),
                  h(
                    'span',
                    { className: 'ocuh-stat-value' },
                    h(
                      'b',
                      null,
                      extras && Number.isFinite(extras.monthCostUsd) ? `$${extras.monthCostUsd.toFixed(2)}` : '—',
                    ),
                  ),
                ),
                extras && extras.budget && Number.isFinite(extras.budget.limitUsd)
                  ? h(
                      'div',
                      { className: 'ocuh-stat', key: 'budget' },
                      h('span', { className: 'ocuh-stat-label' }, t.budget),
                      h(
                        'span',
                        { className: 'ocuh-stat-value' },
                        h(
                          'b',
                          null,
                          `${Math.round((extras.budget.spentUsd / Math.max(1, extras.budget.limitUsd)) * 100)}%`,
                        ),
                      ),
                    )
                  : null,
              )
            : null

        const header = h(
          'div',
          { className: 'ocuh-head' },
          h(
            'span',
            { className: 'ocuh-logo' },
            h(
              'svg',
              { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
              h('path', {
                d: 'M6 18 18 6M8 6h10v10',
                stroke: '#2a1a08',
                strokeWidth: 2.6,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              }),
            ),
          ),
          h('span', { className: 'ocuh-name' }, 'opencode'),
          state && state.plan && state.plan.orgName
            ? h('span', { className: 'ocuh-plan' }, state.plan.orgName === 'Go！' ? 'GO' : state.plan.orgName)
            : null,
          h('span', { className: 'ocuh-grow' }),
          h(
            'button',
            {
              type: 'button',
              className: 'ocuh-iconbtn',
              title: t.refresh,
              'aria-label': t.refresh,
              onClick: refreshNow,
            },
            h(
              'svg',
              { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', 'aria-hidden': true },
              h('path', { d: 'M21 12a9 9 0 1 1-3-6.7M21 3v6h-6' }),
            ),
          ),
        )

        const heroColor = best ? windowColor(best.key, best.percent, best.limited) : color
        const heroShare = best && WINDOW_STYLE[best.key] !== undefined ? WINDOW_STYLE[best.key].share : ''
        const hero = best
          ? h(
              'div',
              { className: 'ocuh-hero' },
              h(Ring, { percent: best.percent, size: 72, stroke: 7, text: String(best.percent), color: heroColor }),
              h(
                'div',
                null,
                h('div', { className: 'ocuh-hero-t1' }, `${windowName(best.key, t)} · ${t.tightest}`),
                h(
                  'div',
                  { className: 'ocuh-hero-t2', style: { color: heroColor } },
                  resetLabel(remainingText(best.resetAt, t), t),
                ),
                h('div', { className: 'ocuh-hero-t3' }, `${t.resetAt} ${formatClock(best.resetAt)}`),
              ),
            )
          : null

        const errorBlock =
          showError && state && state.error
            ? (() => {
                const info = errorTitle(state.error.code, t)
                return h(
                  'div',
                  { className: 'ocuh-err' },
                  h('div', { className: 'ocuh-err-t' }, info.title),
                  h('div', { className: 'ocuh-err-s' }, info.hint),
                  h(
                    'div',
                    { className: 'ocuh-err-actions' },
                    h('button', { type: 'button', className: 'ocuh-link', onClick: refreshNow }, t.retry),
                  ),
                )
              })()
            : null

        const intervalSelect = h(
          'select',
          {
            className: 'ocuh-select',
            value: String(intervalMs),
            onChange: changeInterval,
            'aria-label': t.updated,
          },
          (state && Array.isArray(state.refreshOptions) ? state.refreshOptions : []).map((option) =>
            h(
              'option',
              { key: option.ms, value: String(option.ms) },
              option.ms === 0 ? t.manualOnly : `${option.ms / 60000} ${t.minutes}`,
            ),
          ),
        )

        const sourceLabel = source === 'official' ? t.sourceOfficial : source === 'cache' ? t.sourceCache : t.sourceNone
        const sourceColor = source === 'official' ? THEME.ok : source === 'cache' ? THEME.warn : THEME.textSecondary

        const footer = h(
          'div',
          { className: 'ocuh-foot' },
          h('span', null, formatUpdated(state ? state.fetchedAt : 0, t)),
          h('span', null, '·'),
          h('span', null, t.every),
          intervalSelect,
          h(
            'span',
            { className: 'ocuh-src', style: { color: sourceColor } },
            h('i', { className: 'ocuh-dot', style: { background: sourceColor } }),
            sourceLabel,
          ),
        )

        cardBody = h(
          'div',
          {
            className: `ocuh-card-wrap ${cardAbove ? 'above' : 'below'} ${cardRight ? 'right' : 'left'}`,
            style: { width: CARD_W },
          },
          h(
            'div',
            { className: 'ocuh-card' },
            header,
            errorBlock,
            hero,
            h('div', { className: 'ocuh-rows' }, windowRows),
            statRow,
            footer,
          ),
        )
      }

      return h(
        'div',
        { className: 'ocuh-root' },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h(
          'div',
          {
            ref: anchorRef,
            className: `ocuh-anchor${dragging ? ' is-dragging' : ''}`,
            style: {
              left: `${anchorLeft}px`,
              top: `${anchorTop}px`,
              width: `${dims.w}px`,
              height: `${dims.h}px`,
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
            },
            onPointerEnter: onHoverEnter,
            onPointerLeave: onHoverLeave,
          },
          pill,
          cardBody,
        ),
      )
    }

    const plugin = {
      inject: ['slots'],
      apply(ctx) {
        const localeService = typeof ctx.get === 'function' ? ctx.get('locale') : undefined
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            {
              name: 'shell.overlay',
              id: 'opencode-usage-hud',
              order: 20,
              label: NS,
            },
            function OpenCodeUsageHud() {
              return h(Hud, { locale: localeService })
            },
          ),
        )
      },
    }

    return plugin
  },
})
