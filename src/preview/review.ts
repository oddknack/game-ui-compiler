import type { handoff } from '../export/handoff.js'

type Card = { id: string; designSize: number[]; layers: number; assets: number; sheets: string[] }
const shell = (
  title: string,
) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Game UI Compiler</title>
<style>
*{box-sizing:border-box}
body{margin:0 auto;padding:28px 4vw;max-width:1400px;background:#10131b;color:#f3f6ff;font:15px/1.5 system-ui,sans-serif}
header,nav{display:flex;align-items:center;flex-wrap:wrap;gap:12px}
header{justify-content:space-between;margin-bottom:20px}
h1,h2,p{margin:0}h1{font-size:24px}h2{font-size:18px;overflow-wrap:anywhere}
a{color:#81e5cc;text-underline-offset:4px}small,p{color:#a4b3cf}small{letter-spacing:.13em;font-size:12px}
section{border:1px solid #30394f;background:#191e2b;border-radius:16px;padding:18px;min-width:0}
img{width:100%;display:block}button{font:inherit;cursor:pointer}
</style>`

export function gallery(cards: Card[]) {
  return (
    shell('Screen library') +
    `<style>
main{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(min(100%,305px),1fr))}
section{display:flex;flex-direction:column;gap:12px}
img{object-fit:contain;height:clamp(340px,60vh,720px);background:#0e1019;border-radius:8px}
</style>
<header><div><small>GAME UI COMPILER</small><h1>Screen library</h1></div><nav><a href="bundle.json">Inventory</a><a href="suite.json">QA suite</a></nav></header>
<main>${cards
      .map(
        (
          c,
        ) => `<section><h2>${c.id}</h2><p>${c.designSize.join(' × ')} · ${c.layers} layers · ${c.assets} sprites</p>
<a href="${c.id}/inspect.html"><img loading="lazy" src="${c.id}/preview.png" alt="Inspect ${c.id}"></a>
<nav><a href="${c.id}/preview.html">Play</a><a href="${c.id}/inspect.html">Inspect</a><a href="${c.id}/agent.json">Agent JSON</a><a href="${c.id}/atlas/atlas.json">Atlas</a></nav>
<nav>${c.sheets.map((s) => `<a href="${c.id}/atlas/${s}">${s}</a>`).join('')}</nav></section>`,
      )
      .join('')}</main></html>`
  )
}

export function inspector(data: ReturnType<typeof handoff>, embedded: Record<string, string> = {}) {
  const [w, h] = data.designSize
  return (
    shell(data.id) +
    `<style>
main{display:grid;grid-template-columns:minmax(280px,1fr) minmax(310px,1fr);gap:20px;align-items:start}
#stage{position:relative;width:min(100%,calc(78vh * ${w / h}));margin:auto;cursor:crosshair}
#mark{position:absolute;outline:2px solid #31ffcb;background:#4afad01f;pointer-events:none;box-shadow:0 0 0 1px #141925}
select,pre{width:100%;padding:10px;background:#111522;color:#cdf9ec;border:1px solid #394664;border-radius:8px;font-size:14px}pre{max-height:42vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
#sprite{object-fit:contain;height:136px;background:repeating-conic-gradient(#272d40 0 25%,#1e2432 0 50%) 0/18px 18px}
#sprite[hidden]{display:none}#links{margin-top:10px}
@media(max-width:700px){main{grid-template-columns:1fr}#stage{width:min(100%,calc(58vh * ${w / h}))}}
</style>
<header><div><small>DESIGN PIXELS · ${w} × ${h}</small><h1>${data.id}</h1></div><nav><a href="preview.html">Play</a><a href="agent.json">Agent JSON</a><a href="layout.json">Layout</a><a href="audit.json">Audit</a></nav></header>
<main><div id="stage"><img src="preview.png" alt="Screen preview"><div id="mark"></div></div>
<section><label for="layers">Select a layer or click the preview</label><select id="layers"></select><pre id="info"></pre><img id="sprite" hidden alt="Selected asset"><nav id="links"></nav></section></main>
<script>
const embedded=${JSON.stringify(embedded).replaceAll('<', '\\u003c')};
const data=${JSON.stringify(data).replaceAll('<', '\\u003c')};
const el=id=>document.getElementById(id),layers=data.layers.slice().reverse(),select=el('layers');
layers.forEach((l,i)=>select.add(new Option(l.id+' · '+l.role,i)));
function show(i) {
 select.selectedIndex=i;
 const l=layers[i],asset=data.assets.find(a=>a.id===l.asset);
 const [x,y,w,h]=l.box;
 Object.assign(el('mark').style,{left:x*100/${w}+'%',top:y*100/${h}+'%',width:w*100/${w}+'%',height:h*100/${h}+'%'});
 el('info').textContent=JSON.stringify(l,null,2);el('links').replaceChildren();
 el('sprite').hidden=!asset;
 if(asset){const a=document.createElement('a');a.href=Object.hasOwn(embedded,asset.id)?embedded[asset.id]:'assets/'+asset.file;a.textContent=asset.file;a.download=asset.file;el('links').append(a);el('sprite').src=a.href}
}
el('stage').onclick=e=>{
 const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)*${w}/r.width,y=(e.clientY-r.top)*${h}/r.height;
 const i=layers.findIndex(({box:[a,b,c,d]})=>x>=a&&x<a+c&&y>=b&&y<b+d);
 if(i>=0)show(i)
}
select.onchange=()=>show(select.selectedIndex);show(Math.max(0,layers.findIndex(l=>l.action)));
</script></html>`
  )
}
