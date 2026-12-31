// dsh-always-guide — 全对话常驻指导（Client 端：对话底部「🧭 常驻指导」编辑入口，默认收起）
window.__ModuleLoader__.load({
  id: 'dsh-always-guide',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState } = React

    function apiUrl() {
      try {
        const u = new URL('dsh-always-guide/api', document.baseURI)
        return u.pathname + u.search
      } catch { return '/dsh-always-guide/api' }
    }
    async function apiGet() {
      const r = await fetch(apiUrl(), { cache: 'no-store', credentials: 'same-origin' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok && !j.error) throw new Error('HTTP ' + r.status)
      return j
    }
    async function apiPost(body) {
      const r = await fetch(apiUrl(), { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok && !j.error) throw new Error('HTTP ' + r.status)
      return j
    }

    const CSS = `
div:has(> div > div > .ag-root){flex-wrap:wrap !important;}
.ag-root{width:100%;flex:0 0 100%;min-width:0;box-sizing:border-box;padding:4px 10px 5px;font-size:12px;line-height:1.5;color:#374151;position:relative;z-index:30;isolation:isolate;background:transparent;}
.ag-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.ag-toggle{border:1px solid #d1d5db;background:#ffffff;color:#374151;border-radius:7px;padding:1px 9px;font-size:12px;cursor:pointer;line-height:1.8;}
.ag-toggle:hover,.ag-toggle.on{border-color:#0d9488;color:#0f766e;background:#f0fdfa;}
.ag-meta{font-size:11px;color:#6b7280;}
.ag-msg{font-size:11px;color:#0f766e;margin-left:auto;}
.ag-msg.err{color:#b91c1c;}
.ag-panel{flex:0 0 100%;border:1px solid #e5e7eb;border-radius:12px;margin:4px 0 2px;padding:8px 10px 10px;background:#ffffff;color:#111827;max-height:62vh;overflow:auto;box-shadow:0 1px 3px rgba(15,23,42,.06);}
.ag-tabs{display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap;}
.ag-tab{border:1px solid #d1d5db;background:#ffffff;color:#374151;border-radius:7px;padding:1px 10px;font-size:11px;cursor:pointer;}
.ag-tab.on{border-color:#0d9488;color:#0f766e;background:#f0fdfa;font-weight:600;}
.ag-tip{font-size:11px;color:#6b7280;margin:2px 0 6px;word-break:break-all;}
.ag-ta{width:100%;min-height:220px;box-sizing:border-box;resize:vertical;background:#ffffff;color:#111827;border:1px solid #d1d5db;border-radius:8px;padding:8px;font-size:12px;line-height:1.55;font-family:Consolas,Menlo,monospace;white-space:pre-wrap;}
.ag-actions{display:flex;align-items:center;gap:6px;margin-top:6px;flex-wrap:wrap;}
.ag-btn{border:1px solid #d1d5db;background:#ffffff;color:#374151;border-radius:7px;padding:2px 10px;font-size:11px;cursor:pointer;}
.ag-btn:hover{border-color:#0d9488;color:#0f766e;}
.ag-btn.primary{border-color:#0d9488;color:#0f766e;background:#f0fdfa;}
.ag-btn.danger{border-color:#fca5a5;color:#b91c1c;background:#fef2f2;}
.ag-btn:disabled{opacity:.45;cursor:not-allowed;}
.ag-dirty{font-size:11px;color:#b45309;}
.ag-src{border:1px solid #e5e7eb;border-radius:9px;padding:6px 8px;margin:5px 0;background:#fafafa;}
.ag-src-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
.ag-src-title{font-weight:600;font-size:12px;color:#111827;}
.ag-chip{border-radius:8px;padding:0 7px;font-size:10px;line-height:1.8;border:1px solid #d1d5db;color:#6b7280;background:#ffffff;white-space:nowrap;}
.ag-chip.ok{border-color:#5eead4;color:#0f766e;background:#f0fdfa;}
.ag-chip.warn{border-color:#fcd34d;color:#b45309;background:#fffbeb;}
.ag-chip.bad{border-color:#fca5a5;color:#b91c1c;background:#fef2f2;}
.ag-src-path{font-size:10px;color:#6b7280;word-break:break-all;margin-top:2px;}
.ag-src-prev{font-size:11px;color:#4b5563;margin-top:3px;white-space:pre-wrap;word-break:break-word;max-height:54px;overflow:hidden;}
.ag-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:4px 0;}
.ag-label{font-size:11px;color:#4b5563;flex:0 0 86px;}
.ag-input{flex:1;min-width:160px;background:#ffffff;color:#111827;border:1px solid #d1d5db;border-radius:7px;padding:3px 7px;font-size:11px;box-sizing:border-box;}
.ag-input.short{flex:0 0 90px;min-width:70px;}
.ag-form{border-top:1px dashed #e5e7eb;margin-top:8px;padding-top:6px;}
.ag-form-title{font-size:11px;font-weight:600;color:#0f766e;margin-bottom:2px;}
.ag-empty{font-size:11px;color:#6b7280;padding:6px 0;}
.ag-note{font-size:10px;color:#9ca3af;margin-top:6px;}
`

    function emptyForm() { return { mode: 'add', id: '', title: '', path: '', startMarker: '', endMarker: '', maxChars: '6000', enabled: true } }
    const STATUS_LABEL = { ok: '正常', missing: '读取失败', 'markers-missing': '标记区间缺失', empty: '源文件为空', disabled: '已停用' }
    function statusClass(s) { return s === 'ok' ? 'ok' : (s === 'disabled' ? '' : (s === 'empty' || s === 'markers-missing' || s === 'missing' ? 'bad' : 'warn')) }

    function AlwaysGuideDock(props) {
      const [open, setOpen] = useState(false)
      const [tab, setTab] = useState('guide')
      const [state, setState] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [msgErr, setMsgErr] = useState(false)
      const [guideText, setGuideText] = useState('')
      const [guideDirty, setGuideDirty] = useState(false)
      const [form, setForm] = useState(emptyForm())
      const [formOpen, setFormOpen] = useState(false)

      const flash = (t, isErr) => { setMsg(t || ''); setMsgErr(!!isErr) }

      async function load(resetGuide, resetForm) {
        try {
          setBusy(true)
          const j = await apiGet()
          if (j && j.ok !== false) {
            setState(j)
            if (resetGuide) { setGuideText((j.guide && j.guide.text) || ''); setGuideDirty(false) }
            if (resetForm) { setForm(emptyForm()); setFormOpen(false) }
            return j
          }
          flash(j && j.error ? j.error : '读取失败', true)
        } catch (e) { flash('读取失败：' + String(e && e.message || e), true) }
        finally { setBusy(false) }
        return null
      }
      function toggleOpen() {
        const nxt = !open
        setOpen(nxt)
        if (nxt) { load(true, false); flash('') }
      }
      function switchTab(id) { setTab(id); if (state) load(false, false) }

      async function post(body, okMsg, opts) {
        try {
          setBusy(true)
          const r = await apiPost(body)
          if (!r || r.ok === false) { flash((r && r.error) || '操作失败', true); return null }
          if (r.state) setState(r.state)
          flash(typeof okMsg === 'function' ? okMsg(r) : okMsg, false)
          if (opts && opts.resetGuide && r.state) { setGuideText((r.state.guide && r.state.guide.text) || ''); setGuideDirty(false) }
          return r
        } catch (e) { flash('操作失败：' + String(e && e.message || e), true); return null }
        finally { setBusy(false) }
      }

      const saveGuide = () => post({ action: 'save_guide', text: guideText },
        (r) => r.state && r.state.guide && r.state.guide.set ? '已保存主指导（下一轮对话请求即生效，所有对话共享）' : '已保存；当前仍为默认模板/空内容，暂不注入',
        { resetGuide: true })
      const reload = () => { load(true, false).then((j) => { if (j) flash('已重新读取当前磁盘内容') }) }

      const toggleSource = (s) => post({ action: 'toggle_source', id: s.id, enabled: !s.enabled }, !s.enabled ? '已启用该注入源（下一轮生效）' : '已停用该注入源（下一轮生效）')
      const removeSource = (s) => post({ action: 'remove_source', id: s.id }, '已移出配置（只改配置，不删除你的源文件）')
      function editSource(s) {
        setForm({ mode: 'edit', id: s.id, title: s.title, path: s.path, startMarker: s.startMarker || '', endMarker: s.endMarker || '', maxChars: String(s.maxChars || 6000), enabled: s.enabled !== false })
        setFormOpen(true)
      }
      function openAdd() { setForm(emptyForm()); setFormOpen(true) }
      async function submitForm() {
        const src = {
          title: form.title, path: form.path, startMarker: form.startMarker, endMarker: form.endMarker,
          maxChars: Number(form.maxChars) || 6000, enabled: !!form.enabled,
        }
        if (form.mode === 'edit') src.id = form.id
        else if (form.id) src.id = form.id
        const action = form.mode === 'edit' ? 'update_source' : 'add_source'
        const r = await post({ action, source: src }, form.mode === 'edit' ? '已保存注入源设置（下一轮生效）' : '已添加注入源（下一轮生效）')
        if (r) { setForm(emptyForm()); setFormOpen(false) }
      }
      const setF = (k, v) => setForm((f) => Object.assign({}, f, { [k]: v }))

      let metaText = ''
      if (state) {
        const on = (state.sources || []).filter((s) => s.enabled).length
        metaText = `主指导${state.guide && state.guide.set ? '已配置' : '未配置'} ｜ 源 ${(state.sources || []).length} 个（启用 ${on}） ｜ 本次注入 ${(state.injection && state.injection.chars) || 0} 字`
      }

      const bar = h('div', { className: 'ag-bar' },
        h('button', { className: 'ag-toggle' + (open ? ' on' : ''), title: '展开/收起：全对话常驻指导（每轮自动注入）', onClick: toggleOpen }, '🧭 常驻指导'),
        metaText ? h('span', { className: 'ag-meta' }, metaText) : null,
        msg ? h('span', { className: 'ag-msg' + (msgErr ? ' err' : '') }, msg) : null
      )

      let panel = null
      if (open) {
        const tabs = h('div', { className: 'ag-tabs' },
          h('button', { className: 'ag-tab' + (tab === 'guide' ? ' on' : ''), onClick: () => switchTab('guide') }, '主指导'),
          h('button', { className: 'ag-tab' + (tab === 'sources' ? ' on' : ''), onClick: () => switchTab('sources') }, '外部注入源'),
          h('button', { className: 'ag-btn', disabled: busy, style: { marginLeft: 'auto' }, onClick: () => load(true, true).then((j) => { if (j) flash('已重新读取') }) }, '重新读取')
        )
        let body = null
        if (!state) {
          body = h('div', { className: 'ag-empty' }, busy ? '读取中…' : '暂无数据，点「重新读取」重试')
        } else if (tab === 'guide') {
          const g = state.guide || {}
          body = h('div', null,
            h('div', { className: 'ag-tip' }, '对所有对话（含子会话）生效：每轮模型请求都会携带这份指导。未配置（默认模板/空）时不注入。保存后下一轮生效；写入前自动备份到 backups/。'),
            h('textarea', {
              className: 'ag-ta', value: guideText, spellCheck: false,
              placeholder: '在这里填写你希望每个对话、每一轮都自动加载的长期指导……',
              onChange: (e) => { setGuideText(e.target.value); setGuideDirty(true) },
            }),
            h('div', { className: 'ag-actions' },
              h('button', { className: 'ag-btn primary', disabled: busy || !guideDirty, onClick: saveGuide }, '保存主指导'),
              h('button', { className: 'ag-btn', disabled: busy || !guideDirty, onClick: () => { setGuideText(g.text || ''); setGuideDirty(false); flash('已恢复为上次读入的内容') } }, '放弃修改'),
              guideDirty ? h('span', { className: 'ag-dirty' }, '● 未保存') : null,
              h('span', { className: 'ag-note', style: { marginLeft: 'auto' } }, `${g.chars || 0} 字符 ｜ ${g.set ? '已配置' : '未配置（不注入）'} ｜ 更新 ${g.updatedAt || '—'}`)
            )
          )
        } else {
          const sources = state.sources || []
          const list = sources.length
            ? sources.map((s) => h('div', { key: s.id, className: 'ag-src' },
                h('div', { className: 'ag-src-top' },
                  h('span', { className: 'ag-src-title' }, s.title || '(未命名)'),
                  h('span', { className: 'ag-chip ' + statusClass(s.status) }, STATUS_LABEL[s.status] || s.status),
                  h('span', { className: 'ag-chip' }, `${s.chars || 0} 字符`),
                  h('span', { className: 'ag-chip' }, `预算 ${s.maxChars}`),
                  h('span', { style: { marginLeft: 'auto', display: 'inline-flex', gap: '4px', flexWrap: 'wrap' } },
                    h('button', { className: 'ag-btn', disabled: busy, onClick: () => toggleSource(s) }, s.enabled ? '停用' : '启用'),
                    h('button', { className: 'ag-btn', disabled: busy, onClick: () => editSource(s) }, '编辑'),
                    h('button', { className: 'ag-btn danger', disabled: busy, onClick: () => removeSource(s) }, '移出配置')
                  )
                ),
                h('div', { className: 'ag-src-path' }, s.path + (s.startMarker || s.endMarker ? ` ｜ 标记：${s.startMarker || '（文件头）'} → ${s.endMarker || '（文件尾）'}` : ' ｜ 未设标记：整文件注入')),
                s.error ? h('div', { className: 'ag-src-path', style: { color: '#b91c1c' } }, '状态说明：' + s.error) : null,
                s.preview ? h('div', { className: 'ag-src-prev' }, s.preview) : null
              ))
            : h('div', { className: 'ag-empty' }, '还没有外部注入源。主指导之外，你可以把长期方法论/规范放进自己的真源文件，用标记区间引用它（不复制内容，改源即生效）。')

          const formEl = formOpen ? h('div', { className: 'ag-form' },
            h('div', { className: 'ag-form-title' }, form.mode === 'edit' ? `编辑注入源（${form.id}）` : '新增注入源'),
            h('div', { className: 'ag-row' }, h('span', { className: 'ag-label' }, '标题'), h('input', { className: 'ag-input', value: form.title, placeholder: '例如：通用方法论 · 全对话常驻（≤80字）', onChange: (e) => setF('title', e.target.value) })),
            h('div', { className: 'ag-row' }, h('span', { className: 'ag-label' }, '源文件路径'), h('input', { className: 'ag-input', value: form.path, placeholder: '例如：C:\\docs\\methodology.md（支持 ~/ 开头；相对路径相对数据目录）', onChange: (e) => setF('path', e.target.value) })),
            h('div', { className: 'ag-row' }, h('span', { className: 'ag-label' }, '起始标记'), h('input', { className: 'ag-input', value: form.startMarker, placeholder: '可选：只注入该标记之后的内容（如 <!-- MY-RULES:START -->）', onChange: (e) => setF('startMarker', e.target.value) })),
            h('div', { className: 'ag-row' }, h('span', { className: 'ag-label' }, '结束标记'), h('input', { className: 'ag-input', value: form.endMarker, placeholder: '可选：只注入该标记之前的内容（如 <!-- MY-RULES:END -->）', onChange: (e) => setF('endMarker', e.target.value) })),
            h('div', { className: 'ag-row' },
              h('span', { className: 'ag-label' }, '单源预算'), h('input', { className: 'ag-input short', type: 'number', min: 200, max: 12000, value: form.maxChars, onChange: (e) => setF('maxChars', e.target.value) }),
              h('span', { className: 'ag-chip' }, '字符，200–12000'),
              h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', marginLeft: 'auto' } }, h('input', { type: 'checkbox', checked: !!form.enabled, onChange: (e) => setF('enabled', e.target.checked) }), '启用')
            ),
            h('div', { className: 'ag-actions' },
              h('button', { className: 'ag-btn primary', disabled: busy, onClick: submitForm }, form.mode === 'edit' ? '保存修改' : '添加注入源'),
              h('button', { className: 'ag-btn', disabled: busy, onClick: () => { setFormOpen(false); setForm(emptyForm()) } }, '取消')
            )
          ) : null

          body = h('div', null,
            h('div', { className: 'ag-tip' }, `每个对话每一轮实时读取（不复制内容）：改了源文件，下一轮即生效。${sources.length}/${state.maxSources || 20} 个；缺文件/缺标记会在系统提示里显式写「未注入」，不会假装成功。`),
            list,
            formOpen ? formEl : h('div', { className: 'ag-actions' }, h('button', { className: 'ag-btn primary', disabled: busy, onClick: openAdd }, '＋ 新增注入源')),
            h('div', { className: 'ag-note' }, `总预算上限 ${state.maxTotalChars || 0} 字符；超出按顺序截断并标注。插件${state.enabled ? '已启用' : '已禁用（配置 enabled=false，不注入）'}。`)
          )
        }
        panel = h('div', { className: 'ag-panel' }, tabs, body)
      }

      return h('div', { className: 'ag-root' + (props && props.embedded ? ' ag-embedded' : '') }, h('style', null, CSS), bar, panel)
    }

    if (typeof window !== 'undefined') {
      window.__dshAlwaysGuide = { Component: AlwaysGuideDock, version: 1 }
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'always-guide', order: 18, label: '常驻指导',
        }, (props) => h(AlwaysGuideDock, Object.assign({}, props))))
      },
    }
  },
})
