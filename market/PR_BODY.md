## Add plugin: dsh-always-guide

**Repo:** https://github.com/zhangyukum/dsh-always-guide
**Release:** https://github.com/zhangyukum/dsh-always-guide/releases/tag/v0.1.1
**Category:** workflow

### 简介
**常驻指导**：把你的方法论、纪律与偏好，变成每个对话每一轮的自动加载——一份真源，改源即生效，不再每次手动提醒。

### v0.1.1 兼容性
- 依赖声明 `inject` 增加 `webServer`，与面板路由所用宿主服务对齐（DSH 0.4.0-rc.1）。无行为/配置变更。

### 功能（v0.1.1）
- 系统提示常驻段 `always-guide`：主指导 + 外部注入源，每个对话每一轮自动注入（含子会话）；显式标注为非新用户消息，不覆盖更高优先级指令与红线
- 外部注入源最多 20 个：只存路径 + 起止标记，每轮实时读取并切片；支持 `~` 与相对数据目录路径；单源 `maxChars` 200–12000，总预算 1000–32000，超限截断并标注
- 缺省不注入；源文件缺失 / 标记缺失 / 内容为空时，系统提示显式写「未注入」及原因
- 输入框底部 `conversation.composer.dock` 入口「🧭 常驻指导」，默认收起；两个页签（主指导 / 外部注入源），支持新增、编辑、启停、移出配置；保存下一轮生效
- 2 个只读工具：`always_guide_status`（配置与每个源状态/字数/缺失原因）、`always_guide_read`（本轮实际渲染全文）；写入只走本机同源 Web 面板 API，AI 工具层只读
- 可审计：覆盖前自动备份到 `backups/`，`_inject.log` 记录每次渲染的会话、字数、源数、是否截断，`_plugin_heartbeat.log` 记录应用/保存/错误
- 纯本地：无网络、无账号、无密钥；不删除外部文件

### 安全与隐私
- 纯本地数据目录默认 `~/.dsh/always-guide`（可配 `dataDir`）；首次自动生成空模板，未配置不注入
- 路径仅以路径+标记形式保存，不复制外部真源正文到配置；每次读取失败如实报告
- 发布包不含任何个人方法论原文、个人路径、会话 id、令牌或账号
- 代码 MIT

### 兼容
- DSH `>=0.4.0-rc.1 <0.5.0-0`，本机 0.4.0-rc.1（Windows）已安装并验证：常驻段跨会话每轮注入、2 个只读工具注册并调用成功、离线冒烟 54 PASS / 0 FAIL
- 面板写入路径：离线冒烟已覆盖（54 项）；已知未取证：本机浏览器面板的真实点击保存未实测（当前环境宿主登录鉴权不可达）

### Checklist
- [x] package.json has `dsh.bundle.patch` and `dsh.client`
- [x] `npm pack --dry-run` clean（12 files / 33.4 kB）
- [x] README + LICENSE + CHANGELOG + preview + icon
- [x] Local smoke test passed (54 PASS / 0 FAIL)
- [x] Prompt injection verified across sessions in `_inject.log`
- [ ] Web panel real-click save verified in browser (未取证：当前环境宿主登录鉴权不可达，离线冒烟已覆盖写入路径)
