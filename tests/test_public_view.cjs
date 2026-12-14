const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'docs/index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'docs/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'docs/styles.css'), 'utf8');
const latest = JSON.parse(fs.readFileSync(path.join(root, 'docs/data/latest.json'), 'utf8'));

test('one public Rio Negro forecast, basin research only behind the scenes', () => {
  assert.equal((html.match(/id="projecoes"/g) || []).length, 1);
  assert.equal((html.match(/id="projectionRows"/g) || []).length, 1);
  assert.match(html, /MPHI-PUBLIC-VIEW-V2/);
  assert.match(html, /PRAEVIA · PREVISÃO PÚBLICA/);
  assert.match(html, /ainda não alteram a previsão pública da Praevia/);
  for (const hidden of ['shadowProjectionBlock','shadowProjectionRows','tabatinga.js','id="tabatinga"']) {
    assert.ok(!html.includes(hidden), 'Must not expose: ' + hidden);
  }
  assert.ok(html.indexOf('id="projecoes"') < html.indexOf('id="trajetoria"'));
  assert.match(html, /data-range="30" aria-pressed="true"/);
  assert.match(html, /id="dailyReadings"/);
  assert.doesNotMatch(html, /weather\.js|id="meteorologia"/);
  assert.ok(!js.includes('hydrologic_latest.json'));
  assert.ok(!js.includes('shadow_models'));
  assert.ok(!js.includes('shadowCard'));
  assert.ok(!js.includes('shadowProjectionBlock'));
});
test('baseline observations remain structurally available', () => {
  assert.equal(latest.meta.model, 'MPHI v1.0');
  assert.deepEqual(Object.keys(latest.projections).sort(), ['15','30','7']);
  for (const p of Object.values(latest.projections)) {
    assert.ok(Number.isFinite(p.central));
    assert.ok(Number.isFinite(p.soft));
    assert.ok(Number.isFinite(p.stress));
  }
  for (const file of ['forecast_ledger.json','hydrologic_ledger.json','validation.json','basin_signals.json']) {
    assert.ok(fs.existsSync(path.join(root,'docs/data',file)));
  }
});
test('dynamic rendering produces one forecast in three horizons without extra feeds', async () => {
  const elements = {};
  const el = id => elements[id] ||= {
    textContent:'',innerHTML:'',dataset:{},hidden:false,className:'',
    addEventListener() {},setAttribute() {},after() {},
    getContext() {return {};},getBoundingClientRect() {return {width:0,height:0};}
  };
  const requests=[];
  const context = {
    Date,Intl,Number,Array,Object,Math,Map,Set,
    document:{
      hidden:false,getElementById:el,
      querySelector(selector){return selector==='.outlook-panel'?el('outlook-panel'):null;},
      querySelectorAll(){return [];},addEventListener(){},createElement(){return el('intervalChange');}
    },
    window:{devicePixelRatio:1,addEventListener(){}},
    fetch: async (uri)=>{
      requests.push(uri);
      if(uri.startsWith('data/latest.json'))return {ok:true,json:async()=>latest};
      return {ok:false,status:404,json:async()=>null};
    },
    setInterval(){},setTimeout(){},clearTimeout(){},
    AbortSignal, console
  };
  vm.runInNewContext(js,context,{filename:'docs/app.js'});
  await new Promise(resolve=>setImmediate(resolve));
  const cards=el('projectionRows').innerHTML;
  assert.equal((cards.match(/class="proj forecast-card"/g)||[]).length,3);
  for(const horizon of [7,15,30])assert.ok(cards.includes('Em '+horizon+' dias'));
  assert.ok(cards.includes('Ver faixa de cenários'));
  assert.ok(!cards.includes('Projeção experimental'));
  const rows=el('dailyReadings');
  assert.equal((rows.innerHTML.match(/<tr>/g)||[]).length,7);
  vm.runInNewContext("renderDailyReadings([{date:'2026-11-28',level:16},{date:'2026-11-30',level:16.04}],{date:'2026-12-01',level:16.04})",context);
  assert.match(el('historyComparison').textContent,/01\/12\/2026 · 0 cm/);
  assert.match(rows.innerHTML,/30\/11\/2026<\/th><td>16,04 m<\/td><td>—/);
  assert.match(rows.innerHTML,/29\/11\/2026<\/th><td>Sem medição/);
  await new Promise(resolve=>setImmediate(resolve));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,4);
  assert.ok(requests.some(u=>u.includes("amazon-manaus.csv")));
  assert.ok(requests.every(u=>!/hydrologic_latest|basin_signals|tabatinga/.test(u)));
  assert.equal(el('loadError').hidden,true);
});

test('water-blue theme and historical records directly after the current gauge', () => {
  assert.match(html, /MPHI-LIGHT-BLUE-V3/);
  assert.match(html, /styles\.css\?v=20261214-pwa/);
  assert.match(html, /name="theme-color" content="#081522"/);
  assert.equal((html.match(/class="historic-records"/g)||[]).length, 1);
  const anchors = [
    'id="panorama"',
    'class="update-strip"',
    'class="plain-summary"',
    'class="operational-strip"',
    'id="projecoes"',
    'drought-context',
    'class="historic-records"',
    'class="facts-strip"'
  ].map(needle => html.indexOf(needle));
  assert.ok(anchors.every(n => n !== -1), 'Expected dashboard sections are present');
  assert.ok(anchors.every((n,i) => i === 0 || n > anchors[i-1]), 'Plain summary, operation and forecast must precede historical context');
  assert.match(css, /MPHI WATER-BLUE V3/);
  assert.match(css, /--bg:#eaf5fb/);
  assert.match(css, /color-scheme:light/);
  assert.match(css, /\.river-opening::before/);
  assert.match(css, /\.historic-records\{/);
  assert.match(js, /ctx\.strokeStyle='#c0dce9'/);
  assert.match(js, /ctx\.fillStyle='#547890'/);
  assert.match(html, /O que isso significa para a operação/);
  assert.match(html, /id="downloadDailyCard"/);
  assert.match(html, /id="dailyCardAccumulated"/);
  assert.match(js, /accumulatedMovement/);
  assert.match(html, /Compartilhar imagem/);
  assert.match(js, /navigator\.canShare/);
  assert.match(js, /files:\[file\]/);
  assert.match(html, /Hoje vs\. anos de seca/);
  assert.match(html, /Praevia/);
  assert.doesNotMatch(html, /Uiara/);
  assert.match(html, /manifest\.webmanifest/);
  assert.match(js, /Hoje vs\. anos de cheia/);
  assert.match(js, /loadDroughtContext/);
  assert.match(js, /activeIndex/);
  assert.match(js, /Recuperação da vazante/);
  assert.match(html, /O rio, em linguagem simples/);
  assert.ok(html.indexOf('id="projecoes"')<html.indexOf('Hoje vs. anos de seca'));
  assert.match(js, /Índice de atenção à '\+activeSignal\.type/);
  assert.match(html, /vigília programada a partir das 07:43/);
  assert.doesNotMatch(html, /programada a partir das 08:00/);
});
