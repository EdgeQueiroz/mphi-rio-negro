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

test('one public Rio Negro forecast; factors explain, forecast ignores basin', () => {
  assert.equal((html.match(/id="projecoes"/g) || []).length, 1);
  assert.equal((html.match(/id="projectionRows"/g) || []).length, 1);
  assert.match(html, /MPHI-PUBLIC-VIEW-V2/);
  assert.match(html, /PRAEVIA · PREVISÃO PÚBLICA/);
  assert.match(html, /explicam o movimento, mas não alteram a previsão pública da Praevia/);
  assert.match(html, /id="plainFactors"/);
  assert.match(html, /O que está mexendo com o rio hoje/);
  assert.ok(js.includes('data/factors_latest.json'));
  assert.ok(!js.includes('basin_signals'));
  assert.ok(!js.includes('tabatinga'));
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

test('Etapa 5: orfaos arquivados fora da vitrine, codigo preservado', () => {
  for (const f of ['weather.js','tabatinga.js','tabatinga.css']) {
    assert.ok(!fs.existsSync(path.join(root, 'docs', f)), 'Nao deve ser servido: docs/' + f);
    assert.ok(fs.existsSync(path.join(root, 'archive/frontend', f)), 'Preservado no arquivo: ' + f);
  }
  assert.doesNotMatch(css, /\.(weather-[\w-]+|day-condition)\b/);
  assert.ok(fs.existsSync(path.join(root, 'archive/frontend/README.md')));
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
  assert.equal((rows.innerHTML.match(/<tr>/g)||[]).length,30);
  assert.equal(el('dailyReadingsCaption').textContent,'Medições dos últimos 30 dias');
  vm.runInNewContext("renderDailyReadings([{date:'2026-11-28',level:16},{date:'2026-11-30',level:16.04}],{date:'2026-12-01',level:16.04})",context);
  assert.match(el('historyComparison').textContent,/01\/12\/2026 · 0 cm/);
  assert.match(rows.innerHTML,/30\/11\/2026<\/th><td>16,04 m<\/td><td>—/);
  assert.match(rows.innerHTML,/29\/11\/2026<\/th><td>Sem medição/);
  await new Promise(resolve=>setImmediate(resolve));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,4);
  assert.ok(!requests.some(u=>u.includes('data/validation.json')), 'validation.json não carrega na abertura');
  assert.ok(requests.some(u=>u.includes('data/factors_latest.json')));
  assert.ok(requests.some(u=>u.includes("amazon-manaus.csv")));
  assert.ok(requests.every(u=>!/hydrologic_latest|basin_signals|tabatinga/.test(u)));
  assert.equal(el('loadError').hidden,true);
});

test('water-blue theme and historical records directly after the current gauge', () => {
  assert.match(html, /MPHI-LIGHT-BLUE-V3/);
  assert.match(html, /href="styles\.css"/);
  assert.match(html, /name="theme-color" content="#081522"/);
  assert.equal((html.match(/class="historic-records"/g)||[]).length, 1);
  const anchors = [
    'id="panorama"',
    'class="plain-summary unified-reading"',
    'class="unified-grid operational-strip"',
    'class="outlook-panel station-signal"',
    'class="update-strip"',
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
  assert.doesNotMatch(css, /\.river-opening\b/, 'Etapa 4: CSS da abertura antiga fora');
  assert.doesNotMatch(css, /\.(level-panel|big-number|page-intro|meta-bar|shadow-rows)\b/, 'Etapa 4: classes fora da página sem CSS');
  assert.match(css, /Etapas 4–5 da limpeza/);
  assert.match(css, /\.landscape-media\s*\{/);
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

test('pergunta pro rio: seção presente, endpoint ligado e contexto seca/cheia', async () => {
  assert.equal((html.match(/class="river-chat"/g) || []).length, 1);
  assert.ok(html.indexOf('class="plain-summary unified-reading"') < html.indexOf('class="river-chat"'));
  assert.ok(html.indexOf('class="unified-grid operational-strip"') < html.indexOf('class="river-chat"'), 'Leitura operacional e cartão vivem na leitura única, antes da conversa');
  assert.match(html, /<details class="score-details">/);
  assert.match(html, /O que compõe a leitura/);
  assert.match(html, /id="scoreComponents"/);
  for (const id of ['plainSummaryText','plainFactors','operationalText','accumulatedText','dailyCardLevel','dailyCardDelta','dailyCardScore','dailyCardForecast','dailyCardPhase','dailyCardAccumulated','dailyCardContext','shareDailyCard','copyDailyCard','downloadDailyCard']) assert.ok(html.includes('id="'+id+'"'), 'Informação preservada: '+id);
  assert.equal((html.match(/data-river-question=/g) || []).length, 4);
  assert.match(html, /id="riverChatQuestion"[^>]*maxlength="240"/);
  assert.match(html, /id="riverChatAnswer"[^>]*aria-live="polite"/);
  assert.match(html, /Não substitui avisos da Capitania dos Portos/);
  assert.match(js, /const PRAEVIA_CHAT_ENDPOINT='https:\/\/praevia-pergunta\.edney-queiroz\.workers\.dev';/);
  assert.ok(!/AIza[0-9A-Za-z_-]{10,}/.test(js + html), 'Nenhuma chave de API no código público');
  const worker = fs.readFileSync(path.join(root, 'worker/index.js'), 'utf8');
  assert.match(worker, /edgequeiroz\.github\.io/);
  assert.match(worker, /env\.GEMINI_API_KEY/);
  assert.ok(!/AIza[0-9A-Za-z_-]{10,}/.test(worker), 'Nenhuma chave no worker');
  assert.ok(fs.existsSync(path.join(root, 'worker/wrangler.toml')));
  assert.ok(fs.existsSync(path.join(root, 'worker/README.md')));

  const elements = {};
  const el = id => elements[id] ||= {
    textContent:'',innerHTML:'',dataset:{},hidden:false,className:'',value:'',
    addEventListener() {},setAttribute() {},after() {},
    getContext() {return {};},getBoundingClientRect() {return {width:0,height:0};}
  };
  const requests = [];
  const context = {
    Date,Intl,Number,Array,Object,Math,Map,Set,
    document:{
      hidden:false,getElementById:el,
      querySelector(selector){return selector==='.outlook-panel'?el('outlook-panel'):null;},
      querySelectorAll(){return [];},addEventListener(){},createElement(){return el('intervalChange');}
    },
    window:{devicePixelRatio:1,addEventListener(){}},
    fetch: async (uri)=>{requests.push(uri);return {ok:true,json:async()=>String(uri).includes('workers.dev')?{answer:'Ainda estou me recuperando.'}:latest,text:async()=>''};},
    setInterval(){},setTimeout(){},clearTimeout(){},
    AbortSignal, console
  };
  vm.runInNewContext(js, context, {filename:'docs/app.js'});
  await new Promise(resolve=>setImmediate(resolve));
  const before = requests.length;
  el('riverChatQuestion').value = 'Você já saiu da seca?';
  el('riverChatCount').textContent = String(el('riverChatQuestion').value.length);
  await vm.runInNewContext("askRiver('Você já saiu da seca?')", context);
  assert.match(el('riverChatAnswer').textContent, /Ainda estou me recuperando/);
  assert.equal(el('riverChatQuestion').value, '', 'Campo limpa sozinho após enviar');
  assert.equal(el('riverChatCount').textContent, '0', 'Contador zera após enviar');
  el('riverChatQuestion').value = '   ';
  await vm.runInNewContext("askRiver('   ')", context);
  assert.equal(el('riverChatQuestion').value, '   ', 'Pergunta vazia não limpa o campo');
  assert.equal(requests.length, before + 1, 'Endpoint ligado chama o proxy uma vez');
  assert.equal(requests.at(-1), 'https://praevia-pergunta.edney-queiroz.workers.dev');

  const fixture = (level, avg7, phase) => ({
    current:{date:'2026-12-15',level,delta_cm:Math.round(avg7),avg7,phase,status:'ATENÇÃO'},
    seasonal:{'12':{median:19.79,q1:18.64}},
    projections:{'7':{central:level+0.4,soft:level+0.1,stress:level+0.7},'15':{central:level+0.8,soft:level+0.2,stress:level+1.4},'30':{central:level+1.6,soft:level+0.4,stress:level+2.8}},
    series:[{date:'2026-12-08',level:level-0.55},{date:'2026-12-15',level}]
  });
  context.__seca = fixture(16.41, 13, 'Enchente');
  context.__cheia = fixture(28.40, 9, 'Enchente');
  const seca = vm.runInNewContext("buildRiverChatContext(__seca,{type:'seca',score:6,status:'ATENÇÃO'},{y2023:15.78,y2024:15.68})", context);
  assert.equal(seca.fase, 'Recuperação da vazante');
  assert.equal(seca.indice_tipo, 'seca');
  assert.equal(seca.distancia_normal_cm, -338);
  assert.match(seca.contexto_historico.mesmo_dia_todos_anos_m, /2023=15\.78/);
  assert.equal(seca.previsoes.em_7_dias_m, 16.81);
  assert.match(seca.acumulado_desde_virada, /subiu 55 cm/);
  const cheia = vm.runInNewContext("buildRiverChatContext(__cheia,{type:'cheia',score:8,status:'ALTO'},{y2021:29.10,y2022:28.90})", context);
  assert.equal(cheia.indice_tipo, 'cheia');
  assert.equal(cheia.indice_status, 'ALTO');
  assert.ok(cheia.distancia_normal_cm > 0);
  assert.match(cheia.contexto_historico.mesmo_dia_todos_anos_m, /2021=29\.10/);
  assert.doesNotMatch(cheia.contexto_historico.mesmo_dia_todos_anos_m, /2023=/);

  const sameDay = {1902:14.10,1953:25.40,1998:20.16,2016:18.10,2017:18.20,2018:18.30,2019:18.40,2020:18.50,2021:18.60,2022:18.70,2023:16.14,2024:15.93,2025:21.23,2026:99.99,2027:99.99};
  context.__sameDay = sameDay;
  const historico = vm.runInNewContext("buildRiverChatContext(__seca,{type:'seca',score:6,status:'ATENÇÃO'},{y2023:16.14,y2024:15.93,sameDay:__sameDay})", context);
  assert.match(historico.contexto_historico.mesmo_dia_todos_anos_m, /(^|;)1998=20\.16(;|$)/, 'Ano antigo (1998) presente no contexto');
  assert.match(historico.contexto_historico.mesmo_dia_todos_anos_m, /(^|;)2025=21\.23(;|$)/);
  assert.doesNotMatch(historico.contexto_historico.mesmo_dia_todos_anos_m, /2026=|2027=/, 'Ano corrente/futuro fora do histórico');
  assert.equal(historico.contexto_historico.mesmo_dia_todos_anos_m.split(';').length, 13);
  assert.deepEqual(
    JSON.parse(JSON.stringify(historico.contexto_historico.mesmo_dia_resumo_todos_anos)),
    {anos_registrados:13,maior_cota:{ano:1953,cota_m:25.40},menor_cota:{ano:1902,cota_m:14.10},mediana_m:18.40}
  );
  assert.ok(JSON.stringify(historico).length < 4000, 'Contexto da conversa cabe no limite do Worker');

  const records = {maior_cheia:{data:'2021-06-16',cota_m:30.02},maior_seca:{data:'2024-10-09',cota_m:12.11}};
  const annualExtremes = {2024:{maxima_m:27.50,minima_m:12.11},2025:{maxima_m:28.10,minima_m:15.20}};
  context.__records = records;
  context.__annualExtremes = annualExtremes;
  const completo = vm.runInNewContext("buildRiverChatContext(__seca,{type:'seca',score:6,status:'ATENÇÃO'},{y2023:16.14,y2024:15.93,sameDay:__sameDay,records:__records,annualExtremes:__annualExtremes})", context);
  assert.deepEqual(JSON.parse(JSON.stringify(completo.contexto_historico.recordes_gerais)), records);
  assert.deepEqual(JSON.parse(JSON.stringify(completo.contexto_historico.extremos_anuais_ultimos_10_anos)), annualExtremes);
  assert.deepEqual(
    JSON.parse(JSON.stringify(completo.ciclo_atual)),
    {minima:{data:'2026-12-08',cota_m:15.86},maxima:{data:'2026-12-15',cota_m:16.41}}
  );
  assert.ok(JSON.stringify(completo).length < 4000, 'Contexto completo cabe no limite do Worker');
});

test('leitura de fatores: misto, sem dado some sem buraco e contexto com trava', async () => {
  const factors = JSON.parse(fs.readFileSync(path.join(root, 'docs/data/factors_latest.json'), 'utf8'));
  assert.equal(factors.schema, 'praevia-fatores-v1');
  assert.ok(factors.stations.length >= 4);
  const elements = {};
  const el = id => elements[id] ||= {
    textContent:'',innerHTML:'',dataset:{},hidden:false,className:'',value:'',
    addEventListener() {},setAttribute() {},after() {},
    getContext() {return {};},getBoundingClientRect() {return {width:0,height:0};}
  };
  const context = {
    Date,Intl,Number,Array,Object,Math,Map,Set,
    document:{
      hidden:false,getElementById:el,
      querySelector(selector){return selector==='.outlook-panel'?el('outlook-panel'):null;},
      querySelectorAll(){return [];},addEventListener(){},createElement(){return el('intervalChange');}
    },
    window:{devicePixelRatio:1,addEventListener(){}},
    fetch: async (uri)=>{
      if(uri.startsWith('data/latest.json'))return {ok:true,json:async()=>latest};
      if(uri.startsWith('data/factors_latest.json'))return {ok:true,json:async()=>factors};
      return {ok:false,status:404,json:async()=>null};
    },
    setInterval(){},setTimeout(){},clearTimeout(){},
    AbortSignal, console
  };
  vm.runInNewContext(js, context, {filename:'docs/app.js'});
  await new Promise(resolve=>setImmediate(resolve));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(el('plainFactors').hidden, false, 'Bloco de fatores visível com dado');
  const text = el('factorsText').textContent;
  assert.match(text, /Manacapuru/);
  assert.match(text, /não separam|sinais associados/);
  assert.doesNotMatch(text, /% da subida|metade da subida/);
  assert.match(el('factorsList').innerHTML, /Água vindo de cima/);
  assert.match(el('factorsList').innerHTML, /Remanso do Solimões/);
  assert.match(el('factorsList').innerHTML, /resultado, não causa/);
  assert.match(el('factorsSource').textContent, /não mudam a previsão pública/);
  assert.match(el('factorsSource').textContent, /réguas próprias/);

  // Sem o JSON, o bloco some sem deixar buraco.
  vm.runInNewContext('factorsData=null;renderFactors();', context);
  assert.equal(el('plainFactors').hidden, true);

  // Frases dos estados opostos (seca/cheia) e do misto.
  context.__f = factors;
  const misto = vm.runInNewContext("backwaterSentence({classe:'misto',nivel_m:8.0,posicao_epoca:'baixa',normal_mediana_m:10.64,change_7d_cm:109},{normal:{base_period:[1994,2023]}})", context);
  assert.match(misto, /abaixo do normal para a época/);
  assert.match(misto, /freio está soltando/);
  assert.match(misto, /subiu 1,09 m em 7 dias/, 'Régua híbrida: acumulado >=1 m em metros nos fatores');

  assert.doesNotMatch(misto, /dificultando a subida/);
  const cheia = vm.runInNewContext("backwaterSentence({classe:'misto',nivel_m:19.5,posicao_epoca:'alta',normal_mediana_m:17.2,change_7d_cm:-60},{normal:{base_period:[1994,2023]}})", context);
  assert.match(cheia, /acima do normal para a época/);
  assert.match(cheia, /empurrão do remanso está acabando/);
  const semDado = vm.runInNewContext("backwaterSentence({classe:'sem_dado',data:'2026-12-10'},null)", context);
  assert.match(semDado, /Sem leitura recente do Solimões em Manacapuru desde 10\/12\/2026/);

  // Bloco no contexto do rio: compacto, com regra embutida.
  const fixture = {
    current:{date:'2026-12-16',level:16.64,delta_cm:16,avg7:10,phase:'Enchente',status:'ATENÇÃO'},
    seasonal:{'12':{median:19.79,q1:18.64}},
    projections:{'7':{central:17.2,soft:16.9,stress:17.6},'15':{central:17.9,soft:17.1,stress:18.7},'30':{central:18.8,soft:17.6,stress:20.1}},
    series:[{date:'2026-12-09',level:15.94},{date:'2026-12-16',level:16.64}]
  };
  context.__fixture = fixture;
  const ctx = vm.runInNewContext("buildRiverChatContext(__fixture,{type:'seca',score:6,status:'ATENÇÃO'},{y2023:16.14,y2024:15.93},__f)", context);
  assert.equal(ctx.fatores.leitura, factors.fatores.leitura);
  assert.match(ctx.fatores.regra, /não quantificar contribuição/);
  assert.match(ctx.fatores.regra, /freio soltando/);
  const blockLen = JSON.stringify(ctx.fatores).length;
  assert.ok(blockLen < 900, 'Bloco de fatores compacto: ' + blockLen);
  assert.ok(JSON.stringify(ctx).length < 4000);

  // Pior caso: histórico cheio (1902-2025) + recordes + extremos + fatores.
  const sameDay = {};
  for (let year = 1902; year <= 2025; year++) sameDay[year] = 18.5;
  context.__sameDayFull = sameDay;
  const worst = vm.runInNewContext("buildRiverChatContext(__fixture,{type:'seca',score:6,status:'ATENÇÃO'},{sameDay:__sameDayFull,records:{maior_cheia:{data:'2021-06-16',cota_m:30.02},maior_seca:{data:'2024-10-09',cota_m:12.11}},annualExtremes:Object.fromEntries(Array.from({length:10},(_,i)=>[2016+i,{maxima_m:28.1,minima_m:15.2}]))},__f)", context);
  assert.ok(JSON.stringify(worst).length < 4000, 'Trava de teto segura o pior caso: ' + JSON.stringify(worst).length);
  assert.ok(worst.fatores, 'Fatores degradam antes de sumir');
  assert.ok(worst.contexto_historico.mesmo_dia_todos_anos_m.includes('2025='));
});

test('etapa 3: profundidade recolhida e validation sob demanda', () => {
  assert.match(html, /<details class="validation-details">/);
  assert.match(html, /Confiabilidade da previsão/);
  assert.match(html, /Previsões de 7, 15 e 30 dias comparadas com o observado/);
  assert.match(html, /Ver indicadores/);
  assert.match(html, /id="validationStatus"/);
  assert.match(html, /id="validationRetry"/);
  assert.match(html, /<details id="previsoes-preservadas" class="forecast-archive">/);
  assert.match(html, /<details class="method-details">/);
  assert.match(html, /Escala de atenção de 0 a 12, critérios de pontuação e fontes dos dados/);
  for (const id of ['confiabilidade','previsoes-preservadas','metodo','technicalMetrics','projectionValidationGrid','alertValidationGrid']) {
    assert.ok(html.includes('id="'+id+'"'), 'Âncora/conteúdo preservado: '+id);
  }
  assert.match(html, /href="#confiabilidade"/);
  assert.match(html, /href="#historico-afericoes"/);
  assert.match(html, /href="#metodo"/);
  // Abertura não busca validation.json; a busca vive em loadValidation.
  const loadFn = js.slice(js.indexOf('async function load()'), js.indexOf('function renderFreshness()'));
  assert.ok(!loadFn.includes('validation.json'), 'load() inicial sem validation.json');
  assert.match(js, /function loadValidation\(\)/);
  assert.match(js, /fetchJSON\('data\/validation\.json',false\)/);
  assert.match(js, /IntersectionObserver/);
  assert.match(js, /openDepthFromHash/);
  assert.match(js, /validationState='error'/);
  assert.match(css, /Etapa 3 da limpeza/);
  assert.match(html, /src="app\.js"/);
  const sw = fs.readFileSync(path.join(root, 'docs/sw.js'), 'utf8');
  assert.match(sw, /praevia-shell/);
  const archive = fs.readFileSync(path.join(root, 'docs/forecast-archive.js'), 'utf8');
  assert.match(archive, /closest\('\.validation-details'\)/);
});


test('etapa 6: cache automatico, sem marcador manual de versao', () => {
  // Nenhum asset local com ?v= trocado a mao no HTML.
  assert.ok(!/(?:styles\.css|app\.js|river-opening\.js|forecast-archive\.js)\?v=/.test(html),
    'sem ?v= manual nos assets da pagina');
  const sw = fs.readFileSync(path.join(root, 'docs/sw.js'), 'utf8');
  // Cache fixo, sem numero de versao para bumpar a cada publicacao.
  assert.match(sw, /const CACHE = "praevia-shell";/);
  assert.ok(!/praevia-v\d+/.test(sw), 'sem bump manual de cache');
  // Rede primeiro revalidando: versao nova aparece sem trocar marcador.
  assert.match(sw, /fetch\(request, \{ cache: "no-cache" \}\)/);
  assert.match(sw, /cache: "reload"/);
  // Offline: fallback para a ultima copia, chave sem query.
  assert.match(sw, /caches\.match\(cacheKey\(request\.url\)\)/);
  // Registro do SW sem cache HTTP: atualizacao do proprio SW nao espera.
  assert.match(js, /updateViaCache:"none"/);
});


test('régua híbrida: acumulado/distância >=1 m em metros, abaixo em cm', () => {
  const elements = {};
  const el = id => elements[id] ||= {textContent:'',innerHTML:'',dataset:{},hidden:false,className:'',value:'',addEventListener(){},setAttribute(){},after(){},getContext(){return {};},getBoundingClientRect(){return {width:0,height:0};}};
  const context = {Date,Intl,Number,Array,Object,Math,Map,Set,document:{hidden:false,getElementById:el,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},createElement:()=>el('x')},window:{devicePixelRatio:1,addEventListener(){}},fetch:async()=>({ok:false,status:404,json:async()=>null}),setInterval(){},setTimeout(){},clearTimeout(){},AbortSignal,console};
  vm.runInNewContext(js, context, {filename:'docs/app.js'});
  assert.equal(vm.runInNewContext("fmtDistanceCm(303)", context), '3,03 m');
  assert.equal(vm.runInNewContext("fmtDistanceCm(-303,true)", context), '-3,03 m');
  assert.equal(vm.runInNewContext("fmtDistanceCm(55)", context), '55 cm');
  assert.equal(vm.runInNewContext("fmtDistanceCm(-55,true)", context), '-55 cm');
  assert.equal(vm.runInNewContext("fmtDistanceCm(100)", context), '1,00 m');
  assert.equal(vm.runInNewContext("fmtDistanceCm(99)", context), '99 cm');
  const accUp = vm.runInNewContext("accumulatedLabel({date:'2026-12-28',level:18.89,avg7:14},{series:[{date:'2026-12-07',level:15.86},{date:'2026-12-28',level:18.89}]})", context);
  assert.equal(accUp, 'subiu 3,03 m desde 15,86 m em 07/12/2026');
  const accDown = vm.runInNewContext("accumulatedLabel({date:'2026-12-28',level:15.86,avg7:-14},{series:[{date:'2026-12-07',level:18.89},{date:'2026-12-28',level:15.86}]})", context);
  assert.equal(accDown, 'caiu 3,03 m desde 18,89 m em 07/12/2026');
  const accSmall = vm.runInNewContext("accumulatedLabel({date:'2026-12-28',level:16.41,avg7:13},{series:[{date:'2026-12-08',level:15.86},{date:'2026-12-28',level:16.41}]})", context);
  assert.equal(accSmall, 'subiu 55 cm desde 15,86 m em 08/12/2026');
});
