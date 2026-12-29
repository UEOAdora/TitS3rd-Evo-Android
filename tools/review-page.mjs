// Local file with relative image paths, no server, telemetry or network requests.
export function page(items,verified){
  const data=JSON.stringify([items,verified]).replaceAll('<','\\u003c');
  return `<!doctype html><html lang="zh"><meta charset="utf-8">
<title>字形复核</title>
<style>
body{background:#edf2ee;color:#123338;font:16px system-ui;max-width:1020px;margin:auto;padding:20px}
header{position:sticky;top:0;background:#edf2ee;padding:12px 0;z-index:1}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
article{border-radius:14px;padding:14px;background:white}
input,button{font:inherit;padding:6px;border:1px solid #bdcfce;border-radius:8px;background:white;color:inherit}
button{cursor:pointer}button:hover,button.on,#save{background:#135d5b;color:white}
i{display:block;width:64px;height:64px;margin:auto}
input{width:2em;text-align:center}small{color:#517170}
</style>
<header><b>字形复核</b>　<button id="prev">上页</button> <span id="count"></span> <button id="next">下页</button>　<button id="save">导出已确认字典</button>
<p>点击候选字或输入单字。清空可撤销。翻页保留选择，关闭前请导出。</p></header><main></main>
<script>
const [rows,verified]=${data},by=id=>document.getElementById(id);
let p=0;
const pages=Math.max(1,Math.ceil(rows.length/64));
function draw(){
 const main=document.querySelector('main');main.replaceChildren();
 by('count').textContent=(p+1)+' / '+pages;
 by('prev').disabled=p===0;by('next').disabled=p+1===pages;
 rows.slice(p*64,p*64+64).forEach(({id,count,candidates},j)=>{
  const card=document.createElement('article'),icon=document.createElement('i'),title=document.createElement('small'),input=document.createElement('input');
  title.textContent='g'+id+' · 出现 '+count+' 次';
  icon.style.background='url(glyphs-'+(p+1)+'.png) '+(-64*(j%8))+'px '+(-64*Math.floor(j/8))+'px';
  input.value=verified[id]??'';
  function update(){
   const s=input.value;
   if(s&&([...s].length!==1||/[\\p{Cc}\\p{Cs}]/u.test(s))){input.value=verified[id]??'';return}
   if(s)verified[id]=s;else delete verified[id];
   for(const b of card.querySelectorAll('button'))b.classList.toggle('on',b.textContent===s);
  }
  card.append(title,icon);
  for(const {char,distance} of candidates){
   const b=document.createElement('button');b.textContent=char;b.title='距离 '+distance;
   b.onclick=()=>{input.value=char;update()};card.append(b);
  }
  input.oninput=e=>{if(!e.isComposing)update()};input.oncompositionend=update;
  card.append(input);main.append(card);update();
 });
 window.scrollTo(0,0);
}
by('next').onclick=()=>{p++;draw()};by('prev').onclick=()=>{p--;draw()};
by('save').onclick=()=>{
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(verified,null,2)],{type:'application/json'}));
 a.download='confirmed.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
draw();
</script></html>`;
}
