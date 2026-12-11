const $ = (s) => document.querySelector(s);
const state = {
  parts: [], method:'mna', last:null, drawMode:'move', pendingNodes:[], wirePointer:null, movePointer:null, wireDraft:null, wireHistory:[], partDialog:null, nodePos:{}, justDragged:false, custom:true, wires:[], junctions:[]
};
state.waveNodes = new Set();
state.probing = false;
const labels={R:'电阻',C:'电容',L:'电感',V:'电压源',I:'电流源',S:'开关'};
const parameterLabels = {R:'电阻值', C:'电容值', L:'电感值', V:'电压值', I:'电流值'};
const defaultUnits = {R:'Ω', C:'μF', L:'mH', V:'V', I:'mA'};
const defaultVoltageAC = {waveform:'cos', amplitude:null, phase:0};
const unitOptions={R:[['Ω',1],['kΩ',1e3],['MΩ',1e6]],C:[['F',1],['mF',1e-3],['μF',1e-6],['nF',1e-9],['pF',1e-12]],L:[['H',1],['mH',1e-3],['μH',1e-6]],V:[['V',1],['mV',1e-3],['kV',1e3]],I:[['A',1],['mA',1e-3],['μA',1e-6]]};
const prefixScales = new Map([['',1],['t',1e12],['g',1e9],['meg',1e6],['k',1e3],['m',1e-3],
  ['u',1e-6],['µ',1e-6],['μ',1e-6],['n',1e-9],['p',1e-12]]);
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2300)}
function parseValue(raw, type) {
  const match = String(raw).trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-zΩµμ]*)$/i);
  if (!match) return NaN;
  const unit = {R:/(?:Ω|ohms?)$/i, C:/F$/i, L:/H$/i, V:/V$/i, I:/A$/i}[type];
  const suffix = unit ? match[2].replace(unit, '') : match[2];
  const prefix = suffix === 'M' ? 'meg' : suffix.toLowerCase();
  return Number(match[1]) * prefixScales.get(prefix);
}
function positiveParameter(type) { return ['R', 'C', 'L'].includes(type); }
function partValue(type, raw) {
  const value = parseValue(raw, type);
  return Number.isFinite(value) && (!positiveParameter(type) || value > 0) ? value : NaN;
}
function partValueMessage(part) {
  return `${part.id} ${parameterLabels[part.type]}需要输入${positiveParameter(part.type) ? '大于 0 的' : ''}有效数值。`;
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
}
function validNode(s){return /^([a-zA-Z][\w.-]*|0)$/.test(s)}
function partParametersMarkup(part) {
  if (part.type === 'S') {
    return `<select class="value state"><option value="closed" ${part.state==='closed'?'selected':''}>闭合</option><option value="open" ${part.state==='open'?'selected':''}>断开</option></select>`;
  }
  if (part.type === 'V' && part.sourceMode === 'ac') {
    return `<button class="btn edit-ac" type="button" data-edit-source="${part.id}" aria-label="编辑 ${part.id} 的交流参数">${fmt(part.ac.amplitude)} V~ · ${fmt($('#acFrequency').valueAsNumber)} Hz</button>`;
  }
  return `<input class="value" value="${escapeHtml(part.value)}" aria-label="${labels[part.type]}参数">`;
}
function renderParts(){
  $('#partsBody').innerHTML=state.parts.map((p,i)=>`<tr data-i="${i}"><td class="id">${p.id}</td><td><select class="type">${Object.entries(labels).map(([k,v])=>`<option value="${k}" ${p.type===k?'selected':''}>${v}</option>`).join('')}</select></td><td><input class="end node-a" value="${escapeHtml(p.a)}" aria-label="节点 a" ${state.custom?'readonly title="自定义画布中通过导线决定连接"':''}></td><td><input class="end node-b" value="${escapeHtml(p.b)}" aria-label="节点 b" ${state.custom?'readonly title="自定义画布中通过导线决定连接"':''}></td><td>${partParametersMarkup(p)}</td><td><button class="del" title="删除 ${p.id}" aria-label="删除 ${p.id}">删除</button></td></tr>`).join('');
  $('#partsBody').querySelectorAll('tr').forEach((tr,i)=>{
    const update = () => {
      const p = state.parts[i];
      p.a = tr.querySelector('.node-a').value.trim() || '0';
      p.b = tr.querySelector('.node-b').value.trim() || '0';
      if (p.type === 'S') {
        p.state = tr.querySelector('.state').value;
        p.value = p.state;
      } else if (!(p.type === 'V' && p.sourceMode === 'ac')) {
        const input = tr.querySelector('input.value');
        p.value = input.value.trim();
        const valid = Number.isFinite(partValue(p.type, p.value));
        input.setAttribute('aria-invalid', String(!valid));
        input.title = valid ? '' : partValueMessage(p);
        if (!valid) toast(input.title);
      }
      invalidateResults();
      renderCircuit();
    };
    tr.querySelector('.type').addEventListener('change', e => {
      const p = state.parts[i];
      p.type = e.target.value;
      p.state = 'closed';
      if (p.type !== 'V') { delete p.sourceMode; delete p.ac; }
      if (p.type === 'S') p.value = p.state;
      else if (!Number.isFinite(partValue(p.type,p.value))) p.value = '1';
      invalidateResults();
      renderParts();
      renderCircuit();
    });
    tr.querySelector('.edit-ac')?.addEventListener('click',() => openPartDialog(state.parts[i]));
    tr.querySelectorAll('input,select').forEach(el=>{if(!el.classList.contains('type'))el.addEventListener('change',update)});tr.querySelector('.del').addEventListener('click',()=>deletePart(state.parts[i].id));
  });
}
function renderCircuit(){
  if(state.custom){renderCustomCircuit();return}
  const svg=$('#circuitSvg'), nodes=[...new Set(state.parts.flatMap(p=>[p.a,p.b]))].filter(n=>n!=='0');
  const all=[...nodes,'0'];all.forEach((n,i)=>{if(!Object.hasOwn(state.nodePos,n))state.nodePos[n]={x:110+(i%4)*155,y:75+Math.floor(i/4)*100}});const pos=state.nodePos;
  const counts={};state.parts.forEach(p=>{const key=[p.a,p.b].sort().join('|');counts[key]=(counts[key]||0)+1});const used={};
  let html='';
  state.parts.forEach(p=>{const key=[p.a,p.b].sort().join('|'),j=used[key]||0;used[key]=j+1;const start=pos[p.a],end=pos[p.b];if(!start||!end)return;
    let dx=end.x-start.x,dy=end.y-start.y,d=Math.hypot(dx,dy)||1,ux=dx/d,uy=dy/d,offset=(j-(counts[key]-1)/2)*24;const px=-uy*offset,py=ux*offset;const x1=start.x+px,y1=start.y+py,x2=end.x+px,y2=end.y+py;const gap=Math.min(38,d*.25), ax=x1+ux*gap,ay=y1+uy*gap,bx=x2-ux*gap,by=y2-uy*gap;let sym='';
    if(p.type==='R'){const pts=[];for(let k=0;k<=8;k++){const q=k/8;const along=ax+(bx-ax)*q,yy=ay+(by-ay)*q,perp=(k===0||k===8)?0:(k%2?7:-7);pts.push(`${along-uy*perp},${yy+ux*perp}`)}sym=`<polyline points="${pts.join(' ')}" class="comp-symbol"/>`}
    else if(p.type==='C'){const mx=(ax+bx)/2,my=(ay+by)/2,px2=-uy*10,py2=ux*10;sym=`<line x1="${mx-px2-ux*4}" y1="${my-py2-uy*4}" x2="${mx-px2+ux*4}" y2="${my-py2+uy*4}" class="comp-symbol"/><line x1="${mx+px2-ux*4}" y1="${my+py2-uy*4}" x2="${mx+px2+ux*4}" y2="${my+py2+uy*4}" class="comp-symbol"/>`}
    else if(p.type==='L'){const mx=(ax+bx)/2,my=(ay+by)/2;sym=`<path d="M ${ax} ${ay} Q ${ax+ux*5-uy*7} ${ay+uy*5+ux*7}, ${ax+ux*10} ${ay+uy*10} Q ${ax+ux*15+uy*7} ${ay+uy*15-ux*7}, ${ax+ux*20} ${ay+uy*20} Q ${ax+ux*25-uy*7} ${ay+uy*25+ux*7}, ${bx} ${by}" class="comp-symbol" fill="none"/>`}
    else if(p.type==='V'||p.type==='I'){const mx=(ax+bx)/2,my=(ay+by)/2,rr=12;sym=`<circle cx="${mx}" cy="${my}" r="${rr}" class="comp-symbol"/><text x="${mx}" y="${my+4}" class="symbol-text" text-anchor="middle">${p.type==='V'?'＋':'→'}</text>`}
    else {const mx=(ax+bx)/2,my=(ay+by)/2;sym=`<line x1="${ax}" y1="${ay}" x2="${mx-4}" y2="${my-4}" class="component-line"/><line x1="${mx-4}" y1="${my-4}" x2="${mx+5}" y2="${my+4}" class="component-line"/><line x1="${mx+5}" y1="${my+4}" x2="${bx}" y2="${by}" class="component-line"/>`}
    const lx=(ax+bx)/2+(-uy)*16,ly=(ay+by)/2+ux*16,polarity=p.type==='V'?`<text x="${x1-uy*13}" y="${y1+ux*13}" class="polarity-positive" text-anchor="middle">+</text><text x="${x2-uy*13}" y="${y2+ux*13}" class="polarity-negative" text-anchor="middle">−</text>`:'';html+=`<line x1="${start.x}" y1="${start.y}" x2="${x1}" y2="${y1}" class="wire"/><line x1="${x1}" y1="${y1}" x2="${ax}" y2="${ay}" class="wire"/><line x1="${bx}" y1="${by}" x2="${x2}" y2="${y2}" class="wire"/><line x1="${x2}" y1="${y2}" x2="${end.x}" y2="${end.y}" class="wire"/>${sym}${polarity}<text x="${lx}" y="${ly}" class="node-label" text-anchor="middle">${p.id} · ${escapeHtml(displayPartValue(p))}</text>`;
  });
  Object.entries(pos).forEach(([n,q])=>{const selected=state.pendingNodes.includes(n);html+=`<g class="node-hit ${selected?'node-selected':''}" data-node="${escapeHtml(n)}"><circle class="node-dot" cx="${q.x}" cy="${q.y}" r="7" fill="${n==='0'?'#0f9f91':'#263f5a'}"/><text x="${q.x}" y="${q.y-14}" class="node-label" text-anchor="middle">${n==='0'?'0 · GND':escapeHtml(n)}</text>${n==='0'?`<path d="M ${q.x} ${q.y+7} v6 m-11 0 h22 m-16 4 h10 m-6 4 h2" class="ground"/>`:''}</g>`});
  svg.innerHTML=html||'<text x="350" y="130" text-anchor="middle" class="node-label">点击「放置节点」开始画电路</text>';
  $('#nodeCount').textContent=`${nodes.length+1} 个节点（含参考节点）`;
  svg.querySelectorAll('.node-hit').forEach(el=>{const n=el.dataset.node;el.addEventListener('pointerdown',e=>{if(state.probing||n==='0')return;state.dragging=n;state.dragStart=[e.clientX,e.clientY];svg.setPointerCapture(e.pointerId);e.stopPropagation()})});
  svg.onpointermove=e=>{if(!state.dragging)return;const pt=svgPoint(e,svg),old=pos[state.dragging];if(Math.hypot(e.clientX-state.dragStart[0],e.clientY-state.dragStart[1])>3)state.justDragged=true;pos[state.dragging]={x:Math.max(22,Math.min(678,pt.x)),y:Math.max(26,Math.min(335,pt.y))};renderCircuit()};
  svg.onpointerup=()=>{state.dragging=null};
  svg.onclick = e => {
    if (state.probing) toggleProbe(state.last?.terminalNodes.get(e.target.closest('.node-hit')?.dataset.node));
  };
  svg.onpointercancel = () => { state.dragging = null; };
  svg.onpointerleave = null;
  svg.oncontextmenu = null;
  svg.onkeydown = null;
  const board = $('#board');
  board.classList.remove('connect-mode','node-mode','wire-ready','edit-ready','dragging-part');
  $('#drawType').classList.remove('tool-active');
  $('#drawToolbar').querySelectorAll('.primary').forEach(button => button.classList.remove('primary'));
  $('#drawHint').textContent = state.probing ? '点节点选择测点，Esc 结束' : '示例电路已载入，可以直接运行分析';
  renderProbeMarks();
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
  const editReady = state.drawMode === 'move' && !state.wireDraft && !state.probing;
  state.wires.forEach((wire, index) => {
    const points = wireGeometry(wire);
    if (points.length > 1) html += `<path d="${wirePolyline(points)}" class="wire custom-wire" data-wire-index="${index}"/>`;
  });
  if (state.wireDraft) {
    const {pos} = state.wireDraft.origin;
    html += `<path d="${wirePolyline(state.wireDraft.corners)}" class="wire custom-wire wire-draft-fixed"/>`;
    html += `<path class="wire-preview wire-draft-preview"/><path class="wire-preview wire-draft-tail"/><circle cx="${pos.x}" cy="${pos.y}" r="5" class="wire-draft-point"/>`;
  }
  const pendingPart = state.partDialog?.isNew ? state.partDialog.part : null;
  const visibleParts = pendingPart ? [...state.parts, pendingPart] : state.parts;
  visibleParts.forEach(p=>{if(!Number.isFinite(p.x)){p.x=350;p.y=130}const x=p.x,y=p.y,rot=p.rotation||0;html+=`<g class="circuit-part${p===pendingPart?' part-placement':''}" transform="rotate(${rot} ${x} ${y})">`;let symbol='';
    if(p.type==='R'){const pts=[];for(let k=0;k<=8;k++){const xx=x-23+k*5.75,yy=y+(k===0||k===8?0:(k%2?-7:7));pts.push(`${xx},${yy}`)}symbol=`<polyline points="${pts.join(' ')}" class="comp-symbol"/>`;html+=`<line x1="${x-44}" y1="${y}" x2="${x-23}" y2="${y}" class="wire"/><line x1="${x+23}" y1="${y}" x2="${x+44}" y2="${y}" class="wire"/>`}
    else if(p.type==='C'){symbol=`<line x1="${x-5}" y1="${y-9}" x2="${x-5}" y2="${y+9}" class="comp-symbol"/><line x1="${x+5}" y1="${y-9}" x2="${x+5}" y2="${y+9}" class="comp-symbol"/>`;html+=`<line x1="${x-44}" y1="${y}" x2="${x-5}" y2="${y}" class="wire"/><line x1="${x+5}" y1="${y}" x2="${x+44}" y2="${y}" class="wire"/>`}
    else if(p.type==='L'){symbol=`<path d="M ${x-22} ${y} a 5 7 0 0 1 10 0 a 5 7 0 0 1 10 0 a 5 7 0 0 1 10 0 a 5 7 0 0 1 10 0" class="comp-symbol" fill="none"/>`;html+=`<line x1="${x-44}" y1="${y}" x2="${x-22}" y2="${y}" class="wire"/><line x1="${x+18}" y1="${y}" x2="${x+44}" y2="${y}" class="wire"/>`}
    else if(p.type==='V'||p.type==='I'){symbol=`<circle cx="${x}" cy="${y}" r="13" class="comp-symbol"/><text x="${x}" y="${y+4}" class="symbol-text" text-anchor="middle">${p.type==='V'?'＋':'→'}</text>`;html+=`<line x1="${x-44}" y1="${y}" x2="${x-13}" y2="${y}" class="wire"/><line x1="${x+13}" y1="${y}" x2="${x+44}" y2="${y}" class="wire"/>`}
    else {symbol=p.state==='open'?`<line x1="${x-18}" y1="${y}" x2="${x-5}" y2="${y}" class="component-line"/><line x1="${x+8}" y1="${y}" x2="${x+20}" y2="${y}" class="component-line"/><line x1="${x-5}" y1="${y}" x2="${x+8}" y2="${y-11}" class="comp-symbol"/>`:`<line x1="${x-20}" y1="${y}" x2="${x+20}" y2="${y}" class="comp-symbol"/>`;html+=`<line x1="${x-44}" y1="${y}" x2="${x-18}" y2="${y}" class="wire"/><line x1="${x+20}" y1="${y}" x2="${x+44}" y2="${y}" class="wire"/>`}
    html+=`${symbol}${p.type==='V'?`<text x="${x-44}" y="${y-12}" transform="rotate(${-rot} ${x-44} ${y-12})" class="polarity-positive" text-anchor="middle">+</text><text x="${x+44}" y="${y-12}" transform="rotate(${-rot} ${x+44} ${y-12})" class="polarity-negative" text-anchor="middle">−</text>`:''}<text x="${x}" y="${y-21}" transform="rotate(${-rot} ${x} ${y-21})" class="node-label" text-anchor="middle">${p.id}</text>`;
    html+=renderPartHit(p, editReady);
    html+=`<circle cx="${x-44}" cy="${y}" r="9" fill="${state.pendingNodes.includes(p.a)?'#f59e0b':'#fff'}" stroke="#0f9f91" stroke-width="2" class="point-hit" data-point="${p.a}"/><circle cx="${x+44}" cy="${y}" r="9" fill="${state.pendingNodes.includes(p.b)?'#f59e0b':'#fff'}" stroke="#0f9f91" stroke-width="2" class="point-hit" data-point="${p.b}"/><text x="${x-44}" y="${y+22}" transform="rotate(${-rot} ${x-44} ${y+22})" class="node-label" text-anchor="middle">a</text><text x="${x+44}" y="${y+22}" transform="rotate(${-rot} ${x+44} ${y+22})" class="node-label" text-anchor="middle">b</text></g>`;
  });
  state.junctions.forEach(j=>{html+=`<g class="junction-hit" data-junction="${j.id}"><circle cx="${j.x}" cy="${j.y}" r="${j.id==='0'?6:5}" fill="#0f9f91" stroke="white" stroke-width="2"/><text x="${j.x}" y="${j.y-12}" class="node-label" text-anchor="middle">${j.id==='0'?'GND':j.id}</text>${j.id==='0'?`<path d="M ${j.x} ${j.y+6} v6 m-10 0 h20 m-14 4 h8 m-5 4 h2" class="ground"/>`:''}</g>`});
  if (!visibleParts.length && !state.junctions.length) {
    const {x, y, width, height} = svg.viewBox.baseVal;
    html = `<text x="${x + width / 2}" y="${y + height / 2}" text-anchor="middle" class="node-label">选择器件，再点画布放置</text>`;
  }
  const wireReady = ['move', 'wire'].includes(state.drawMode);
  if (wireReady) html += '<circle class="wire-snap-marker" r="6" visibility="hidden"/>';
  svg.innerHTML=html;$('#nodeCount').textContent=`${state.parts.length} 个元件 · ${state.wires.length} 段导线`;
  svg.onpointerdown = e => beginCanvasPointer(e, svg);
  svg.onpointermove = e => {
    const rotationHover = svg.querySelector('.rotation-hover');
    if (rotationHover && !rotationHover.contains(e.target)) rotationHover.classList.remove('rotation-hover');
    moveCanvasPointer(e, svg);
  };
  svg.onpointerup = e => endCanvasPointer(e, svg);
  svg.onpointercancel = cancelCanvasPointer;
  svg.onlostpointercapture = e => { if (e.target === svg) cancelCanvasPointer(e); };
  svg.onpointerleave = () => {
    svg.querySelector('.rotation-hover')?.classList.remove('rotation-hover');
    showWireSnap(svg, null);
  };
  svg.oncontextmenu = e => {
    if (!state.wireDraft) return;
    e.preventDefault();
    clearWireDraft();
    renderCustomCircuit();
  };
  svg.onkeydown = e => {
    if (!editReady || (e.key !== 'Enter' && e.key !== ' ')) return;
    const rotate = e.target.closest('.part-rotate');
    if (rotate) {
      e.preventDefault();
      rotateFromButton(rotate, true);
      return;
    }
    const id = e.target.closest('.part-hit')?.dataset.part;
    const part = state.parts.find(p => p.id === id);
    if (!part) return;
    e.preventDefault();
    openPartDialog(part);
  };
  svg.onclick = e => handleCanvasClick(e, svg);
  const board = $('#board');
  board.classList.toggle('wire-ready', wireReady);
  board.classList.toggle('edit-ready', editReady);
  board.classList.toggle('dragging-part', !!(state.movePointer?.part && state.movePointer.dragged));
  board.classList.toggle('connect-mode', state.drawMode === 'wire' || !!state.wireDraft);
  board.classList.toggle('node-mode', ['place', 'junction', 'ground'].includes(state.drawMode));
  const hints = {
    place: '点画布放置' + labels[$('#drawType').value] + '，弹窗中填写参数并选择方向',
    wire: '点端子、接点或导线开始接线',
    junction: '点击画布放置分支接点',
    ground: '点击画布放置或移动 GND',
    move: state.parts.length ? '点器件编辑，拖动移动，点端子接线' : '选择器件，再点画布放置',
    delete: '点击器件或接点删除，相关导线也会移除'
  };
  $('#drawHint').textContent = state.probing ? '点端子、接点或导线选择测点，Esc 结束'
    : state.wireDraft ? '点目标连接，点空白固定一段，Esc 或右键取消' : hints[state.drawMode] || '选择一个绘图工具';
  $('#drawType').classList.toggle('tool-active', state.drawMode === 'place');
  [['wireMode','wire'],['junctionMode','junction'],['groundMode','ground'],['moveMode','move'],['deleteMode','delete']].forEach(([id,mode])=>document.getElementById(id).classList.toggle('primary',state.drawMode===mode));
  drawWirePreview(svg);
  renderProbeMarks();
}

function renderPartHit(part, editable) {
  const {x, y, id, type} = part;
  const yValue = y + 25;
  const rotation = part.rotation || 0;
  const access = editable ? ` role="button" tabindex="0" aria-label="编辑 ${id} ${labels[type]}参数和方向" aria-haspopup="dialog"` : '';
  const rotate = editable ? `<g class="part-rotate" data-rotate-part="${id}" role="button" tabindex="0"
    aria-label="${id} 顺时针旋转 90°" transform="rotate(${-rotation} ${x} ${y}) translate(${x+27} ${y-26})">
    <title>顺时针旋转 90°</title>
    <circle r="13"/>
    <text y="1" text-anchor="middle" dominant-baseline="central" aria-hidden="true">⟳</text>
  </g>` : '';
  return `<g class="part-hit" data-part="${id}"${access}>
    <rect class="part-outline" x="${x-29}" y="${y-18}" width="58" height="36" rx="5" fill="transparent"/>
    <g class="part-value-hit" transform="rotate(${-rotation} ${x} ${yValue})">
      <rect x="${x-31}" y="${yValue-12}" width="73" height="17" fill="transparent"/>
      <text x="${x}" y="${yValue}" class="node-label part-value" text-anchor="middle">${escapeHtml(displayPartValue(part))}</text>
      <text x="${x+31}" y="${yValue}" class="part-edit-icon" aria-hidden="true">✎</text>
    </g>
  </g>${rotate}`;
}
function handleCanvasClick(event, svg) {
  if (state.probing) {
    const hit = wireContact(svgPoint(event,svg),svg,event.pointerType);
    toggleProbe(state.last?.terminalNodes.get(hit?.id ?? hit?.wire.a));
    return;
  }
  const rotate = event.target.closest('.part-rotate');
  if (rotate) {
    rotateFromButton(rotate);
    return;
  }
  if (state.drawMode === 'wire' || state.drawMode === 'move') return;
  const clickedPart = event.target.closest('.part-hit')?.dataset.part;
  const clickedJunction = event.target.closest('.junction-hit')?.dataset.junction;
  if (state.drawMode === 'delete') {
    if (clickedJunction) deleteJunction(clickedJunction);
    if (clickedPart) deletePart(clickedPart);
    return;
  }
  if (event.target.closest('.point-hit,.junction-hit,.part-hit')) return;

  const point = svgPoint(event, svg);
  if (state.drawMode === 'place') {
    const type = $('#drawType').value;
    if (!type || state.partDialog) return;
    const id = nextPartId(type);
    openPartDialog({
      id, type, a:id + '.a', b:id + '.b', value:'', state:'open',
      x:clampCanvas(point.x, 'x', 60), y:clampCanvas(point.y, 'y', 55)
    }, true);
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
  if (state.probing || !event.isPrimary || event.button !== 0 || state.wirePointer || state.movePointer) return;
  if (event.target.closest('.part-rotate')) return;
  const wireMode = state.drawMode === 'wire';
  const moveMode = state.drawMode === 'move';
  if (!wireMode && !moveMode) return;

  const point = svgPoint(event, svg);
  const part = event.target.closest('.part-hit')?.dataset.part;
  const contact = pointerWireContact(event, svg, point);
  const junction = moveMode && !state.wireDraft && contact?.id
    ? state.junctions.find(j => j.id === contact.id)
    : null;

  if (state.wireDraft || (contact && !junction)) {
    state.wirePointer = {
      id:event.pointerId, startX:event.clientX, startY:event.clientY,
      origin:contact, hadDraft:!!state.wireDraft, dragged:false
    };
  } else if (moveMode) {
    const item = part ? state.parts.find(p => p.id === part) : junction;
    if (!item) return;
    state.movePointer = {
      id:event.pointerId, item, part, contact, dx:item.x - point.x, dy:item.y - point.y,
      startX:event.clientX, startY:event.clientY, dragged:false
    };
    showWireSnap(svg, null);
  } else {
    return;
  }
  svg.setPointerCapture(event.pointerId);
}

function moveCanvasPointer(event, svg) {
  const wire = state.wirePointer;
  const move = state.movePointer;
  if ((wire && wire.id !== event.pointerId) || (move && move.id !== event.pointerId)) return;
  if (!wire && !move && !state.wireDraft) {
    if (!state.probing && event.isPrimary && event.pointerType !== 'touch' && ['move', 'wire'].includes(state.drawMode)) {
      showWireSnap(svg, pointerWireContact(event, svg, svgPoint(event, svg)));
    }
    return;
  }

  const point = svgPoint(event, svg);
  if (move) {
    if (!move.dragged && Math.hypot(event.clientX - move.startX, event.clientY - move.startY) < 4) return;
    move.dragged = true;
    move.item.x = clampCanvas(point.x + move.dx, 'x', move.part ? 55 : 20);
    move.item.y = clampCanvas(point.y + move.dy, 'y', move.part ? 55 : 20);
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
  const move = state.movePointer;
  if (move?.id === event.pointerId) {
    moveCanvasPointer(event, svg);
    state.movePointer = null;
    if (move.dragged) {
      $('#board').classList.remove('dragging-part');
      return;
    }
    if (move.part) openPartDialog(move.item);
    else if (move.contact) startWireDraft(move.contact, event.pointerType);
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
  if (!state.wireDraft) {
    if (wire.origin) startWireDraft(wire.origin, event.pointerType);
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
  if (state.movePointer?.id === event.pointerId) {
    state.movePointer = null;
    $('#board').classList.remove('dragging-part');
  }
  if (state.wirePointer?.id !== event.pointerId) return;
  if (!state.wirePointer.hadDraft) state.wireDraft = null;
  state.wirePointer = null;
  renderCustomCircuit();
}

function pointerWireContact(event, svg, point) {
  if (state.drawMode === 'move' && !state.wireDraft) {
    if (event.target.closest('.part-hit,.part-rotate')) return null;
    const junction = event.target.closest('.junction-hit')?.dataset.junction;
    if (junction) return {id:junction, pos:endpointPos(junction)};
  }
  return wireContact(point, svg, event.pointerType);
}

function showWireSnap(svg, contact) {
  const marker = svg.querySelector('.wire-snap-marker');
  if (!marker) return;
  if (contact) {
    marker.setAttribute('cx', contact.pos.x);
    marker.setAttribute('cy', contact.pos.y);
  }
  marker.setAttribute('visibility', contact ? 'visible' : 'hidden');
}

function wireContact(point, svg, pointerType) {
  const matrix = svg.getScreenCTM();
  const scale = Math.hypot(matrix.a, matrix.b) || 1;
  const terminalRadius = Math.max(9, (pointerType === 'touch' ? 19 : 12) / scale);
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
  minDistance = (pointerType === 'touch' ? 12 : 7) / scale;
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
  state.wireDraft = {origin, corners:[origin.pos], cursor:origin.pos, pointerType};
  renderCustomCircuit();
}

function draftWireDirection(draft, toward) {
  const last = draft.corners.length - 1;
  const corner = draft.corners[last];
  const previous = draft.corners[last - 1];
  const dx = toward.x - corner.x;
  const dy = toward.y - corner.y;
  // Pick the stronger axis for the first segment, then turn at each fixed corner.
  const horizontal = previous ? previous.x === corner.x : Math.abs(dx) >= Math.abs(dy);
  if (horizontal) return dx < 0 ? 2 : 0;
  return dy < 0 ? 3 : 1;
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
  if (draft.corners.length === 1) {
    return autoWireRoute(corner, target.pos, draft.origin.id, target.id);
  }
  return routeWire(corner, target.pos, draftWireDirection(draft, target.pos), target.id);
}

function drawWirePreview(svg) {
  const draft = state.wireDraft;
  if (!draft) return;
  const hit = wireContact(draft.cursor, svg, draft.pointerType);
  const target = hit && !sameWireContact(draft.origin, hit) ? hit : null;
  const points = target ? routeToWireTarget(draft, target) : draftWireSegment(draft);
  svg.querySelector('.wire-draft-preview')?.setAttribute('d', wirePolyline(points));
  const tail = target ? [] : [points[points.length - 1], draft.cursor];
  svg.querySelector('.wire-draft-tail')?.setAttribute('d', wirePolyline(tail));
  showWireSnap(svg, target);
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
  const wire = {a, b, points, automatic:corners.length === 1};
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

function autoWireRoute(start, end, startId, endId) {
  if (start.x === end.x && start.y === end.y) return [start];
  const leadLength = Math.min(18, Math.hypot(end.x - start.x, end.y - start.y) / 3);
  const lead = (point, id) => {
    if (!state.parts.some(p => p.a === id || p.b === id)) return point;
    const direction = wireDirections[endpointDirection(id)];
    return {x:point.x + direction.x * leadLength, y:point.y + direction.y * leadLength};
  };
  const exit = lead(start, startId);
  const entry = lead(end, endId);
  const bodies = state.parts.map(part => {
    const vertical = (part.rotation || 0) % 180 !== 0;
    const halfWidth = vertical ? 22 : 33;
    const halfHeight = vertical ? 33 : 22;
    return {left:part.x - halfWidth, right:part.x + halfWidth,
      top:part.y - halfHeight, bottom:part.y + halfHeight};
  });
  const columns = new Set([exit.x, entry.x, (exit.x + entry.x) / 2]);
  const rows = new Set([exit.y, entry.y, (exit.y + entry.y) / 2]);
  for (const body of bodies) {
    columns.add(body.left).add(body.right);
    rows.add(body.top).add(body.bottom);
  }
  const candidates = [
    ...Array.from(columns, x => [{x, y:exit.y}, {x, y:entry.y}]),
    ...Array.from(rows, y => [{x:exit.x, y}, {x:entry.x, y}])
  ];
  let best = null;
  for (const bends of candidates) {
    const points = distinctWirePoints([start, exit, ...bends, entry, end]);
    const cost = wireRouteCost(points, bodies);
    if (!best || cost.hits < best.cost.hits ||
        (cost.hits === best.cost.hits && cost.length < best.cost.length)) {
      best = {points, cost};
    }
  }
  return best.points;
}

function wireRouteCost(points, bodies) {
  let hits = 0;
  let length = 0;
  let lastX = 0;
  let lastY = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    length += Math.abs(dx) + Math.abs(dy);
    if ((lastX && dy) || (lastY && dx)) length += 8;
    if (lastX * dx + lastY * dy < 0) length += 48;
    lastX = dx;
    lastY = dy;
    for (const box of bodies) {
      const crosses = dx
        ? a.y > box.top && a.y < box.bottom &&
          Math.max(a.x, b.x) > box.left && Math.min(a.x, b.x) < box.right
        : a.x > box.left && a.x < box.right &&
          Math.max(a.y, b.y) > box.top && Math.min(a.y, b.y) < box.bottom;
      if (crosses) hits++;
    }
  }
  return {hits, length};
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
  if (wire.automatic) return autoWireRoute(start, end, wire.a, wire.b);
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

function updateParameterFields() {
  const type = state.partDialog.part.type;
  const ac = type === 'V' && $('#voltageModeAC').checked;
  const numeric = type !== 'S' && !ac;
  $('#placementValueFields').hidden = !numeric;
  $('#placementValue').disabled = $('#placementUnit').disabled = !numeric;
  const fields = $('#voltageACFields');
  fields.hidden = fields.disabled = !ac;
  $('#placementError').hidden = true;
}

function openPartDialog(part, isNew = false) {
  const dialog = $('#placementDialog');
  const isSwitch = part.type === 'S';
  const isVoltage = part.type === 'V';
  const input = $('#placementValue');
  const unit = $('#placementUnit');

  state.partDialog = {part, isNew};
  $('#placementTitle').textContent = (isNew ? '放置 ' : '编辑 ') + part.id + ' · ' + labels[part.type];
  $('#savePart').textContent = isNew ? '确认放置' : '保存修改';
  $('#placementDirection').value = String(part.rotation || 0);
  $('#placementSwitchFields').hidden = !isSwitch;
  const modeFields = $('#voltageModeFields');
  modeFields.hidden = modeFields.disabled = !isVoltage;
  if (isVoltage) {
    const {waveform, amplitude, phase} = part.ac ?? defaultVoltageAC;
    const hasLegacyAC = waveform === 'sin' || amplitude !== null || phase !== 0;
    const acMode = part.sourceMode ? part.sourceMode === 'ac'
      : hasLegacyAC || (isNew && $('#analysisType').value !== 'dc');
    const signedValue = parseValue(part.value, 'V');
    $('#voltageModeAC').checked = acMode;
    $('#voltageModeDC').checked = !acMode;
    $('#voltageWaveform').value = waveform;
    $('#voltageAmplitude').value = amplitude ?? (Number.isFinite(signedValue) ? Math.abs(signedValue) : '');
    $('#voltagePhase').value = amplitude === null && signedValue < 0 ? phase % 360 + 180 : phase;
    $('#voltageFrequency').value = $('#acFrequency').value;
  }
  input.value = '';
  if (isSwitch) {
    $('#placementSwitchLabel').textContent = isNew ? '初始状态' : '开关状态';
    $('#placementSwitch').value = isNew ? 'open' : part.state;
  } else {
    $('#placementValueLabel').textContent = isVoltage ? '直流电压' : parameterLabels[part.type];
    const choices = unitOptions[part.type];
    unit.replaceChildren(...choices.map(([name]) => new Option(name, name)));
    const value = parseValue(part.value, part.type);
    const preferred = choices.find(([,scale]) => {
      const magnitude = Math.abs(value / scale);
      return magnitude >= 1 && magnitude < 1000;
    });
    const [name, scale] = preferred ?? choices.find(([label, scale]) =>
      isNew || !value ? label === defaultUnits[part.type] : scale === 1);
    unit.value = name;
    if (!isNew && Number.isFinite(value)) input.value = String(value / scale);
    if (isNew && isVoltage) input.value = '0';
  }
  updateParameterFields();
  if (isNew) renderCustomCircuit();
  dialog.showModal();
  dialog.scrollTop = 0;
  if (isNew) {
    $('#placementTitle').focus({preventScroll:true});
    return;
  }
  if (isSwitch) $('#placementSwitch').focus();
  else if (isVoltage && $('#voltageModeAC').checked) {
    $('#voltageFrequency').focus();
    $('#voltageFrequency').select();
  } else {
    input.focus();
    input.select();
  }
}

function closePartDialog(save) {
  if (!state.partDialog) return;
  const {part, isNew} = state.partDialog;
  state.partDialog = null;
  $('#placementDialog').close();
  if (isNew) {
    $('#drawType').value = '';
    state.drawMode = 'move';
  }
  if (save) {
    if (isNew) state.parts.push(part);
    invalidateResults();
    renderParts();
  }
  if (isNew || save) renderCircuit();
  if (!isNew) {
    const control = $(`#circuitSvg [data-part="${part.id}"]`) ?? $(`[data-edit-source="${part.id}"]`);
    control?.focus({preventScroll:true});
  }
}

function confirmPartDialog(event) {
  event.preventDefault();
  const part = state.partDialog?.part;
  if (!part) return;
  if (part.type === 'V' && $('#voltageModeAC').checked) {
    const frequency = $('#voltageFrequency').valueAsNumber;
    const ac = {
      waveform:$('#voltageWaveform').value,
      amplitude:$('#voltageAmplitude').valueAsNumber,
      phase:$('#voltagePhase').valueAsNumber
    };
    if (!validFrequency(frequency) || !validVoltageAC(ac)) {
      const error = $('#placementError');
      error.textContent = `${part.id} 的频率须大于 0，峰值须为非负数，相位须为有效数值。`;
      error.hidden = false;
      return;
    }
    part.sourceMode = 'ac';
    part.ac = ac;
    part.value = '0';
    $('#acFrequency').value = String(frequency);
    if ($('#analysisType').value === 'dc') $('#analysisType').value = 'ac';
    syncAnalysisSettings();
  } else if (part.type === 'S') {
    part.state = $('#placementSwitch').value;
    part.value = part.state;
  } else {
    const input = $('#placementValue');
    const number = input.valueAsNumber;
    const scale = unitOptions[part.type].find(([unit]) => unit === $('#placementUnit').value)?.[1];
    const amount = partValue(part.type, number * scale);
    if (!Number.isFinite(amount)) {
      const error = $('#placementError');
      error.textContent = partValueMessage(part);
      error.hidden = false;
      input.focus();
      return;
    }
    if (number !== parseValue(part.value, part.type) / scale) part.value = String(amount);
    if (part.type === 'V') {
      part.sourceMode = 'dc';
      delete part.ac;
    }
  }
  setPartRotation(part, Number($('#placementDirection').value));
  closePartDialog(true);
}
function displayPartValue(p) {
  if (p.type === 'S') return p.state;
  if (p.type === 'V' && p.ac && (p.sourceMode === 'ac' || $('#analysisType').value !== 'dc')) {
    const amplitude = p.ac.amplitude ?? parseValue(p.value, 'V');
    if (Number.isFinite(amplitude)) return `${fmt(Math.abs(amplitude))} V~`;
  }
  const choices = unitOptions[p.type] || [], n = Number(p.value);
  if (!Number.isFinite(n) || !n) return p.value;
  const unit = choices.find(([,scale]) => Math.abs(n/scale)>=1 && Math.abs(n/scale)<1000) || choices[choices.length-1];
  return unit ? `${Number((n/unit[1]).toPrecision(4))} ${unit[0]}` : p.value;
}
function invalidateResults(clearNodes = true) {
  const wasProbing = state.probing;
  state.last = null;
  state.probing = false;
  if (clearNodes) state.waveNodes.clear();
  $('#solveStatus').textContent = '待重新分析';
  $('#unknownCount').textContent = '—';
  $('#equationBox').textContent = '点击「运行分析」生成矩阵方程 Ax = z。';
  $('#resultBox').innerHTML = '<div class="empty">运行分析后显示节点电压与支路电流</div>';
  $('#stepsBox').innerHTML = '<div class="empty">完成一次分析后显示逐步推导。</div>';
  $('#resultCaption').textContent = '等待分析';
  $('#wavePlot').className = 'empty';
  $('#wavePlot').textContent = '运行分析后绘制节点波形或波特图。';
  $('#plotCaption').textContent = '等待分析';
  $('#waveChoices').replaceChildren();
  $('#probeToggle').hidden = true;
  $('#probeToggle').setAttribute('aria-pressed','false');
  if (wasProbing) renderCircuit();
  if (clearNodes) refreshSweepNodes();
}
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
function startNewCircuit() {
  clearWireDraft();
  Object.assign(state,{movePointer:null, wireHistory:[], custom:true, parts:[], wires:[],
    junctions:[{id:'0',x:450,y:310}], pendingNodes:[], drawMode:'move', nodePos:{}});
  $('#drawType').value = '';
  invalidateResults();
  $('#solveStatus').textContent = '等待运行';
  renderParts();
  renderCustomCircuit();
}
function svgPoint(e,svg){const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const q=p.matrixTransform(svg.getScreenCTM().inverse());return {x:q.x,y:q.y}}
function setCustomMode(mode, type = '') {
  const wasProbing = state.probing;
  state.probing = false;
  if (!state.custom) startNewCircuit();
  $('#drawType').value = type;
  clearWireDraft();
  state.movePointer = null;
  state.drawMode = mode;
  state.pendingNodes = [];
  renderCircuit();
  if (wasProbing && state.last) renderWaveform();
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
function setPartRotation(part, angle) {
  if ((part.rotation || 0) === angle) return;
  part.rotation = angle;
  // Leave room for the terminals when a horizontal part near the edge turns vertical.
  if (angle % 180) part.y = clampCanvas(part.y, 'y', 55);
}

function rotatePart(id) {
  const part = state.parts.find(p => p.id === id);
  if (!part) return;
  setPartRotation(part, ((part.rotation || 0) + 90) % 360);
  invalidateResults();
  renderCustomCircuit();
  toast(`${id} 已旋转 ${part.rotation || 0}°`);
}

function rotateFromButton(button, byKeyboard = false) {
  const id = button.dataset.rotatePart;
  rotatePart(id);
  const nextButton = $(`[data-rotate-part="${id}"]`);
  if (byKeyboard) {
    nextButton?.focus({preventScroll:true});
  } else {
    // The canvas redraw replaces the hovered button, even though the pointer is still there.
    nextButton?.parentElement.classList.add('rotation-hover');
  }
}
const cx = (re = 0, im = 0) => ({re, im});
const csub = (a,b) => cx(a.re-b.re,a.im-b.im);
const cmul = (a,b) => cx(a.re*b.re-a.im*b.im,a.re*b.im+a.im*b.re);
const cabs = a => Math.hypot(a.re,a.im);
const cdeg = a => cabs(a) ? Math.atan2(a.im,a.re)*180/Math.PI : 0;
const cfmt = a => `${fmt(a.re)} ${a.im<0?'−':'+'} j${fmt(Math.abs(a.im))}`;
const fmt = n => Number.isFinite(n) ? Number(n.toPrecision(5)).toString() : '—';

function validVoltageAC(ac) {
  return !!ac && ['cos','sin'].includes(ac.waveform) && Number.isFinite(ac.phase)
    && (ac.amplitude === null || (Number.isFinite(ac.amplitude) && ac.amplitude >= 0));
}

function voltagePhasor(ac, dcValue) {
  const amplitude = ac.amplitude ?? dcValue;
  // The solver and the time plot use a cosine reference.
  const phase = ac.phase % 360 - (ac.waveform === 'sin' ? 90 : 0);
  const angle = (phase % 360 + 360) % 360;
  const axis = [[1,0],[0,1],[-1,0],[0,-1]][angle/90];
  const radians = phase * Math.PI/180;
  const [re, im] = axis ?? [Math.cos(radians),Math.sin(radians)];
  return cx(amplitude*re,amplitude*im);
}

function prepareCircuit(type) {
  if (!state.parts.length) throw Error('请先添加电路元件。');
  const parts = state.parts.map(part => {
    if (!validNode(part.a) || !validNode(part.b)) throw Error(`${part.id} 的节点名无效。`);
    const number = part.type === 'S' ? 0 : partValue(part.type, part.value);
    if (!Number.isFinite(number)) throw Error(partValueMessage(part));
    if (part.type !== 'V') return {...part, number};
    const ac = part.ac ?? defaultVoltageAC;
    if (type === 'ac' && !validVoltageAC(ac)) throw Error(`${part.id} 的交流源参数无效。`);
    const active = !part.sourceMode || part.sourceMode === type;
    const voltage = active ? (type === 'ac' ? voltagePhasor(ac,number) : cx(number)) : cx();
    return {...part, number, voltage};
  });
  const parent = new Map();
  for (const {a,b} of [...parts, ...state.wires]) {
    parent.set(a, a);
    parent.set(b, b);
  }
  for (const {id} of state.junctions) parent.set(id, id);
  const root = node => {
    let representative = node;
    while (parent.get(representative) !== representative) representative = parent.get(representative);
    while (node !== representative) {
      const next = parent.get(node);
      parent.set(node, representative);
      node = next;
    }
    return representative;
  };
  const connect = (a,b) => {
    a = root(a);
    b = root(b);
    if (a !== b) {
      if (b === '0') parent.set(a, b);
      else parent.set(b, a);
    }
  };
  for (const {a,b} of state.wires) connect(a,b);
  const active = parts.filter(p => !(p.type === 'S' && p.state === 'open') && !(type === 'dc' && p.type === 'C'));
  for (const p of active) {
    if (p.type === 'S' || (type === 'dc' && p.type === 'L')) connect(p.a, p.b);
  }
  const roots = [...new Set(active.flatMap(p => [root(p.a), root(p.b)]))]
    .sort((a,b) => a.localeCompare(b,undefined,{numeric:true}));
  const floatingReference = roots.includes('0') ? null : roots[0];
  const nonReference = roots.filter(n => n !== '0' && n !== floatingReference);
  const nodes = state.custom ? nonReference.map((_,i) => `N${i+1}`) : nonReference;
  const nodeNames = new Map(nonReference.map((n,i) => [n,nodes[i]]));
  if (roots.length) nodeNames.set(floatingReference ?? '0', '0');
  const terminalNodes = new Map([...parent.keys()].map(node => [node,nodeNames.get(root(node))]));
  const normalized = active.map(p => ({...p, a:terminalNodes.get(p.a), b:terminalNodes.get(p.b)}));
  const vs = normalized.filter(p => p.type === 'V');
  const unknowns = [...nodes.map(n => `V(${n})`), ...vs.map(p => `I(${p.id})`)];
  if (!unknowns.length && !normalized.length) throw Error('当前分析没有能够建立工作点的支路。');
  if (unknowns.length > 80) throw Error('此教学台最多求解 80 个未知量。');
  const circuit = {type, nodes, vs, unknowns, terminalNodes, parts:normalized, floatingReference};
  diagnoseConnections(circuit);
  return circuit;
}

function diagnoseConnections({type,nodes,vs,parts,terminalNodes}) {
  const edges = new Map(['0',...nodes].map(node => [node,[]]));
  const reachable = (start, links) => {
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) {
      for (const node of links.get(stack.pop())) {
        if (!seen.has(node)) { seen.add(node); stack.push(node); }
      }
    }
    return seen;
  };
  for (const source of vs) {
    const {id,a,b,voltage} = source;
    if (a === b) throw Error(cabs(voltage) ? `${id} 被短接：两个端子都连接到节点 ${a}。`
      : `${id} 两端同网（${a}），理想电压源的支路电流无法确定。`);
    if (reachable(a,edges).has(b)) throw Error(`${id} 与其他理想电压源构成闭合回路，请检查电压约束。`);
    edges.get(a).push(b);
    edges.get(b).push(a);
  }
  for (const {a,b,type:device} of parts) {
    if (device === 'R' || (type === 'ac' && ['C','L'].includes(device))) {
      edges.get(a).push(b);
      edges.get(b).push(a);
    }
  }
  const grounded = reachable('0',edges);
  const floating = nodes.filter(n => !grounded.has(n));
  if (!floating.length) return;
  const names = floating.slice(0,6).map(n => {
    const contacts = [...terminalNodes].filter(([id,node]) => node === n && id !== n)
      .slice(0,3).map(([id]) => id);
    return contacts.length ? `${n}（${contacts.join('、')}）` : n;
  });
  throw Error(`浮置节点 ${names.join('、')}${floating.length>6?' 等':''} 缺少${type==='dc'?'直流':'交流'}参考路径。`);
}

function buildMna(circuit, frequency) {
  const {type, nodes, vs, unknowns, parts} = circuit;
  const N = unknowns.length;
  const A = Array.from({length:N}, () => Array.from({length:N}, () => cx()));
  const z = Array.from({length:N}, () => cx());
  const g = new Map(nodes.map((n,i) => [n,i]));
  const terms = [];
  const add = (i,j,re,im = 0) => {
    if (i === undefined || j === undefined) return;
    A[i][j].re += re;
    A[i][j].im += im;
  };
  for (const {type:device,id,a,b,number} of parts) {
    const i = g.get(a), j = g.get(b);
    let re = 0, im = 0;
    if (device === 'I') {
      if (i !== undefined) z[i].re -= number;
      if (j !== undefined) z[j].re += number;
      terms.push({label:id,description:`电流 ${fmt(number)} A 按 a → b 写入 KCL 右端。`,lines:[`${a} 流出，${b} 流入`]});
      continue;
    }
    if (device === 'R') re = 1/number;
    else if (device === 'C') im = (2*Math.PI*frequency)*number;
    else if (device === 'L' && type === 'ac') im = -1/((2*Math.PI*frequency)*number);
    else continue;
    if (!Number.isFinite(re) || !Number.isFinite(im)) throw Error(`${id} 的导纳超出可计算范围。`);
    if (i !== j) {
      add(i,i,re,im); add(j,j,re,im); add(i,j,-re,-im); add(j,i,-re,-im);
    }
    terms.push({label:id,description:`在节点 ${a} 与 ${b} 之间加入导纳。`,
      lines:[`Y = ${type==='ac'?cfmt(cx(re,im)):fmt(re)} S`]});
  }
  vs.forEach(({id,a,b,voltage},k) => {
    const r = nodes.length+k, i = g.get(a), j = g.get(b);
    add(i,r,1); add(r,i,1); add(j,r,-1); add(r,j,-1);
    z[r] = voltage;
    const value = type==='ac' ? `${fmt(cabs(voltage))} ∠ ${fmt(cdeg(voltage))}°` : fmt(voltage.re);
    terms.push({label:id,description:'增加理想电压源的支路电流未知量。',lines:[`V(${a}) − V(${b}) = ${value} V`]});
  });
  return {A,z,terms};
}

function solveLinear(A,b) {
  const n = b.length;
  const scaled = A.map((row,i) => {
    const scale = Math.max(...row.map(Math.abs));
    if (!Number.isFinite(scale) || !Number.isFinite(b[i])) throw Error('矩阵系数超出可计算范围。');
    if (!scale) throw Error('方程组奇异，请检查理想元件约束或交流谐振。');
    return [...row.map(value => value/scale), b[i]/scale];
  });
  const M = scaled.map(row => [...row]);
  const pivots = [];
  for (let k=0;k<n;k++) {
    let p = k;
    for (let i=k+1;i<n;i++) if (Math.abs(M[i][k])>Math.abs(M[p][k])) p = i;
    if (Math.abs(M[p][k]) <= 16*Number.EPSILON*n) throw Error('方程组奇异或数值精度不足，请检查理想元件约束和参数范围。');
    [M[k],M[p]] = [M[p],M[k]];
    const d = M[k][k];
    for (let j=k;j<=n;j++) M[k][j] /= d;
    for (let i=0;i<n;i++) {
      if (i===k || M[i][k]===0) continue;
      const q = M[i][k];
      for (let j=k;j<=n;j++) M[i][j] -= q*M[k][j];
    }
    pivots.push({k,p,d});
  }
  const x = M.map(row => row[n]);
  if (!x.every(Number.isFinite)) throw Error('求解得到非有限数值，请检查电路参数和频率。');
  for (const row of scaled) {
    let lhs = 0, size = Math.abs(row[n]);
    for (let j=0;j<n;j++) {
      const term = row[j]*x[j];
      lhs += term;
      size += Math.abs(term);
    }
    if (!Number.isFinite(size) || Math.abs(lhs-row[n]) > 1e-8*size) {
      throw Error('方程残差超出容差，请检查电路参数范围。');
    }
  }
  return {x,pivots};
}

function solveCircuit(circuit, frequency) {
  const {A,z,terms} = buildMna(circuit, frequency);
  const re = A.map(row => row.map(v => v.re));
  const zr = z.map(v => v.re);
  if (circuit.type === 'dc') return {...circuit, A:re, z:zr, terms, ...solveLinear(re,zr)};
  const im = A.map(row => row.map(v => v.im));
  const matrix = [...re.map((row,i) => [...row,...im[i].map(v=>-v)]),
    ...im.map((row,i) => [...row,...re[i]])];
  const {x,pivots} = solveLinear(matrix,[...zr,...z.map(v=>v.im)]);
  const phasors = x.slice(0,z.length).map((value,i) => cx(value,x[i+z.length]));
  if (phasors.some(v => !Number.isFinite(cabs(v)))) throw Error('相量幅值超出可计算范围。');
  return {...circuit, A, z, terms, frequency, pivots, x:phasors};
}

function renderACResult() {
  const {x,nodes,vs,parts,frequency} = state.last;
  const polar = (z,unit) => `${fmt(cabs(z))} ∠ ${fmt(cdeg(z))}° ${unit}`;
  const voltage = n => n==='0' ? cx() : x[nodes.indexOf(n)];
  const rows = nodes.map((n,i) => [`V(${n})`,polar(x[i],'V')]);
  vs.forEach((p,k) => rows.push([`I(${p.id})`,polar(x[nodes.length+k],'A')]));
  const branchRows = parts.map(p => {
    const v = csub(voltage(p.a),voltage(p.b));
    let i, relation;
    if (p.type==='I') { i=cx(p.number); relation='独立电流源'; }
    else if (p.type==='V') { i=x[nodes.length+vs.indexOf(p)]; relation='理想电压源'; }
    else if (p.type==='R') { i=cmul(v,cx(1/p.number)); relation='I = V/R'; }
    else if (p.type==='C') { i=cmul(v,cx(0,(2*Math.PI*frequency)*p.number)); relation='I = jωCV'; }
    else if (p.type==='L') { i=cmul(v,cx(0,-1/((2*Math.PI*frequency)*p.number))); relation='I = V/(jωL)'; }
    else relation='理想短路';
    return `<tr><td>${p.id}（${labels[p.type]}）</td><td>${polar(v,'V')}</td><td>${i?polar(i,'A'):'—'}</td><td>${relation}</td></tr>`;
  });
  $('#resultBox').innerHTML = `<table class="result-table"><thead><tr><th>相量</th><th style="text-align:right">峰值 ∠ 相位</th></tr></thead><tbody>${rows.map(([name,value])=>`<tr><td>${name}</td><td>${value}</td></tr>`).join('')}</tbody></table><h3 class="analysis-subtitle">元件支路相量（a → b）</h3><div class="table-wrap"><table class="result-table"><thead><tr><th>元件</th><th>电压 Vab</th><th>电流 Iab</th><th>计算关系</th></tr></thead><tbody>${branchRows.join('')}</tbody></table></div>`;
}

function renderACEquation() {
  const {A,z,x,unknowns,frequency} = state.last;
  $('#equationBox').textContent = `交流 MNA：A(jω)x = z\nf = ${fmt(frequency)} Hz\n`
    + A.map((r,i)=>`[ ${r.map(cfmt).join('  ')} ] [${unknowns[i]}] = ${cfmt(z[i])}`).join('\n')
    + '\n\n解向量：\n' + x.map((q,i)=>`${unknowns[i]} = ${fmt(cabs(q))} ∠ ${fmt(cdeg(q))}°`).join('\n');
}

function validFrequency(value) {
  return Number.isFinite(value) && value > 0 && Number.isFinite(2*Math.PI*value);
}

function defaultProbes({nodes,vs}) {
  const driven = vs.find(p => cabs(p.voltage) !== 0);
  const input = (driven && (driven.a === '0' ? driven.b : driven.a)) || nodes[0];
  return [input,nodes.find(n => n !== input)].filter(Boolean);
}

function setupWaveNodes(result) {
  const available = new Set([...result.nodes,'0']);
  state.waveNodes = new Set([...state.waveNodes].filter(node => available.has(node)));
  if (!state.waveNodes.size) state.waveNodes = new Set(defaultProbes(result));
}

const traceColors = ['#2563eb','#087f5b','#b45309','#7c3aed','#be185d','#16677b'];

function chartMarkup(series, {xMin,xMax,yMin,yMax,xTicks,xName,yName,reference}) {
  const left = 69, top = 17, width = 594, height = 145;
  const xpos = x => left+(x-xMin)/(xMax-xMin)*width;
  const ypos = y => top+(yMax/2-y/2)/(yMax/2-yMin/2)*height;
  const axis = [0,.25,.5,.75,1].map(ratio => {
    const y = yMin*(1-ratio)+yMax*ratio;
    return `<line x1="${left}" y1="${ypos(y)}" x2="${left+width}" y2="${ypos(y)}" class="wave-grid"/>
      <text x="${left-8}" y="${ypos(y)+4}" class="wave-label" text-anchor="end">${fmt(y)}</text>`;
  }).join('');
  const grid = xTicks.map(({value,label}) => `<line x1="${xpos(value)}" y1="${top}" x2="${xpos(value)}" y2="${top+height}" class="wave-grid"/>
    <text x="${xpos(value)}" y="${top+height+17}" class="wave-label" text-anchor="middle">${label}</text>`).join('');
  const traces = series.map(({points,color}) => {
    let open = false;
    const segments = [];
    for (const point of points) {
      if (!point || !Number.isFinite(point[1])) { open = false; continue; }
      segments.push(`${open?'L':'M'}${xpos(point[0]).toFixed(2)} ${ypos(point[1]).toFixed(2)}`);
      open = true;
    }
    return `<path d="${segments.join(' ')}" fill="none" stroke="${color}" stroke-width="2.5"/>`;
  }).join('');
  const marker = reference === undefined ? '' : `<line x1="${left}" y1="${ypos(reference)}" x2="${left+width}" y2="${ypos(reference)}" class="wave-reference"/>`;
  return `<button class="plot-preview" type="button" aria-haspopup="dialog" aria-label="放大${yName}图" title="点击放大">
    <svg class="wave-svg" viewBox="0 0 700 205" role="img" aria-label="${yName}">${axis}${grid}${marker}${traces}
    <text x="9" y="12" class="wave-label">${yName}</text>
    <text x="${left+width/2}" y="201" text-anchor="middle" class="wave-label">${xName}</text></svg>
  </button>`;
}

function showEnlargedPlot(button) {
  const chart = button.querySelector('svg');
  $('#plotDialogTitle').textContent = chart.getAttribute('aria-label');
  $('#plotDialogCaption').textContent = $('#plotCaption').textContent;
  const legend = [...$('#waveChoices').querySelectorAll('input:checked')].map(input => {
    const label = input.parentElement.cloneNode(true);
    label.querySelector('input').remove();
    const entry = document.createElement('span');
    entry.append(...label.childNodes);
    return entry;
  });
  $('#plotDialogLegend').replaceChildren(...legend);
  const body = $('#plotDialogBody');
  body.replaceChildren(chart.cloneNode(true));
  $('#plotDialog').showModal();
  body.scrollLeft = 0;
}

function renderWaveform() {
  const {nodes,x,frequency,type} = state.last;
  const ac = type==='ac';
  $('#plotCaption').textContent = ac ? `${fmt(frequency)} Hz · 2 周期` : '直流稳态';
  $('#probeToggle').hidden = !nodes.length;
  $('#probeToggle').setAttribute('aria-pressed', String(state.probing));
  $('#probeToggle').textContent = state.probing ? '完成选点' : '从画布选测点';
  $('#waveChoices').innerHTML = nodes.length ? [...nodes,'0'].map((n,i)=>`<label><input type="checkbox" value="${n}" ${state.waveNodes.has(n)?'checked':''}>
    <span class="trace-key" style="--trace-color:${traceColors[i%traceColors.length]}"></span>V(${n})</label>`).join('') : '';
  const selected = [...nodes,'0'].filter(node => state.waveNodes.has(node));
  $('#wavePlot').className = selected.length ? '' : 'empty';
  if (!selected.length) {
    $('#wavePlot').textContent = nodes.length ? '选择一个或多个测点查看波形。' : '没有可绘制的节点电压。';
    return;
  }
  const endMs = ac ? 2000/frequency : 1;
  const xMax = ac && Number.isFinite(endMs) && endMs>0 ? endMs : 1;
  const ticks = ac ? [0,.25,.5,.75,1].map(t => ({
    value:t*xMax,label:xMax===endMs?fmt(t*endMs):`${fmt(2*t)}T`
  })) : [];
  let peak = 0;
  const series = selected.map(node => {
    const i = nodes.indexOf(node);
    const v = i<0 ? (ac ? cx() : 0) : x[i];
    peak = Math.max(peak,ac?cabs(v):Math.abs(v));
    const color = traceColors[(i<0?nodes.length:i)%traceColors.length];
    const points = ac ? Array.from({length:241},(_,j) => {
      const ratio = j/240, angle = 4*Math.PI*ratio;
      return [ratio*xMax,v.re*Math.cos(angle)-v.im*Math.sin(angle)];
    }) : [[0,v],[1,v]];
    return {color,points};
  });
  const limit = Math.max(Number.MIN_VALUE*2,Math.min(Number.MAX_VALUE,peak*1.1) || 1);
  $('#wavePlot').innerHTML = chartMarkup(series,{
    xMin:0,xMax,yMin:-limit,yMax:limit,xTicks:ticks,yName:'电压 (V)',
    xName:ac?(xMax===endMs?'时间 (ms)':'时间（以周期 T 表示）'):'直流稳态',reference:0
  });
}

function renderProbeMarks() {
  const board = $('#board');
  board.classList.toggle('probe-mode',state.probing);
  const terminals = state.probing && state.last?.terminalNodes;
  board.querySelectorAll('[data-point],[data-junction],[data-node]').forEach(el => {
    const id = el.dataset.point ?? el.dataset.junction ?? el.dataset.node;
    el.classList.toggle('probe-selected',!!terminals && state.waveNodes.has(terminals.get(id)));
  });
}

function toggleProbe(node) {
  if (node === undefined) return;
  if (state.waveNodes.has(node)) state.waveNodes.delete(node);
  else state.waveNodes.add(node);
  renderWaveform();
  renderProbeMarks();
}

function setSweepNodes(circuit) {
  for (const [i,id] of ['#sweepInput','#sweepOutput'].entries()) {
    const el = $(id);
    const previous = el.value;
    const nodes = circuit ? [...circuit.nodes,'0'] : [];
    const defaults = circuit ? defaultProbes(circuit) : [];
    el.replaceChildren(...nodes.map(n => new Option(`V(${n})`,n)));
    el.value = nodes.includes(previous) ? previous : (defaults[i] ?? defaults[0] ?? '0');
  }
}

function refreshSweepNodes() {
  if ($('#analysisType').value !== 'sweep') return;
  try { setSweepNodes(prepareCircuit('ac')); }
  catch { setSweepNodes(null); }
}

function runSweep(circuit) {
  if (circuit.unknowns.length > 32) throw Error('扫频最多支持 32 个未知量，请缩小电路规模。');
  const start = $('#sweepStart').valueAsNumber, stop = $('#sweepStop').valueAsNumber;
  const count = $('#sweepCount').valueAsNumber;
  if (!validFrequency(start) || !validFrequency(stop) || stop <= start) throw Error('扫频结束频率必须大于起始频率，两者均须大于 0。');
  if (!Number.isInteger(count) || count < 2 || count > 401) throw Error('扫频采样点数须为 2 到 401 的整数。');
  setSweepNodes(circuit);
  const input = $('#sweepInput').value, output = $('#sweepOutput').value;
  const kIn = circuit.nodes.indexOf(input), kOut = circuit.nodes.indexOf(output);
  const startLog = Math.log10(start), stopLog = Math.log10(stop);
  if (startLog === stopLog) throw Error('起止频率过于接近，无法生成扫频坐标。');
  let lastPhase;
  const samples = Array.from({length:count},(_,i) => {
    const log = startLog+(stopLog-startLog)*i/(count-1);
    const f = i===0 ? start : i===count-1 ? stop : 10**log;
    let solution;
    try { solution = solveCircuit(circuit,f); }
    catch (error) { throw Error(`在 ${fmt(f)} Hz 求解失败。${error.message}`); }
    const a = solution.x[kIn] ?? cx(), b = solution.x[kOut] ?? cx();
    if (!cabs(a)) return {f,log,db:null,phase:null};
    if (!cabs(b)) return {f,log,db:null,phase:null,zero:true};
    const phaseDiff = cdeg(b)-cdeg(a);
    const phase = lastPhase === undefined ? ((phaseDiff+540)%360)-180
      : phaseDiff+Math.round((lastPhase-phaseDiff)/360)*360;
    lastPhase = phase;
    return {f,log,db:20*(Math.log10(cabs(b))-Math.log10(cabs(a))),phase};
  });
  if (samples.every(({db,zero}) => db===null && !zero)) throw Error(`输入测点 V(${input}) 在扫频范围内为 0 V，请选择实际有激励的测点。`);
  state.last = {...circuit,type:'sweep',samples,input,output};
  $('#equationBox').textContent = `对 ${count} 个对数间隔频率求解 A(jω)x = z。\nH(jω) = V(${output}) / V(${input})`;
  $('#resultCaption').textContent = '波特图';
  $('#resultBox').innerHTML = `<p class="note">频率范围 ${fmt(start)}–${fmt(stop)} Hz，共 ${count} 个采样点。</p>`;
  $('#stepsBox').innerHTML = '<div class="note">每个频点使用同一电路的交流相量解，计算输出与输入之比，再显示增益和相位。</div>';
  $('#plotCaption').textContent = `V(${output}) / V(${input})`;
  $('#wavePlot').className = '';
  const xTicks = [0,.25,.5,.75,1].map((r,i) => ({
    value:startLog+(stopLog-startLog)*r,label:fmt(i===0?start:i===4?stop:10**(startLog+(stopLog-startLog)*r))
  }));
  const chart = (key,label,color) => {
    const values = samples.map(p=>p[key]).filter(Number.isFinite);
    if (!values.length) return `<p class="note">${label}：输出幅值始终为 0，相位无定义。</p>`;
    const min = Math.min(...values), max = Math.max(...values);
    const padding = Math.max(1,(max-min)*.12);
    return chartMarkup([{color,points:samples.map(p=>p[key]===null?null:[p.log,p[key]])}],{
      xMin:startLog,xMax:stopLog,yMin:min-padding,yMax:max+padding,xTicks,xName:'频率 (Hz，对数轴)',yName:label
    });
  };
  $('#wavePlot').innerHTML = chart('db','增益 (dB)',traceColors[0]) + chart('phase','相位 (°)',traceColors[1]);
}

function runAnalysis() {
  const mode = $('#analysisType').value;
  invalidateResults(false);
  try {
    const circuit = prepareCircuit(mode==='dc'?'dc':'ac');
    if (mode==='sweep') {
      runSweep(circuit);
    } else {
      const frequency = mode==='ac' ? $('#acFrequency').valueAsNumber : undefined;
      if (mode==='ac' && !validFrequency(frequency)) throw Error('频率必须是大于 0 的有效数值。');
      state.last = solveCircuit(circuit, frequency);
      if (mode==='ac') {
        renderACEquation(); renderACResult(); renderACSteps();
        $('#resultCaption').textContent = '峰值相量：幅值 / 相位';
      } else {
        renderResult(); renderEquation(); renderSteps();
        $('#resultCaption').textContent = '单位：V / A';
      }
      setupWaveNodes(state.last);
      renderWaveform();
    }
    $('#solveStatus').textContent = '已求解';
    $('#unknownCount').textContent = circuit.unknowns.length;
  } catch (error) {
    invalidateResults(false);
    $('#solveStatus').textContent = '求解失败';
    $('#equationBox').textContent = error.message;
    toast(error.message);
  }
}

const analysisInputs = ['analysisType','acFrequency','sweepStart','sweepStop','sweepCount','sweepInput','sweepOutput'];

function saveCircuitFile() {
  const {parts,wires,junctions,nodePos,custom} = state;
  const settings = Object.fromEntries(analysisInputs.map(id => [id,document.getElementById(id).value]));
  const data = {format:'transparent-spice',version:1,custom,parts,wires,junctions,nodePos,settings};
  const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = '透明SPICE-电路.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}

function readCircuitFile(data) {
  const point = p => p && [p.x,p.y].every(v => Number.isFinite(v) && Math.abs(v)<=1e6);
  const invalid = () => { throw Error('电路文件内容无效或版本不受支持。'); };
  if (data?.format!=='transparent-spice' || data.version!==1 || typeof data.custom!=='boolean'
      || !Array.isArray(data.parts) || !Array.isArray(data.wires) || !Array.isArray(data.junctions)) invalid();
  const {custom} = data;
  const ids = new Set(), contacts = new Set();
  const parts = data.parts.map(p => {
    if (!p || typeof p.id!=='string' || !/^[RCLVIS]\d+$/.test(p.id) || ids.has(p.id)
        || !Object.hasOwn(labels,p.type) || typeof p.value!=='string' || p.value.length>100
        || typeof p.a!=='string' || typeof p.b!=='string' || !validNode(p.a) || !validNode(p.b)
        || (p.type==='S' && !['open','closed'].includes(p.state))
        || (p.type==='V' && (p.ac!==undefined && !validVoltageAC(p.ac)
          || p.sourceMode!==undefined && !['dc','ac'].includes(p.sourceMode)
          || p.sourceMode==='ac' && !Number.isFinite(p.ac?.amplitude)))
        || (custom && (!point(p) || p.a!==`${p.id}.a` || p.b!==`${p.id}.b`
          || ![0,90,180,270].includes(p.rotation ?? 0)))) invalid();
    ids.add(p.id);
    contacts.add(p.a).add(p.b);
    const {id,type,a,b,value,state,x,y,rotation,ac,sourceMode} = p;
    return {id,type,a,b,value,state,x,y,rotation,sourceMode:type==='V' ? sourceMode : undefined,ac:type==='V' && ac ? {
      waveform:ac.waveform, amplitude:ac.amplitude, phase:ac.phase
    } : undefined};
  });
  const junctions = data.junctions.map(j => {
    if (!point(j) || typeof j.id!=='string' || !/^(?:0|J\d+)$/.test(j.id) || contacts.has(j.id)) invalid();
    contacts.add(j.id);
    return {id:j.id,x:j.x,y:j.y};
  });
  const wires = data.wires.map(w => {
    if (!w || !contacts.has(w.a) || !contacts.has(w.b) || w.a===w.b || !Array.isArray(w.points)
        || w.points.length<2 || !w.points.every(point)
        || (w.direction!==undefined && ![0,1,2,3].includes(w.direction))) invalid();
    return {a:w.a,b:w.b,points:w.points.map(({x,y})=>({x,y})),automatic:w.automatic===true,direction:w.direction};
  });
  const nodePos = Object.fromEntries(Object.entries(data.nodePos ?? {}).filter(([id,p]) => validNode(id) && point(p))
    .map(([id,{x,y}]) => [id,{x,y}]));
  const settings = Object.fromEntries(analysisInputs.filter(id => typeof data.settings?.[id]==='string')
    .map(id => [id,data.settings[id]]));
  return {custom,parts,junctions,wires,nodePos,settings};
}

async function openCircuitFile(file) {
  if (!file) return;
  try {
    if (file.size>2_000_000) throw Error('电路文件超过 2 MB。');
    const {settings,...circuit} = readCircuitFile(JSON.parse(await file.text()));
    clearWireDraft();
    Object.assign(state,circuit,{movePointer:null,wireHistory:[],pendingNodes:[],drawMode:'move'});
    $('#drawType').value = '';
    for (const id of analysisInputs.slice(0,5)) {
      if (settings[id]!==undefined) document.getElementById(id).value = settings[id];
    }
    if (!['dc','ac','sweep'].includes($('#analysisType').value)) $('#analysisType').value = 'dc';
    syncAnalysisSettings();
    for (const id of ['sweepInput','sweepOutput']) {
      const field = document.getElementById(id);
      if ([...field.options].some(option => option.value===settings[id])) field.value = settings[id];
    }
    invalidateResults();
    $('#solveStatus').textContent = '等待运行';
    renderParts();
    fitCanvasViewBox(!$('#canvasOverlay').hidden);
    renderCircuit();
    toast('电路已打开。');
  } catch (error) {
    toast(error instanceof SyntaxError ? '请选择本网站保存的 JSON 电路文件。' : error.message);
  }
}

function syncAnalysisSettings() {
  const type = $('#analysisType').value;
  $('#acControls').hidden = type!=='ac';
  $('#sweepControls').hidden = type!=='sweep';
  $('#analysisHint').textContent = {
    dc:'直流时电容开路、电感视为短路。',
    ac:'可在这里或交流电压源的参数窗口修改共用频率。',
    sweep:'扫频采用这里的起止频率，计算输出节点电压与输入节点电压之比。'
  }[type];
  refreshSweepNodes();
}
function renderACSteps(){const {terms,pivots,x,unknowns,frequency,floatingReference}=state.last,items=[{label:'先看频率和未知数',description:`交流频率为 ${fmt(frequency)} Hz。结果里的电压、电流会同时显示大小和相位。`,lines:[`需要求 ${unknowns.length} 个未知数：${unknowns.join('、')}`,floatingReference?`没有接地，暂把节点 ${floatingReference} 作为 0 V 起点。`:'以 GND（节点 0）作为 0 V 起点。']},...terms.map(t=>({label:`${t.label} 怎么参与计算`,description:t.description,lines:t.lines})),{label:'整理交流方程',description:'把电阻、电容、电感和电源的关系放进方程组。交流电容和电感的作用会随频率变化。',lines:[`A × x = z；本例有 ${state.last.A.length} 条方程。`,`系数包含实部和虚部，用来记录相位差。`]},{label:'解出大小和相位',description:'计算机逐步整理复数方程，得到每个节点的电压和每个电压源的电流。',lines:[`整理了 ${pivots.length} 步。`,`结果：${x.map((v,i)=>`${unknowns[i]} = ${cfmt(v)}`).join('；')}`]}];$('#stepsBox').innerHTML=items.map((s,i)=>`<div class="step"><div class="step-n">${i+1}</div><div><h3>${s.label}</h3><p>${s.description}<br>${s.lines.map(l=>`<code>${l}</code>`).join('<br>')}</p></div></div>`).join('')}
function renderEquation(){const {A,z,x,unknowns}=state.last,n=A.length;const rows=A.map((r,i)=>`[ ${r.map(fmt).map(s=>s.padStart(9)).join(' ')} ]  [${unknowns[i]}] = ${fmt(z[i])}`).join('\n');const vector=x.map((v,i)=>`${unknowns[i].padEnd(9)} = ${fmt(v)}`).join('\n');$('#equationBox').innerHTML=`先把电路写成「系数 × 未知数 = 已知数」。A 是系数表，x 是要找的电压和电流，z 是电源提供的数值。\n\n<span class="accent">方程组：A × x = z</span>\n${rows}\n\n<span class="accent">计算结果：</span>\n${vector}`}
function renderResult(){const {x,nodes,vs,parts}=state.last;let rows=nodes.map((n,i)=>[`V(${n})`,`<b>${fmt(x[i])}</b> V`]);vs.forEach((p,k)=>rows.push([`I(${p.id})`,`<b>${fmt(x[nodes.length+k])}</b> A`]));const voltage=n=>n==='0'?0:(nodes.includes(n)?x[nodes.indexOf(n)]:null),branchRows=parts.map(p=>{const va=voltage(p.a),vb=voltage(p.b),v=va===null||vb===null?null:va-vb;let current=null,relation='';if(p.type==='R'){current=v===null?null:v/p.number;relation=`I=V/R，R=${fmt(p.number)} Ω`}else if(p.type==='I'){current=p.number;relation='独立电流源，方向 a → b'}else if(p.type==='V'){const k=vs.findIndex(q=>q.id===p.id);current=k<0?null:x[nodes.length+k];relation='理想电压源支路电流，正方向 a → b'}else if(p.type==='L'||p.type==='S'){relation='直流等效为理想短路；支路电流未单独求解'}const power=v===null||current===null?null:v*current;return `<tr><td>${p.id}（${labels[p.type]}）</td><td>${v===null?'—':`${fmt(v)} V`}</td><td>${current===null?'—':`${fmt(current)} A`}</td><td>${power===null?'—':`${fmt(power)} W`}</td><td>${relation}</td></tr>`});$('#resultBox').innerHTML=`<table class="result-table"><thead><tr><th>变量</th><th style="text-align:right">数值</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</tbody></table><h3 class="analysis-subtitle">元件支路量（a → b）</h3><div class="table-wrap"><table class="result-table"><thead><tr><th>元件</th><th>电压 Vab</th><th>电流 Iab</th><th>吸收功率</th><th>计算关系</th></tr></thead><tbody>${branchRows.join('')}</tbody></table></div><p class="note">电压、电流按 a → b 参考方向；正功率表示元件吸收功率，负功率表示元件向电路供能。理想短路支路电流未由当前求解器单独计算。</p>`}
function renderSteps(){const {terms,pivots,x,unknowns,floatingReference}=state.last;const items=[{label:'先看电路要找什么',description:`未知数一共 ${unknowns.length} 个：${unknowns.join('、')||'无'}。V 表示电压，I 表示电流。`,lines:[floatingReference?`没有接地，暂把节点 ${floatingReference} 当作 0 V 起点。`:'有接地时，以 GND（节点 0）作为 0 V 起点。','直流下：电容当作断开，电感和闭合开关当作导线。']},...terms.map(t=>({label:`${t.label} 怎么参与计算`,description:t.description,lines:t.lines})),{label:'把电路变成方程',description:'每个节点的流入电流和流出电流相等；电源还会提供电压或电流条件。把这些关系排成一张系数表。',lines:[`A × x = z；本例有 ${state.last.A.length} 条方程。`,`A 是系数，x 是要求的电压/电流，z 是电源给定值。`]}, {label:'解方程并检查结果',description:'计算机用高斯消元逐步整理方程：先消去同一未知量，再解出剩余未知量。',lines:[`整理了 ${pivots.length} 步。`,`结果：${x.map((v,i)=>`${unknowns[i]} = ${fmt(v)}`).join('；')}`]}];$('#stepsBox').innerHTML=items.map((s,i)=>`<div class="step"><div class="step-n">${i+1}</div><div><h3>${s.label}</h3><p>${s.description}<br>${s.lines.map(l=>`<code>${l}</code>`).join('<br>')}</p></div></div>`).join('')}
function reset(){clearWireDraft();state.movePointer=null;state.wireHistory=[];state.parts=[{id:'V1',type:'V',a:'n1',b:'0',value:'12',state:'closed'},{id:'R1',type:'R',a:'n1',b:'n2',value:'1k',state:'closed'},{id:'R2',type:'R',a:'n2',b:'0',value:'2k',state:'closed'},{id:'R3',type:'R',a:'n2',b:'0',value:'3k',state:'closed'},{id:'S1',type:'S',a:'n1',b:'n2',value:'open',state:'open'}];state.nodePos={n1:{x:160,y:82},n2:{x:495,y:82},'0':{x:325,y:218}};state.wires=[];state.junctions=[];state.custom=false;$('#drawType').value='';state.drawMode='move';state.pendingNodes=[];invalidateResults();$('#analysisType').value='dc';$('#analysisType').dispatchEvent(new Event('change'));renderParts();renderCircuit();$('#solveStatus').textContent='等待运行';$('#unknownCount').textContent='—';$('#equationBox').textContent='点击「运行分析」生成矩阵方程 Ax = z。';$('#resultBox').innerHTML='<div class="empty">运行分析后显示节点电压与支路电流</div>';$('#stepsBox').innerHTML='<div class="empty">完成一次分析后，这里会逐步解释每个元件如何写入矩阵。</div>'}
$('#solveBtn').addEventListener('click',runAnalysis);
$('#resetBtn').addEventListener('click',reset);
$('#wireMode').addEventListener('click',()=>setCustomMode('wire'));$('#junctionMode').addEventListener('click',()=>setCustomMode('junction'));$('#groundMode').addEventListener('click',()=>setCustomMode('ground'));$('#moveMode').addEventListener('click',()=>setCustomMode('move'));$('#deleteMode').addEventListener('click',setDeleteMode);$('#undoWire').addEventListener('click',undoWire);$('#newCircuit').addEventListener('click',startNewCircuit);
$('#expandCanvas').addEventListener('click',openCanvas);$('#closeCanvas').addEventListener('click',closeCanvas);
$('#drawType').addEventListener('change', event => {
  const type = event.currentTarget.value;
  if (!type && !state.custom) return;
  setCustomMode(type ? 'place' : 'move', type);
});
$('#placementForm').addEventListener('submit', confirmPartDialog);
$('#placementValue').addEventListener('input', () => { $('#placementError').hidden = true; });
$('#voltageModeFields').addEventListener('change', updateParameterFields);
$('#voltageACFields').addEventListener('input', () => { $('#placementError').hidden = true; });
$('#placementDirection').addEventListener('change', event => {
  if (!state.partDialog?.isNew) return;
  setPartRotation(state.partDialog.part, Number(event.currentTarget.value));
  renderCustomCircuit();
});
$('#cancelPlacement').addEventListener('click', () => closePartDialog(false));
$('#placementDialog').addEventListener('cancel', event => {
  event.preventDefault();
  closePartDialog(false);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || $('#placementDialog').open || $('#plotDialog').open) return;
  if (state.probing) {
    state.probing = false;
    renderCircuit();
    renderWaveform();
  } else if (state.wireDraft || state.wirePointer || state.pendingNodes.length) {
    clearWireDraft();
    state.pendingNodes = [];
    renderCircuit();
  } else if (!$('#canvasOverlay').hidden) {
    closeCanvas();
  }
});
document.querySelectorAll('.analysis-tabs button').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('.analysis-tabs button').forEach(x=>x.classList.remove('active'));btn.classList.add('active');state.method=btn.dataset.method;$('#analysisHint').textContent=state.method==='mna'?'当前求解器使用改进节点法。直流时电容开路、电感视为短路；开关按当前状态处理。':`${btn.textContent}用于展示方法对比入口；当前计算内核统一采用 MNA。`}));
$('#analysisType').addEventListener('change', () => {
  invalidateResults(false);
  syncAnalysisSettings();
  renderCircuit();
});
for (const id of ['acFrequency','sweepStart','sweepStop','sweepCount']) {
  document.getElementById(id).addEventListener('input', () => {
    invalidateResults(false);
    if (id === 'acFrequency') renderParts();
  });
}
for (const id of ['sweepInput','sweepOutput']) {
  document.getElementById(id).addEventListener('change', () => invalidateResults(false));
}
$('#probeToggle').addEventListener('click', () => {
  if (!state.last || state.last.type === 'sweep') return;
  clearWireDraft();
  state.probing = !state.probing;
  renderCircuit();
  renderWaveform();
  if (state.probing) $('#board').scrollIntoView({block:'nearest',inline:'nearest'});
});
$('#waveChoices').addEventListener('change', event => {
  if (state.last && event.target instanceof HTMLInputElement) toggleProbe(event.target.value);
});
$('#wavePlot').addEventListener('click', event => {
  const button = event.target.closest('.plot-preview');
  if (button) showEnlargedPlot(button);
});
$('#closePlotDialog').addEventListener('click', () => $('#plotDialog').close());
$('#plotDialog').addEventListener('close', () => $('#plotDialogBody').replaceChildren());
$('#saveCircuit').addEventListener('click', saveCircuitFile);
$('#openCircuit').addEventListener('click', () => $('#circuitFile').click());
$('#circuitFile').addEventListener('change', async event => {
  const input = event.currentTarget;
  await openCircuitFile(input.files[0]);
  input.value = '';
});
renderParts();
renderCircuit();

