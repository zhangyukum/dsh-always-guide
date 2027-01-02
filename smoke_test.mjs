// dsh-always-guide 冒烟测试（离线、零依赖；临时目录建在 workspace 的 _tmp_always_guide_*，不删除）
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { EventEmitter } from 'node:events'
import { pathToFileURL } from 'node:url'

const modUrl = pathToFileURL(join(process.cwd(), 'index.js')).href
const { apply, name, inject, VERSION_TAG } = await import(modUrl)
let pass = 0, fail = 0
const failures = []
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('PASS ' + label) }
  else { fail++; failures.push(label + (extra ? ' :: ' + extra : '')); console.log('FAIL ' + label + (extra ? ' :: ' + extra : '')) }
}

function makeCtx() {
  const sections = []
  const toolList = []
  const routes = []
  const c = {
    sections, toolList, routes,
    systemPrompt: { section(s) { sections.push(s) } },
    tools: { register(t) { toolList.push(t) } },
    webServer: { register(r) { routes.push(r); return () => {} } },
    effect() {},
    get(k) { return c[k] },
  }
  return c
}
function api(ctx, method, body) {
  return new Promise((resolve) => {
    const route = ctx.routes[0]
    const req = new EventEmitter()
    req.method = method
    req.url = route.path
    const out = { code: 0, raw: '' }
    const res = {
      writeHead(code) { out.code = code },
      end(s) { out.raw = String(s || ''); try { out.json = JSON.parse(out.raw) } catch {} ; resolve(out) },
    }
    route.handler(req, res)
    if (method === 'POST') { req.emit('data', JSON.stringify(body || {})); }
    req.emit('end')
  })
}

const base = mkdtempSync(join(process.cwd(), '_tmp_always_guide_'))
const dataDir = join(base, 'data')
mkdirSync(dataDir, { recursive: true })
const ctx = makeCtx()
apply(ctx, { dataDir })
ok(name === 'dsh-always-guide', '模块导出 name', name)
ok(Array.isArray(inject) && inject.includes('systemPrompt') && inject.includes('tools'), '模块导出 inject')
ok(ctx.sections.length === 1 && ctx.sections[0].name === 'always-guide' && ctx.sections[0].order === 109, 'systemPrompt 段已注册 name=always-guide order=109')
ok(ctx.toolList.length === 2 && ctx.toolList.some((t) => t.name === 'always_guide_status') && ctx.toolList.some((t) => t.name === 'always_guide_read'), '两个只读工具已注册')
ok(ctx.routes.length === 1 && ctx.routes[0].path === '/dsh-always-guide/api' && ctx.routes[0].kind === 'exact', 'HTTP 路由已注册')
const section = ctx.sections[0]
const render = (sid) => section.text({ session: { id: sid || 'session-test' } })

// 1. 默认未配置：不注入
ok(render() === '', '默认模板未编辑：不注入任何内容')
let g = await api(ctx, 'GET')
ok(g.code === 200 && g.json.ok === true && g.json.guide.set === false && g.json.injection.active === false, 'GET 状态：未配置 injection.active=false')
ok(existsSync(join(dataDir, 'guide.md')) && existsSync(join(dataDir, 'sources.json')), '默认文件已初始化')

// 2. save_guide：保存后注入、备份存在、跨上下文一致
const guideText = '【测试主指导】第一原则：先证据后结论；第二原则：宁可空仓不可乱买。'
let r = await api(ctx, 'POST', { action: 'save_guide', text: guideText })
ok(r.code === 200 && r.json.ok === true && r.json.state.guide.set === true, 'save_guide 成功且 guide.set=true')
const backups1 = (() => { try { return readdirSync(join(dataDir, 'backups')) } catch { return [] } })()
ok(backups1.some((f) => f.startsWith('guide.md.') && f.endsWith('.bak')), '保存前自动备份 guide.md', backups1.join(','))
const t1 = render('session-A')
const t2 = render('session-B-other-context')
ok(t1.includes('===== 【主指导】=====') && t1.includes('先证据后结论') && t1.includes('常驻指导') , '主指导已注入渲染文本')
ok(t1 === t2, '不同会话上下文注入同一份主指导（全局生效）')
ok(!t1.includes('DSH_ALWAYS_GUIDE_UNSET'), '注入文本不含 UNSET 标记')

// 3. 外部注入源：标记区间切片，区间外内容不注入
const srcFile = join(base, 'my-methodology.md')
writeFileSync(srcFile, '区间外·不要注入的前言 ABC_OUTSIDE\n<!-- MY-RULES:START -->\nA1 目的可判定\nA2 真实高于一切\nA3 证据分级溯源\n<!-- MY-RULES:END -->\n区间外·不要注入的尾巴 XYZ_OUTSIDE\n', 'utf8')
r = await api(ctx, 'POST', { action: 'add_source', source: { id: 'method', title: '通用方法论测试源', path: srcFile, startMarker: '<!-- MY-RULES:START -->', endMarker: '<!-- MY-RULES:END -->', maxChars: 8000, enabled: true } })
ok(r.code === 200 && r.json.ok === true && r.json.id === 'method', 'add_source 成功')
ok(r.json.state.sources.length === 1 && r.json.state.sources[0].status === 'ok' && r.json.state.sources[0].chars === 'A1 目的可判定\nA2 真实高于一切\nA3 证据分级溯源'.length, '源状态 ok、字符数=区间体长度', JSON.stringify(r.json.state.sources[0]))
let t = render('session-A')
ok(t.includes('===== 【通用方法论测试源】=====') && t.includes('A1 目的可判定') && t.includes('A3 证据分级溯源'), '外部源区间内容已注入')
ok(!t.includes('ABC_OUTSIDE') && !t.includes('XYZ_OUTSIDE'), '标记区间外内容未注入')
ok(t.includes('（真源：' + srcFile + '）'), '注入附真源路径')

// 4. 改源文件→下一轮实时生效（不复制内容）
writeFileSync(srcFile, '前言\n<!-- MY-RULES:START -->\nB1 新版条目不复制\n<!-- MY-RULES:END -->\n', 'utf8')
t = render('session-C')
ok(t.includes('B1 新版条目不复制') && !t.includes('A1 目的可判定'), '改源文件下一轮实时生效（不复制内容）')

// 5. BOM 容错
writeFileSync(srcFile, '\uFEFF前言\n<!-- MY-RULES:START -->\nB2 BOM 容错\n<!-- MY-RULES:END -->\n', 'utf8')
t = render('session-C')
ok(t.includes('B2 BOM 容错'), '源文件带 UTF-8 BOM 仍可解析')

// 6. 缺文件 / 缺标记：显式未注入，状态如实
r = await api(ctx, 'POST', { action: 'add_source', source: { id: 'gone', title: '不存在的源', path: join(base, 'no-such-file.md'), maxChars: 1000 } })
ok(r.json.ok === true && r.json.state.sources.find((s) => s.id === 'gone').status === 'missing', '缺文件：status=missing')
t = render('session-A')
ok(t.includes('（读取失败，未注入：') && t.includes('不存在的源'), '缺文件：渲染文本显式写未注入')
r = await api(ctx, 'POST', { action: 'add_source', source: { id: 'badmark', title: '缺标记源', path: srcFile, startMarker: '<!-- NOPE:START -->', endMarker: '<!-- MY-RULES:END -->', maxChars: 1000 } })
ok(r.json.ok === true && r.json.state.sources.find((s) => s.id === 'badmark').status === 'markers-missing', '缺标记：status=markers-missing')
t = render('session-A')
const badSeg = t.split('===== 【缺标记源】=====')[1] || ''
ok(t.includes('（源文件标记区间缺失，未注入：') && t.includes('缺标记源') && badSeg.includes('标记区间缺失') && !badSeg.includes('B2 BOM 容错') && !badSeg.includes('A1 目的可判定'), '缺标记：渲染显式未注入且不夹带内容（无全文兜底）', JSON.stringify(badSeg.slice(0, 120)))

// 7. 单源 maxChars 截断 + 截断后缀
const bigFile = join(base, 'big.md')
writeFileSync(bigFile, Array.from({ length: 300 }, (_, i) => `第${i + 1}行 长期指导条目内容填充填充填充`).join('\n'), 'utf8')
r = await api(ctx, 'POST', { action: 'add_source', source: { id: 'big', title: '大源截断', path: bigFile, maxChars: 200 } })
ok(r.code === 200 && r.json.state.sources.find((s) => s.id === 'big').chars > 200, '大源原始字数>单源上限')
t = render('session-A')
const seg = t.split('===== 【大源截断】=====')[1].split('（真源：')[0].trim()
ok(seg.length <= 200 && seg.includes('已截断'), '单源按 maxChars=200 截断且不超限', String(seg.length))

// 8. toggle 停用 / 启用
r = await api(ctx, 'POST', { action: 'toggle_source', id: 'big', enabled: false })
ok(r.json.ok === true && r.json.state.sources.find((s) => s.id === 'big').status === 'disabled', 'toggle_source 停用：status=disabled')
t = render('session-A')
ok(!t.includes('大源截断'), '停用源不注入')
r = await api(ctx, 'POST', { action: 'toggle_source', id: 'big', enabled: true })
t = render('session-A')
ok(r.json.ok === true && t.includes('大源截断'), '重新启用后恢复注入')

// 9. update_source 修改后下一轮生效
r = await api(ctx, 'POST', { action: 'update_source', source: { id: 'method', title: '通用方法论测试源改', maxChars: 500 } })
ok(r.json.ok === true && r.json.state.sources.find((s) => s.id === 'method').title === '通用方法论测试源改', 'update_source 成功')
t = render('session-D')
ok(t.includes('===== 【通用方法论测试源改】====='), 'update 后下一轮渲染用新标题')

// 10. 移出配置：只移出配置，外部源文件仍在
r = await api(ctx, 'POST', { action: 'remove_source', id: 'gone' })
ok(r.json.ok === true && !r.json.state.sources.some((s) => s.id === 'gone'), 'remove_source 成功')
ok(existsSync(srcFile) && existsSync(bigFile), 'remove_source 未删除任何外部源文件')
r = await api(ctx, 'POST', { action: 'remove_source', id: 'no-such-id' })
ok(r.code === 400 && r.json.ok === false, 'remove 不存在的 id 返回 400')
r = await api(ctx, 'POST', { action: 'nonsense' })
ok(r.code === 400 && r.json.ok === false && /unknown action/.test(r.json.error || ''), '未知 action 返回 400')
r = await api(ctx, 'POST', { action: 'add_source', source: { title: 'x', path: '   ' } })
ok(r.code === 400 && r.json.ok === false, '空 path 被拒绝')
r = await api(ctx, 'POST', { action: 'update_source', source: { id: 'method', path: '' } })
ok(r.code === 400 && r.json.ok === false, 'update 成空 path 被拒绝（原源保留）')
g = await api(ctx, 'GET')
ok(g.json.sources.find((s) => s.id === 'method') && g.json.sources.find((s) => s.id === 'method').status === 'ok', '被拒绝的更新未破坏原源')

// 11. 上限 20 源
let last
for (let i = 0; i < 25; i++) last = await api(ctx, 'POST', { action: 'add_source', source: { title: '批量源' + i, path: srcFile } })
g = await api(ctx, 'GET')
ok(g.json.sources.length === 20, '注入源上限 20 个', String(g.json.sources.length))
ok(last.code === 400 && /上限/.test(last.json.error || ''), '第 21 个起的 add_source 被拒绝并提示上限', JSON.stringify(last.json))

// 12. 工具 always_guide_status / always_guide_read
const toolStatus = ctx.toolList.find((t) => t.name === 'always_guide_status')
const toolRead = ctx.toolList.find((t) => t.name === 'always_guide_read')
const stOut = await toolStatus.execute({})
ok(stOut && typeof stOut.result === 'string' && stOut.result.includes('主指导：已配置') && stOut.result.includes('外部注入源 20/20'), 'always_guide_status 可调用并读出状态')
const rdOut = await toolRead.execute({})
ok(rdOut && typeof rdOut.result === 'string' && rdOut.result.includes('先证据后结论') && rdOut.result.includes('A') , 'always_guide_read 可调用并读出渲染全文')

// 13. 总预算截断（独立 dataDir，maxTotalChars=1000）
const dataDir2 = join(base, 'data-budget')
mkdirSync(dataDir2, { recursive: true })
const ctx2 = makeCtx()
apply(ctx2, { dataDir: dataDir2, maxTotalChars: 1000 })
const r2 = await api(ctx2, 'POST', { action: 'save_guide', text: Array.from({ length: 80 }, (_, i) => `主指导预算截断测试第${i + 1}行：内容内容内容内容内容内容内容`).join('\n') })
ok(r2.json.ok === true, '独立实例 save_guide 成功')
const t2b = ctx2.sections[0].text({ session: { id: 'x' } })
ok(t2b.length <= 1000 && t2b.includes('总字数预算已截断'), '总预算 maxTotalChars=1000 截断且不超限', String(t2b.length))
const g2 = await api(ctx2, 'GET')
ok(g2.json.injection.truncated === true && g2.json.maxTotalChars === 1000, 'GET 状态如实报 truncated=true')
ok(g2.json.guide.updatedAt && g2.json.guide.chars > 0, 'updatedAt 与 chars 有效')

// 14. enabled=false：整插件不注入
const dataDir3 = join(base, 'data-disabled')
mkdirSync(dataDir3, { recursive: true })
const ctx3 = makeCtx()
apply(ctx3, { dataDir: dataDir3, enabled: false })
await api(ctx3, 'POST', { action: 'save_guide', text: '即使配置了也不应该注入' })
const t3 = ctx3.sections[0].text({ session: { id: 'x' } })
ok(t3 === '', 'enabled=false：即使主指导已保存也不注入')
const g3 = await api(ctx3, 'GET')
ok(g3.json.enabled === false && g3.json.injection.active === false && g3.json.injection.chars === 0, 'enabled=false 状态如实')

// 15. save_guide 去掉 UNSET 标记、清空/默认文本不注入；超长拒绝
r = await api(ctx, 'POST', { action: 'save_guide', text: '<!-- DSH_ALWAYS_GUIDE_UNSET -->\n内容带标记' })
ok(r.json.ok === true && !r.json.state.guide.text.includes('DSH_ALWAYS_GUIDE_UNSET') && r.json.state.guide.set === true, 'save_guide 自动去除 UNSET 标记并视为已配置')
r = await api(ctx, 'POST', { action: 'save_guide', text: '   ' })
ok(r.json.ok === true && r.json.state.guide.set === false && r.json.state.guide.text.trim() === '', '清空主指导后 guide.set=false（主指导不再注入；外部源仍照常）')
r = await api(ctx, 'POST', { action: 'save_guide', text: 'x'.repeat(50001) })
ok(r.code === 400 && r.json.ok === false && /上限/.test(r.json.error || ''), '主指导超长被拒绝')
// 写回有效主指导，检查 _inject.log 出现 RENDER、_plugin_heartbeat.log 出现 APPLY/SAVE
await api(ctx, 'POST', { action: 'save_guide', text: '最后留一份有效主指导' })
render('session-final')
const injLog = readFileSync(join(dataDir, '_inject.log'), 'utf8')
ok(/RENDER sid=session-final/.test(injLog), '_inject.log 有本轮 RENDER 记录')
const beatLog = readFileSync(join(dataDir, '_plugin_heartbeat.log'), 'utf8')
ok(/APPLY version=0\.1\.1/.test(beatLog) && /SAVE guide/.test(beatLog) && /OK prompt section/.test(beatLog), '_plugin_heartbeat.log 有 APPLY/SAVE/OK prompt section 记录')

// 16. 环境变量不污染：包内不写个人路径（静态扫描）
const pkgSrc = readFileSync(join(process.cwd(), 'package.json'), 'utf8') + readFileSync(join(process.cwd(), 'index.js'), 'utf8')
ok(!/C:\\Users\\50729|\\\\50729/.test(pkgSrc) && !pkgSrc.includes('session-cb08307a'), '包源码不含本机个人路径/会话 id')

console.log(`\n===== dsh-always-guide smoke: PASS ${pass} / FAIL ${fail} =====`)
console.log('临时目录（保留不删）：' + base)
if (fail) { console.log('FAILURES:\n' + failures.join('\n')); process.exit(1) }
