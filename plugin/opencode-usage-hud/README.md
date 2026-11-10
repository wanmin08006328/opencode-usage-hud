# opencode 用量悬浮 HUD

DeepSeek Harness Web GUI 插件：在界面角落悬浮一枚标签，显示 OpenCode Go（Go / Go Plus / Go Teams）
订阅的三档用量（5 小时 / 本周 / 本月），鼠标移入展开详情卡。

## 功能

- 默认只显示一枚标签（进度环 + 最紧张窗口的百分比）
- 鼠标移入 120 ms 展开详情卡，移出 200 ms 收起；单击可固定，Esc / 点外部取消
- 可拖到窗口任意位置；距边缘 ≤48 px 松手自动吸附
- 吸附后闲置 2.5 s 向屏外滑出，只留 10 px 标签条；悬停 150 ms 滑回，继续悬停展开
- 刷新间隔可选 1 / 2 / 5 / 15 / 30 / 60 分钟或仅手动，默认 5 分钟
- 可选显示今日请求数、本月计费、预算占用
- 位置与偏好持久化在 `$DSH_HOME/opencode-usage-hud/config.json`

## 数据来源与绑定

- 零配置：每次采集只读 `~/.local/share/opencode/opencode.db` 的 `credential` 表
  （`active=1`、`integration_id='opencode'`），取 OAuth access token 调
  `GET https://opencode.ai/zen/go/v1/usage`
- 不写入 OpenCode 数据库、不续期 token、不记录 token；opencode 自己续期后插件自动跟上
- `403` = 该 workspace 未订阅 Go；`401` = 凭据过期，打开 opencode 用一次即可
- 采集失败时保留上次成功快照并标注「缓存数据」；无网络时附本机 5h / 7d / 30d 请求数

## 设置

设置内联在卡片底部：刷新间隔、来源与更新时间、立即刷新。高级项可在此行 config 里改：

```yaml
- id: ui-opencode-usage-hud
  config:
    refreshIntervalMs: 300000   # 60000 / 120000 / 300000 / 900000 / 1800000 / 3600000 / 0
    snapEdgePx: 48
    autoHide: true
    showExtras: true
```

## 结构

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 半：凭据读取、用量采集、`/api/opencode-usage/*` 路由、定时器 |
| `client.js` | 浏览器半：`shell.overlay` 里的标签 / 详情卡 / 拖拽 / 吸附 / 隐藏 |
| `cordis.patch.yml` | bundle patch：插入 `ui-opencode-usage-hud` 行 |
| `locale/*.json` | Plugin Manager 中的标题与描述 |
