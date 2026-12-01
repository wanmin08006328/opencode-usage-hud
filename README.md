# opencode 用量悬浮 HUD

DeepSeek Harness Web GUI 插件：在界面角落悬浮一枚标签，实时显示 OpenCode Go 订阅的三档用量
（5 小时 / 本周 / 本月）。鼠标移入自动展开详情卡，可拖到任意位置，靠近窗口边缘自动吸附并在闲置后隐藏。

- 方案文档：[docs/plan.md](docs/plan.md)
- 设计预览：[mockups/hud-preview.png](mockups/hud-preview.png)
- 插件源码：[plugin/opencode-usage-hud](plugin/opencode-usage-hud)
- Host 单测：[test/host-collector.test.mjs](test/host-collector.test.mjs)

## 当前状态（2026-11-10）

- ✅ 已安装到 `desktop` profile（`@local/opencode-usage-hud`），bundle `applied`
- ✅ Host 半在运行中的 Harness 里采到真实数据：
  `5h 1% · 周 2% · 月 15%`，今日 195 次请求、本月 $7.49
- ✅ 浏览器半已注册到 `shell.overlay`（occupant `opencode-usage-hud`, order 20, active）
- ⚠️ 视觉效果未由 Agent 验证（当前会话没有浏览器控制能力），需人工看一眼

## 数据与绑定

零配置：Host 半每次采集只读 `~/.local/share/opencode/opencode.db` 的 `credential` 表
（`active=1`、`integration_id='opencode'`），用其中的 OAuth access token 调
`GET https://opencode.ai/zen/go/v1/usage`。

- 不写 OpenCode 数据库、不续期 token、不记录 token
- 403 → 未订阅 Go；401 → 凭据过期（打开 opencode 用一次即可自动续期）
- 采集失败保留上次快照并标「缓存数据」；同时附本机 5h/7d/30d 请求数

## 本地文件

| 路径 | 说明 |
| --- | --- |
| `$DSH_HOME/opencode-usage-hud/config.json` | 刷新间隔、吸附阈值、自动隐藏、位置 |
| `$DSH_HOME/opencode-usage-hud/state.json` | 最近一次成功快照（重启后先显示它） |

## 改代码后的生效方式

| 改动 | 生效方式 |
| --- | --- |
| `client.js`（浏览器半） | 在 Plugin Manager 里把插件关一下再开，或刷新页面 |
| `index.js`（Host 半） | 关闭再启用插件行；Node ESM 缓存可能导致不刷新，需重启 Harness |
| `package.json` / 补丁 / 图标 / locale | 重新执行 `install_bundle`，或重启 Harness |

重装/启用命令（Agent 侧）：`plugin_manager` → `install_bundle` / `set_plugin`，
entryId 为 `include:ui-opencode-usage-hud`。

## 变更记录

- v1.0.5（2026-11-10）修复「本月计费」偶发消失：console 汇总接口两个并发请求会被限流，
  改为串行 + 重试 + 保留上次成功值；统计胶囊常显，取不到值时显示「—」。收起态标签再收紧
  （86×120，行高 38，进度圈 18）。
- v1.0.4（2026-11-10）收起态改为竖版三段：每档一个进度圈 + 标签 + 百分比，上下排列；
  「今日请求 / 本月计费」恢复左右顶格、纵向居中。
- v1.0.3（2026-11-10）收起态改为三段式标签，同时显示 5h / 周 / 月三档百分比（各自配色）；
  「今日请求」加单位「次」，统计胶囊内容居中。
- v1.0.2（2026-11-10）文案与排版：重置倒计时改为「10 天 11 小时后重置」；统计胶囊改为
  「今日请求 214」「本月计费 $7.54」，标签在左、数值在右对齐。
- v1.0.1（2026-11-10）修复拖动：指针捕获目标从外层容器改回标签本身，并补充
  「未按住主键即取消拖动」「窗口外松开 / 失焦 / 丢失捕获」兜底——之前点一下再移动鼠标
  会被当成拖动。详情卡改为三档用量各用独立颜色（5h 琥珀 / 周 蓝 / 月 绿，≥80% 或限流转红）。
- v1.0.0 首个可用版本：Host 采集 + `shell.overlay` 悬浮标签 + 悬停展开 + 吸附隐藏。

## 自测

```bash
node test/host-collector.test.mjs
```

只读真实 OpenCode 数据库并调用真实额度接口，写入全部落在 `test/.tmp` 下。

## 许可证

[MIT](LICENSE) © 2026 wanmin08006328
