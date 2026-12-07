const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const source = readFileSync(join(__dirname,'..','app.js'),'utf8');

function model() {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) {
      elements.set(id,{
        classList:{toggle(){},remove(){}},
        querySelectorAll(){return[];},
        addEventListener(){},
        viewBox:{baseVal:{x:0,y:0,width:900,height:360}}
      });
    }
    return elements.get(id);
  };
  return vm.runInNewContext(source+'\n;({state,prepareCircuit,solveCircuit,partValue,readCircuitFile})',{
    document:{querySelector:element,getElementById:element,querySelectorAll:()=>[],addEventListener(){}},
    window:{addEventListener(){}}
  });
}

function rcCircuit(state) {
  Object.assign(state,{
    custom:true,
    parts:[
      {id:'V1',type:'V',a:'V1.a',b:'V1.b',value:'1V'},
      {id:'R1',type:'R',a:'R1.a',b:'R1.b',value:'1kΩ'},
      {id:'C1',type:'C',a:'C1.a',b:'C1.b',value:'1µF'}
    ],
    junctions:[{id:'0',x:0,y:0}],
    wires:[{a:'V1.a',b:'R1.a'},{a:'R1.b',b:'C1.a'},{a:'C1.b',b:'0'},{a:'V1.b',b:'0'}]
  });
}

test('grounded RC has the same wire topology in DC and AC and correct cutoff phasor', () => {
  const {state,prepareCircuit,solveCircuit} = model();
  rcCircuit(state);
  const dc = solveCircuit(prepareCircuit('dc'));
  const ac = solveCircuit(prepareCircuit('ac'),1/(2*Math.PI*1000*1e-6));
  for (const result of [dc,ac]) {
    assert.equal(result.terminalNodes.get('V1.a'),result.terminalNodes.get('R1.a'));
    assert.equal(result.terminalNodes.get('R1.b'),result.terminalNodes.get('C1.a'));
    assert.equal(result.terminalNodes.get('V1.b'),'0');
  }
  const output = r => r.x[r.nodes.indexOf(r.terminalNodes.get('R1.b'))];
  assert.equal(output(dc),1);
  assert.ok(Math.abs(output(ac).re-.5)<1e-12);
  assert.ok(Math.abs(output(ac).im+.5)<1e-12);
});

test('closing the divider switch merges its AC terminals', () => {
  const {state,prepareCircuit,solveCircuit} = model();
  Object.assign(state,{
    custom:false,
    parts:[
      {id:'V1',type:'V',a:'n1',b:'0',value:'12'},
      {id:'R1',type:'R',a:'n1',b:'n2',value:'1k'},
      {id:'R2',type:'R',a:'n2',b:'0',value:'2k'},
      {id:'R3',type:'R',a:'n2',b:'0',value:'3k'},
      {id:'S1',type:'S',a:'n1',b:'n2',state:'open'}
    ]
  });
  const output = () => {
    const r = solveCircuit(prepareCircuit('ac'),1000);
    return r.x[r.nodes.indexOf(r.terminalNodes.get('n2'))].re;
  };
  assert.ok(Math.abs(output()-72/11)<1e-12);
  state.parts[4].state = 'closed';
  assert.equal(output(),12);
});

test('DC and AC reject invalid parts and report shorted sources and floating nets by name', () => {
  const {state,prepareCircuit,partValue} = model();
  assert.equal(partValue('R','1MΩ'),1e6);
  assert.equal(partValue('R','1mΩ'),1e-3);
  assert.equal(partValue('C','10μF'),10*1e-6);
  for (const mode of ['dc','ac']) {
    rcCircuit(state);
    state.parts[1].value = '0';
    assert.throws(() => prepareCircuit(mode),/R1/);
    rcCircuit(state);
    state.parts[0].value = 'invalid';
    assert.throws(() => prepareCircuit(mode),/V1/);
    rcCircuit(state);
    state.wires.push({a:'V1.a',b:'0'});
    assert.throws(() => prepareCircuit(mode),/V1.*短接/);
    rcCircuit(state);
    state.parts.push({id:'I1',type:'I',a:'I1.a',b:'I1.b',value:'2mA'});
    state.wires.push({a:'I1.b',b:'0'});
    assert.throws(() => prepareCircuit(mode),/浮置节点.*I1\.a/);
  }
});

test('a sine voltage uses the cosine phase reference and keeps its DC value independent', () => {
  const {state,prepareCircuit,solveCircuit} = model();
  rcCircuit(state);
  const sourcePart = state.parts[0];
  sourcePart.value = '2V';
  sourcePart.ac = {waveform:'sin', amplitude:5, phase:0};
  const dc = solveCircuit(prepareCircuit('dc'));
  const at = (result, terminal) => result.x[result.nodes.indexOf(result.terminalNodes.get(terminal))];
  assert.equal(at(dc,'V1.a'),2);
  const cutoff = 1/(2*Math.PI*1000*1e-6);
  const ac = solveCircuit(prepareCircuit('ac'),cutoff);
  assert.equal(at(ac,'V1.a').re,0);
  assert.equal(at(ac,'V1.a').im,-5);
  assert.ok(Math.abs(at(ac,'C1.a').re+2.5)<1e-12);
  assert.ok(Math.abs(at(ac,'C1.a').im+2.5)<1e-12);
  sourcePart.ac.phase = 90;
  const shifted = solveCircuit(prepareCircuit('ac'),cutoff);
  assert.equal(at(shifted,'V1.a').re,5);
  assert.equal(at(shifted,'V1.a').im,0);
});

test('circuit files preserve voltage waveform data and reject an invalid AC peak', () => {
  const {state,prepareCircuit,solveCircuit,readCircuitFile} = model();
  const file = {
    format:'transparent-spice', version:1, custom:false, wires:[], junctions:[],
    parts:[{id:'V1',type:'V',a:'n1',b:'0',value:'0',ac:{waveform:'sin',amplitude:3,phase:-30}}]
  };
  Object.assign(state,readCircuitFile(file));
  const ac = solveCircuit(prepareCircuit('ac'),1000);
  assert.ok(Math.abs(ac.x[0].re+1.5)<1e-12);
  assert.ok(Math.abs(ac.x[0].im+3*Math.sqrt(3)/2)<1e-12);
  file.parts[0].ac.amplitude = -3;
  assert.throws(() => readCircuitFile(file),/电路文件/);
});

test('an explicit source type contributes voltage only in its selected analysis mode', () => {
  const {state,prepareCircuit,solveCircuit,readCircuitFile} = model();
  const file = {
    format:'transparent-spice', version:1, custom:false, wires:[], junctions:[],
    settings:{analysisType:'ac',acFrequency:'1600'},
    parts:[{id:'V1',type:'V',a:'n1',b:'0',value:'0',sourceMode:'ac',ac:{waveform:'sin',amplitude:5,phase:0}}]
  };
  const restored = readCircuitFile(file);
  Object.assign(state,restored);
  assert.equal(restored.settings.acFrequency,'1600');
  assert.equal(state.parts[0].sourceMode,'ac');
  assert.equal(solveCircuit(prepareCircuit('ac'),1600).x[0].im,-5);
  assert.equal(solveCircuit(prepareCircuit('dc')).x[0],0);
  file.parts[0].sourceMode = 'dc';
  file.parts[0].value = '6';
  delete file.parts[0].ac;
  Object.assign(state, readCircuitFile(file));
  assert.equal(solveCircuit(prepareCircuit('dc')).x[0],6);
  assert.equal(solveCircuit(prepareCircuit('ac'),1600).x[0].re,0);
});
