// Standalone attack-surface graph: renders the current `.senpai/` engagement
// (assets + findings, already-structured data) as one self-contained,
// orbiting 3D scene in a single HTML page — no server, no build step, no
// dependency, no 3D library (a hand-written perspective projection over a
// <canvas>, plus one CSS 3D wireframe sphere at the true origin). `senpai
// graph` in senpai.mjs is the only caller.
//
// Idea credit: the AI pentest agent EVA (github.com/arcangelo7/EVA, MIT)
// renders a similar node/edge attack map, but builds it by regex-mining an
// LLM chat session transcript for IPs/users/CVEs (a heuristic guess over
// free text). This version builds the same kind of map from data that was
// already entered for exactly this purpose — `.senpai/assets.json` and
// `.senpai/findings.json` — so every node is a real record, not a guess, and
// nothing here parses chat text or depends on any LLM. No EVA source is
// reused; this file's node/edge model and renderer are original.

/** @param {{name:string}} engagement @param {any[]} assets @param {any[]} findings */
export function buildGraph(engagement, assets, findings) {
  const nodes = [], edges = []
  const seen = new Set()
  const addNode = (id, label, type, detail = '') => {
    if (seen.has(id)) return
    seen.add(id)
    nodes.push({ id, label, type, detail })
  }
  const addEdge = (source, target, label) => edges.push({ id: `${source}->${target}:${label}`, source, target, label })

  const engagementId = 'engagement'
  addNode(engagementId, engagement?.name || 'Engagement', 'engagement', engagement?.scope?.join(', ') || '')

  for (const a of assets) {
    const id = `asset:${a.id}`
    addNode(id, `${a.id} ${a.value}`, a.kind === 'host' ? 'host' : 'asset', [a.kind, ...(a.tags || [])].join(', '))
    addEdge(a.parent ? `asset:${a.parent}` : engagementId, id, a.parent ? 'contains' : 'discovered')
  }

  for (const f of findings) {
    const id = `finding:${f.id}`
    addNode(id, `${f.id} ${f.title}`, `finding-${f.severity}`, `${f.severity}/${f.status}${f.cwe ? ` · ${f.cwe}` : ''}`)
    addEdge(f.assetId ? `asset:${f.assetId}` : engagementId, id, 'finding-on')
  }

  return { meta: { engagement: engagement?.name || '', generatedAt: new Date().toISOString(), nodeCount: nodes.length, edgeCount: edges.length }, nodes, edges }
}

// Palette: the exact CSS custom properties Senpai's own dashboard defines
// (`tools/senpai/dashboard.mjs`, :root block) — reused as-is so this page
// never introduces a color the rest of the toolkit doesn't already use.
const TYPE_COLORS = {
  engagement: '#f97316', host: '#f4f4f5', asset: '#a1a1aa',
  'finding-critical': '#ef4444', 'finding-high': '#f97316', 'finding-medium': '#f5b324',
  'finding-low': '#3b82f6', 'finding-info': '#94a3b8',
}

/** @param {ReturnType<typeof buildGraph>} graph */
export function renderGraphHtml(graph) {
  const json = JSON.stringify(graph)
  const colors = JSON.stringify(TYPE_COLORS)
  const sevCount = (sev) => graph.nodes.filter(n => n.type === 'finding-' + sev).length
  const chips = ['critical', 'high', 'medium', 'low', 'info'].map(s => `<div class="chip"><span class="dot" style="background:${TYPE_COLORS['finding-' + s]}"></span>${s}<b>${sevCount(s)}</b></div>`).join('')
  const legend = Object.entries({ Engagement: 'engagement', Host: 'host', Asset: 'asset', 'Finding · critical': 'finding-critical', 'Finding · high': 'finding-high', 'Finding · medium': 'finding-medium', 'Finding · low': 'finding-low', 'Finding · info': 'finding-info' })
    .map(([label, type]) => `<div class="lg-row"><span class="sw" style="background:${TYPE_COLORS[type]}"></span>${label}</div>`).join('')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Senpai Attack Surface Graph</title>
<style>
  :root{--bg:#0b0b0d;--l1:#101013;--l2:#15151a;--l3:#1c1c22;--line:rgba(255,255,255,.1);--tx:#f4f4f5;--mut:#a1a1aa;--or:#f97316}
  *{box-sizing:border-box}
  html,body{margin:0;height:100%}
  body{background:var(--bg);color:var(--tx);font:14px/1.5 Inter,system-ui,Segoe UI,Roboto,sans-serif;overflow:hidden}
  body{background:radial-gradient(1100px 480px at 55% -140px,rgba(249,115,22,.14),transparent 70%),var(--bg)}
  header{display:flex;align-items:center;gap:16px;padding:16px 22px;border-bottom:1px solid var(--line);background:rgba(11,11,13,.82);backdrop-filter:blur(10px);position:relative;z-index:5}
  .brand{display:flex;align-items:center;gap:10px}
  .mark{width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,var(--or),#fb923c);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;color:#0b0b0d;box-shadow:0 0 0 1px rgba(249,115,22,.4),0 6px 18px -6px rgba(249,115,22,.6)}
  .title{font-weight:700;font-size:15px;letter-spacing:.01em}
  .sub{color:var(--mut);font-size:11.5px;text-transform:uppercase;letter-spacing:.08em}
  .sp{flex:1}
  .chips{display:flex;gap:8px}
  .chip{display:flex;align-items:center;gap:6px;background:var(--l1);border:1px solid var(--line);border-radius:999px;padding:5px 11px 5px 9px;font-size:11.5px;color:var(--mut);text-transform:uppercase;letter-spacing:.05em}
  .chip b{color:var(--tx);font-size:13px;margin-left:2px}
  .dot{width:7px;height:7px;border-radius:50%;display:inline-block}
  .layout{display:grid;grid-template-columns:1fr 300px;height:calc(100vh - 67px)}
  .stage{position:relative;overflow:hidden;background:radial-gradient(900px 700px at 50% 50%,rgba(249,115,22,.07),transparent 65%)}
  canvas#map{width:100%;height:100%;display:block;cursor:grab}
  canvas#map.panning{cursor:grabbing}
  .toolbar{position:absolute;left:16px;bottom:16px;display:flex;gap:6px;z-index:4}
  .tbtn{width:34px;height:34px;border-radius:10px;background:var(--l1);border:1px solid var(--line);color:var(--tx);display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:16px;user-select:none}
  .tbtn:hover{border-color:rgba(249,115,22,.5);color:var(--or)}
  .hint{position:absolute;right:16px;bottom:16px;color:var(--mut);font-size:11px;background:rgba(11,11,13,.7);border:1px solid var(--line);border-radius:10px;padding:6px 10px;z-index:4}
  aside{border-left:1px solid var(--line);padding:16px;background:var(--l1);overflow:auto}
  .srch{width:100%;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:9px 11px;color:var(--tx);font-size:13px;margin-bottom:14px}
  .srch:focus{outline:none;border-color:rgba(249,115,22,.5)}
  .card{background:var(--l2);border:1px solid var(--line);border-radius:14px;padding:13px 14px;margin-bottom:12px}
  .label{font-size:10.5px;color:var(--mut);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px}
  .sel-title{font-weight:700;font-size:14px;margin-bottom:2px}
  .sel-type{display:inline-block;font-size:10.5px;color:var(--mut);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px}
  .sel-detail{color:var(--mut);font-size:12.5px;line-height:1.6;word-break:break-word}
  .lg-row{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--mut);padding:3px 0}
  .sw{width:10px;height:10px;border-radius:50%;flex:none}
  ::selection{background:rgba(249,115,22,.35)}

  /* Central engagement "core": a wireframe sphere built from rotated meridian
     rings (CSS 3D transforms, preserve-3d) plus a pulsing glow — original
     CSS, built fresh for this page, no external 3D library, no dependency.
     It sits at the true (0,0,0) origin of the scene's 3D space, which a
     rotation about the origin never moves, so this one element never needs
     per-frame repositioning — only its own zoom-driven scale updates. */
  .core-abs{position:absolute;left:50%;top:50%;width:150px;height:150px;margin:-75px 0 0 -75px;pointer-events:none;z-index:2;transition:transform .12s ease-out}
  .core-persp{width:100%;height:100%;display:flex;align-items:center;justify-content:center;perspective:420px}
  .core-glow{position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle at 38% 32%,rgba(255,200,140,.9),rgba(249,115,22,.55) 45%,rgba(249,115,22,0) 72%);animation:core-pulse 3.2s ease-in-out infinite}
  .core-sphere{position:relative;width:62%;height:62%;transform-style:preserve-3d;animation:core-spin 14s linear infinite}
  .core-ring{position:absolute;inset:0;border-radius:50%;border:1.5px solid rgba(249,115,22,.55)}
  .core-ring:nth-child(1){transform:rotateY(0deg)}
  .core-ring:nth-child(2){transform:rotateY(60deg)}
  .core-ring:nth-child(3){transform:rotateY(120deg)}
  .core-ring:nth-child(4){transform:rotateX(70deg)}
  .core-solid{position:absolute;inset:18%;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff7ed,var(--or) 55%,#9a3412 100%);box-shadow:0 0 22px 4px rgba(249,115,22,.65)}
  .core-label{position:absolute;top:100%;left:50%;transform:translateX(-50%);margin-top:6px;font-size:11.5px;font-weight:600;white-space:nowrap;background:rgba(11,11,13,.82);padding:3px 8px;border-radius:6px}
  @keyframes core-spin{from{transform:rotateY(0)}to{transform:rotateY(360deg)}}
  @keyframes core-pulse{0%,100%{opacity:.55;transform:scale(1)}50%{opacity:.9;transform:scale(1.12)}}
</style></head>
<body>
<header>
  <div class="brand"><div class="mark">S</div><div><div class="title">Senpai — Attack Surface Graph</div><div class="sub" id="meta">loading…</div></div></div>
  <div class="sp"></div>
  <div class="chips">${chips}</div>
</header>
<div class="layout">
  <div class="stage" id="stage">
    <canvas id="map"></canvas>
    <div class="core-abs" id="core">
      <div class="core-persp">
        <div class="core-glow"></div>
        <div class="core-sphere"><div class="core-ring"></div><div class="core-ring"></div><div class="core-ring"></div><div class="core-ring"></div><div class="core-solid"></div></div>
      </div>
      <div class="core-label" id="core-label"></div>
    </div>
    <div class="toolbar">
      <div class="tbtn" id="zin" title="Zoom in">+</div>
      <div class="tbtn" id="zout" title="Zoom out">&minus;</div>
      <div class="tbtn" id="zfit" title="Reset view">&#9723;</div>
      <div class="tbtn" id="zspin" title="Pause/resume rotation">&#10074;&#10074;</div>
    </div>
    <div class="hint">Drag to orbit · wheel to zoom · click a node</div>
  </div>
  <aside>
    <input class="srch" id="search" placeholder="Filter nodes (id, title, type)…" autocomplete="off">
    <div class="card">
      <div class="label">Selection</div>
      <div id="sel-title" class="sel-title">None</div>
      <div id="sel-type" class="sel-type"></div>
      <div id="sel-detail" class="sel-detail">Click a node to inspect it.</div>
    </div>
    <div class="card">
      <div class="label">Legend</div>
      ${legend}
    </div>
  </aside>
</div>
<script>
// A hand-written perspective-projection 3D scene (rotation matrices +
// painter's-algorithm depth sort over a 2D canvas) — no three.js, no WebGL,
// no external 3D library, consistent with this toolkit's zero-dependency
// design. Every non-engagement node sits on a Fibonacci sphere shell around
// the true 3D origin, where the engagement's own CSS wireframe sphere
// (#core, positioned absolutely, see the stylesheet above) always lives —
// a rotation about the origin never moves the origin itself, so that one
// element needs no per-frame repositioning, only a zoom-driven CSS scale.
const graph = ${json}, colors = ${colors}
const stage = document.getElementById('stage'), canvas = document.getElementById('map'), ctx = canvas.getContext('2d')
const core = document.getElementById('core'), coreLabel = document.getElementById('core-label')
document.getElementById('meta').textContent = (graph.meta.engagement || 'Engagement') + ' · ' + graph.meta.nodeCount + ' nodes, ' + graph.meta.edgeCount + ' edges'

const RADIUS = { engagement: 0, host: 7, asset: 5.5, 'finding-critical': 8, 'finding-high': 7.5, 'finding-medium': 6.5, 'finding-low': 6, 'finding-info': 5.5 }
const shell = graph.nodes.filter(n => n.type !== 'engagement')
const engagementNode = graph.nodes.find(n => n.type === 'engagement')
coreLabel.textContent = engagementNode ? engagementNode.label : ''

// ---- Fibonacci-sphere placement: evenly spread points on a sphere shell ----
const SHELL_R = 230
const point3 = new Map()
if (engagementNode) point3.set(engagementNode.id, { x: 0, y: 0, z: 0 })
const golden = Math.PI * (3 - Math.sqrt(5))
shell.forEach((n, i) => {
  const t = shell.length > 1 ? i / (shell.length - 1) : 0
  const y = 1 - t * 2
  const rad = Math.sqrt(Math.max(0, 1 - y * y))
  const theta = golden * i
  point3.set(n.id, { x: Math.cos(theta) * rad * SHELL_R, y: y * SHELL_R, z: Math.sin(theta) * rad * SHELL_R })
})

let yaw = 0, pitch = 0.18, autoSpin = true, zoom = 1
let dragging = false, lastX = 0, lastY = 0
let selectedId = null, filterText = ''
const FOCAL = 460

function rotated(p) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw)
  let x = p.x * cy - p.z * sy, z = p.x * sy + p.z * cy
  const cp = Math.cos(pitch), sp = Math.sin(pitch)
  const y = p.y * cp - z * sp
  z = p.y * sp + z * cp
  return { x, y, z }
}

function resize() {
  const rect = stage.getBoundingClientRect()
  canvas.width = rect.width * devicePixelRatio; canvas.height = rect.height * devicePixelRatio
  canvas.style.width = rect.width + 'px'; canvas.style.height = rect.height + 'px'
}
new ResizeObserver(resize).observe(stage)
resize()

function matches(n) {
  if (!filterText) return true
  return (n.id + ' ' + n.label + ' ' + n.type + ' ' + n.detail).toLowerCase().includes(filterText)
}

let projected = []
function frame() {
  if (autoSpin && !dragging) yaw += 0.0022
  const w = canvas.width / devicePixelRatio, h = canvas.height / devicePixelRatio
  const cx = w / 2, cy = h / 2
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
  ctx.clearRect(0, 0, w, h)

  projected = shell.map(n => {
    const r3 = rotated(point3.get(n.id))
    const persp = FOCAL / (FOCAL + r3.z)
    return { n, sx: cx + r3.x * persp * zoom, sy: cy + r3.y * persp * zoom, scale: persp * zoom, z: r3.z }
  })
  const byId = new Map(projected.map(p => [p.n.id, p]))

  // edges: engagement end is always screen-center (origin never moves)
  for (const e of graph.edges) {
    const target = byId.get(e.target) || byId.get(e.source)
    const other = e.source === (engagementNode && engagementNode.id) ? byId.get(e.target)
      : e.target === (engagementNode && engagementNode.id) ? byId.get(e.source) : null
    let ax, ay, bx, by, depth
    if (other) { ax = cx; ay = cy; bx = other.sx; by = other.sy; depth = other.z }
    else {
      const a = byId.get(e.source), b = byId.get(e.target)
      if (!a || !b) continue
      ax = a.sx; ay = a.sy; bx = b.sx; by = b.sy; depth = (a.z + b.z) / 2
    }
    const lit = selectedId && (e.source === selectedId || e.target === selectedId)
    const op = lit ? 0.9 : Math.max(0.06, 0.32 * (1 - depth / (SHELL_R * 1.4)))
    ctx.strokeStyle = lit ? 'rgba(249,115,22,' + op + ')' : 'rgba(161,161,170,' + op + ')'
    ctx.lineWidth = lit ? 1.6 : 1
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke()
  }

  // nodes: painter's algorithm, farthest first
  projected.sort((a, b) => a.z - b.z)
  for (const p of projected) {
    const n = p.n, show = matches(n)
    const r = (RADIUS[n.type] || 6) * Math.max(0.35, p.scale)
    const alpha = show ? Math.max(0.35, Math.min(1, p.scale)) : 0.08
    ctx.globalAlpha = alpha
    ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2)
    ctx.fillStyle = colors[n.type] || '#94a3b8'
    ctx.fill()
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.stroke()
    if (n.id === selectedId) {
      ctx.globalAlpha = 1
      ctx.beginPath(); ctx.arc(p.sx, p.sy, r + 5, 0, Math.PI * 2)
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke()
    }
    if (p.scale > 0.62 && show) {
      ctx.globalAlpha = Math.min(1, p.scale)
      const text = n.label.length > 30 ? n.label.slice(0, 29) + '…' : n.label
      ctx.font = (11 * Math.max(0.75, p.scale)) + 'px Inter, system-ui, sans-serif'
      const tw = ctx.measureText(text).width
      ctx.fillStyle = 'rgba(11,11,13,.8)'
      ctx.fillRect(p.sx + r + 5, p.sy - 8, tw + 8, 15)
      ctx.fillStyle = '#f4f4f5'
      ctx.fillText(text, p.sx + r + 9, p.sy + 3)
    }
  }
  ctx.globalAlpha = 1
  core.style.transform = 'scale(' + zoom + ')'
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

function pick(mx, my) {
  let best = null, bestD = 18
  for (const p of projected) {
    const d = Math.hypot(p.sx - mx, p.sy - my)
    if (d < bestD) { bestD = d; best = p.n }
  }
  return best
}

canvas.addEventListener('mousedown', ev => { dragging = true; canvas.classList.add('panning'); lastX = ev.clientX; lastY = ev.clientY })
window.addEventListener('mouseup', ev => {
  canvas.classList.remove('panning')
  if (dragging && Math.abs(ev.clientX - lastX) < 3 && Math.abs(ev.clientY - lastY) < 3) {
    const rect = canvas.getBoundingClientRect()
    const hit = pick(ev.clientX - rect.left, ev.clientY - rect.top)
    if (hit) {
      selectedId = hit.id
      document.getElementById('sel-title').textContent = hit.label
      document.getElementById('sel-type').textContent = hit.type
      document.getElementById('sel-detail').textContent = hit.detail || 'No details'
    }
  }
  dragging = false
})
window.addEventListener('mousemove', ev => {
  if (!dragging) return
  yaw += (ev.clientX - lastX) * 0.006
  pitch = Math.max(-1.3, Math.min(1.3, pitch + (ev.clientY - lastY) * 0.006))
  lastX = ev.clientX; lastY = ev.clientY
})
canvas.addEventListener('wheel', ev => { ev.preventDefault(); zoom = Math.max(0.35, Math.min(3, zoom * (ev.deltaY < 0 ? 1.08 : 0.92))) }, { passive: false })
document.getElementById('zin').addEventListener('click', () => { zoom = Math.min(3, zoom * 1.2) })
document.getElementById('zout').addEventListener('click', () => { zoom = Math.max(0.35, zoom * 0.83) })
document.getElementById('zfit').addEventListener('click', () => { zoom = 1; yaw = 0; pitch = 0.18 })
document.getElementById('zspin').addEventListener('click', () => { autoSpin = !autoSpin })
document.getElementById('search').addEventListener('input', ev => { filterText = ev.target.value.trim().toLowerCase() })
</script>
</body></html>`
}
