# opencode 用量悬浮 HUD · 方案（v0.2）

> 目标：在 DeepSeek Harness Web UI 上常驻一枚「标签式」悬浮 HUD，实时显示 opencode 订阅（Go / Go Plus）用量。
> 预览图：`mockups/hud-preview.png`（源文件 `mockups/hud-preview.html`）
> v0.3 变更：①默认只显示标签、**鼠标移入自动展开**、移出收起；②补充「设置界面 / 登录界面 / 订阅绑定」设计（§3.4）。
> v0.2 变更：默认只显示标签，鼠标移入自动展开详情卡，移出收起（原「点击展开」改为悬停展开）。

---

## 1. 需求拆解

| 需求 | 实现方案 |
| --- | --- |
| 实时显示 opencode 订阅用量 | Host 半定时拉取 `GET https://opencode.ai/zen/go/v1/usage`，浏览器半只读缓存快照 |
| 刷新时间可选，默认 5 分钟 | 卡片内下拉 1 / 2 / 5 / 15 / 30 / 60 分钟 + 仅手动；写回 Host 配置并立即生效 |
| 悬浮样式 | 渲染到 `shell.overlay` 全局悬浮层（覆盖所有面板、不进入滚动容器、默认点击穿透） |
| 可拖动到任意位置 | Pointer Events + `translate3d`，位置持久化到 `$DSH_HOME/opencode-usage-hud/config.json` |
| 靠近屏幕边缘自动吸附隐藏 | 距窗口边缘 ≤48px 松手吸附；吸附闲置 2.5s 向边缘外滑出，只留 10px 标签条；悬停 150ms 滑回 |
| 仅显示一个标签式样式 | 默认收起：34px 高胶囊（进度环 + 百分比），贴边时转为 34×118 竖排标签 |
| 悬停看详情 | 鼠标移入标签 **120ms** 后弹出详情卡，移出 **200ms** 收起；拖动期间抑制；单击可临时固定 |

---

## 2. 数据源（已实测验证，2026-11-10）

### 2.1 官方额度接口（主路径）

```
GET https://opencode.ai/zen/go/v1/usage
Authorization: Bearer <opencode OAuth access token>
Accept: application/json
```

实测响应（本机账号真实数据）：

```json
{ "usage": {
    "rolling": { "status": "ok", "percent": 0,  "resetsAt": "2026-11-10T14:37:20.000Z" },
    "weekly":  { "status": "ok", "percent": 2,  "resetsAt": "2026-11-16T00:00:00.000Z" },
    "monthly": { "status": "ok", "percent": 15, "resetsAt": "2026-11-21T01:13:40.000Z" } } }
```

- `percent`：0–100 整数；`status: "rate-limited"` 表示该窗口已限流。
- `resetsAt`：rolling = 5 小时窗口结束时刻；weekly = 周一 00:00Z；monthly = **订阅周年**（不是自然月 1 号）。
- `403` = 该 workspace 未订阅 Go → UI 显示「未订阅」而不是报错。
- 这是**聚合**额度，接口不提供分模型明细；模型月度额度（GLM-5.3 = $15、GLM-5.3-Flash = $60 …）只在文档里，属于「5h = 月额度 20% / 周 = 50% / 月 = 100%」的折算规则。

### 2.2 凭据来源

`~/.local/share/opencode/opencode.db` → 表 `credential`：

```sql
SELECT value FROM credential
WHERE active = 1 AND integration_id = 'opencode'
ORDER BY time_updated DESC LIMIT 1;
-- value = {"type":"oauth","methodID":"device",
--          "access":"st_…","refresh":"rt_…","expires":1795441070087,
--          "metadata":{"server":"https://opencode.ai/console",
--                      "orgID":"wrk_…","orgName":"Go！", ...}}
```

- 已验证：Node 24 `node:sqlite` 以 `readOnly: true` 打开该 WAL 库可正常查询（Electron 内置 Node ≥22.5 同样可用）。
- 只读、不写回；token 不写日志、不下发到页面。
- 续期接口为 `POST https://opencode.ai/console/auth/device/token`（`grant_type=refresh_token`, `client_id=opencode-cli`），**但续期会轮换 refresh token**，与 opencode 自身副本失联。默认关闭，过期时提示重新登录；可在配置里显式开启。

### 2.3 可选增强（均已核实存在）

| 接口 | 用途 |
| --- | --- |
| `GET /console/api/policies/current-budgets`（`x-org-id` 头） | 预算 `limitDollars / spentDollars`，可显示「预算 62%」 |
| `GET /console/api/usage/summary?from=&to=` | 区间请求数 / tokens / 花费（`totalCostMicroCents / 1e8`） |

### 2.4 本地兜底（离线，不作为额度）

`opencode.db` 的 `session_message.data`（`type=assistant`）含 `model / cost / tokens`；可按 5h / 7d / 30d 聚合。注意：Go 覆盖的请求 `cost = 0`，只能代表「本机计费消耗」，不能当订阅额度；UI 上必须标「本地」。

---

## 3. 架构

### 3.1 Host 半（`index.js`，ESM，esbuild 打包，无第三方依赖）

- `inject: ['connection']`（路由挂载），可选 `web`/`subprocess`。
- 采集器：读凭据 → 调官方接口 → 归一化为快照；错误分类为 `NOT_SUBSCRIBED / TOKEN_EXPIRED / NETWORK / DB_LOCKED / API_CHANGED`。
- 调度：`setTimeout` 链式定时器（默认 5 分钟，读 Config），失败指数退避 15s→30s→60s→…，上限 = 刷新间隔；页面只读缓存，不触发外部请求。
- 持久化：`$DSH_HOME/opencode-usage-hud/state.json`（快照 + 上次成功时间）、`config.json`（刷新间隔、边、是否自动隐藏、位置）。
- 路由（同源 `/api` cookie 鉴权，不新开端口）：

```
GET  /api/opencode-usage/state     → 快照 + 配置 + 来源 + 时间戳
POST /api/opencode-usage/refresh   → 立即采集（10s 限流）
POST /api/opencode-usage/config    → 保存间隔/吸附/隐藏/位置
```

- Config（`cordis.patch.yml` 可改）：`refreshInterval='5m'`、`showExtras=true`、`allowTokenRefresh=false`、`localFallback=true`、`snapEdge=48`、`autoHideDelay=2500`。

### 3.2 浏览器半（`client.js`，esbuild → `window.__ModuleLoader__.load`）

- externals：`react`、`react-dom`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-slots`。
- 挂载：`ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'opencode-usage-hud' }, Hud))`。
- 结构：外层 `position:fixed; inset:0; pointer-events:none`，只有 pill / card 自身 `pointer-events:auto`（不挡应用操作）。
- 拖动：`pointerdown` → `setPointerCapture` → `pointermove`（rAF 节流）→ `pointerup` 判定拖动阈值（>4px）后吸附/展开二选一。
- 吸附：测量到窗口四边距离，最小边 ≤48px 时贴边（左右边转竖排布局）。
- 悬停展开：`pointerenter` 起 120ms 计时 → 详情卡以标签侧为 `transform-origin` 放大弹出；`pointerleave` 200ms 后收起；拖动 / 吸附动画期间挂起展开；单击标签临时固定，Esc / 点外部取消。
- 自动隐藏：贴边且无交互 2.5s → 平移出边缘，仅留 10px 标签条；鼠标移到标签条先 150ms 滑回完整标签，继续悬停 250ms 再展开详情卡；双击切换「固定」。
- 展开卡：372×~370px，玻璃背景 + `--dsw-alias-*` 主题令牌；锚点按标签所在象限自动避开窗口边缘；含刷新间隔下拉。
- 轮询：每 20s 拉 `/state`（页面隐藏时暂停），卡片打开时显示「x 秒前更新」。

### 3.3 数据契约

```ts
type UsageState = {
  ok: boolean
  source: 'official' | 'local' | 'none'
  fetchedAt: number
  plan: { orgName: string; orgID: string } | null
  windows: {
    rolling: { percent: number; resetsAt: number; limited: boolean }
    weekly:  { percent: number; resetsAt: number; limited: boolean }
    monthly: { percent: number; resetsAt: number; limited: boolean }
  } | null
  extras?: { todayRequests: number; monthCostUsd: number; budget?: { spent: number; limit: number } }
  error?: { code: string; message: string }
}
```

---

## 3.4 设置界面 · 登录界面 · 订阅绑定

### 结论

| 问题 | 结论 | 理由 |
| --- | --- | --- |
| 需要设置界面吗？ | **不做独立页面**，设置内联在展开卡底部 | 设置项只有 5–6 个，独立页面导航成本 > 收益；悬浮 HUD 的核心诉求是「看数」 |
| 需要登录界面吗？ | **不需要**，零配置自动绑定 | opencode Go 的登录/订阅只能发生在 opencode 官方（CLI / 桌面 App / console），插件不重复实现登录 |
| 怎么绑定 opencode Go？ | 每次采集都只读 `opencode.db` 的 active credential，再用它调官方 usage 接口 | 复用 opencode 自己维护的会话；opencode 续期后插件自动跟上，不会出现「两套 token 打架」 |

### 设置入口（内联在卡片）

- 刷新间隔：1 / 2 / 5 / 15 / 30 / 60 分钟、仅手动（默认 5 分钟）
- 贴边自动隐藏：开 / 关（双击标签条等效切换）
- 显示额外统计：开 / 关（今日请求数、本月计费；需额外调 console summary 接口）
- 重新检测凭据（手动触发一次采集）
- 打开 opencode（未登录 / 未订阅时的引导动作）
- 高级项仍可通过 `cordis.patch.yml` 的 `config` 改：`refreshInterval`、`showExtras`、`autoHide`、`snapEdge`、`localFallback`

### 绑定流程（无登录界面）

1. Host 每次采集时只读打开 `~/.local/share/opencode/opencode.db`：
   ```sql
   SELECT value FROM credential
   WHERE active = 1 AND integration_id = 'opencode'
   ORDER BY time_updated DESC LIMIT 1;
   ```
2. 取 `access` / `expires` / `metadata.orgID` / `metadata.orgName`；不缓存 token（下次仍从库里读）。
3. `GET https://opencode.ai/zen/go/v1/usage` → 三窗口百分比与 `resetsAt`。
4. 把「百分比 + 重置时刻 + 来源 + 更新时间」给到页面；token 不出 Host、不下发、不落日志。

### 状态与引导

| 状态 | 标签 | 卡片 | 动作 |
| --- | --- | --- | --- |
| 已连接 | `68%` | `Go！` + 更新时刻 + 官方 | — |
| 无凭据 | `未绑定` | 未找到 opencode 凭据 | 打开 opencode / 重新检测 |
| 未订阅（403） | `未订阅` | 该 workspace 未订阅 Go | 打开订阅页 |
| 凭据过期（401） | `已过期` | 请打开 opencode 使用一次以刷新 | 打开 opencode / 重新检测 |
| 网络 / 接口失败 | 上次值 + 灰点 | 上次更新 x 分钟前（本地兜底时标注估算） | 自动退避重试 |

### 可选兜底（P2 再定，先验证）

- Console 的 Personal API Key（`oc_sk_…`）能否直接调用 `/zen/go/v1/usage` 尚需实测；若可用，提供「粘贴 API Key」作为**没装 opencode 的机器**的兜底，存 DSH `ctx.credentials` 记录。
- 不提供插件内的 OAuth device-flow 登录：同一 refresh token 只能存活一方，插件续期会让 opencode 侧的副本失效。

---

## 4. UI 规格（与预览一致）

| 项 | 规格 |
| --- | --- |
| 收起胶囊 | 高 34px，圆角 99px，环 18px + 12.5px 粗体百分比 + 可选 `Go` 徽标；取三窗口最紧张项 |
| 悬停展开 | 移入 120ms 弹出、移出 200ms 收起；悬停时胶囊加一圈柔光；卡片与标签间距 16px；拖拽/吸附中抑制 |
| 贴边竖条 | 34×118px，单侧圆角，竖排「68%」，另附 2px 拖动握把 |
| 展开卡 | 372px 宽，圆角 17px，`rgba(31,31,34,.90)` + 26px 模糊，1px 白色 13% 描边，双层投影 |
| 卡片内容 | 头部（把手 / opencode / GO / 刷新 / 关闭）→ 环形主指标（最紧张窗口）→ 5h / 周 / 月三行进度（百分比 + 重置倒计时）→ 今日请求 / 本月计费 / Go 自付 → 更新时刻 + 每 N 分钟 + 来源徽标 |
| 颜色 | 主题令牌 + 语义色：<50% `#4ed17e`、50–80% `#f7ad31`、>80% `#f2555a`；数字 `tabular-nums` |
| 动效 | 吸附 220ms `cubic-bezier(.22,1,.36,1)`；滑出 260ms；卡片 160ms scale+fade；`prefers-reduced-motion` 时全部关闭 |
| 无障碍 | `role="button"`、`aria-label`（含当前百分比）、Enter/Space 展开、Esc 收起、方向键微调位置、焦点环 |

---

## 5. 刷新与降级

| 场景 | 行为 |
| --- | --- |
| 正常 | Host 每 N 分钟采集（默认 5），页面 20s 轮询缓存 |
| 手动 | 卡片内 ⟳ 按钮，10s 限流 |
| 未订阅（403） | 标签显示「未订阅 Go」，卡片给出订阅入口说明 |
| token 过期 | 保留上次数据 + 「凭据已过期，请在 opencode 重新登录」；可选开启自动续期 |
| 网络失败 | 指数退避，保留上次数据 + 「上次更新 x 分钟前」 |
| 接口变更 | `API_CHANGED` 错误码，降级本地统计并标注 |

---

## 6. 安全与隐私

- 对 opencode 数据**只读**：DB 以 `mode=ro` 打开，不写任何表；默认不改凭据。
- token 只存在于 Host 进程内存，不写日志、不下发页面（页面只拿百分比与时间戳）。
- 复用 DSH 现有 `/api` 同源 cookie 鉴权；不新开端口、不监听额外地址。
- 无遥测、无外部上报。

---

## 7. 交付分期

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| P0 骨架 | bundle 结构（package.json / patch / locale / icon / index.js / client.js）+ Host 路由 + `shell.overlay` 静态胶囊；`plugin_manager install_bundle` 本地安装 | 页面出现胶囊 |
| P1 数据 | sqlite 读凭据 → usage 接口 → `/state`；错误分支；手动刷新 | 胶囊显示真实百分比 |
| P2 交互 | 拖动 / 四边吸附 / 自动隐藏 / 位置持久化 / 展开卡 / 刷新设置 | 关窗体边界手测 |
| P3 打磨 | 主题令牌、动效、无障碍、zh/en locale、图标、README、重装验证 | 清单逐项通过 |

预估：P0 0.5d、P1 0.5–1d、P2 1d、P3 0.5d。

---

## 8. 风险与对策

1. **官方接口未公开文档** → 采集器抽象 + 端点可配置 + 失败降级，接口变了只改一处。
2. **token 过期** → 默认不自动续期（避免与 opencode 失联），过期提示重新登录；可选开关。
3. **只有聚合百分比、没有模型明细** → UI 不展示分模型（预览已按此设计）。
4. **本地数据语义不同** → 明确标注「本地」，绝不冒充订阅额度。
5. **多窗口/多标签** → 每个页面独立渲染；配置在 Host 端共享，位置按页面各自保存。

---

## 9. 已确认的决定（2026-11-10）

1. 悬浮范围：**本 Harness 窗口内**（网页层 `shell.overlay`），不做独立 Electron 窗口。
2. 额外统计：**保留**「今日请求数 / 本月计费」，可在设置里关闭。
3. 时序：悬停 **120ms** 展开、移出 **200ms** 收起、吸附闲置 **2.5s** 隐藏、隐藏后悬停 **150ms** 滑回 + **250ms** 展开。
4. 刷新间隔：**1 / 2 / 5 / 15 / 30 / 60 分钟 + 仅手动**，默认 **5 分钟**。
5. 设置界面：**不做独立页面**，内联在卡片（见 §3.4）。
6. 登录界面：**不需要**，零配置读取本机 opencode 凭据（见 §3.4）。

> 无待确认项，可进入 P0 实现。
