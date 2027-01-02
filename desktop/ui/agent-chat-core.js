(function(){
  'use strict';

  const escapeHtml=value=>String(value==null?'':value)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');

  const inline=value=>escapeHtml(value)
    .replace(/`([^`]+)`/g,'<code class="inline-code">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
    .replace(/__([^_]+)__/g,'<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g,'<em>$1</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,'<a href="$2" target="_blank" rel="noreferrer">$1</a>');

  function splitRow(line){
    return line.trim().replace(/^\||\|$/g,'').split('|').map(cell=>cell.trim());
  }

  function isDivider(line){
    const cells=splitRow(line);
    return cells.length>1&&cells.every(cell=>/^:?-{3,}:?$/.test(cell));
  }

  function renderMarkdown(source){
    const code=[];
    let text=String(source==null?'':source).replace(/```([^\n`]*)\n?([\s\S]*?)```/g,(_,lang,body)=>{
      const token='@@SKYNET_CODE_'+code.length+'@@';
      code.push('<div class="codeb"><div class="codeh"><span>'+escapeHtml(lang.trim()||'code')+'</span><button class="btnS" data-copy>Копіювати</button></div><pre><code>'+escapeHtml(body.replace(/^\n+|\n+$/g,''))+'</code></pre></div>');
      return token;
    });

    const lines=text.replace(/\r/g,'').split('\n');
    const out=[];
    for(let i=0;i<lines.length;){
      const line=lines[i];
      if(line.includes('|')&&i+1<lines.length&&isDivider(lines[i+1])){
        const heads=splitRow(line); i+=2;
        const rows=[];
        while(i<lines.length&&lines[i].includes('|')&&lines[i].trim()) rows.push(splitRow(lines[i++]));
        out.push('<div class="table-scroll"><table class="answer-table"><thead><tr>'+heads.map(c=>'<th>'+inline(c)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+heads.map((_,n)=>'<td>'+inline(row[n]||'')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>');
        continue;
      }
      const heading=line.match(/^(#{1,3})\s+(.+)$/);
      if(heading){out.push('<h'+heading[1].length+'>'+inline(heading[2])+'</h'+heading[1].length+'>');i++;continue;}
      if(/^[-*]\s+/.test(line)){
        const items=[];
        while(i<lines.length&&/^[-*]\s+/.test(lines[i])) items.push('<li>'+inline(lines[i++].replace(/^[-*]\s+/,''))+'</li>');
        out.push('<ul>'+items.join('')+'</ul>');continue;
      }
      if(/^\d+[.)]\s+/.test(line)){
        const items=[];
        while(i<lines.length&&/^\d+[.)]\s+/.test(lines[i])) items.push('<li>'+inline(lines[i++].replace(/^\d+[.)]\s+/,''))+'</li>');
        out.push('<ol>'+items.join('')+'</ol>');continue;
      }
      if(line.trim()) out.push('<p>'+inline(line)+'</p>');
      i++;
    }
    return out.join('').replace(/@@SKYNET_CODE_(\d+)@@/g,(_,n)=>code[+n]||'');
  }

  // The existing chat calls this global renderer each time it paints a message.
  window.mdRich=renderMarkdown;

  const style=document.createElement('style');
  style.textContent=`
    .m{user-select:text;-webkit-user-select:text;line-height:1.58}
    .m p{margin:.15em 0 .72em}.m p:last-child{margin-bottom:.1em}
    .m h1,.m h2,.m h3{margin:.45em 0 .35em;line-height:1.18;letter-spacing:-.02em}
    .m h1{font-size:1.45em}.m h2{font-size:1.28em}.m h3{font-size:1.12em}
    .m ul,.m ol{margin:.35em 0 .8em;padding-left:1.45em}.m li+li{margin-top:.25em}
    .m a{color:var(--acc);text-underline-offset:3px}.inline-code{padding:.12em .38em;border:1px solid var(--line);border-radius:6px;background:color-mix(in srgb,var(--ink) 6%,transparent);font:inherit;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
    .table-scroll{max-width:100%;margin:.65em 0 1em;overflow:auto;border:1px solid var(--line);border-radius:13px;background:color-mix(in srgb,var(--surf) 84%,transparent)}
    .answer-table{width:100%;border-collapse:collapse;font-size:.94em}.answer-table th,.answer-table td{min-width:110px;padding:10px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}.answer-table th{font-weight:700;background:color-mix(in srgb,var(--acc) 10%,transparent)}.answer-table tr:last-child td{border-bottom:0}
    .selection-copy{position:fixed;z-index:100000;display:flex;align-items:center;gap:7px;padding:7px 10px;border:1px solid color-mix(in srgb,var(--acc) 35%,var(--line));border-radius:11px;background:color-mix(in srgb,var(--surf) 94%,#000 6%);color:var(--ink);box-shadow:0 12px 32px #0007;backdrop-filter:blur(18px);opacity:0;transform:translate(-50%,7px) scale(.96);pointer-events:none;transition:opacity .15s ease,transform .18s cubic-bezier(.2,.8,.2,1)}
    .selection-copy.show{opacity:1;transform:translate(-50%,0) scale(1);pointer-events:auto}.selection-copy button{border:0;background:none;color:inherit;font:inherit;font-size:12px;font-weight:700;cursor:pointer}.selection-copy i{width:6px;height:6px;border-radius:50%;background:var(--acc)}
    .chatwrap .msgs{scrollbar-width:none}.chatwrap .msgs::-webkit-scrollbar{display:none}
    @media (min-width:1100px){.win.max .chatwrap .msgs,.tabmode .chatwrap .msgs{width:min(900px,72vw);margin-inline:auto;padding-inline:28px}.win.max .m,.tabmode .m{font-size:17px}.win.max .welc h3,.tabmode .welc h3{font-size:34px}.win.max .cin,.tabmode .cin{width:min(920px,74vw);margin-inline:auto}}
    @media (max-width:760px){.chatwrap .cbody{padding-left:0!important}.chatwrap .chside{display:none}.m{font-size:14px}.answer-table th,.answer-table td{min-width:92px;padding:8px 9px}}
  `;
  document.head.append(style);

  const toolbar=document.createElement('div');
  toolbar.className='selection-copy';
  toolbar.innerHTML='<i></i><button type="button">Копіювати</button>';
  document.body.append(toolbar);
  let selected='';

  function hide(){toolbar.classList.remove('show');selected='';}
  function updateSelection(){
    const selection=getSelection();
    if(!selection||selection.isCollapsed||!selection.rangeCount)return hide();
    const text=selection.toString().trim();
    const range=selection.getRangeAt(0);
    const node=range.commonAncestorContainer.nodeType===1?range.commonAncestorContainer:range.commonAncestorContainer.parentElement;
    if(!text||!node||!node.closest('.m'))return hide();
    const rect=range.getBoundingClientRect();
    if(!rect.width&&!rect.height)return hide();
    selected=text;
    toolbar.style.left=Math.max(62,Math.min(innerWidth-62,rect.left+rect.width/2))+'px';
    toolbar.style.top=Math.max(10,rect.top-43)+'px';
    toolbar.classList.add('show');
  }
  document.addEventListener('mouseup',()=>setTimeout(updateSelection,0));
  document.addEventListener('keyup',event=>{if(event.shiftKey||event.key==='Shift')setTimeout(updateSelection,0)});
  document.addEventListener('pointerdown',event=>{if(!toolbar.contains(event.target)&&!event.target.closest('.m'))hide()});
  toolbar.querySelector('button').onclick=async()=>{
    if(!selected)return;
    try{await navigator.clipboard.writeText(selected);toolbar.querySelector('button').textContent='Скопійовано';setTimeout(()=>{toolbar.querySelector('button').textContent='Копіювати';hide();},650);}
    catch(_){hide();}
  };
})();
