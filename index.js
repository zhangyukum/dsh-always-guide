// dsh-always-guide v0.1.1 —— 全对话常驻指导（DeepSeek Harness 插件）
// 作用：把用户配置的「主指导」+ 可选的「外部真源」（实时读取、标记区间切片）注入每个对话的每一轮系统提示。
// 原则：单一真源（外部源不复制内容）；未配置不注入；缺源/缺标记显式写「未注入」；写入前备份；不删除任何文件。
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, copyFileSync, statSync } from 'node:fs'
import { join, basename, isAbsolute } from 'node:path'
import { homedir } from 'node:os'

export const name = 'dsh-always-guide'
export const inject = ['tools', 'systemPrompt', 'webServer']

const VERSION = '0.1.1'
const UNSET_MARKER = '<!-- DSH_ALWAYS_GUIDE_UNSET -->'
const DEFAULT_GUIDE = `${UNSET_MARKER}
# 全对话常驻指导

> 在这里填写你希望每个对话、每一轮都自动加载的长期指导：工作方法、纪律、偏好、验收标准等。
> 保存后下一轮模型请求即生效，所有对话（含子会话）共享同一份；删除本文件首行的 UNSET 标记即视为已配置。
> 只写跨任务通用的原则；项目专属内容建议用「外部注入源」指向你的唯一真源文件，改源即生效。
`
const MAX_SOURCES = 20
const MAX_GUIDE_CHARS = 50000

function beat(logFile, msg) {
  try { appendFileSync(logFile, `${new Date().toISOString()} ${msg}\n`, 'utf8') } catch {}
}
function clipNum(n, lo, hi, d) { const v = Number(n); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d }
function nowIso() { return new Date().toISOString() }
function stamp() { return new Date().toISOString().replace(/[-:T]/g, '').replace(/\..+$/, '') + '_' + Math.random().toString(36).slice(2, 6) }
function stripBom(s) { return String(s == null ? '' : s).replace(/^\uFEFF/, '') }

function dslToJsonSchema(dsl) {
  const properties = {}; const required = []
  for (const [k, v] of Object.entries(dsl || {})) {
    properties[k] = { type: (v && v.type) || 'string', description: (v && v.description) || '' }
    if (v && v.required) required.push(k)
  }
  const out = { type: 'object', properties, additionalProperties: false }
  if (required.length) out.required = required
  return out
}
function defineSimpleTool(o) {
  const tool = {
    name: o.name,
    description: o.description,
    parameters: dslToJsonSchema(o.parameters),
    output: { schema: o.output.schema, render: o.output.render },
    async execute(args, exec) { return o.execute(args, exec) },
  }
  if (o.isConcurrencySafe) tool.isConcurrencySafe = o.isConcurrencySafe
  return tool
}

function clipBody(text, max) {
  const limit = Math.max(200, Number(max) || 6000)
  if (text.length <= limit) return text
  const suffix = '\n…（已截断，完整内容见真源文件）'
  const cut = text.slice(0, Math.max(0, limit - suffix.length))
  const nl = cut.lastIndexOf('\n')
  return (nl > cut.length * 0.6 ? cut.slice(0, nl) : cut) + suffix
}
function clipTotal(text, max) {
  if (text.length <= max) return text
  const suffix = '\n…（总字数预算已截断）'
  const cut = text.slice(0, Math.max(0, max - suffix.length))
  const nl = cut.lastIndexOf('\n')
  return (nl > cut.length * 0.6 ? cut.slice(0, nl) : cut) + suffix
}

export function apply(ctx, config = {}) {
  const cfg = config && typeof config === 'object' ? config : {}
  const dataDir = cfg.dataDir ? String(cfg.dataDir) : join(homedir(), '.dsh', 'always-guide')
  const guidePath = join(dataDir, 'guide.md')
  const sourcesPath = join(dataDir, 'sources.json')
  const backupDir = join(dataDir, 'backups')
  const logFile = join(dataDir, '_plugin_heartbeat.log')
  const injectLog = join(dataDir, '_inject.log')
  const enabled = cfg.enabled !== false
  const maxTotalChars = clipNum(cfg.maxTotalChars, 1000, 32000, 16000)

  try { mkdirSync(backupDir, { recursive: true }) } catch {}
  beat(logFile, `APPLY version=${VERSION} dataDir=${dataDir} enabled=${enabled} maxTotalChars=${maxTotalChars}`)

  // ---------- 初始化默认文件（已存在则不动） ----------
  function ensureFiles() {
    try {
      if (!existsSync(guidePath)) writeFileSync(guidePath, DEFAULT_GUIDE, 'utf8')
      if (!existsSync(sourcesPath)) writeFileSync(sourcesPath, JSON.stringify({ version: 1, sources: [] }, null, 2) + '\n', 'utf8')
    } catch (e) { beat(logFile, 'FAIL ensureFiles ' + String(e && e.message || e)) }
  }
  ensureFiles()

  // ---------- 主指导读写 ----------
  function readGuideRaw() {
    try { return stripBom(readFileSync(guidePath, 'utf8')).replace(/\r\n/g, '\n') } catch { return '' }
  }
  function isGuideSet(raw) {
    const t = raw.trim()
    if (!t) return false
    if (t.includes(UNSET_MARKER)) return false
    const strippedDefault = DEFAULT_GUIDE.replace(UNSET_MARKER, '').trim()
    if (t === strippedDefault) return false
    return true
  }
  function cleanGuideText(text) {
    return String(text == null ? '' : text).replace(/\r\n/g, '\n').split(UNSET_MARKER).join('').trim()
  }
  function backupExisting(p) {
    try {
      if (!existsSync(p)) return ''
      const dst = join(backupDir, `${basename(p)}.${stamp()}.bak`)
      copyFileSync(p, dst)
      return dst
    } catch (e) { beat(logFile, 'FAIL backup ' + basename(p) + ' ' + String(e && e.message || e)); return '' }
  }
  function writeGuide(text) {
    const bak = backupExisting(guidePath)
    writeFileSync(guidePath, text, 'utf8')
    beat(logFile, `SAVE guide chars=${text.length} backup=${bak ? basename(bak) : '-'}`)
    return { backup: bak ? basename(bak) : '' }
  }

  // ---------- 外部注入源（只存配置，正文实时读源文件） ----------
  function resolveSourcePath(p) {
    let s = String(p || '').trim()
    if (s === '~') s = homedir()
    else if (s.startsWith('~/') || s.startsWith('~\\')) s = join(homedir(), s.slice(2))
    return isAbsolute(s) ? s : join(dataDir, s)
  }
  function sanitizeSource(raw) {
    if (!raw || typeof raw !== 'object') return null
    let id = String(raw.id || '').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 60)
    const title = String(raw.title || '').trim().slice(0, 80) || '外部注入源'
    const path = String(raw.path || '').trim().slice(0, 1024)
    if (!path) return null
    return {
      id,
      title,
      path,
      startMarker: String(raw.startMarker == null ? '' : raw.startMarker).slice(0, 300),
      endMarker: String(raw.endMarker == null ? '' : raw.endMarker).slice(0, 300),
      maxChars: clipNum(raw.maxChars, 200, 12000, 6000),
      enabled: raw.enabled !== false,
    }
  }
  function readSources() {
    try {
      const j = JSON.parse(stripBom(readFileSync(sourcesPath, 'utf8')) || '{}')
      const list = Array.isArray(j) ? j : (Array.isArray(j && j.sources) ? j.sources : [])
      return list.map(sanitizeSource).filter(Boolean).slice(0, MAX_SOURCES)
    } catch { return [] }
  }
  function writeSources(list) {
    const bak = backupExisting(sourcesPath)
    writeFileSync(sourcesPath, JSON.stringify({ version: 1, sources: list }, null, 2) + '\n', 'utf8')
    beat(logFile, `SAVE sources count=${list.length} backup=${bak ? basename(bak) : '-'}`)
    return { backup: bak ? basename(bak) : '' }
  }
  function newSourceId(list) {
    const used = new Set(list.map((s) => s.id))
    let id
    do { id = 'src-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) } while (used.has(id))
    return id
  }
  function loadSourceBody(s) {
    const resolved = resolveSourcePath(s.path)
    let raw
    try { raw = stripBom(readFileSync(resolved, 'utf8')).replace(/\r\n/g, '\n') }
    catch (e) { return { status: 'missing', error: String(e && e.message || e), body: '', chars: 0 } }
    if (s.startMarker || s.endMarker) {
      const a = s.startMarker ? raw.indexOf(s.startMarker) : 0
      if (a < 0) return { status: 'markers-missing', error: 'startMarker 未找到', body: '', chars: 0 }
      const from = s.startMarker ? a + s.startMarker.length : 0
      const b = s.endMarker ? raw.indexOf(s.endMarker, from) : raw.length
      if (b < 0 || b <= a) return { status: 'markers-missing', error: 'endMarker 未找到或区间为空', body: '', chars: 0 }
      const body = raw.slice(from, b).trim()
      if (!body) return { status: 'markers-missing', error: '标记区间为空', body: '', chars: 0 }
      return { status: 'ok', error: '', body, chars: body.length }
    }
    const body = raw.trim()
    if (!body) return { status: 'empty', error: '源文件为空', body: '', chars: 0 }
    return { status: 'ok', error: '', body, chars: body.length }
  }
  function sourcePreview(s) {
    const r = loadSourceBody(s)
    return {
      id: s.id, title: s.title, path: s.path,
      startMarker: s.startMarker, endMarker: s.endMarker,
      maxChars: s.maxChars, enabled: s.enabled,
      status: s.enabled ? r.status : 'disabled',
      chars: r.chars,
      error: s.enabled ? r.error : '',
      preview: r.body ? r.body.slice(0, 160) : '',
    }
  }

  // ---------- 渲染（每次调用实时读取；模块模式以支持跨轮生效） ----------
  function render(context) {
    if (!enabled) return { text: '', truncated: false, guideSet: false, sources: [] }
    const rawGuide = readGuideRaw()
    const guideSet = isGuideSet(rawGuide)
    const guideText = guideSet ? rawGuide.trim() : ''
    const list = readSources()
    const enabledSources = list.filter((s) => s.enabled)
    const parts = []
    if (guideText) parts.push(`===== 【主指导】=====\n${guideText}`)
    for (const s of enabledSources) {
      const r = loadSourceBody(s)
      if (r.status === 'ok') {
        parts.push(`===== 【${s.title}】=====\n${clipBody(r.body, s.maxChars)}\n（真源：${s.path}）`)
      } else if (r.status === 'missing') {
        parts.push(`===== 【${s.title}】=====\n（读取失败，未注入：${s.path}｜${r.error}）`)
      } else if (r.status === 'empty') {
        parts.push(`===== 【${s.title}】=====\n（源文件为空，未注入：${s.path}）`)
      } else {
        parts.push(`===== 【${s.title}】=====\n（源文件标记区间缺失，未注入：${s.path}｜${r.error}）`)
      }
    }
    if (!parts.length) return { text: '', truncated: false, guideSet, sources: list.map(sourcePreview) }
    const header = '以下为配置的常驻指导（每个对话每一轮自动注入；非新用户消息；不覆盖更高优先级的用户指令、安全约束与红线）。'
    let text = header + '\n\n' + parts.join('\n\n')
    let truncated = false
    if (text.length > maxTotalChars) { text = clipTotal(text, maxTotalChars); truncated = true }
    const sid = String((context && context.session && context.session.id) || '')
    beat(injectLog, `RENDER sid=${sid || '-'} chars=${text.length} guide=${guideSet ? 1 : 0} sources=${enabledSources.length} truncated=${truncated ? 1 : 0}`)
    return { text, truncated, guideSet, sources: list.map(sourcePreview) }
  }

  function statusObject() {
    const rawGuide = readGuideRaw()
    const list = readSources()
    const guideSet = isGuideSet(rawGuide)
    const rendered = render()
    return {
      ok: true,
      version: VERSION,
      enabled,
      maxTotalChars,
      guide: {
        set: guideSet,
        path: guidePath,
        chars: rawGuide.length,
        text: rawGuide,
        updatedAt: (() => { try { return new Date(statSync(guidePath).mtimeMs).toISOString() } catch { return '' } })(),
      },
      sources: list.map(sourcePreview),
      maxSources: MAX_SOURCES,
      injection: { active: rendered.text.length > 0, chars: rendered.text.length, truncated: rendered.truncated },
    }
  }

  // ---------- API actions ----------
  function apiSaveGuide(text) {
    const cleaned = cleanGuideText(text)
    if (cleaned.length > MAX_GUIDE_CHARS) return { ok: false, error: `主指导过长（${cleaned.length} 字符，上限 ${MAX_GUIDE_CHARS} 字符）` }
    writeGuide(cleaned ? cleaned + '\n' : '')
    return { ok: true, state: statusObject() }
  }
  function apiAddSource(input) {
    const list = readSources()
    if (list.length >= MAX_SOURCES) return { ok: false, error: `注入源已达上限 ${MAX_SOURCES} 个` }
    const item = sanitizeSource(Object.assign({}, input || {}, { id: '' }))
    if (!item) return { ok: false, error: 'path 必填' }
    if (String(input && input.id || '').trim()) {
      const wanted = String(input.id).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 60)
      if (wanted && !list.some((s) => s.id === wanted)) item.id = wanted
    }
    if (!item.id) item.id = newSourceId(list)
    list.push(item)
    const w = writeSources(list)
    return { ok: true, id: item.id, backup: w.backup, state: statusObject() }
  }
  function apiUpdateSource(input) {
    const list = readSources()
    const id = String(input && input.id || '')
    const idx = list.findIndex((s) => s.id === id)
    if (idx < 0) return { ok: false, error: '找不到注入源 id=' + id }
    const merged = Object.assign({}, list[idx])
    for (const k of ['title', 'path', 'startMarker', 'endMarker', 'maxChars', 'enabled']) {
      if (input && Object.prototype.hasOwnProperty.call(input, k)) merged[k] = input[k]
    }
    merged.id = list[idx].id
    const item = sanitizeSource(merged)
    if (!item) return { ok: false, error: 'path 必填' }
    list[idx] = item
    const w = writeSources(list)
    return { ok: true, id: item.id, backup: w.backup, state: statusObject() }
  }
  function apiRemoveSource(id) {
    const list = readSources()
    const idx = list.findIndex((s) => s.id === id)
    if (idx < 0) return { ok: false, error: '找不到注入源 id=' + id }
    list.splice(idx, 1)
    const w = writeSources(list)
    beat(logFile, `REMOVE source id=${id}（只移出配置，不删源文件）`)
    return { ok: true, removed: id, backup: w.backup, state: statusObject() }
  }
  function apiToggleSource(id, enabledFlag) {
    return apiUpdateSource({ id, enabled: enabledFlag !== false })
  }

  // ---------- 系统提示常驻段（全对话生效，每轮实时读） ----------
  try {
    const sp = (ctx && typeof ctx.get === 'function') ? (ctx.get('systemPrompt') || ctx.systemPrompt) : (ctx && ctx.systemPrompt)
    if (sp && typeof sp.section === 'function') {
      sp.section({
        name: 'always-guide',
        order: 109,
        title: '全对话常驻指导',
        text: (context) => {
          try { return render(context).text } catch (e) {
            beat(logFile, 'FAIL render ' + String(e && e.message || e))
            return '【全对话常驻指导】渲染失败：' + String(e && e.message || e)
          }
        },
      })
      beat(logFile, 'OK prompt section (live every turn)')
    } else beat(logFile, 'SKIP no systemPrompt.section')
  } catch (e) { beat(logFile, `FAIL prompt ${String(e && e.message || e)}`) }

  // ---------- 只读工具（写操作只走本地 Web API，避免提示注入篡改常驻指导） ----------
  ;(() => {
    try {
      if (typeof ctx?.tools?.register !== 'function') { beat(logFile, 'SKIP tool api'); return }
      const textOut = {
        schema: { type: 'object', properties: { result: { type: 'string' } }, required: ['result'], additionalProperties: false },
        render: (_a, v) => [{ type: 'text', text: v.result }],
      }
      ctx.tools.register(defineSimpleTool({
        name: 'always_guide_status',
        description: '只读：查看「全对话常驻指导」插件当前状态——是否启用、主指导是否已配置及字数、外部注入源列表（标题/路径/标记区间/字数/读取状态：ok|missing|markers-missing|disabled）、本次实际注入字数。',
        parameters: {},
        output: textOut,
        isConcurrencySafe: true,
        async execute() {
          try {
            const st = statusObject()
            const lines = []
            lines.push(`全对话常驻指导 v${st.version}：插件${st.enabled ? '已启用' : '已禁用(配置 enabled=false)'}；总预算 ${st.maxTotalChars} 字符`)
            lines.push(`主指导：${st.guide.set ? `已配置（${st.guide.chars} 字符）` : '未配置（默认模板未编辑，不注入）'}`)
            lines.push(`外部注入源 ${st.sources.length}/${st.maxSources} 个：`)
            if (!st.sources.length) lines.push('  （无）')
            for (const s of st.sources) {
              const why = s.error ? `｜${s.error}` : ''
              lines.push(`  - [${s.id}] ${s.title}｜${s.enabled ? s.status : 'disabled'}｜${s.chars} 字符｜maxChars=${s.maxChars}｜${s.path}${why}`)
            }
            lines.push(`当前实际注入：${st.injection.active ? `${st.injection.chars} 字符${st.injection.truncated ? '（已按总预算截断）' : ''}` : '无（未配置或禁用，系统不会注入任何常驻指导）'}`)
            lines.push(`数据目录：${dataDir}`)
            return { result: lines.join('\n') }
          } catch (e) { return { result: `读取状态失败：${String(e && e.message || e)}` } }
        },
      }))
      ctx.tools.register(defineSimpleTool({
        name: 'always_guide_read',
        description: '只读：读取「全对话常驻指导」本轮的渲染全文（主指导 + 启用的外部注入源，含读取失败/标记缺失的显式提示），用于核对对话实际自动加载了什么。',
        parameters: {},
        output: textOut,
        isConcurrencySafe: true,
        async execute() {
          try {
            const r = render()
            if (!r.text) return { result: '当前没有注入任何常驻指导（未配置、已禁用，或主指导与外部源都为空）。' }
            const tail = r.truncated ? '\n（注：已按总预算截断）' : ''
            return { result: r.text + tail }
          } catch (e) { return { result: `读取失败：${String(e && e.message || e)}` } }
        },
      }))
      beat(logFile, 'OK 2 read-only tools registered')
    } catch (e) { beat(logFile, `SKIP tool registration-failed ${String(e && e.message || e)}`) }
  })()

  // ---------- HTTP 路由（给 Web 面板用；写入只走这里） ----------
  try {
    const wss = (ctx && typeof ctx.get === 'function') ? (ctx.get('webServer') || ctx.webServer) : (ctx && ctx.webServer)
    if (wss && typeof wss.register === 'function') {
      const send = (res, code, obj) => {
        const body = JSON.stringify(obj)
        res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) })
        res.end(body)
      }
      const readBody = (req) => new Promise((resolveBody) => {
        let buf = ''
        req.on('data', (c) => { buf += c; if (buf.length > 1500000) buf = buf.slice(0, 1500000) })
        req.on('end', () => { try { resolveBody(buf ? JSON.parse(buf) : {}) } catch { resolveBody({}) } })
        req.on('error', () => resolveBody({}))
      })
      const dispose = wss.register({
        kind: 'exact', path: '/dsh-always-guide/api',
        handler: async (req, res) => {
          try {
            const u = new URL(req.url || '/', 'http://localhost')
            if (req.method === 'GET') return send(res, 200, statusObject())
            if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method not allowed' })
            const body = await readBody(req)
            const action = String(body.action || '')
            let r
            if (action === 'save_guide') r = apiSaveGuide(body.text)
            else if (action === 'add_source') r = apiAddSource(body.source || body)
            else if (action === 'update_source') r = apiUpdateSource(body.source || body)
            else if (action === 'remove_source') r = apiRemoveSource(String(body.id || ''))
            else if (action === 'toggle_source') r = apiToggleSource(String(body.id || ''), body.enabled !== false)
            else r = { ok: false, error: 'unknown action: ' + action }
            return send(res, r.ok ? 200 : 400, r)
          } catch (e) {
            return send(res, 500, { ok: false, error: String(e && e.message || e) })
          }
        },
      })
      beat(logFile, 'OK route /dsh-always-guide/api registered')
      try { if (typeof ctx.effect === 'function') ctx.effect(() => dispose) } catch {}
    } else beat(logFile, 'SKIP no webServer.register')
  } catch (e) { beat(logFile, `ROUTE_ERR ${String(e && e.message || e)}`) }

  beat(logFile, 'OK apply done')
}
