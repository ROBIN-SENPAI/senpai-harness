// Senpai live findings dashboard: a zero-dependency, read-only local web page
// that renders `.senpai/` (engagement, findings, audit log, evidence) and
// refreshes itself. Bound to 127.0.0.1 only.
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync, createReadStream } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const brandDir = resolve(here, '..', '..', 'apps', 'web', 'public', 'brand')

const readJson = (p, fallback) => {
  try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback } catch { return fallback }
}

function readAuditTail(file, limit) {
  if (!existsSync(file)) return []
  const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean)
  return lines.slice(-limit).map((l) => { try { return JSON.parse(l) } catch { return { type: 'unparsed', raw: l } } }).reverse()
}

const MIME = { '.png': 'image/png', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8' }

/**
 * Start the dashboard server.
 * @param {{ paths: Record<string,string>, port: number }} options toolkit paths and listen port.
 * @returns {Promise<import('node:http').Server>} the listening server.
 */
export function startDashboard({ paths, port }) {
  const evidenceRoot = resolve(paths.evidence)
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method !== 'GET') { res.writeHead(405).end('read-only'); return }

    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(PAGE)
      return
    }
    if (url.pathname === '/api/state') {
      const body = {
        engagement: readJson(paths.engagement, null),
        findings: readJson(paths.findings, []),
        assets: readJson(paths.assets, []),
        audit: readAuditTail(paths.audit, 40),
        generatedAt: new Date().toISOString(),
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify(body))
      return
    }
    if (url.pathname.startsWith('/brand/')) {
      const file = resolve(brandDir, basename(url.pathname))
      if (file.startsWith(brandDir + sep) && existsSync(file)) {
        res.writeHead(200, { 'content-type': MIME['.png'], 'cache-control': 'max-age=3600' })
        createReadStream(file).pipe(res)
        return
      }
    }
    if (url.pathname.startsWith('/evidence/')) {
      const name = decodeURIComponent(url.pathname.slice('/evidence/'.length))
      const file = resolve(evidenceRoot, name)
      if (file.startsWith(evidenceRoot + sep) && existsSync(file) && statSync(file).isFile()) {
        const ext = file.slice(file.lastIndexOf('.')).toLowerCase()
        res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream', 'content-disposition': `attachment; filename="${basename(file)}"` })
        createReadStream(file).pipe(res)
        return
      }
    }
    res.writeHead(404).end('not found')
  })
  return new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', () => ok(server))
  })
}

const PAGE = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Senpai Harness — Findings</title>
<link rel="icon" href="/brand/senpai-emblem.png">
<style>
:root{--bg:#0b0b0d;--l1:#101013;--l2:#15151a;--l3:#1c1c22;--line:rgba(255,255,255,.1);--tx:#f4f4f5;--mut:#a1a1aa;--or:#f97316;
--critical:#ef4444;--high:#f97316;--medium:#f5b324;--low:#3b82f6;--info:#94a3b8}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--tx);font:14px/1.5 Inter,system-ui,Segoe UI,Roboto,sans-serif}
body{min-height:100vh;background:radial-gradient(900px 420px at 50% -120px,rgba(249,115,22,.14),transparent 70%),var(--bg)}
header{display:flex;align-items:center;gap:16px;padding:18px 28px;border-bottom:1px solid var(--line);background:rgba(11,11,13,.8);backdrop-filter:blur(8px);position:sticky;top:0;z-index:5}
header img{height:44px}.title{font-weight:700;font-size:18px;letter-spacing:.01em}.sub{color:var(--mut);font-size:12px}
.sp{flex:1}.live{display:flex;align-items:center;gap:8px;color:var(--mut);font-size:12px}
.dot{width:8px;height:8px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 4px rgba(34,197,94,.15)}.dot.off{background:var(--critical);box-shadow:0 0 0 4px rgba(239,68,68,.15)}
main{max-width:1280px;margin:0 auto;padding:24px 28px 60px;display:grid;gap:20px}
.cards{display:grid;grid-template-columns:repeat(5,1fr);gap:12px}
.card{background:var(--l1);border:1px solid var(--line);border-radius:14px;padding:14px 16px;cursor:pointer;transition:.15s border-color,.15s transform}
.card:hover{border-color:rgba(249,115,22,.5)}.card.on{border-color:var(--or);background:rgba(249,115,22,.08)}
.card .n{font-size:30px;font-weight:700;line-height:1.1}.card .l{color:var(--mut);font-size:12px;text-transform:uppercase;letter-spacing:.08em;display:flex;align-items:center;gap:8px}
.chip{width:9px;height:9px;border-radius:3px;display:inline-block}
.panel{background:var(--l1);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.panel h2{margin:0;padding:14px 18px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);border-bottom:1px solid var(--line);display:flex;align-items:center;gap:10px}
.grid{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:20px}
table{width:100%;border-collapse:collapse}th,td{padding:11px 18px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);font-weight:600}
tbody tr{cursor:pointer;transition:.12s background}tbody tr:hover{background:var(--l2)}tbody tr.sel{background:rgba(249,115,22,.1)}
.badge{display:inline-block;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;border:1px solid}
.st{color:var(--mut);font-size:12px}.tg{color:var(--mut);font-size:12px;font-family:ui-monospace,Consolas,monospace}
.empty{padding:40px 18px;text-align:center;color:var(--mut)}
.detail{padding:18px;display:grid;gap:14px}.detail h3{margin:0;font-size:18px}
.kv{display:grid;grid-template-columns:110px 1fr;gap:6px 12px;font-size:13px}.kv div:nth-child(odd){color:var(--mut)}
.blk h4{margin:0 0 6px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--mut)}
.blk pre{margin:0;padding:12px;background:var(--bg);border:1px solid var(--line);border-radius:10px;white-space:pre-wrap;word-break:break-word;font:12.5px/1.5 ui-monospace,Consolas,monospace}
.blk p{margin:0;white-space:pre-wrap}a{color:var(--or);text-decoration:none}a:hover{text-decoration:underline}
.ev{display:flex;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;font-size:12px;background:var(--bg)}
.ev code{color:var(--mut)}
.tl{max-height:420px;overflow:auto}.tl .row{display:grid;grid-template-columns:70px 1fr;gap:12px;padding:10px 18px;border-bottom:1px solid var(--line);font-size:12.5px}
.tl .t{color:var(--mut);font-family:ui-monospace,Consolas,monospace}.tl .ty{color:var(--or);font-weight:600}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;padding:14px 18px}
.meta div{font-size:13px}.meta span{display:block;color:var(--mut);font-size:11px;letter-spacing:.08em;text-transform:uppercase}
@media(max-width:980px){.grid{grid-template-columns:1fr}.cards{grid-template-columns:repeat(2,1fr)}}
</style></head><body>
<header><img src="/brand/senpai-emblem.png" alt=""><div><div class="title">Senpai Harness</div><div class="sub" id="eng">Findings dashboard</div></div>
<div class="sp"></div><div class="live"><span class="dot" id="dot"></span><span id="upd">connecting…</span></div></header>
<main>
<div class="panel" id="metaPanel" hidden><h2>Engagement</h2><div class="meta" id="meta"></div></div>
<div class="cards" id="cards"></div>
<div class="grid">
<div class="panel"><h2>Findings <span class="st" id="count"></span></h2><table><thead><tr><th>ID</th><th>Severity</th><th>Title</th><th>CVSS</th></tr></thead><tbody id="rows"></tbody></table><div class="empty" id="empty" hidden>No findings yet. Add one with <code>senpai finding add</code>.</div></div>
<div class="panel"><h2>Details</h2><div id="detail" class="empty">Select a finding to see its reproduction, impact, remediation and evidence.</div></div>
</div>
<div class="panel"><h2>Assets <span class="st" id="acount"></span></h2><table><thead><tr><th>ID</th><th>Kind</th><th>Value</th><th>Findings</th></tr></thead><tbody id="arows"></tbody></table><div class="empty" id="aempty" hidden>No assets yet. Add one with <code>senpai asset add</code>.</div></div>
<div class="panel"><h2>Audit timeline</h2><div class="tl" id="tl"></div></div>
</main>
<script>
const SEV=['critical','high','medium','low','info'];let state=null,filter=null,sel=null;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const col=s=>'var(--'+s+')';
const badge=s=>'<span class="badge" style="color:'+col(s)+';border-color:'+col(s)+'55;background:'+col(s)+'18">'+esc(s)+'</span>';
function render(){
  const f=state.findings,e=state.engagement,as=state.assets||[];
  document.getElementById('eng').textContent=e?e.name+(e.client?' — '+e.client:''):'No engagement initialised';
  const mp=document.getElementById('metaPanel');
  if(e){mp.hidden=false;document.getElementById('meta').innerHTML=[['Scope',(e.scope||[]).join(', ')||'n/a'],['Out of scope',(e.outOfScope||[]).join(', ')||'—'],['Tester',e.tester||'—'],['Authorization',e.authorization||'—'],['Started',e.startedAt?new Date(e.startedAt).toLocaleString():'—']].map(([k,v])=>'<div><span>'+k+'</span>'+esc(v)+'</div>').join('')}else mp.hidden=true;
  document.getElementById('cards').innerHTML=SEV.map(s=>{const n=f.filter(x=>x.severity===s).length;return '<div class="card'+(filter===s?' on':'')+'" data-s="'+s+'"><div class="l"><span class="chip" style="background:'+col(s)+'"></span>'+s+'</div><div class="n">'+n+'</div></div>'}).join('');
  const rows=f.filter(x=>!filter||x.severity===filter).sort((a,b)=>SEV.indexOf(a.severity)-SEV.indexOf(b.severity)||(b.cvss??0)-(a.cvss??0));
  document.getElementById('count').textContent='('+rows.length+(filter?' / '+f.length:'')+')';
  document.getElementById('empty').hidden=rows.length>0;
  document.getElementById('rows').innerHTML=rows.map(x=>'<tr data-id="'+esc(x.id)+'" class="'+(sel===x.id?'sel':'')+'"><td>'+esc(x.id)+'</td><td>'+badge(x.severity)+'<div class="st">'+esc(x.status)+'</div></td><td>'+esc(x.title)+'<div class="tg">'+esc(x.target)+'</div></td><td>'+(x.cvss??'—')+'</td></tr>').join('');
  const d=f.find(x=>x.id===sel);const dp=document.getElementById('detail');
  if(!d){dp.className='empty';dp.textContent='Select a finding to see its reproduction, impact, remediation and evidence.'}
  else{dp.className='detail';const blk=(t,v,pre)=>v?'<div class="blk"><h4>'+t+'</h4>'+(pre?'<pre>':'<p>')+esc(v)+(pre?'</pre>':'</p>')+'</div>':'';
    const asset=d.assetId?as.find(x=>x.id===d.assetId):null;
    dp.innerHTML='<h3>'+esc(d.id)+' · '+esc(d.title)+'</h3><div class="kv"><div>Severity</div><div>'+badge(d.severity)+' &nbsp;'+esc(d.status)+'</div><div>CVSS</div><div>'+(d.cvss??'—')+(d.cvssVector?' <span class="st">'+esc(d.cvssVector)+'</span>':'')+'</div><div>Target</div><div class="tg">'+esc(d.target||'—')+'</div><div>Asset</div><div>'+(asset?esc(d.assetId)+' <span class="st">'+esc(asset.value)+'</span>':(d.assetId?esc(d.assetId):'—'))+'</div><div>CWE</div><div>'+esc(d.cwe||'—')+'</div></div>'
      +blk('Description',d.description)+blk('Impact',d.impact)+blk('Reproduction',d.reproduction,true)+blk('Remediation',d.remediation)
      +((d.references||[]).length?'<div class="blk"><h4>References</h4><p>'+d.references.map(r=>'<a href="'+esc(r)+'" target="_blank" rel="noreferrer">'+esc(r)+'</a>').join('<br>')+'</p></div>':'')
      +((d.evidence||[]).length?'<div class="blk"><h4>Evidence</h4>'+d.evidence.map(v=>'<div class="ev"><a href="/'+esc(v.file)+'">'+esc(v.file.replace(/^evidence\//,''))+'</a><code>sha256:'+esc(String(v.sha256).slice(0,12))+'…</code></div>').join('')+'</div>':'')}
  const acov=as.map(a=>({a,n:f.filter(x=>x.assetId===a.id).length})).sort((x,y)=>y.n-x.n);
  document.getElementById('acount').textContent='('+as.length+')';
  document.getElementById('aempty').hidden=as.length>0;
  document.getElementById('arows').innerHTML=acov.map(({a,n})=>'<tr><td>'+esc(a.id)+'</td><td>'+esc(a.kind)+'</td><td>'+esc(a.value)+(a.parent?'<div class="st">under '+esc(a.parent)+'</div>':'')+(a.tags&&a.tags.length?'<div class="tg">'+esc(a.tags.join(', '))+'</div>':'')+'</td><td>'+n+'</td></tr>').join('');
  document.getElementById('tl').innerHTML=state.audit.length?state.audit.map(a=>{const{time,type,...r}=a;return '<div class="row"><div class="t">'+new Date(time).toLocaleTimeString()+'</div><div><span class="ty">'+esc(type)+'</span> <span class="st">'+esc(Object.entries(r).filter(([,v])=>v!==null&&v!=='').map(([k,v])=>k+'='+(typeof v==='object'?JSON.stringify(v):v)).join('  ')).slice(0,220)+'</span></div></div>'}).join(''):'<div class="empty">No audit entries yet.</div>';
}
async function tick(){try{const r=await fetch('/api/state',{cache:'no-store'});state=await r.json();document.getElementById('dot').className='dot';document.getElementById('upd').textContent='live · '+new Date().toLocaleTimeString();render()}catch{document.getElementById('dot').className='dot off';document.getElementById('upd').textContent='offline'}}
document.addEventListener('click',e=>{const c=e.target.closest('.card');if(c){filter=filter===c.dataset.s?null:c.dataset.s;render();return}const r=e.target.closest('tbody tr');if(r){sel=r.dataset.id;render()}});
tick();setInterval(tick,3000);
</script></body></html>
`
