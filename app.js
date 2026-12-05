const $ = (s) => document.querySelector(s);
const state = {
  parts: [], method:'mna', last:null, drawMode:'connect', pendingNodes:[], wirePointer:null, movePointer:null, wireDraft:null, wireHistory:[], lastPlacedPartId:null, nodePos:{}, justDragged:false, custom:true, wires:[], junctions:[]
};
const labels={R:'电阻',C:'电容',L:'电感',V:'电压源',I:'电流源',S:'开关'};
const names={R:'R',C:'C',L:'L',V:'V',I:'I',S:'S'};
const parameterInfo={R:{label:'电阻值',unit:'Ω',example:'1k',hint:'单位为 Ω；可输入 220、1k、4.7k'},C:{label:'电容值',unit:'F',example:'10u',hint:'单位为 F；可输入 10u、100n、1m'},L:{label:'电感值',unit:'H',example:'10m',hint:'单位为 H；可输入 10m、2u、1'},V:{label:'电压值',unit:'V',example:'5',hint:'单位为 V；电源正端由端子 a 标记'},I:{label:'电流值',unit:'A',example:'1m',hint:'单位为 A；正方向为端子 a → b'}};
const unitOptions={R:[['Ω',1],['kΩ',1e3],['MΩ',1e6]],C:[['F',1],['mF',1e-3],['μF',1e-6],['nF',1e-9],['pF',1e-12]],L:[['H',1],['mH',1e-3],['μH',1e-6]],V:[['V',1],['mV',1e-3],['kV',1e3]],I:[['A',1],['mA',1e-3],['μA',1e-6]]};
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2300)}
function parseValue(raw){const s=String(raw).trim().replace(/Ω|ohm/gi,'');const m=s.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([tgkmunpµ]?)$/i);if(!m)return NaN;const mult={t:1e12,g:1e9,k:1e3,m:1e-3,u:1e-6,µ:1e-6,n:1e-9,p:1e-12,'':1};return Number(m[1])*mult[m[2].toLowerCase()]}
function validNode(s){return /^([a-zA-Z][\w.-]*|0)$/.test(s)}
function renderParts(){
  $('#partsBody').innerHTML=state.parts.map((p,i)=>`<tr data-i="${i}"><td class="id">${p.id}</td><td><select class="type">${Object.entries(labels).map(([k,v])=>`<option value="${k}" ${p.type===k?'selected':''}>${v}</option>`).join('')}</select></td><td><input class="end node-a" value="${p.a}" aria-label="节点 a" ${state.custom?'readonly title="自定义画布中通过导线决定连接"':''}></td><td><input class="end node-b" value="${p.b}" aria-label="节点 b" ${state.custom?'readonly title="自定义画布中通过导线决定连接"':''}></td><td>${p.type==='S'?`<select class="value state"><option value="closed" ${p.state==='closed'?'selected':''}>闭合</option><option value="open" ${p.state==='open'?'selected':''}>断开</option></select>`:`<input class="value" value="${p.value}" aria-label="${labels[p.type]}参数">`}</td><td><button class="del" title="删除 ${p.id}" aria-label="删除 ${p.id}">删除</button></td></tr>`).join('');
  $('#partsBody').querySelectorAll('tr').forEach((tr,i)=>{
    const update=()=>{const p=state.parts[i];p.a=tr.querySelector('.node-a').value.trim()||'0';p.b=tr.querySelector('.node-b').value.trim()||'0';if(p.type==='S'){p.state=tr.querySelector('.state')?.value||'closed';p.value=p.state}else p.value=tr.querySelector('input.value')?.value.trim()||p.value;invalidateResults();renderCircuit()};
    tr.querySelector('.type').addEventListener('change',e=>{const p=state.parts[i];p.type=e.target.value;p.value=p.type==='S'?'closed':$('#drawValue').value.trim()||'1k';p.state='closed';invalidateResults();renderParts();renderCircuit()});
    tr.querySelectorAll('input,select').forEach(el=>{if(!el.classList.contains('type'))el.addEventListener('change',update)});tr.querySelector('.del').addEventListener('click',()=>deletePart(state.parts[i].id));
  });
}
function renderCircuit(){
  if(state.custom){renderCustomCircuit();return}
  const svg=$('#circuitSvg'), nodes=[...new Set(state.parts.flatMap(p=>[p.a,p.b]))].filter(n=>n!=='0');
  const all=[...nodes,'0'];all.forEach((n,i)=>{if(!state.nodePos[n])state.nodePos[n]={x:110+(i%4)*155,y:75+Math.floor(i/4)*100}});const pos=state.nodePos;
  const counts={};state.parts.forEach(p=>{const key=[p.a,p.b].sort().join('|');counts[key]=(counts[key]||0)+1});const used={};
  let html='';
  state.parts.forEach(p=>{const key=[p.a,p.b].sort().join('|'),j=used[key]||0;used[key]=j+1;const start=pos[p.a],end=pos[p.b];if(!start||!end)return;
    let dx=end.x-start.x,dy=end.y-start.y,d=Math.hypot(dx,dy)||1,ux=dx/d,uy=dy/d,offset=(j-(counts[key]-1)/2)*24;const px=-uy*offset,py=ux*offset;const x1=start.x+px,y1=start.y+py,x2=end.x+px,y2=end.y+py;const gap=Math.min(38,d*.25), ax=x1+ux*gap,ay=y1+uy*gap,bx=x2-ux*gap,by=y2-uy*gap;let sym='';
    if(p.type==='R'){const pts=[];for(let k=0;k<=8;k++){const q=k/8;const along=ax+(bx-ax)*q,yy=ay+(by-ay)*q,perp=(k===0||k===8)?0:(k%2?7:-7);pts.push(`${along-uy*perp},${yy+ux*perp}`)}sym=`<polyline points="${pts.join(' ')}" class="comp-symbol"/>`}
    else if(p.type==='C'){const mx=(ax+bx)/2,my=(ay+by)/2,px2=-uy*10,py2=ux*10;sym=`<line x1="${mx-px2-ux*4}" y1="${my-py2-uy*4}" x2="${mx-px2+ux*4}" y2="${my-py2+uy*4}" class="comp-symbol"/><line x1="${mx+px2-ux*4}" y1="${my+py2-uy*4}" x2="${mx+px2+ux*4}" y2="${my+py2+uy*4}" class="comp-symbol"/>`}
    else if(p.type==='L'){const mx=(ax+bx)/2,my=(ay+by)/2;sym=`<path d="M ${ax} ${ay} Q ${ax+ux*5-uy*7} ${ay+uy*5+ux*7}, ${ax+ux*10} ${ay+uy*10} Q ${ax+ux*15+uy*7} ${ay+uy*15-ux*7}, ${ax+ux*20} ${ay+uy*20} Q ${ax+ux*25-uy*7} ${ay+uy*25+ux*7}, ${bx} ${by}" class="comp-symbol" fill="none"/>`}
    else if(p.type==='V'||p.type==='I'){const mx=(ax+bx)/2,my=(ay+by)/2,rr=12;sym=`<circle cx="${mx}" cy="${my}" r="${rr}" class="comp-symbol"/><text x="${mx}" y="${my+4}" class="symbol-text" text-anchor="middle">${p.type==='V'?'＋':'→'}</text>`}
    else {const mx=(ax+bx)/2,my=(ay+by)/2;sym=`<line x1="${ax}" y1="${ay}" x2="${mx-4}" y2="${my-4}" class="component-line"/><line x1="${mx-4}" y1="${my-4}" x2="${mx+5}" y2="${my+4}" class="component-line"/><line x1="${mx+5}" y1="${my+4}" x2="${bx}" y2="${by}" class="component-line"/>`}
    const lx=(ax+bx)/2+(-uy)*16,ly=(ay+by)/2+ux*16,polarity=p.type==='V'?`<text x="${x1-uy*13}" y="${y1+ux*13}" class="polarity-positive" text-anchor="middle">+</text><text x="${x2-uy*13}" y="${y2+ux*13}" class="polarity-negative" text-anchor="middle">−</text>`:'';html+=`<line x1="${start.x}" y1="${start.y}" x2="${x1}" y2="${y1}" class="wire"/><line x1="${x1}" y1="${y1}" x2="${ax}" y2="${ay}" class="wire"/><line x1="${bx}" y1="${by}" x2="${x2}" y2="${y2}" class="wire"/><line x1="${x2}" y1="${y2}" x2="${end.x}" y2="${end.y}" class="wire"/>${sym}${polarity}<text x="${lx}" y="${ly}" class="node-label" text-anchor="middle">${p.id} · ${displayPartValue(p)}</text>`;
  });
  Object.entries(pos).forEach(([n,q])=>{const selected=state.pendingNodes.includes(n);html+=`<g class="node-hit ${selected?'node-selected':''}" data-node="${n}"><circle class="node-dot" cx="${q.x}" cy="${q.y}" r="7" fill="${n==='0'?'#0f9f91':'#263f5a'}"/><text x="${q.x}" y="${q.y-14}" class="node-label" text-anchor="middle">${n==='0'?'0 · GND':n}</text>${n==='0'?`<path d="M ${q.x} ${q.y+7} v6 m-11 0 h22 m-16 4 h10 m-6 4 h2" class="ground"/>`:''}</g>`});
  svg.innerHTML=html||'<text x="350" y="130" text-anchor="middle" class="node-label">点击「放置节点」开始画电路</text>';
  $('#nodeCount').textContent=`${nodes.length+1} 个节点（含参考节点）`;
  svg.querySelectorAll('.node-hit').forEach(el=>{const n=el.dataset.node;el.addEventListener('click',e=>{e.stopPropagation();if(state.justDragged){state.justDragged=false;return}if(state.drawMode==='connect')pickNode(n)});el.addEventListener('pointerdown',e=>{if(n==='0')return;state.dragging=n;state.dragStart=[e.clientX,e.clientY];svg.setPointerCapture(e.pointerId);e.stopPropagation()})});
  svg.onpointermove=e=>{if(!state.dragging)return;const pt=svgPoint(e,svg),old=pos[state.dragging];if(Math.hypot(e.clientX-state.dragStart[0],e.clientY-state.dragStart[1])>3)state.justDragged=true;pos[state.dragging]={x:Math.max(22,Math.min(678,pt.x)),y:Math.max(26,Math.min(335,pt.y))};renderCircuit()};
  svg.onpointerup=()=>{state.dragging=null};
  svg.onclick=e=>{if(state.drawMode!=='node'||e.target.closest('.node-hit'))return;const pt=svgPoint(e,svg),existing=new Set([...state.parts.flatMap(p=>[p.a,p.b]),...Object.keys(pos)]);let i=1;while(existing.has(`n${i}`))i++;const n=`n${i}`;pos[n]={x:Math.max(25,Math.min(675,pt.x)),y:Math.max(25,Math.min(230,pt.y))};renderCircuit()};
  const board=$('#board');board.classList.toggle('connect-mode',state.drawMode==='connect');board.classList.toggle('node-mode',state.drawMode==='node');$('#drawHint').textContent=state.drawMode==='node'?'放置节点：点击画布空白处':state.pendingNodes.length?`已选 ${state.pendingNodes[0]}，再点第二个节点`:'连元件：依次点击两个节点';
}
const wireDirections = [{x:1,y:0}, {x:0,y:1}, {x:-1,y:0}, {x:0,y:-1}];

function endpointDirection(id) {
  const part = state.parts.find(p => p.a === id || p.b === id);
  if (!part) return 0;
  return (Math.round((part.rotation || 0) / 90) + (part.a === id ? 2 : 0) + 4) % 4;
}

function endpointPos(id) {
  const junction = state.junctions.find(j => j.id === id);
  if (junction) return {x:junction.x, y:junction.y};
  const part = state.parts.find(p => p.a === id || p.b === id);
  if (!part || !Number.isFinite(part.x) || !Number.isFinite(part.y)) return null;
  const direction = wireDirections[endpointDirection(id)];
  return {x:part.x + 44 * direction.x, y:part.y + 44 * direction.y};
}
function renderCustomCircuit(){
  const svg=$('#circuitSvg');let html='';
  state.wires.forEach((wire, index) => {
    const points = wireGeometry(wire);
    if (points.length > 1) html += `<path d="${wirePolyline(points)}" class="wire custom-wire" data-wire-index="${index}"/>`;
  });
  if (state.wireDraft) {
    const {pos} = state.wireDraft.origin;
    html += `<path d="${wirePolyline(state.wireDraft.corners)}" class="wire custom-wire wire-draft-fixed"/>`;
    html += `<path class="wire-preview wire-draft-preview"/><circle cx="${pos.x}" cy="${pos.y}" r="5" class="wire-draft-point"/>`;
  }
  state.parts.forEach(p=>{if(!Number.isFinite(p.x)){p.x=350;p.y=130}const x=p.x,y=p.y,rot=p.rotation||0;html+=`<g transform="rotate(${rot} ${x} ${y})">`;let symbol='';
    if(p.type==='R'){const pts=[];for(let k=0;k<=8;k++){const xx=x-23+k*5.75,yy=y+(k===0||k===8?0:(k%2?-7:7));pts.push(`${xx},${yy}`)}symbol=`<polyline points="${pts.join(' ')}" class="comp-symbol"/>`;html+=`<line x1="${x-44}" y1="${y}" x2="${x-23}" y2="${y}" class="wire"/><line x1="${x+23}" y1="${y}" x2="${x+44}" y2="${y}" class="wire"/>`}
    else if(p.type==='C'){symbol=`<line x1="${x-5}" y1="${y-9}" x2="${x-5}" y2="${y+9}" class="comp-symbol"/><line x1="${x+5}" y1="${y-9}" x2="${x+5}" y2="${y+9}" class="comp-symbol"/>`;html+=`<line x1="${x-44}" y1="${y}" x2="${x-5}" y2="${y}" class="wire"/><line x1="${x+5}" y1="${y}" x2="${x+44}" y2="${y}" class="wire"/>`}
    else if(p.type==='L'){symbol=`<path d="M ${x-22} ${y} a 5 7 0 0 1 10 0 a 5 7 0 0 1 10 0 a 5 7 0 0 1 10 0 a 5 7 0 0 1 10 0" class="comp-symbol" fill="none"/>`;html+=`<line x1="${x-44}" y1="${y}" x2="${x-22}" y2="${y}" class="wire"/><line x1="${x+18}" y1="${y}" x2="${x+44}" y2="${y}" class="wire"/>`}
    else if(p.type==='V'||p.type==='I'){symbol=`<circle cx="${x}" cy="${y}" r="13" class="comp-symbol"/><text x="${x}" y="${y+4}" class="symbol-text" text-anchor="middle">${p.type==='V'?'＋':'→'}</text>`;html+=`<line x1="${x-44}" y1="${y}" x2="${x-13}" y2="${y}" class="wire"/><line x1="${x+13}" y1="${y}" x2="${x+44}" y2="${y}" class="wire"/>`}
    else {symbol=p.state==='open'?`<line x1="${x-18}" y1="${y}" x2="${x-5}" y2="${y}" class="component-line"/><line x1="${x+8}" y1="${y}" x2="${x+20}" y2="${y}" class="component-line"/><line x1="${x-5}" y1="${y}" x2="${x+8}" y2="${y-11}" class="comp-symbol"/>`:`<line x1="${x-20}" y1="${y}" x2="${x+20}" y2="${y}" class="comp-symbol"/>`;html+=`<line x1="${x-44}" y1="${y}" x2="${x-18}" y2="${y}" class="wire"/><line x1="${x+20}" y1="${y}" x2="${x+44}" y2="${y}" class="wire"/>`}
    html+=`${symbol}${p.type==='V'?`<text x="${x-44}" y="${y-12}" transform="rotate(${-rot} ${x-44} ${y-12})" class="polarity-positive" text-anchor="middle">+</text><text x="${x+44}" y="${y-12}" transform="rotate(${-rot} ${x+44} ${y-12})" class="polarity-negative" text-anchor="middle">−</text>`:''}<text x="${x}" y="${y-21}" transform="rotate(${-rot} ${x} ${y-21})" class="node-label" text-anchor="middle">${p.id}</text><text x="${x}" y="${y+25}" transform="rotate(${-rot} ${x} ${y+25})" class="node-label" text-anchor="middle">${displayPartValue(p)}</text><g class="part-hit" data-part="${p.id}"><rect x="${x-29}" y="${y-18}" width="58" height="36" fill="transparent"/></g><circle cx="${x-44}" cy="${y}" r="9" fill="${state.pendingNodes.includes(p.a)?'#f59e0b':'#fff'}" stroke="#0f9f91" stroke-width="2" class="point-hit" data-point="${p.a}"/><circle cx="${x+44}" cy="${y}" r="9" fill="${state.pendingNodes.includes(p.b)?'#f59e0b':'#fff'}" stroke="#0f9f91" stroke-width="2" class="point-hit" data-point="${p.b}"/><text x="${x-44}" y="${y+22}" transform="rotate(${-rot} ${x-44} ${y+22})" class="node-label" text-anchor="middle">a</text><text x="${x+44}" y="${y+22}" transform="rotate(${-rot} ${x+44} ${y+22})" class="node-label" text-anchor="middle">b</text></g>`;
  });
  state.junctions.forEach(j=>{html+=`<g class="junction-hit" data-junction="${j.id}"><circle cx="${j.x}" cy="${j.y}" r="${j.id==='0'?6:5}" fill="#0f9f91" stroke="white" stroke-width="2"/><text x="${j.x}" y="${j.y-12}" class="node-label" text-anchor="middle">${j.id==='0'?'GND':j.id}</text>${j.id==='0'?`<path d="M ${j.x} ${j.y+6} v6 m-10 0 h20 m-14 4 h8 m-5 4 h2" class="ground"/>`:''}</g>`});
  if(!state.parts.length&&!state.junctions.length)html='<text x="350" y="130" text-anchor="middle" class="node-label">选择工具，点击画布开始绘图</text>';
  svg.innerHTML=html;$('#nodeCount').textContent=`${state.parts.length} 个元件 · ${state.wires.length} 段导线`;
  svg.onpointerdown = e => beginCanvasPointer(e, svg);
  svg.onpointermove = e => moveCanvasPointer(e, svg);
  svg.onpointerup = e => endCanvasPointer(e, svg);
  svg.onpointercancel = cancelCanvasPointer;
  svg.onlostpointercapture = e => { if (e.target === svg) cancelCanvasPointer(e); };
  svg.onclick = e => handleCanvasClick(e, svg);
  const board = $('#board');
  board.classList.toggle('connect-mode', state.drawMode === 'wire');
  board.classList.toggle('node-mode', ['place', 'junction', 'ground'].includes(state.drawMode));
  const hints = {
    place: '点击空白处放置器件',
    wire: state.wireDraft ? '点空白固定这一段，再转 90° 继续画。点目标接上，Esc 取消' : '点端子开始接线，也可以拖到目标端子',
    junction: '点击画布放置分支接点',
    ground: '点击画布放置或移动 GND',
    move: '拖动器件或接点。拖端子可接线',
    rotate: '点击器件旋转 90°',
    delete: '点击器件或接点删除，相关导线也会移除'
  };
  $('#drawHint').textContent = hints[state.drawMode] || '选择一个绘图工具';
  [['placeMode','place'],['wireMode','wire'],['junctionMode','junction'],['groundMode','ground'],['moveMode','move'],['rotateMode','rotate'],['deleteMode','delete']].forEach(([id,mode])=>document.getElementById(id).classList.toggle('primary',state.drawMode===mode));
  drawWirePreview(svg);
}
function handleCanvasClick(event, svg) {
  if (state.drawMode === 'wire' || state.drawMode === 'move') return;
  const clickedPart = event.target.closest('.part-hit')?.dataset.part;
  const clickedJunction = event.target.closest('.junction-hit')?.dataset.junction;
  if (state.drawMode === 'delete') {
    if (clickedJunction) deleteJunction(clickedJunction);
    if (clickedPart) deletePart(clickedPart);
    return;
  }
  if (state.drawMode === 'rotate' && clickedPart) {
    rotatePart(clickedPart);
    return;
  }
  if (event.target.closest('.point-hit,.junction-hit,.part-hit')) return;

  const point = svgPoint(event, svg);
  if (state.drawMode === 'place') {
    const type = $('#drawType').value;
    const value = getPlacementValue(type);
    if (value === null) return;
    const id = nextPartId(type);
    state.parts.push({
      id, type, a:id + '.a', b:id + '.b', value, state:type === 'S' ? value : 'open',
      x:clampCanvas(point.x, 'x', 60), y:clampCanvas(point.y, 'y', 40)
    });
    invalidateResults();
    state.lastPlacedPartId = id;
    state.drawMode = 'move';
    renderParts();
    renderCustomCircuit();
    requestAnimationFrame(() => {
      const field = type === 'S' ? $('#drawState') : $('#drawValue');
      field.focus();
      if (type !== 'S') field.select();
    });
    toast('器件已放置；可直接输入或点击修改参数');
  } else if (state.drawMode === 'ground') {
    const position = {x:clampCanvas(point.x, 'x', 20), y:clampCanvas(point.y, 'y', 20)};
    const ground = state.junctions.find(j => j.id === '0');
    if (ground) Object.assign(ground, position);
    else state.junctions.push({id:'0', ...position});
    invalidateResults();
    state.drawMode = 'move';
    renderCustomCircuit();
    toast('GND 已放置');
  } else if (state.drawMode === 'junction') {
    addJunction({x:clampCanvas(point.x, 'x', 20), y:clampCanvas(point.y, 'y', 25)});
    invalidateResults();
    renderCustomCircuit();
  }
}

function beginCanvasPointer(event, svg) {
  if (!event.isPrimary || event.button !== 0 || state.wirePointer || state.movePointer) return;
  const wireMode = state.drawMode === 'wire';
  const moveMode = state.drawMode === 'move';
  if (!wireMode && !moveMode) return;

  const point = svgPoint(event, svg);
  const terminal = event.target.closest('.point-hit')?.dataset.point;
  const junction = event.target.closest('.junction-hit')?.dataset.junction;
  const endpoint = terminal || (wireMode && junction);
  const contact = endpoint ? {id:endpoint, pos:endpointPos(endpoint)}
    : wireMode ? wireContact(point, svg, event.pointerType) : null;

  if (wireMode || contact) {
    if (!state.wireDraft && !contact) return;
    state.wirePointer = {
      id:event.pointerId, startX:event.clientX, startY:event.clientY,
      origin:contact, hadDraft:!!state.wireDraft, dragged:false
    };
  } else {
    const part = event.target.closest('.part-hit')?.dataset.part;
    const item = part ? state.parts.find(p => p.id === part) : state.junctions.find(j => j.id === junction);
    if (!item) return;
    state.movePointer = {
      id:event.pointerId, item, part, dx:item.x - point.x, dy:item.y - point.y,
      startX:event.clientX, startY:event.clientY, dragged:false
    };
  }
  svg.setPointerCapture(event.pointerId);
}

function moveCanvasPointer(event, svg) {
  const wire = state.wirePointer;
  const move = state.movePointer;
  if ((wire && wire.id !== event.pointerId) || (move && move.id !== event.pointerId)) return;
  if (!wire && !move && !state.wireDraft) return;

  const point = svgPoint(event, svg);
  if (move) {
    if (!move.dragged && Math.hypot(event.clientX - move.startX, event.clientY - move.startY) < 4) return;
    move.dragged = true;
    move.item.x = clampCanvas(point.x + move.dx, 'x', move.part ? 55 : 20);
    move.item.y = clampCanvas(point.y + move.dy, 'y', move.part ? 40 : 20);
    renderCustomCircuit();
    return;
  }

  if (wire && !wire.dragged) {
    if (Math.hypot(event.clientX - wire.startX, event.clientY - wire.startY) < 5) return;
    wire.dragged = true;
    if (!state.wireDraft && wire.origin) startWireDraft(wire.origin, event.pointerType);
  }
  if (!state.wireDraft) return;
  state.wireDraft.cursor = point;
  state.wireDraft.pointerType = event.pointerType;
  drawWirePreview(svg);
}

function endCanvasPointer(event, svg) {
  if (state.movePointer?.id === event.pointerId) {
    state.movePointer = null;
    return;
  }
  const wire = state.wirePointer;
  if (!wire || wire.id !== event.pointerId) return;
  moveCanvasPointer(event, svg);
  state.wirePointer = null;
  const point = svgPoint(event, svg);

  if (wire.dragged) {
    const contact = wireContact(point, svg, event.pointerType);
    if (state.wireDraft && contact && !sameWireContact(state.wireDraft.origin, contact)) {
      finishWireDraft(contact);
    } else if (!wire.hadDraft) {
      state.wireDraft = null;
      renderCustomCircuit();
      toast('拖到另一个端子或导线上再松开');
    }
    return;
  }
  if (state.drawMode !== 'wire') return;
  if (!state.wireDraft) {
    startWireDraft(wire.origin, event.pointerType);
    return;
  }

  const contact = wire.origin;
  if (contact) {
    if (!sameWireContact(state.wireDraft.origin, contact)) finishWireDraft(contact);
    return;
  }
  state.wireDraft.cursor = point;
  state.wireDraft.pointerType = event.pointerType;
  fixWireSegment(state.wireDraft, svg);
}

function cancelCanvasPointer(event) {
  if (state.movePointer?.id === event.pointerId) state.movePointer = null;
  if (state.wirePointer?.id !== event.pointerId) return;
  if (!state.wirePointer.hadDraft) state.wireDraft = null;
  state.wirePointer = null;
  renderCustomCircuit();
}

function wireContact(point, svg, pointerType) {
  const matrix = svg.getScreenCTM();
  const scale = Math.hypot(matrix.a, matrix.b) || 1;
  const terminalRadius = Math.max(9, (pointerType === 'touch' ? 16 : 10) / scale);
  let nearestNode = null;
  let minDistance = terminalRadius;
  const endpoints = state.parts.flatMap(p => [p.a, p.b]).concat(state.junctions.map(j => j.id));
  for (const id of endpoints) {
    const pos = endpointPos(id);
    if (!pos) continue;
    const distance = Math.hypot(pos.x - point.x, pos.y - point.y);
    if (distance < minDistance) {
      minDistance = distance;
      nearestNode = {id, pos};
    }
  }
  if (nearestNode) return nearestNode;

  let nearestWire = null;
  minDistance = (pointerType === 'touch' ? 8 : 5) / scale;
  for (const wire of state.wires) {
    const points = wireGeometry(wire);
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lengthSquared = dx * dx + dy * dy;
      if (!lengthSquared) continue;
      const ratio = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
      const pos = {x:a.x + ratio * dx, y:a.y + ratio * dy};
      const distance = Math.hypot(pos.x - point.x, pos.y - point.y);
      if (distance < minDistance) {
        minDistance = distance;
        nearestWire = {wire, points, segment:i, pos};
      }
    }
  }
  return nearestWire;
}

function sameWireContact(a, b) {
  return a.id ? a.id === b.id : a.wire === b.wire;
}

function startWireDraft(origin, pointerType) {
  state.wireDraft = {
    origin, corners:[origin.pos], cursor:origin.pos, pointerType,
    initialDirection:endpointDirection(origin.id)
  };
  renderCustomCircuit();
}

function draftWireDirection(draft, toward) {
  const segmentCount = draft.corners.length - 1;
  if (segmentCount === 0) return draft.initialDirection;
  const corner = draft.corners[segmentCount];
  const axis = (draft.initialDirection + segmentCount) % 2;
  const distance = axis === 0 ? toward.x - corner.x : toward.y - corner.y;
  return distance < 0 ? axis + 2 : axis;
}

function draftWireSegment(draft) {
  const start = draft.corners[draft.corners.length - 1];
  const direction = wireDirections[draftWireDirection(draft, draft.cursor)];
  const length = Math.max(0, (draft.cursor.x - start.x) * direction.x + (draft.cursor.y - start.y) * direction.y);
  return [start, {x:start.x + length * direction.x, y:start.y + length * direction.y}];
}

function fixWireSegment(draft, svg) {
  const [start, end] = draftWireSegment(draft);
  if (start.x !== end.x || start.y !== end.y) {
    draft.corners.push(end);
    svg.querySelector('.wire-draft-fixed')?.setAttribute('d', wirePolyline(draft.corners));
  }
  drawWirePreview(svg);
}

function routeToWireTarget(draft, target) {
  const corner = draft.corners[draft.corners.length - 1];
  return routeWire(corner, target.pos, draftWireDirection(draft, target.pos), target.id);
}

function drawWirePreview(svg) {
  const draft = state.wireDraft;
  if (!draft) return;
  const hit = wireContact(draft.cursor, svg, draft.pointerType);
  const target = hit && !sameWireContact(draft.origin, hit) ? hit : null;
  const points = target ? routeToWireTarget(draft, target) : draftWireSegment(draft);
  svg.querySelector('.wire-draft-preview')?.setAttribute('d', wirePolyline(points));
  svg.querySelectorAll('[data-point],[data-junction]').forEach(el => {
    const id = el.dataset.point || el.dataset.junction;
    el.classList.toggle('wire-origin', id === draft.origin.id);
    el.classList.toggle('wire-target', id === target?.id);
  });
  svg.querySelectorAll('[data-wire-index]').forEach(el => {
    el.classList.toggle('wire-target', state.wires[Number(el.dataset.wireIndex)] === target?.wire);
  });
}

function finishWireDraft(target) {
  const draft = state.wireDraft;
  const {origin, corners} = draft;
  const alreadyConnected = origin.id && target.id && state.wires.some(w =>
    (w.a === origin.id && w.b === target.id) || (w.a === target.id && w.b === origin.id));
  if (alreadyConnected) {
    state.wireDraft = null;
    renderCustomCircuit();
    toast('这两个端子已经接有导线');
    return;
  }
  const points = [...corners.slice(0, -1), ...routeToWireTarget(draft, target)];
  if (points.length < 2) {
    if (state.drawMode === 'move') {
      clearWireDraft();
      renderCustomCircuit();
    }
    toast('两个接线点重合，请先拉开距离');
    return;
  }

  const edit = {added:[], replaced:[], junctions:[]};
  const a = origin.id || splitWireAt(origin, edit);
  const b = target.id || splitWireAt(target, edit);
  const wire = {a, b, points};
  if (corners.length === 1) wire.direction = draft.initialDirection;
  state.wires.push(wire);
  edit.added.push(wire);
  state.wireHistory.push(edit);
  state.wireDraft = null;
  invalidateResults();
  renderCustomCircuit();
  toast(edit.junctions.length ? '导线已连接，并添加分支接点' : '导线已连接');
}

function addJunction(position) {
  let number = 1;
  while (state.junctions.some(j => j.id === 'J' + number)) number++;
  const id = 'J' + number;
  state.junctions.push({id, ...position});
  return id;
}

function splitWireAt(contact, edit) {
  const {wire, points, segment, pos} = contact;
  const id = addJunction(pos);
  const index = state.wires.indexOf(wire);
  const left = {a:wire.a, b:id, points:distinctWirePoints([...points.slice(0, segment + 1), pos])};
  const right = {a:id, b:wire.b, points:distinctWirePoints([pos, ...points.slice(segment + 1)])};
  edit.junctions.push(id);
  edit.replaced.push({wire, left, right});
  edit.added.push(left, right);
  state.wires.splice(index, 1, left, right);
  return id;
}

function nextPartId(type) {
  let number = 1;
  while (state.parts.some(part => part.id === type + number)) number++;
  return type + number;
}

function wirePolyline(points) {
  return points.map((p, i) => (i ? 'L ' : 'M ') + p.x + ' ' + p.y).join(' ');
}

function distinctWirePoints(points) {
  return points.filter((p, i) => !i || p.x !== points[i - 1].x || p.y !== points[i - 1].y);
}

function routeWire(start, end, direction, targetId) {
  if (start.x === end.x && start.y === end.y) return [start];
  const forward = wireDirections[direction];
  const sideways = wireDirections[(direction + 1) % 4];
  const targetPart = targetId && state.parts.find(p => p.a === targetId || p.b === targetId);
  const lead = Math.min(18, Math.hypot(end.x - start.x, end.y - start.y) / 3);
  const exit = targetPart ? wireDirections[endpointDirection(targetId)] : {x:0, y:0};
  const approach = {x:end.x + exit.x * lead, y:end.y + exit.y * lead};
  const dx = approach.x - start.x;
  const dy = approach.y - start.y;
  const along = dx * forward.x + dy * forward.y;
  const across = dx * sideways.x + dy * sideways.y;
  const points = [start];
  const offset = (a, b) => ({x:start.x + a * forward.x + b * sideways.x, y:start.y + a * forward.y + b * sideways.y});

  if (along > 0) {
    points.push(offset(along, 0));
  } else {
    // Keep an outgoing segment even when the cursor is beside or behind the terminal.
    points.push(offset(24, 0));
    points.push(offset(24, across || 24));
    points.push(offset(along, across || 24));
  }
  points.push(approach, end);
  if (targetPart) {
    let previous = points.length - 3;
    while (previous >= 0 && points[previous].x === approach.x && points[previous].y === approach.y) previous--;
    const prior = points[previous];
    const arrivalReverses = prior && (approach.x - prior.x) * exit.x + (approach.y - prior.y) * exit.y > 0;
    if (arrivalReverses) {
      const lane = 24;
      const bend = prior === start ? offset(24, 0) : prior;
      points.splice(previous + 1, points.length,
        bend,
        {x:bend.x - exit.y * lane, y:bend.y + exit.x * lane},
        {x:approach.x - exit.y * lane, y:approach.y + exit.x * lane},
        approach, end);
    }
  }
  return distinctWirePoints(points);
}

function wireGeometry(wire) {
  const original = wire.points || [];
  const start = endpointPos(wire.a) || original[0];
  const end = endpointPos(wire.b) || original[original.length - 1];
  if (!start || !end) return [];
  const moved = (position, old) => !old || position.x !== old.x || position.y !== old.y;
  if (!moved(start, original[0]) && !moved(end, original[original.length - 1])) return original;
  if (wire.direction !== undefined || original.length < 2) {
    return routeWire(start, end, wire.direction ?? endpointDirection(wire.a), wire.b);
  }
  const vertices = [start, ...original.slice(1, -1), end];
  const points = [start];
  for (let i = 1; i < vertices.length; i++) {
    const a = vertices[i - 1];
    const b = vertices[i];
    if (a.x !== b.x && a.y !== b.y) {
      const horizontal = original[i - 1].y === original[i].y;
      points.push(horizontal ? {x:b.x, y:a.y} : {x:a.x, y:b.y});
    }
    points.push(b);
  }
  return distinctWirePoints(points);
}

function updateParameterPrompt(){const type=$('#drawType').value,isSwitch=type==='S',info=parameterInfo[type];$('#drawParamWrap').hidden=isSwitch;$('#drawStateWrap').hidden=!isSwitch;if(isSwitch)return;$('#paramLabel').innerHTML=`${info.label} <b>* 必填</b>`;const unit=$('#drawUnit');unit.innerHTML=unitOptions[type].map(([label])=>`<option value="${label}">${label}</option>`).join('');$('#paramHint').textContent='填写纯数字，再选择对应单位。';$('#drawValue').placeholder='数值';$('#drawValue').setAttribute('aria-label',`${info.label}数值，必填`)}
function getPlacementValue(type){if(type==='S')return $('#drawState').value;const input=$('#drawValue'),raw=input.value.trim(),num=Number(raw),unit=$('#drawUnit').value,scale=unitOptions[type].find(x=>x[0]===unit)?.[1]||1;if(!raw){toast(`请先填写${parameterInfo[type].label}`);input.focus();return null}if(!Number.isFinite(num)||(['R','C','L'].includes(type)&&num<=0)){toast(`${parameterInfo[type].label}请输入有效数字${['R','C','L'].includes(type)?'且必须大于 0':''}`);input.focus();return null}return String(num*scale)}
function updateLastPlacedValue(){const p=state.parts.find(x=>x.id===state.lastPlacedPartId);if(!p)return;const value=getPlacementValue(p.type);if(value===null)return;p.value=value;if(p.type==='S')p.state=value;invalidateResults();renderParts();renderCircuit()}
function displayPartValue(p){if(p.type==='S')return p.state;const choices=unitOptions[p.type]||[],n=Number(p.value);if(!Number.isFinite(n)||!n)return p.value;const unit=choices.find(([,scale])=>Math.abs(n/scale)>=1&&Math.abs(n/scale)<1000)||choices[choices.length-1];return unit?`${Number((n/unit[1]).toPrecision(4))} ${unit[0]}`:p.value}
function invalidateResults(){state.last=null;$('#solveStatus').textContent='待重新分析';$('#unknownCount').textContent='—';$('#equationBox').textContent='电路已修改，运行分析以生成矩阵方程。';$('#resultBox').innerHTML='<div class="empty">运行分析后显示节点电压与支路电流</div>';$('#stepsBox').innerHTML='<div class="empty">完成一次分析后显示逐步推导。</div>';$('#wavePlot').className='empty';$('#wavePlot').textContent='运行分析后绘制节点电压波形';$('#plotCaption').textContent='时域显示'}
function clearWireDraft() {
  state.wireDraft = null;
  state.wirePointer = null;
}

function undoWire() {
  if (state.wireDraft) {
    clearWireDraft();
    renderCustomCircuit();
    toast('已取消当前接线');
    return;
  }
  let edit = state.wireHistory.pop();
  while (edit && !edit.added.every(wire => state.wires.includes(wire))) edit = state.wireHistory.pop();
  if (edit) {
    for (const {wire, left, right} of edit.replaced) {
      state.wires[state.wires.indexOf(left)] = wire;
      state.wires.splice(state.wires.indexOf(right), 1);
    }
    state.wires = state.wires.filter(wire => !edit.added.includes(wire));
    state.junctions = state.junctions.filter(junction => !edit.junctions.includes(junction.id));
  } else if (state.wires.length) {
    state.wires.pop();
  } else {
    toast('目前没有可撤销的导线');
    return;
  }
  invalidateResults();
  renderCircuit();
}
function startNewCircuit(){clearWireDraft();state.movePointer=null;state.wireHistory=[];state.custom=true;state.parts=[];state.wires=[];state.junctions=[{id:'0',x:450,y:310}];state.pendingNodes=[];state.last=null;state.drawMode='place';$('#solveStatus').textContent='等待运行';$('#unknownCount').textContent='—';$('#equationBox').textContent='点击「运行分析」生成矩阵方程 Ax = z。';$('#resultBox').innerHTML='<div class="empty">画好电路并运行分析后显示结果</div>';$('#stepsBox').innerHTML='<div class="empty">完成一次分析后显示逐步推导。</div>';renderParts();renderCustomCircuit()}
function svgPoint(e,svg){const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const q=p.matrixTransform(svg.getScreenCTM().inverse());return {x:q.x,y:q.y}}
function pickNode(n){if(state.pendingNodes.length&&state.pendingNodes[0]===n){toast('请选择另一个节点');return}state.pendingNodes.push(n);if(state.pendingNodes.length<2){renderCircuit();return}const [a,b]=state.pendingNodes;state.pendingNodes=[];const type=$('#drawType').value,value=type==='S'?'closed':($('#drawValue').value.trim()||'1k');const idx=state.parts.filter(p=>p.type===type).reduce((m,p)=>Math.max(m,Number(p.id.slice(1))||0),0)+1;state.parts.push({id:`${type}${idx}`,type,a,b,value,state:'closed'});state.last=null;renderParts();renderCircuit();toast(`${type}${idx} 已连接 ${a} 与 ${b}`)}
function setCustomMode(mode) {
  if (!state.custom) startNewCircuit();
  state.lastPlacedPartId = null;
  clearWireDraft();
  state.movePointer = null;
  state.drawMode = mode;
  state.pendingNodes = [];
  renderCircuit();
}
function canvasContentBounds(){const pts=[];state.parts.forEach(p=>{if(Number.isFinite(p.x)&&Number.isFinite(p.y)){const r=(p.rotation||0)*Math.PI/180,hw=Math.abs(Math.cos(r))*65+Math.abs(Math.sin(r))*40,hh=Math.abs(Math.sin(r))*65+Math.abs(Math.cos(r))*40;pts.push({x:p.x-hw,y:p.y-hh},{x:p.x+hw,y:p.y+hh})}});if(!state.custom)Object.values(state.nodePos).forEach(p=>pts.push({x:p.x-30,y:p.y-25},{x:p.x+30,y:p.y+25}));state.junctions.forEach(j=>pts.push({x:j.x-20,y:j.y-20},{x:j.x+20,y:j.y+20}));state.wires.forEach(w=>wireGeometry(w).forEach(p=>pts.push(p)));if(!pts.length)return {left:0,top:0,right:900,bottom:360};return {left:Math.min(...pts.map(p=>p.x)),top:Math.min(...pts.map(p=>p.y)),right:Math.max(...pts.map(p=>p.x)),bottom:Math.max(...pts.map(p=>p.y))}}
function fitCanvasViewBox(expanded=false){const svg=$('#circuitSvg'),rect=svg.getBoundingClientRect(),bounds=canvasContentBounds(),pad=expanded?70:35,cx=(bounds.left+bounds.right)/2,cy=(bounds.top+bounds.bottom)/2;let width,height;if(expanded){const zoomOut=0.65;width=Math.max(rect.width/zoomOut,bounds.right-bounds.left+pad*2);height=Math.max(rect.height/zoomOut,bounds.bottom-bounds.top+pad*2)}else{const ratio=rect.width/(rect.height||360);width=bounds.right-bounds.left+pad*2;height=bounds.bottom-bounds.top+pad*2;if(width/height<ratio)width=height*ratio;else height=width/ratio}svg.setAttribute('viewBox',`${cx-width/2} ${cy-height/2} ${width} ${height}`)}
function clampCanvas(value,axis,padding){const box=$('#circuitSvg').viewBox.baseVal,min=axis==='x'?box.x:box.y,max=axis==='x'?box.x+box.width:box.y+box.height;return Math.max(min+padding,Math.min(max-padding,value))}
function openCanvas(){const overlay=$('#canvasOverlay');if(!overlay.hidden)return;state.previousBodyOverflow=document.body.style.overflow;$('#canvasControls').appendChild($('#drawToolbar'));$('#canvasStage').appendChild($('#board'));overlay.hidden=false;document.body.style.overflow='hidden';requestAnimationFrame(()=>{fitCanvasViewBox(true);renderCircuit()})}
function closeCanvas(){const overlay=$('#canvasOverlay');if(overlay.hidden)return;clearWireDraft();state.movePointer=null;state.pendingNodes=[];overlay.hidden=true;$('#toolbarHome').insertAdjacentElement('afterend',$('#drawToolbar'));$('#canvasHome').insertAdjacentElement('afterend',$('#board'));document.body.style.overflow=state.previousBodyOverflow||'';requestAnimationFrame(()=>{fitCanvasViewBox(false);renderCircuit()})}
window.addEventListener('resize',()=>{if(!$('#canvasOverlay').hidden)requestAnimationFrame(()=>fitCanvasViewBox(true))});
function setDeleteMode(){if(!state.custom){toast('初始示例可在下方元件表点击“删除”；新建电路后可直接在画布删除。');return}setCustomMode('delete')}
function removeConnectedWires(ids) {
  const touches = wire => ids.includes(wire.a) || ids.includes(wire.b);
  state.wires = state.wires.filter(wire => !touches(wire));
  state.wireHistory = state.wireHistory.filter(edit =>
    !edit.added.some(touches) && !edit.replaced.some(({wire}) => touches(wire)));
  clearWireDraft();
  state.pendingNodes = state.pendingNodes.filter(id => !ids.includes(id));
}

function deletePart(id) {
  const part = state.parts.find(p => p.id === id);
  if (!part) return;
  state.parts = state.parts.filter(p => p !== part);
  removeConnectedWires([part.a, part.b]);
  invalidateResults();
  renderParts();
  renderCircuit();
  toast(id + ' 及相连导线已删除');
}

function deleteJunction(id) {
  state.junctions = state.junctions.filter(junction => junction.id !== id);
  removeConnectedWires([id]);
  invalidateResults();
  renderCustomCircuit();
  toast((id === '0' ? 'GND' : id) + ' 接点及相连导线已删除');
}
function rotatePart(id){const p=state.parts.find(x=>x.id===id);if(!p)return;p.rotation=((p.rotation||0)+90)%360;invalidateResults();renderCustomCircuit();toast(`${id} 已旋转 ${p.rotation}°`)}
function stamp(a,b,conductance,A,z,gmap,terms,label,description){const ia=a==='0'?-1:gmap.get(a),ib=b==='0'?-1:gmap.get(b);if(ia>=0)A[ia][ia]+=conductance;if(ib>=0)A[ib][ib]+=conductance;if(ia>=0&&ib>=0){A[ia][ib]-=conductance;A[ib][ia]-=conductance}terms.push({label,description,lines:[`G = ${fmt(conductance)} S`,`在 A 中加入导纳 stamp：(${a}, ${b})`]})}
function fmt(x){if(!Number.isFinite(x))return String(x);if(Math.abs(x)<1e-12)return '0';return Number(x.toPrecision(5)).toString()}
function solveLinear(A,b){const n=b.length,M=A.map((r,i)=>[...r,b[i]]),pivots=[];for(let k=0;k<n;k++){let p=k;for(let i=k+1;i<n;i++)if(Math.abs(M[i][k])>Math.abs(M[p][k]))p=i;if(Math.abs(M[p][k])<1e-13)throw Error('矩阵奇异：电路可能存在浮置节点、短路冲突或缺少接地路径。');[M[k],M[p]]=[M[p],M[k]];const d=M[k][k];for(let j=k;j<=n;j++)M[k][j]/=d;for(let i=0;i<n;i++)if(i!==k){const q=M[i][k];if(Math.abs(q)>1e-15)for(let j=k;j<=n;j++)M[i][j]-=q*M[k][j]}pivots.push({k,p,d});}return {x:M.map(r=>r[n]),pivots}}
const cx=(re=0,im=0)=>({re,im}),cadd=(a,b)=>cx(a.re+b.re,a.im+b.im),csub=(a,b)=>cx(a.re-b.re,a.im-b.im),cmul=(a,b)=>cx(a.re*b.re-a.im*b.im,a.re*b.im+a.im*b.re),cdiv=(a,b)=>{const d=b.re*b.re+b.im*b.im;return cx((a.re*b.re+a.im*b.im)/d,(a.im*b.re-a.re*b.im)/d)},cabs=a=>Math.hypot(a.re,a.im),cdeg=a=>Math.atan2(a.im,a.re)*180/Math.PI,cfmt=a=>`${fmt(a.re)} ${a.im<0?'−':'+'} j${fmt(Math.abs(a.im))}`;
function solveComplex(A,b){const n=b.length,M=A.map((r,i)=>[...r,b[i]]),pivots=[];for(let k=0;k<n;k++){let p=k;for(let i=k+1;i<n;i++)if(cabs(M[i][k])>cabs(M[p][k]))p=i;if(cabs(M[p][k])<1e-13)throw Error('复数矩阵奇异：检查浮置节点或电源约束。');[M[k],M[p]]=[M[p],M[k]];const d=M[k][k];for(let j=k;j<=n;j++)M[k][j]=cdiv(M[k][j],d);for(let i=0;i<n;i++)if(i!==k){const q=M[i][k];if(cabs(q)>1e-15)for(let j=k;j<=n;j++)M[i][j]=csub(M[i][j],cmul(q,M[k][j]))}pivots.push(k)}return{x:M.map(r=>r[n]),pivots}}
function runACAnalysis(){
  const f=Number($('#acFrequency').value);if(!(f>0)){toast('频率必须大于 0 Hz');return}const w=2*Math.PI*f;let ps=state.parts.map(p=>({...p}));
  ps=ps.filter(p=>!(p.type==='S'&&p.state==='open'));let parent={};for(const p of ps)for(const n of[p.a,p.b])parent[n]=n;for(const q of state.wires.filter(w=>w.a&&w.b))for(const n of[q.a,q.b])parent[n]=n;for(const q of state.junctions)parent[q.id]=q.id;const find=n=>{if(parent[n]!==n)parent[n]=find(parent[n]);return parent[n]},union=(a,b)=>{a=find(a);b=find(b);if(a!==b){if(a==='0'||b==='0')parent[a==='0'?b:a]='0';else parent[b]=a}};state.wires.filter(q=>q.a&&q.b).forEach(q=>union(q.a,q.b));ps.filter(p=>p.type==='S').forEach(p=>union(p.a,p.b));const allRoots=[...new Set(ps.flatMap(p=>[find(p.a),find(p.b)]))],hasGround=allRoots.includes('0'),rawRoots=allRoots.filter(n=>n!=='0').sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),floatingReference=!hasGround&&rawRoots.length?rawRoots[0]:null;if(floatingReference)ps=ps.map(p=>({...p,a:find(p.a)===floatingReference?'0':find(p.a),b:find(p.b)===floatingReference?'0':find(p.b)}));const roots=[...new Set(ps.flatMap(p=>[p.a,p.b]))].filter(n=>n!=='0').sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),nm=new Map(roots.map((n,i)=>[n,state.custom?`N${i+1}`:n]));ps=ps.map(p=>({...p,a:p.a==='0'?'0':nm.get(p.a),b:p.b==='0'?'0':nm.get(p.b)}));const nodes=state.custom?roots.map((_,i)=>`N${i+1}`):roots,g=new Map(nodes.map((n,i)=>[n,i])),vs=ps.filter(p=>p.type==='V'),N=nodes.length+vs.length;if(!N){toast('请先添加电路元件');return}
  const A=Array.from({length:N},()=>Array.from({length:N},()=>cx())),z=Array.from({length:N},()=>cx()),terms=[];const stamp=(a,b,y)=>{const i=g.get(a),j=g.get(b);if(i!==undefined)A[i][i]=cadd(A[i][i],y);if(j!==undefined)A[j][j]=cadd(A[j][j],y);if(i!==undefined&&j!==undefined){A[i][j]=csub(A[i][j],y);A[j][i]=csub(A[j][i],y)}};
  ps.forEach(p=>{const v=parseValue(p.value);if(['R','C','L'].includes(p.type)){const y=p.type==='R'?cx(1/v):p.type==='C'?cx(0,w*v):cx(0,-1/(w*v));stamp(p.a,p.b,y);terms.push({label:p.id,description:`${p.id} 复导纳 ${cfmt(y)} S 写入节点矩阵。`,lines:[p.type==='R'?`Y = 1/R = ${fmt(1/v)} S`:p.type==='C'?`Y = jωC = j${fmt(w*v)} S`:`Y = 1/(jωL) = −j${fmt(1/(w*v))} S`]})}else if(p.type==='I'){if(g.has(p.a))z[g.get(p.a)]=csub(z[g.get(p.a)],cx(v));if(g.has(p.b))z[g.get(p.b)]=cadd(z[g.get(p.b)],cx(v))}});
  vs.forEach((p,k)=>{const r=nodes.length+k,i=g.get(p.a),j=g.get(p.b);if(i!==undefined){A[i][r]=cadd(A[i][r],cx(1));A[r][i]=cadd(A[r][i],cx(1))}if(j!==undefined){A[j][r]=csub(A[j][r],cx(1));A[r][j]=csub(A[r][j],cx(1))}z[r]=cx(parseValue(p.value));terms.push({label:p.id,description:`理想电压源加入支路电流未知量和电压约束。`,lines:[`${p.a} − ${p.b} = ${fmt(parseValue(p.value))}∠0° V`]})});
  try{const sol=solveComplex(A,z),unknowns=[...nodes.map(n=>`V(${n})`),...vs.map(p=>`I(${p.id})`)];state.last={type:'ac',A,z,x:sol.x,nodes,vs,unknowns,terms,pivots:sol.pivots,parts:ps,frequency:f,floatingReference};$('#equationBox').textContent=`交流 MNA：A(jω)x = z\nf = ${fmt(f)} Hz，ω = 2πf = ${fmt(w)} rad/s\n`+A.map((r,i)=>`[ ${r.map(cfmt).join('  ')} ] [${unknowns[i]}] = ${cfmt(z[i])}`).join('\n')+`\n\n解向量：\n`+sol.x.map((q,i)=>`${unknowns[i]} = ${fmt(cabs(q))} ∠ ${fmt(cdeg(q))}°`).join('\n');renderACResult();renderACSteps();renderWaveform();$('#solveStatus').textContent='已收敛';$('#unknownCount').textContent=N;$('#resultCaption').textContent='峰值相量：幅值 / 相位';toast('交流相量分析完成')}catch(e){toast(e.message);$('#solveStatus').textContent='求解失败';$('#unknownCount').textContent='—';$('#equationBox').textContent=`交流求解失败：${e.message}`}
}
function renderACResult(){const {x,nodes,vs,parts,frequency}=state.last,polar=(z,unit)=>`${fmt(cabs(z))} ∠ ${fmt(cdeg(z))}° ${unit}`,voltage=n=>n==='0'?cx():nodes.includes(n)?x[nodes.indexOf(n)]:null;const rows=nodes.map((n,i)=>[`V(${n})`,polar(x[i],'V')]);vs.forEach((p,k)=>rows.push([`I(${p.id})`,polar(x[nodes.length+k],'A')]));const branchRows=parts.map(p=>{const va=voltage(p.a),vb=voltage(p.b),v=va&&vb?csub(va,vb):null;let i=null,relation='';if(p.type==='I'){i=cx(parseValue(p.value));relation='独立电流源，方向 a → b'}else if(p.type==='V'){const k=vs.findIndex(q=>q.id===p.id);i=k<0?null:x[nodes.length+k];relation='理想电压源支路电流，正方向 a → b'}else if(v){if(p.type==='R'){i=cmul(v,cx(1/parseValue(p.value)));relation=`I=V/R，R=${fmt(parseValue(p.value))} Ω`}else if(p.type==='C'){i=cmul(v,cx(0,2*Math.PI*frequency*parseValue(p.value)));relation=`I=jωCV，f=${fmt(frequency)} Hz`}else if(p.type==='L'){i=cmul(v,cx(0,-1/(2*Math.PI*frequency*parseValue(p.value))));relation=`I=V/(jωL)，f=${fmt(frequency)} Hz`}}return `<tr><td>${p.id}（${labels[p.type]}）</td><td>${v?polar(v,'V'):'—'}</td><td>${i?polar(i,'A'):'—'}</td><td>${relation}</td></tr>`});$('#resultBox').innerHTML=`<table class="result-table"><thead><tr><th>相量</th><th style="text-align:right">峰值 ∠ 相位</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</tbody></table><h3 class="analysis-subtitle">元件支路相量（a → b）</h3><div class="table-wrap"><table class="result-table"><thead><tr><th>元件</th><th>电压 Vab</th><th>电流 Iab</th><th>计算关系</th></tr></thead><tbody>${branchRows.join('')}</tbody></table></div><p class="note">表中为峰值相量；正相位方向按复数相量约定。电流参考方向为 a → b。</p>`}
function renderACSteps(){const {terms,pivots,x,unknowns,frequency,floatingReference}=state.last,items=[{label:'先看频率和未知数',description:`交流频率为 ${fmt(frequency)} Hz。结果里的电压、电流会同时显示大小和相位。`,lines:[`需要求 ${unknowns.length} 个未知数：${unknowns.join('、')}`,floatingReference?`没有接地，暂把节点 ${floatingReference} 作为 0 V 起点。`:'以 GND（节点 0）作为 0 V 起点。']},...terms.map(t=>({label:`${t.label} 怎么参与计算`,description:t.description,lines:t.lines})),{label:'整理交流方程',description:'把电阻、电容、电感和电源的关系放进方程组。交流电容和电感的作用会随频率变化。',lines:[`A × x = z；本例有 ${state.last.A.length} 条方程。`,`系数包含实部和虚部，用来记录相位差。`]},{label:'解出大小和相位',description:'计算机逐步整理复数方程，得到每个节点的电压和每个电压源的电流。',lines:[`整理了 ${pivots.length} 步。`,`结果：${x.map((v,i)=>`${unknowns[i]} = ${cfmt(v)}`).join('；')}`]}];$('#stepsBox').innerHTML=items.map((s,i)=>`<div class="step"><div class="step-n">${i+1}</div><div><h3>${s.label}</h3><p>${s.description}<br>${s.lines.map(l=>`<code>${l}</code>`).join('<br>')}</p></div></div>`).join('')}
function renderWaveform(){const {nodes,x,frequency,type}=state.last;if(!nodes.length){$('#wavePlot').innerHTML='<div class="empty">没有非参考节点可绘制</div>';return}const W=760,H=190,left=54,top=14,innerW=680,innerH=135,pts=[];let A,phase;if(type==='ac'){A=cabs(x[0]);phase=Math.atan2(x[0].im,x[0].re);for(let i=0;i<=120;i++){const t=i/120*2*Math.PI,y=A*Math.cos(t+phase),px=left+i/120*innerW,py=top+innerH/2-y/(A||1)*innerH*.42;pts.push(`${px.toFixed(1)},${py.toFixed(1)}`)}$('#plotCaption').textContent=`V(${nodes[0]}) · ${fmt(frequency)} Hz · 2 周期`}else{A=Math.abs(x[0]);const py=top+innerH/2-x[0]/(A||1)*innerH*.42;pts.push(`${left},${py}`,`${left+innerW},${py}`);$('#plotCaption').textContent=`V(${nodes[0]}) · 直流稳态`}$('#wavePlot').className='';$('#wavePlot').innerHTML=`<svg class="wave-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="节点电压波形"><line x1="${left}" y1="${top+innerH/2}" x2="${left+innerW}" y2="${top+innerH/2}" class="wave-axis"/><line x1="${left}" y1="${top}" x2="${left}" y2="${top+innerH}" class="wave-axis"/><line x1="${left}" y1="${top+innerH*.25}" x2="${left+innerW}" y2="${top+innerH*.25}" class="wave-grid"/><line x1="${left}" y1="${top+innerH*.75}" x2="${left+innerW}" y2="${top+innerH*.75}" class="wave-grid"/><polyline points="${pts.join(' ')}" class="wave-line"/><text x="8" y="22" class="wave-label">V (V)</text><text x="${left}" y="178" class="wave-label">0</text><text x="${left+innerW}" y="178" text-anchor="end" class="wave-label">${type==='ac'?'2T':'t'}</text><text x="${left+innerW/2}" y="188" text-anchor="middle" class="wave-label">时间</text><text x="${left+innerW-4}" y="18" text-anchor="end" class="wave-label">${type==='ac'?'峰值':'稳态'} ${fmt(A)} V</text></svg>`}
function runAnalysis(){
  if($('#analysisType').value==='ac'){runACAnalysis();return}
  let ps=state.parts.map(p=>({...p}));for(const p of ps){if(!validNode(p.a)||!validNode(p.b)){toast(`${p.id} 节点名无效`);return}if(p.a===p.b&&p.type!=='S'){toast(`${p.id} 两端不能连接到同一节点`);return}if(!['S'].includes(p.type)&&(!Number.isFinite(parseValue(p.value))||(p.type==='R'&&parseValue(p.value)<=0))){toast(`${p.id} 参数无法解析，请输入如 1k、10u 或 5`);return}}
  // DC equivalence: capacitor open, inductor and closed ideal switch short; open switch is open.
  ps=ps.filter(p=>p.type!=='C'&&!(p.type==='S'&&p.state==='open'));
  let parent={};for(const p of ps)for(const n of [p.a,p.b])parent[n]=n;for(const w of state.wires.filter(q=>q.a&&q.b))for(const n of [w.a,w.b])parent[n]=n;for(const j of state.junctions)parent[j.id]=j.id;const find=n=>{if(parent[n]!==n)parent[n]=find(parent[n]);return parent[n]};const union=(a,b)=>{a=find(a);b=find(b);if(a!==b){if(a==='0'||b==='0'){parent[a==='0'?b:a]='0'}else parent[b]=a}};state.wires.filter(w=>w.a&&w.b).forEach(w=>union(w.a,w.b));ps.filter(p=>p.type==='L'||p.type==='S').forEach(p=>union(p.a,p.b));
  const canon=n=>find(n);ps=ps.map(p=>({...p,a:canon(p.a),b:canon(p.b)}));const nodeSet=new Set(ps.flatMap(p=>[p.a,p.b]));const hasGround=nodeSet.has('0');nodeSet.delete('0');const floatingReference=!hasGround&&nodeSet.size?([...nodeSet].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))[0]):null;if(floatingReference)ps=ps.map(p=>({...p,a:p.a===floatingReference?'0':p.a,b:p.b===floatingReference?'0':p.b}));const normalizedNodes=new Set(ps.flatMap(p=>[p.a,p.b]));normalizedNodes.delete('0');const roots=[...normalizedNodes].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));const netNames=new Map(roots.map((n,i)=>[n,state.custom?`N${i+1}`:n]));if(state.custom)ps=ps.map(p=>({...p,a:p.a==='0'?'0':netNames.get(p.a),b:p.b==='0'?'0':netNames.get(p.b)}));const nodes=state.custom?roots.map((_,i)=>`N${i+1}`):roots;const g=new Map(nodes.map((n,i)=>[n,i]));const vs=ps.filter(p=>p.type==='V'),N=nodes.length+vs.length;const A=Array.from({length:N},()=>Array(N).fill(0)),z=Array(N).fill(0),terms=[];if(!N){toast('请至少添加一个有源元件');return}
  ps.forEach(p=>{const a=p.a,b=p.b,v=parseValue(p.value);if(p.type==='R'){stamp(a,b,1/v,A,z,g,terms,p.id,`${p.id} 电阻 ${p.value}：两端并联导纳 1/R = ${fmt(1/v)} S。`)}else if(p.type==='I'){if(g.has(a))z[g.get(a)]-=v;if(g.has(b))z[g.get(b)]+=v;terms.push({label:p.id,description:`${p.id} 电流源 ${fmt(v)} A，方向 ${a} → ${b}；按 KCL 写入右端向量 z。`,lines:[`${a} 行：${a==='0'?'不写入':`z${g.get(a)+1} -= ${fmt(v)}`}`,`${b} 行：${b==='0'?'不写入':`z${g.get(b)+1} += ${fmt(v)}`}`]})}});
  vs.forEach((p,k)=>{const row=nodes.length+k,ia=g.get(p.a),ib=g.get(p.b),v=parseValue(p.value);if(ia!==undefined)A[ia][row]+=1;if(ib!==undefined)A[ib][row]-=1;if(ia!==undefined)A[row][ia]+=1;if(ib!==undefined)A[row][ib]-=1;z[row]=v;terms.push({label:p.id,description:`${p.id} 理想电压源：增加支路电流未知量 i${p.id}，并加入约束 V(${p.a}) − V(${p.b}) = ${fmt(v)} V。`,lines:[`MNA 第 ${row+1} 行/列：电压约束与支路电流耦合`,`z${row+1} = ${fmt(v)} V`]})});
  if(N>9){toast('当前演示求解限制为 9 个未知量以内');return}
  let solved;try{solved=solveLinear(A,z)}catch(e){toast(e.message);$('#solveStatus').textContent='求解失败';$('#unknownCount').textContent='—';$('#equationBox').textContent=`直流求解失败：${e.message}`;return}
  const unknowns=[...nodes.map(n=>`V(${n})`),...vs.map(p=>`I(${p.id})`)];state.last={type:'dc',A,z,x:solved.x,nodes,vs,unknowns,terms,pivots:solved.pivots,parts:ps,floatingReference};renderResult();renderEquation();renderSteps();renderWaveform();$('#resultCaption').textContent='单位：V / A';$('#solveStatus').textContent='已收敛';$('#unknownCount').textContent=N;toast('直流工作点已求解');
}
function renderEquation(){const {A,z,x,unknowns}=state.last,n=A.length;const rows=A.map((r,i)=>`[ ${r.map(fmt).map(s=>s.padStart(9)).join(' ')} ]  [${unknowns[i]}] = ${fmt(z[i])}`).join('\n');const vector=x.map((v,i)=>`${unknowns[i].padEnd(9)} = ${fmt(v)}`).join('\n');$('#equationBox').innerHTML=`先把电路写成「系数 × 未知数 = 已知数」。A 是系数表，x 是要找的电压和电流，z 是电源提供的数值。\n\n<span class="accent">方程组：A × x = z</span>\n${rows}\n\n<span class="accent">计算结果：</span>\n${vector}`}
function renderResult(){const {x,nodes,vs,parts}=state.last;let rows=nodes.map((n,i)=>[`V(${n})`,`<b>${fmt(x[i])}</b> V`]);vs.forEach((p,k)=>rows.push([`I(${p.id})`,`<b>${fmt(x[nodes.length+k])}</b> A`]));const voltage=n=>n==='0'?0:(nodes.includes(n)?x[nodes.indexOf(n)]:null),branchRows=parts.map(p=>{const va=voltage(p.a),vb=voltage(p.b),v=va===null||vb===null?null:va-vb;let current=null,relation='';if(p.type==='R'){current=v===null?null:v/parseValue(p.value);relation=`I=V/R，R=${fmt(parseValue(p.value))} Ω`}else if(p.type==='I'){current=parseValue(p.value);relation='独立电流源，方向 a → b'}else if(p.type==='V'){const k=vs.findIndex(q=>q.id===p.id);current=k<0?null:x[nodes.length+k];relation='理想电压源支路电流，正方向 a → b'}else if(p.type==='L'||p.type==='S'){relation='直流等效为理想短路；支路电流未单独求解'}const power=v===null||current===null?null:v*current;return `<tr><td>${p.id}（${labels[p.type]}）</td><td>${v===null?'—':`${fmt(v)} V`}</td><td>${current===null?'—':`${fmt(current)} A`}</td><td>${power===null?'—':`${fmt(power)} W`}</td><td>${relation}</td></tr>`});$('#resultBox').innerHTML=`<table class="result-table"><thead><tr><th>变量</th><th style="text-align:right">数值</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</tbody></table><h3 class="analysis-subtitle">元件支路量（a → b）</h3><div class="table-wrap"><table class="result-table"><thead><tr><th>元件</th><th>电压 Vab</th><th>电流 Iab</th><th>吸收功率</th><th>计算关系</th></tr></thead><tbody>${branchRows.join('')}</tbody></table></div><p class="note">电压、电流按 a → b 参考方向；正功率表示元件吸收功率，负功率表示元件向电路供能。理想短路支路电流未由当前求解器单独计算。</p>`}
function renderSteps(){const {terms,pivots,x,unknowns,floatingReference}=state.last;const items=[{label:'先看电路要找什么',description:`未知数一共 ${unknowns.length} 个：${unknowns.join('、')||'无'}。V 表示电压，I 表示电流。`,lines:[floatingReference?`没有接地，暂把节点 ${floatingReference} 当作 0 V 起点。`:'有接地时，以 GND（节点 0）作为 0 V 起点。','直流下：电容当作断开，电感和闭合开关当作导线。']},...terms.map(t=>({label:`${t.label} 怎么参与计算`,description:t.description,lines:t.lines})),{label:'把电路变成方程',description:'每个节点的流入电流和流出电流相等；电源还会提供电压或电流条件。把这些关系排成一张系数表。',lines:[`A × x = z；本例有 ${state.last.A.length} 条方程。`,`A 是系数，x 是要求的电压/电流，z 是电源给定值。`]}, {label:'解方程并检查结果',description:'计算机用高斯消元逐步整理方程：先消去同一未知量，再解出剩余未知量。',lines:[`整理了 ${pivots.length} 步。`,`结果：${x.map((v,i)=>`${unknowns[i]} = ${fmt(v)}`).join('；')}`]}];$('#stepsBox').innerHTML=items.map((s,i)=>`<div class="step"><div class="step-n">${i+1}</div><div><h3>${s.label}</h3><p>${s.description}<br>${s.lines.map(l=>`<code>${l}</code>`).join('<br>')}</p></div></div>`).join('')}
function addPart(){const type=$('#newType').value,id=nextPartId(type),value=type==='S'?'open':$('#newValue').value.trim()||'1k';if(state.custom)state.parts.push({id,type,a:`${id}.a`,b:`${id}.b`,value,state:'open',x:350,y:130});else state.parts.push({id,type,a:'n1',b:'0',value,state:'open'});invalidateResults();renderParts();renderCircuit()}
function reset(){clearWireDraft();state.movePointer=null;state.wireHistory=[];state.parts=[{id:'V1',type:'V',a:'n1',b:'0',value:'12',state:'closed'},{id:'R1',type:'R',a:'n1',b:'n2',value:'1k',state:'closed'},{id:'R2',type:'R',a:'n2',b:'0',value:'2k',state:'closed'},{id:'R3',type:'R',a:'n2',b:'0',value:'3k',state:'closed'},{id:'S1',type:'S',a:'n1',b:'n2',value:'open',state:'open'}];state.nodePos={n1:{x:160,y:82},n2:{x:495,y:82},'0':{x:325,y:218}};state.wires=[];state.junctions=[];state.custom=false;state.drawMode='connect';state.pendingNodes=[];state.last=null;$('#analysisType').value='dc';renderParts();renderCircuit();$('#solveStatus').textContent='等待运行';$('#unknownCount').textContent='—';$('#equationBox').textContent='点击「运行分析」生成矩阵方程 Ax = z。';$('#resultBox').innerHTML='<div class="empty">运行分析后显示节点电压与支路电流</div>';$('#stepsBox').innerHTML='<div class="empty">完成一次分析后，这里会逐步解释每个元件如何写入矩阵。</div>'}
$('#addBtn').addEventListener('click',addPart);$('#solveBtn').addEventListener('click',runAnalysis);$('#resetBtn').addEventListener('click',reset);$('#showDc').addEventListener('click',()=>$('#equationBox').scrollIntoView({behavior:'smooth',block:'center'}));$('#showExamples').addEventListener('click',()=>toast('点击右上方“恢复示例”载入预设分压电路。'));$('#showAbout').addEventListener('click',()=>toast('输入节点名并设置元件值，点击运行分析查看 MNA 组装过程。'));
$('#placeMode').addEventListener('click',()=>setCustomMode('place'));$('#wireMode').addEventListener('click',()=>setCustomMode('wire'));$('#junctionMode').addEventListener('click',()=>setCustomMode('junction'));$('#groundMode').addEventListener('click',()=>setCustomMode('ground'));$('#moveMode').addEventListener('click',()=>setCustomMode('move'));$('#rotateMode').addEventListener('click',()=>setCustomMode('rotate'));$('#deleteMode').addEventListener('click',setDeleteMode);$('#undoWire').addEventListener('click',undoWire);$('#newCircuit').addEventListener('click',startNewCircuit);
$('#expandCanvas').addEventListener('click',openCanvas);$('#closeCanvas').addEventListener('click',closeCanvas);
$('#drawType').addEventListener('change',()=>{state.lastPlacedPartId=null;updateParameterPrompt()});$('#drawValue').addEventListener('change',updateLastPlacedValue);$('#drawUnit').addEventListener('change',updateLastPlacedValue);$('#drawState').addEventListener('change',updateLastPlacedValue);
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (state.wireDraft || state.wirePointer || state.pendingNodes.length) {
    clearWireDraft();
    state.pendingNodes = [];
    renderCircuit();
  } else if (!$('#canvasOverlay').hidden) {
    closeCanvas();
  }
});
document.querySelectorAll('.analysis-tabs button').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('.analysis-tabs button').forEach(x=>x.classList.remove('active'));btn.classList.add('active');state.method=btn.dataset.method;$('#analysisHint').textContent=state.method==='mna'?'当前求解器使用改进节点法。直流时电容开路、电感视为短路；开关按当前状态处理。':`${btn.textContent}用于展示方法对比入口；当前计算内核统一采用 MNA。`}));
$('#analysisType').addEventListener('change',e=>{$('#acControls').hidden=e.target.value!=='ac';$('#analysisHint').textContent=e.target.value==='dc'?'直流时电容开路、电感视为短路；开关按当前状态处理。':`交流分析使用复数 MNA，按峰值相量计算；电容和电感按频率换算复导纳。`;if(state.last)invalidateResults()});
updateParameterPrompt();renderParts();renderCircuit();

