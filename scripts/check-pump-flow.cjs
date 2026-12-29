'use strict';
// Independent pump probes. Use the existing numerical tolerance and leave the original suites intact.
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const near = (a,b) => assert.ok(Number.isFinite(a) && Math.abs(a-b) < 1e-8, a + ' vs ' + b);
const reject = (f,code) => assert.throws(f,e => e instanceof E.ValidationError && (!code || e.code === code));
const balance = { source:'balance', volumeM3:15, elapsedSeconds:600 };
const affinity = { source:'affinity', referenceFlowM3h:100, referenceRpm:1500, actualRpm:1350, similar:true };
const pumpPressure = { inType:'absolute', inKpa:71.39, outType:'gauge', outKpa:180, atmosphereKpa:91.39,
  basis:'flange', sectionRiseM:0, inOffsetM:0, outOffsetM:0, densitySource:'water',
  inDiameterMm:150, outDiameterMm:125, velocitySource:'measured' };
const h = E.pumpHead({pumpPressure,pumpFlow:balance,fluidDensity:1000});
near(h.inGaugeKpa,-20);
near(h.outGaugeKpa,180);
near(h.pressureM,200/9.80665);
assert.equal(h.velocityConfidence,'medium');
for (const pumpFlow of [balance,affinity]) near(E.pumpFlow({pumpFlow}).flowM3h,90);
reject(()=>E.pumpFlow({pumpFlow:balance,flowM3h:90}));
reject(()=>E.pumpFlow({pumpFlow:{...affinity,similar:false}}),'pumpSimilarity');
for(const bad of [{...balance,elapsedSeconds:0},{...balance,volumeM3:NaN},{...balance,actualRpm:1},
  {...affinity,referenceRpm:0},{...affinity,actualRpm:-1},{source:'bogus'},null])
  reject(()=>E.pumpFlow({pumpFlow:bad}));
const pumpCurve = E.parsePumpCurve('70,24,70\r\n80,22,72\n100\t20\t78\n110,17,76\n');
const c = E.pumpCurveAt(pumpCurve,90,18);
near(c.efficiency,75);
near(c.headM,21);
assert.deepEqual([c.interpolated,c.lowQ,c.highQ,c.mismatch],[true,80,100,false]);
assert.equal(E.pumpCurveAt(pumpCurve,90,17).mismatch,true);
for(const [q,h,eta] of pumpCurve) {
  const p = E.pumpCurveAt(pumpCurve,q,h);
  assert.equal(p.interpolated,false);
  assert.equal(p.efficiency,eta);
}
for(const q of [69,111])reject(()=>E.pumpCurveAt(pumpCurve,q),'pumpCurveRange');
for(const text of ['1,2,3','1,2,3\n1,3,4','2,2,3\n1,3,4','1,2,3\n2,3,101','1,2,3\n2,3,0',
  '1,2,3\n2,NaN,4','1,2,3\n2,3,4,5','1,2,3\n\n2,3,4',Array.from({length:65},(_,i)=>[i+1,20,75].join(',')).join('\n')])
  reject(()=>E.parsePumpCurve(text));
const point = { shaftSource:'pump',pumpFlow:balance,headM:18,fluidDensity:1000,pumpCurve,
  drivenEfficiencySource:'manufacturer',pointEfficiency:90,efficiencySource:'manufacturer',ratedPf:0.85 };
const input = patch => E.motorInput({kw:15,qty:2,...point,...patch});
const x = input();
near(x.p,2*90/3600*9.80665*18/0.75/0.90);
near(x.shaftInputs.headM,18);
near(x.shaftInputs.drivenEfficiency,75);
near(input({pumpFlow:affinity}).p,x.p);
reject(()=>input({drivenEfficiency:75}));
reject(()=>input({drivenEfficiencySource:undefined}),'pumpCurveSource');
reject(()=>input({shaftSource:'fan'}));
reject(()=>input({pumpPressure,headM:undefined,flowM3h:90}));
console.log('Mixed pressure, matched flow, linear pump interpolation, site H kept',h.pressureM,c,x.p);

const project = patch => ({...E.defaults(), stepCount:1, loads:[{id:'m',name:'Pump',type:'motor',kw:15,qty:2,
  start:'direct',efficiency:92,step:1,pf:0.82,motorPoint:{...point,...patch}}]});
const trial = (r,key) => r.trials.find(t=>t.key===key);
const pressure = {headM:undefined,pumpPressure};
const p = project(pressure), before = JSON.stringify(p);
const file = E.exportProject(p);
assert.equal(file.version,13);
const stored = file.project.loads[0].motorPoint;
assert.equal(stored.drivenEfficiency,undefined);
assert.equal(stored.flowM3h,undefined);
assert.equal(stored.pumpPressure.flowSource,undefined);
assert.deepEqual(stored.pumpFlow,balance);
assert.deepEqual(E.exportProject(E.readProject(file).project),file);
reject(()=>E.readProject({...file,version:12,project:{...file.project,version:12}}),'version');
const lib=E.exportTemplates([{id:'pump',name:'Pump',load:p.loads[0]}]);
assert.equal(lib.version,8);
assert.deepEqual(E.readTemplates(lib)[0].load.motorPoint,stored);
reject(()=>E.readTemplates({...lib,version:7}),'version');
const bands=E.projectRanges(p);
assert.deepEqual(bands,E.inputRanges(p));
assert.equal(trial(bands,'shaftLoad'),undefined);
assert.equal(trial(bands,'flowM3h').pct,10);
assert.equal(trial(bands,'flowM3h').velocityConfidence,'medium');
assert.equal(trial(bands,'pumpInterpolation').pct,5);
assert.equal(trial(bands,'drivenEfficiency').pct,3);
near(trial(bands,'pumpInterpolation').low,bands.nominal/1.05);
near(trial(bands,'pumpInterpolation').high,bands.nominal/0.95);
for(const [q,key] of [[81,'low'],[99,'high']]) {
  const head = 200/9.80665 + (8/9.80665)*(q/3600/Math.PI)**2*(0.125**-4 - 0.15**-4);
  const eta = (72 + (q-80)*0.3)/100;
  near(trial(bands,'flowM3h')[key],2*q/3600*9.80665*head/eta/0.90);
}
for(const source of ['unknown','unsynced','estimated','measured']) {
  const data={...pressure,pumpFlow:undefined,flowM3h:90,pumpPressure:{...pumpPressure,flowSource:source}};
  const r=E.projectRanges(project(data));
  const t=trial(r,'flowM3h');
  const conf=input(data).pumpHead.velocityConfidence;
  if(source==='measured')assert.equal(conf,'high');
  if(source==='unsynced'||source==='estimated')assert.equal(conf,'low');
  if(source==='measured'||source==='estimated')assert.equal(t.pct,source==='measured'?10:20);
  else {
    assert.equal(t,undefined);
    assert.ok(r.rows[0].missing.includes('flowSource'));
  }
}
const exact=project({pumpFlow:{source:'measured'},flowM3h:80});
assert.equal(trial(E.projectRanges(exact),'pumpInterpolation'),undefined);
const edge=project({pumpFlow:{source:'estimated'},flowM3h:70});
assert.equal(trial(E.projectRanges(edge),'flowM3h').inputLow,70);
assert.equal(trial(E.projectRanges(edge),'flowM3h').limited,true);
for(const data of [p,exact,edge,project({pumpFlow:affinity})]) {
  const trials=E.sensitivity(data);
  for(const key of ['flowM3h','drivenEfficiency']) assert.ok(trials.some(t=>t.key===key));
}
// A non-monotone efficiency table can put both load extrema inside the same trial band.
const interior = {pumpFlow:affinity, pumpCurve:[[70,21,75],[82,20,90],[95,19,58],[110,18,80]]};
const range=trial(E.projectRanges(project(interior)),'flowM3h');
near(range.low,2*82/3600*9.80665*18/0.90/0.90);
near(range.high,2*95/3600*9.80665*18/0.58/0.90);
// A forbidden knot before an admissible endpoint must stop the trial.
const blocked={...interior,pumpCurve:[[70,21,75],[90,20,76],[96,19,23],[110,18,81]]};
const limited=trial(E.projectRanges(project(blocked)),'flowM3h');
assert.ok(limited.limited && limited.inputHigh < 96);
near(limited.high,30/0.9);
const manual={pumpCurve:undefined,drivenEfficiency:75,pumpFlow:undefined,flowM3h:90};
assert.equal(E.exportProject(project(manual)).version,11);
near(E.calculate(project(manual)).peakS,E.calculate(p).peakS);
file.project.loads[0].motorPoint.pumpCurve[0][1]=1;
file.project.loads[0].motorPoint.pumpFlow.volumeM3=1;
assert.equal(JSON.stringify(p),before);
console.log('v13/v8, bands, linked changes, knots, clipping, archive copies and sensitivity OK',
  bands.low,bands.nominal,bands.high,range.low,range.high,limited.inputHigh);
