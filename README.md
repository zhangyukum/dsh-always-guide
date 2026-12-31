# dsh-always-guide · 常驻指导

> 让一份长期指导（工作方法、纪律、偏好、验收标准……）与你的外部真源文档，**在每个对话的每一轮自动加载**，不必每次手动提醒。

DeepSeek Harness（DSH）社区插件。适用于 DSH ≥ 0.4.0-rc.1 < 0.5.0。

## 它解决什么

- 每次开新对话、或长对话聊到后面，都要重新贴一遍方法论/纪律/规矩 → 累，而且容易漏。
- 有的方法论只该有一个真源文件，复制进提示词就会过时 → 本插件支持**外部注入源**：只存路径 + 起止标记，**每轮实时读取真源**，改源即生效，不复制内容。
- 没配置时绝不注入垃圾；源文件缺失/标记缺失时，系统提示里**显式写「未注入」**，不假装成功。

## 功能

- **主指导**：一份自由文本（默认空模板），所有对话（含子会话）共享，保存后下一轮模型请求生效。
- **外部注入源**：最多 20 个；可只注入标记区间（`startMarker` / `endMarker`）；每源可设字数预算（`maxChars`）；可单独启停。
- **面板**：输入框底部「🧭 常驻指导」入口，默认收起；两个页签（主指导 / 外部注入源），支持新增、编辑、启停、移出配置（只改配置，不删外部文件）。
- **只读工具**：`always_guide_status`（看配置与每个源的状态/字数/缺失原因）、`always_guide_read`（看本轮实际渲染全文）。写入只走本机 Web 面板 API，AI 工具不能改常驻规则。
- **可审计**：每次覆盖前自动备份到 `backups/`；`_inject.log` 记录每次渲染的会话、字数、源数量、是否截断；`_plugin_heartbeat.log` 记录插件应用/保存/错误。
- **预算控制**：总预算 `maxTotalChars`（默认 16000，范围 1000–32000），单源预算默认 6000（200–12000）；超限截断并在结尾标注。

## 安装

### 方式 A：插件市场 / 安装包（推荐）

在 DSH 桌面端的插件管理/插件市场里搜索 `dsh-always-guide`（常驻指导），安装对应的 bundle 包即可（发布后可用）。

### 方式 B：本地目录安装（开发/自用）

1. 把本目录放到任意位置。
2. 在 DSH 中用插件管理把该目录作为 bundle 安装（`install_bundle`，target = 本目录绝对路径），或在 profile 里以 `link:` 依赖 + `dsh.profile.bundles` 加入 `dsh-always-guide`。
3. 重启或在插件管理中禁用→启用，对应 bundle 名 `dsh-always-guide`。

## 配置

在 profile / 插件配置里可覆盖（均带默认值，可不写）：

| 键 | 默认 | 说明 |
|---|---|---|
| `dataDir` | `~/.dsh/always-guide` | 数据目录：`guide.md`、`sources.json`、`backups/`、日志 |
| `maxTotalChars` | `16000` | 系统提示里本插件注入内容的总字符预算（1000–32000） |
| `enabled` | `true` | `false` 时整插件不注入（面板仍可打开，仅显示） |

## 数据目录

```
~/.dsh/always-guide/
  guide.md               # 主指导；首行含 UNSET 标记（<!-- DSH_ALWAYS_GUIDE_UNSET -->）或为空/等于默认模板 ⇒ 视为未配置、不注入
  sources.json           # 外部注入源配置（只存路径与标记，不存正文）
  backups/               # 每次保存前的自动备份（不删除）
  _inject.log            # 每次渲染记录：会话、字数、源数量、是否截断
  _plugin_heartbeat.log  # 插件应用/保存/错误日志
```

### 外部注入源示例（`sources.json`）

```json
{
  "version": 1,
  "sources": [
    {
      "id": "methodology",
      "title": "我的方法论 · 常驻",
      "path": "~/docs/my-methodology.md",
      "startMarker": "<!-- MY-RULES:START -->",
      "endMarker": "<!-- MY-RULES:END -->",
      "maxChars": 8000,
      "enabled": true
    }
  ]
}
```

- 标记可空：都不填 = 整文件注入；只填一个 = 从该标记到文件尾/从文件头到该标记。
- 路径支持 `~` 与相对数据目录的路径。
- 文件按 UTF-8 读取，自动去 BOM、统一换行。

## 系统提示里长什么样

```
以下为配置的常驻指导（每个对话每一轮自动注入；非新用户消息；不覆盖更高优先级的用户指令、安全约束与红线）。

===== 【主指导】=====
……

===== 【我的方法论 · 常驻】=====
……
（真源：~/docs/my-methodology.md）
```

缺失时如实写：

```
===== 【某源】=====
（读取失败，未注入：/path/to/file｜ENOENT……）
（源文件标记区间缺失，未注入：/path/to/file｜startMarker 未找到）
（源文件为空，未注入：/path/to/file）
```

主指导与外部源都未配置时，本插件返回空字符串，系统提示中不出现本段。

## 安全与边界

- **不覆盖更高优先级**：本插件的文本明确标注为非新用户消息，不覆盖用户指令、安全约束与红线。
- **写入只在本机**：Web API 仅由 DSH 本机 Web 服务提供（`/dsh-always-guide/api`，同源，无 CORS）；工具层为只读。这能防止提示词注入教唆模型篡改你的常驻规则。
- **不删除文件**：备份只增；「移出配置」只改 `sources.json`；从不删除或修改你的外部源文件。
- **默认不注入**：未配置主指导且无启用源时，不注入任何内容。
- **脱敏**：包内不含任何个人方法论原文、个人路径、会话 id 或凭据。

## 开发

```bash
node --check index.js
node --check client.js
node smoke_test.mjs        # 离线冒烟：54 项断言，临时目录 _tmp_always_guide_* 保留不删
```

服务端入口 `index.js`（ESM，`apply(ctx, config)`）；客户端入口 `client.js`（`window.__ModuleLoader__.load`，注册 `conversation.composer.dock` 插槽）。

## 许可

MIT © 2026 煜坤仁兄
