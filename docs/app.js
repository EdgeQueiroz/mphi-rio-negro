'use strict';
const fmt=(n,d=2)=>n==null||!Number.isFinite(Number(n))?'—':Number(n).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
const fmtDate=s=>s?new Date(s+'T12:00:00Z').toLocaleDateString('pt-BR',{timeZone:'America/Manaus'}):'—';
const fmtTime=s=>s?new Date(s).toLocaleString('pt-BR',{timeZone:'America/Manaus',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+' (Manaus)':'não disponível';
const localDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Manaus',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const signed=(n,d=0)=>n==null?'—':(n>0?'+':'')+fmt(n,d);
// Régua híbrida (28/12/2026): altura/distância/acumulado >=1 m em metros; variação do dia e ritmo em cm/cm/dia.
const fmtDistanceCm=(cm,withSign=false)=>{if(cm==null||!Number.isFinite(Number(cm)))return '—';const v=Number(cm),abs=Math.abs(v);if(abs>=100)return (withSign?signed(v/100,2):fmt(abs/100))+' m';return (withSign?signed(v,Number.isInteger(v)?0:2):fmt(abs,Number.isInteger(abs)?0:2))+' cm';};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let model=null,droughtContext=null,activeSignal=null,validationData=null,validationState='idle',validationPromise=null,collectionStatus=null,factorsData=null,chartRange='30',loading=false;
const $=id=>document.getElementById(id);
async function fetchJSON(path,required=true){
  const r=await fetch(path+'?v='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!r.ok){if(!required)return null;throw new Error('HTTP '+r.status);}
  return r.json();
}
async function load(){
  if(loading)return;loading=true;
  try{
    const [next,status,factors]=await Promise.all([fetchJSON('data/latest.json'),fetchJSON('data/status.json',false).catch(()=>null),fetchJSON('data/factors_latest.json',false).catch(()=>null)]);
    if(!next?.current?.date||!Number.isFinite(next.current.level)||!Array.isArray(next.series))throw new Error('Dados inválidos');
    model=next;collectionStatus=status;factorsData=factors?.schema==='praevia-fatores-v1'?factors:null;
    $('loadError').hidden=true;render();
  }catch(e){
    $('loadError').hidden=false;
    $('loadErrorText').textContent=model?'Não foi possível consultar a publicação agora. Os últimos dados carregados permanecem visíveis.':'Não foi possível carregar os dados. Consulte a fonte oficial ou tente novamente.';
    if(!model){$('phase').textContent='Dados indisponíveis';$('observationInfo').textContent='Nenhuma medição carregada.';$('freshnessLabel').textContent='Publicação indisponível';}
  }finally{loading=false;}
}
function renderFreshness(){
  const c=model.current,s=collectionStatus;
  $('updatedAt').textContent='Dados atualizados em '+fmtTime(model.meta.updated_at);
  $('checkedAt').textContent='Última consulta ao Porto: '+fmtTime(s?.checked_at);
  const today=localDate();
  const checkIsToday=s?.checked_at&&new Intl.DateTimeFormat('en-CA',{timeZone:'America/Manaus',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(s.checked_at))===today;
  const now=new Date(), scheduled=new Date(today+'T08:00:00-04:00');
  const checked=s?.checked_at?new Date(s.checked_at):null;
  const overdue=now>=scheduled&&(!checked||checked<scheduled||now-checked>45*60000);
  let label,note,kind;
  if(s?.state==='error'){
    label='Falha na consulta ao Porto';note='Última medição válida preservada. Novas tentativas automáticas programadas.';kind='error';
  }else if(c.date===today){
    label='Medição de hoje disponível';note='Coletada em '+fmtTime(model.meta.updated_at);kind='ok';
  }else if(overdue){
    label='Consulta automática em atraso';note='Última consulta: '+fmtTime(s?.checked_at)+'. Não há confirmação de que o Porto continua sem dado novo.';kind='error';
  }else if(checkIsToday){
    label='Aguardando nova medição';note='Porto consultado hoje; última medição disponível em '+fmtDate(c.date)+'.';kind='waiting';
  }else{
    label='Última medição: '+fmtDate(c.date);note='A consulta de hoje ainda não está confirmada. Vigília diária a partir das 07:43 de Manaus.';kind='waiting';
  }
  $('freshnessLabel').textContent=label;$('freshnessNote').textContent=note;$('updateDot').className='update-dot '+kind;
}
function displayPhase(c,sea){
  const rising=(c.avg7??0)>0;
  if(rising&&sea?.median&&c.level<sea.median)return 'Recuperação da vazante';
  if(!rising&&sea?.median&&c.level>sea.median)return 'Recuo da cheia';
  return c.phase||'—';
}
function activeIndex(c,sea,pk,observed){
  const recent0=observed.slice(-8);let risingDays0=0;for(let i=recent0.length-1;i>0;i--){if(recent0[i].level>recent0[i-1].level)risingDays0++;else break;}
  const recovering=(c.avg7??0)>=5&&risingDays0>=4;
  const droughtComps=[['Posição sazonal',sea.q1&&c.level<sea.q1?2:sea.median&&c.level<sea.median?1:0],['Ritmo recente · 7 dias',c.avg7<=-12?2:c.avg7<=-8?1:0],['Aceleração · 7 × 15',recovering?0:c.accel_7_15<=-2?2:c.accel_7_15<=-.5?1:0],['Pico antecedente',c.peak<pk.q1?2:c.peak<pk.median?1:0],['Queda desde o pico',recovering?0:c.drawdown>=4?2:c.drawdown>=3?1:0],['Persistência',recovering?0:c.persistence_points??(c.persistence_days>=7?2:0)]];
  const recent=observed.slice(-8);
  let risingDays=0;
  for(let i=recent.length-1;i>0;i--){if(recent[i].level>recent[i-1].level)risingDays++;else break;}
  const acc=accumulatedMovement(c);
  const floodComps=[
    ['Posição sazonal',c.level>=26?2:sea.median&&c.level>sea.median?1:0],
    ['Ritmo de subida · 7 dias',c.avg7>=10?2:c.avg7>=5?1:0],
    ['Aceleração · 7 × 15',c.accel_7_15>=2?2:c.accel_7_15>=.5?1:0],
    ['Patamar de cheia',c.level>=28?2:c.level>=27?1:0],
    ['Subida acumulada',acc&&acc.deltaCm>=400?2:acc&&acc.deltaCm>=200?1:0],
    ['Persistência da subida',risingDays>=7?2:risingDays>=4?1:0]
  ];
  const floodScore=floodComps.reduce((sum,x)=>sum+x[1],0);
  // Recuperação sustentada: legado da vazante (queda desde o pico, persistência
  // e desaceleração da subida) não pontua como risco de seca de hoje.
  const droughtScore=droughtComps.reduce((sum,x)=>sum+x[1],0);
  const useFlood=c.level>=26||(recovering&&floodScore>=droughtScore)||(sea.median&&c.level>=sea.median&&floodScore>droughtScore);
  const score=useFlood?floodScore:droughtScore;
  return {type:useFlood?'cheia':'seca',score,status:score<=2?'NORMAL':score<=6?'ATENÇÃO':'ALTO',comps:useFlood?floodComps:droughtComps};
}
function render(){
  const c=model.current;
  $('level').textContent=fmt(c.level);$('delta24').textContent=signed(c.delta_cm)+' cm';
  const observed=model.series.filter(x=>Number.isFinite(x.level));
  const previous=observed.filter(x=>x.date<c.date).at(-1);
  const dayGap=previous?(Date.parse(c.date)-Date.parse(previous.date))/86400000:null;
  const calculated=previous?Math.round((c.level-previous.level)*10000)/100:null;
  $('delta24').textContent=calculated==null?signed(c.delta_cm)+' cm':signed(calculated,Number.isInteger(calculated)?0:2)+' cm';
  $('deltaPeriod').textContent=previous?`${fmtDate(previous.date)} → ${fmtDate(c.date)} · ${dayGap===1?'variação diária':'acumulado em '+dayGap+' dias'}`:'Variação informada pelo Porto; intervalo não confirmado';
  let interval=$('intervalChange');
  if(!interval){interval=document.createElement('p');interval.id='intervalChange';interval.className='interval-change';$('observationInfo').after(interval);}
  const change=model.meta.change_since_previous_publication;
  const validChange=change&&change.to_date===c.date&&change.elapsed_days>1;
  const discrepancy=dayGap===1&&Number.isFinite(c.delta_cm)&&Math.abs(calculated-c.delta_cm)>.5;
  interval.hidden=!validChange&&!discrepancy;
  interval.textContent=validChange?`Desde a medição que estava no painel: ${fmtDistanceCm(change.change_cm,true)} em ${change.elapsed_days} dias (${fmtDate(change.from_date)} → ${fmtDate(change.to_date)}). Média do intervalo: ${signed(change.average_cm_per_day,2)} cm/dia; não representa uma medição de cada dia.`:'';
  if(discrepancy)interval.textContent+=' Diferença detectada: o Porto informa '+signed(c.delta_cm)+' cm; a diferença entre as cotas é '+signed(calculated,2)+' cm. O indicador acima usa as cotas.';
  $('peak').textContent=fmt(c.peak)+' m';$('peakDate').textContent=fmtDate(c.peak_date);
  $('drawdown').textContent=fmt(c.drawdown)+' m';$('persistDays').textContent=c.persistence_days;
  $('observationInfo').textContent='Medição de '+fmtDate(c.date);
  $('projectionBase').textContent='Calculada a partir da medição de '+fmtDate(c.date)+'. Os prazos partem dessa data.';
  const sea=model.seasonal[c.date.slice(5,7)]||{},pk=model.june_peak_reference;
  activeSignal=activeIndex(c,sea,pk,observed);
  $('phase').textContent=displayPhase(c,sea);
  const p7summary=model.projections?.['7'];
  const direction=(c.avg7??0)>0?'está subindo':(c.avg7??0)<0?'está descendo':'está estável';
  const normalText=sea.median?contextDistance(Math.round((c.level-sea.median)*100),'normal para a época'):'sem referência do mês';
  $('plainSummaryText').textContent='O Rio Negro está em '+fmt(c.level)+' m e '+direction+' ('+signed(c.delta_cm)+' cm hoje), em '+displayPhase(c,sea).toLowerCase()+'. Ainda está '+normalText+'. '+(p7summary&&Number.isFinite(p7summary.central)?'A previsão central para daqui a 7 dias é '+fmt(p7summary.central)+' m.':'');
  renderFactors();
  $('statusBadge').textContent=activeSignal.status;$('statusBadge').className='status '+(activeSignal.status==='NORMAL'?'normal':activeSignal.status==='ALTO'?'high':'attention');
  document.querySelector('.outlook-panel').dataset.status=activeSignal.status;
  $('score').textContent=activeSignal.score;$('scoreStatus').textContent=activeSignal.status;
  $('scoreMeter').innerHTML=Array.from({length:12},(_,i)=>`<i class="${i<activeSignal.score?'active':''}" aria-hidden="true"></i>`).join('');
  $('scoreMeter').setAttribute('aria-label',`Índice de atenção à ${activeSignal.type}: ${activeSignal.score} de 12. ${activeSignal.status}.`);
  $('signalTitle').textContent='Índice de atenção à '+activeSignal.type;
  const rising=(c.avg7??0)>0;
  const descriptions=activeSignal.type==='cheia'?{
    NORMAL:'Os indicadores de cheia estão na faixa normal do modelo. Acompanhe a evolução das próximas medições.',
    ATENÇÃO:'A dinâmica de cheia exige acompanhamento pelo patamar, ritmo de subida e persistência. O sinal é preditivo e não confirma cheia severa.',
    ALTO:'Os indicadores de cheia atingiram a faixa alta do modelo. O sinal exige atenção e não confirma cheia severa.'
  }:{
    NORMAL:'Os indicadores de seca estão na faixa normal do modelo. Acompanhe a evolução das próximas medições.',
    ATENÇÃO:rising?'O rio está em recuperação, mas o índice segue em atenção pelo nível ainda abaixo do normal e pela persistência do sinal. Ele mede o legado da vazante.':'A dinâmica de vazante exige acompanhamento. O sinal é preditivo e não confirma seca severa.',
    ALTO:rising?'Mesmo com o rio subindo, os indicadores de seca seguem altos pelo patamar e pela persistência do sinal.':'Os indicadores de seca atingiram a faixa alta do modelo. O sinal exige atenção e não confirma seca severa.'
  };
  $('outlookText').textContent=descriptions[activeSignal.status]||'Consulte os critérios que compõem a leitura.';
  $('sourceNote').textContent=model.meta.source_note;
  $('ratesGrid').innerHTML=[['últimos 3 dias',c.avg3],['últimos 7 dias',c.avg7],['últimos 15 dias',c.avg15],['últimos 30 dias',c.avg30]].map(([n,v])=>`<div class="rate ${v<0?'negative':''}"><span>Média · ${n}</span><b>${signed(v,2)} <small>cm/dia</small></b></div>`).join('');
  $('scoreComponents').innerHTML=activeSignal.comps.map(([n,p])=>`<div class="component"><span>${n}</span><span class="component-meter" aria-hidden="true"><i class="${p>=1?'active':''}"></i><i class="${p>=2?'active':''}"></i></span><b>${p}/2</b></div>`).join('');
  // Public view displays only MPHI v1.0. Experimental challenger models remain in separate data ledgers.
  $('projectionRows').innerHTML=['7','15','30'].map(days=>{
    const p=model.projections?.[days];
    if(!p||!Number.isFinite(p.central))return '';
    const date=new Date(c.date+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+Number(days));
    const deltaCm=Math.round((p.central-c.level)*100);
    const movement=deltaCm>0?'Subida estimada':deltaCm<0?'Descida estimada':'Estabilidade estimada';
    const direction=deltaCm===0?'sem variação na cota central':`${fmtDistanceCm(deltaCm,true)} em relação à medição base`;
    const lower=Math.min(p.soft,p.stress,p.central),upper=Math.max(p.soft,p.stress,p.central);
    const envelope=Number.isFinite(lower)&&Number.isFinite(upper)?`${fmt(lower)} a ${fmt(upper)} m`:'ainda não disponível';
    return `<article class="proj forecast-card"><div class="proj-head"><b>Em ${esc(days)} dias</b><small>${fmtDate(date.toISOString().slice(0,10))}</small></div><div class="central">${fmt(p.central)}<small>m</small></div><span class="proj-label">Cota central prevista · Rio Negro</span><p class="forecast-shift"><strong>${movement}</strong><span>${direction}</span></p><details class="forecast-envelope"><summary>Ver faixa de cenários</summary><p>${envelope}</p><small>Estimativas condicionais, não limites de confiança estatística.</small></details><p class="confidence">Confiança indicativa: ${esc(String(p.confidence||'em avaliação').toLowerCase())} — leia junto da confiabilidade medida abaixo.</p></article>`;
  }).join('');
  $('seasonCards').innerHTML=Object.entries(model.seasonal).map(([m,s])=>`<div class="season-card ${m===c.date.slice(5,7)?'current':''}"><b>${new Date('2026-'+m+'-15T12:00:00Z').toLocaleDateString('pt-BR',{month:'long'})}</b>${m===c.date.slice(5,7)?'<small>MÊS DA ÚLTIMA MEDIÇÃO</small>':''}<p>Patamar baixo · ${fmt(s.q1)} m<br>Normal para a época · ${fmt(s.median)} m</p></div>`).join('');
  renderDailyReadings(observed,c);
  renderOperational(c,calculated);
  renderFreshness();renderValidation();drawChart();drawProjectionChart();
}
function accumulatedMovement(c,source=model){
  const observed=source.series.filter(x=>Number.isFinite(x.level)&&x.date<=c.date);
  const cutoff=Date.parse(c.date)-119*86400000;
  const window=observed.filter(x=>Date.parse(x.date)>=cutoff);
  if(!window.length)return null;
  const rising=(c.avg7??0)>=0;
  const extreme=window.reduce((best,x)=>rising?(x.level<best.level?x:best):(x.level>best.level?x:best),window[0]);
  const sameExtreme=window.filter(x=>x.level===extreme.level);
  const turn=sameExtreme.at(-1);
  const deltaCm=Math.round((c.level-extreme.level)*100);
  const days=Math.round((Date.parse(c.date)-Date.parse(turn.date))/86400000);
  return {rising,extreme,turn,deltaCm,days};
}
function accumulatedLabel(c,source=model){
  const a=accumulatedMovement(c,source);
  if(!a)return '—';
  const verb=a.deltaCm>0?'subiu':a.deltaCm<0?'caiu':'estável';
  const amount=a.deltaCm===0?'sem variação acumulada':verb+' '+fmtDistanceCm(a.deltaCm);
  return amount+' desde '+fmt(a.extreme.level)+' m em '+fmtDate(a.turn.date);
}
function contextDistance(cm,reference){
  const amount=fmtDistanceCm(cm);
  const prep=/^(mediana|referência|normal)/.test(reference)?'do':/^recorde/.test(reference)?'do':'de';
  return cm>0?amount+' acima '+prep+' '+reference:cm<0?amount+' abaixo '+prep+' '+reference:'no mesmo nível '+prep+' '+reference;
}
function contextLine(c){
  const sea=model.seasonal[c.date.slice(5,7)];
  const medianCm=sea?Math.round((c.level-sea.median)*100):null;
  const parts=[];
  const refYear=activeSignal?.type==='cheia'?'2021':'2023';
  const refValue=droughtContext?.['y'+refYear];
  if(refValue)parts.push(contextDistance(Math.round((c.level-refValue)*100),fmtDate(refYear+'-'+c.date.slice(5))));
  if(medianCm!==null)parts.push(contextDistance(medianCm,'mediana do mês'));
  return parts.join(' · ')||'contexto histórico indisponível';
}
async function loadDroughtContext(c){
  try{
    const response=await fetch('https://raw.githubusercontent.com/Data4ThePeople/RiverLevels-public/main/data/processed/amazon-manaus.csv');
    if(!response.ok)throw new Error('historical series unavailable');
    const text=await response.text();
    const suffix=c.date.slice(5);
    const currentYear=Number(c.date.slice(0,4));
    const sameDay={};
    let highest=null,lowest=null;
    const annual={};
    for(const row of text.split('\n')){
      const date=row.slice(0,10);
      const year=Number(row.slice(0,4));
      const value=Number(row.split(',')[1])/100;
      if(!Number.isFinite(year)||!Number.isFinite(value)||value<=0||date>c.date)continue;
      if(row.slice(4,10)==='-'+suffix&&year<currentYear)sameDay[year]=value;
      if(!highest||value>highest.value)highest={date,value};
      if(!lowest||value<lowest.value)lowest={date,value};
      if(year<currentYear){
        const entry=annual[year]||(annual[year]={maxima_m:value,minima_m:value});
        if(value>entry.maxima_m)entry.maxima_m=value;
        if(value<entry.minima_m)entry.minima_m=value;
      }
    }
    const annualExtremes={};
    for(const year of Object.keys(annual).map(Number).sort((a,b)=>a-b).slice(-10)){
      annualExtremes[year]={maxima_m:Number(annual[year].maxima_m.toFixed(2)),minima_m:Number(annual[year].minima_m.toFixed(2))};
    }
    const records=highest&&lowest?{
      maior_cheia:{data:highest.date,cota_m:Number(highest.value.toFixed(2))},
      maior_seca:{data:lowest.date,cota_m:Number(lowest.value.toFixed(2))}
    }:null;
    const find=year=>Number.isFinite(sameDay[year])?sameDay[year]:null;
    droughtContext={y2021:find('2021'),y2022:find('2022'),y2023:find('2023'),y2024:find('2024'),sameDay,records,annualExtremes};
  }catch(e){droughtContext={y2021:null,y2022:null,y2023:null,y2024:null,sameDay:{},records:null,annualExtremes:{}};}
  renderDroughtContext(c);
  const el=document.getElementById('dailyCardContext');
  if(el)el.textContent=contextLine(c);
}
function renderDroughtContext(c){
  const sea=model.seasonal[c.date.slice(5,7)];
  const observed=model.series.filter(x=>Number.isFinite(x.level));
  const minimum=observed.reduce((best,x)=>x.level<best.level?x:best,observed[0]);
  const maximum=observed.reduce((best,x)=>x.level>best.level?x:best,observed[0]);
  const flood=activeSignal?.type==='cheia';
  $('droughtContextTitle').textContent=flood?'Hoje vs. anos de cheia':'Hoje vs. anos de seca';
  $('contextToday').textContent=fmt(c.level)+' m';
  $('contextTodayDetail').textContent=signed(c.delta_cm)+' cm no dia · '+accumulatedLabel(c);
  const years=flood?['2021','2022']:['2023','2024'];
  const fill=(labelId,id,detailId,year)=>{
    const value=droughtContext?.['y'+year];
    $(labelId).textContent='Mesmo dia em '+year;
    $(id).textContent=Number.isFinite(value)?fmt(value)+' m':'—';
    $(detailId).textContent=Number.isFinite(value)?'hoje: '+contextDistance(Math.round((c.level-value)*100),year):'buscando série histórica…';
  };
  fill('contextYearALabel','contextYearA','contextYearADetail',years[0]);
  fill('contextYearBLabel','contextYearB','contextYearBDetail',years[1]);
  $('contextMedian').textContent=sea?fmt(sea.median)+' m':'—';
  $('contextMedianDetail').textContent=sea?'hoje: '+contextDistance(Math.round((c.level-sea.median)*100),'normal para a época'):'sem referência do mês';
  const normalText=sea?contextDistance(Math.round((c.level-sea.median)*100),'normal para a época'):'sem referência sazonal';
  $('contextReading').textContent=flood
    ?'A máxima observada neste ciclo foi '+fmt(maximum.level)+' m em '+fmtDate(maximum.date)+', '+contextDistance(Math.round((maximum.level-30.02)*100),'recorde de cheia de 2021 (30,02 m)')+'. Hoje o rio está '+normalText+'; a faixa acompanha o risco dominante de cheia.'
    :'A mínima observada neste ciclo foi '+fmt(minimum.level)+' m em '+fmtDate(minimum.date)+', '+contextDistance(Math.round((minimum.level-12.11)*100),'recorde de seca de 2024 (12,11 m)')+'. Hoje o rio está '+normalText+'; o risco principal é uma recuperação lenta reduzir o patamar da próxima cheia.';
  $('contextFootnote').textContent=flood
    ?'Mesmo dia: série diária Manaus 14990000 (ANA/SGB). Referências de cheia: 2021, ano da maior cheia registrada (30,02 m), e 2022. A leitura descreve distância e ritmo; não é previsão de cheia severa.'
    :'Mesmo dia: série diária Manaus 14990000 (ANA/SGB). Mínimas de referência: 12,70 m em 2023 e 12,11 m em 2024. A leitura descreve distância e ritmo; não é previsão de seca severa.';
}
function operationalGuidance(c){
  if(activeSignal?.type==='cheia'){
    if(activeSignal.status==='ALTO')return 'Faixa alta de cheia: revisar áreas e estruturas sensíveis ao nível alto, validar restrições de navegação e atracação e acompanhar a próxima medição como ponto de decisão.';
    if(activeSignal.status==='ATENÇÃO')return 'Faixa de atenção à cheia: revisar píer, embarcações e áreas sensíveis ao nível alto, deixar alternativas preparadas e acompanhar a medição diária.';
    return 'Faixa normal de cheia: operação em rotina, mantendo o acompanhamento diário do nível do rio.';
  }
  if(c.status==='ALTO')return 'Faixa alta do modelo: acionar a revisão do plano de contingência, validar restrições de navegação, calado, rotas e atracação antes de confirmar operações sensíveis e acompanhar a próxima medição como ponto de decisão.';
  if(c.status==='ATENÇÃO')return 'Faixa de atenção: revisar calado, rotas, píer e embarcações mais sensíveis, deixar alternativas preparadas e acompanhar a medição diária antes de assumir compromissos que dependam do nível do rio.';
  return 'Faixa normal do modelo: operação em rotina, mantendo o acompanhamento diário e a conferência dos limiares internos antes de operações sensíveis ao nível do rio.';
}
function dailySummary(c,calculated){
  const p7=model.projections?.['7'];
  const forecast=p7&&Number.isFinite(p7.central)?fmt(p7.central)+' m':'indisponível';
  const delta=calculated==null?signed(c.delta_cm)+' cm':signed(calculated,Number.isInteger(calculated)?0:2)+' cm';
  return `Praevia · Rio Negro — ${fmtDate(c.date)}\nCota no Porto de Manaus: ${fmt(c.level)} m (${delta})\nAcumulado desde a virada: ${accumulatedLabel(c)}\nContexto: ${contextLine(c)}\nÍndice de atenção à ${activeSignal?.type||'seca'}: ${activeSignal?.score??c.score}/12 · ${activeSignal?.status||c.status}\nPrevisão central em 7 dias: ${forecast}\n${operationalGuidance(c)}\nhttps://edgequeiroz.github.io/mphi-rio-negro/`;
}
function renderOperational(c,calculated){
  $('operationalText').textContent=operationalGuidance(c);
  const acc=accumulatedMovement(c);
  $('accumulatedText').textContent=acc?('Movimento acumulado: o rio '+accumulatedLabel(c)+' ('+acc.days+(acc.days===1?' dia':' dias')+' desde a virada).'):'Movimento acumulado indisponível.';
  const p7=model.projections?.['7'];
  $('dailyCardDate').textContent='Medição de '+fmtDate(c.date)+' · Manaus';
  $('dailyCardLevel').textContent=fmt(c.level);
  $('dailyCardDelta').textContent=(calculated==null?signed(c.delta_cm)+' cm':signed(calculated,Number.isInteger(calculated)?0:2)+' cm');
  $('dailyCardScoreLabel').textContent='Índice · '+(activeSignal?.type||'seca');
  $('dailyCardScore').textContent=(activeSignal?.score??c.score)+'/12 · '+(activeSignal?.status||c.status);
  $('dailyCardForecast').textContent=p7&&Number.isFinite(p7.central)?fmt(p7.central)+' m':'—';
  $('dailyCardPhase').textContent=displayPhase(c,model.seasonal[c.date.slice(5,7)]||{});
  $('dailyCardAccumulated').textContent=accumulatedLabel(c);
  $('dailyCardContext').textContent=contextLine(c);
  renderDroughtContext(c);
  loadDroughtContext(c);
  const dailyCard=document.querySelector('.daily-card');
  if(dailyCard)dailyCard.dataset.status=c.status;
  const operationalStrip=document.querySelector('.operational-strip');
  if(operationalStrip)operationalStrip.dataset.status=c.status;
}
function setDailyFeedback(text){const el=$('dailyCardFeedback');if(el)el.textContent=text;}
function dailyCardCanvas(){
  const c=model.current,p7=model.projections?.['7'];
  const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1350;
  const ctx=canvas.getContext('2d');
  const grad=ctx.createLinearGradient(0,0,1080,1350);grad.addColorStop(0,'#0d3d52');grad.addColorStop(1,'#126781');
  ctx.fillStyle=grad;ctx.fillRect(0,0,1080,1350);
  ctx.strokeStyle='rgba(155,221,226,.55)';ctx.lineWidth=5;
  for(let i=0;i<4;i++){ctx.beginPath();for(let x=0;x<=1080;x+=20){const y=1030+i*62+Math.sin(x/145+i)*24;x===0?ctx.moveTo(x,y):ctx.lineTo(x,y);}ctx.stroke();}
  ctx.fillStyle='#9bdde2';ctx.font='700 34px system-ui';ctx.fillText('PRAEVIA · RIO NEGRO',72,96);
  ctx.fillStyle='#ffffff';ctx.font='600 58px Georgia,serif';ctx.fillText('Cartão do dia',72,176);
  ctx.font='400 34px system-ui';ctx.fillStyle='#c5dee9';ctx.fillText('Medição de '+fmtDate(c.date)+' · Manaus',72,232);
  ctx.fillStyle='#ffffff';ctx.font='650 190px system-ui';ctx.fillText(fmt(c.level),64,470);
  const levelWidth=ctx.measureText(fmt(c.level)).width;
  ctx.font='500 54px system-ui';ctx.fillText('m',84+levelWidth,470);
  const rows=[['Variação',signed(c.delta_cm)+' cm'],['Acumulado',accumulatedLabel(c)],['Índice · '+(activeSignal?.type||'seca'),(activeSignal?.score??c.score)+'/12 · '+(activeSignal?.status||c.status)],['Previsão em 7 dias',p7&&Number.isFinite(p7.central)?fmt(p7.central)+' m':'—']];
  rows.forEach(([label,value],i)=>{
    const y=590+i*118;
    ctx.fillStyle='#9bdde2';ctx.font='700 27px system-ui';ctx.fillText(label.toUpperCase(),72,y);
    ctx.fillStyle='#ffffff';ctx.font=value.length>28?'600 36px system-ui':'600 46px system-ui';ctx.fillText(value,72,y+54);
  });
  ctx.fillStyle='#ffffff';ctx.font='600 31px system-ui';
  ctx.fillText(contextLine(c),72,1204);
  ctx.fillStyle='#c5dee9';ctx.font='400 29px system-ui';
  ctx.fillText('Fonte: Porto de Manaus · Praevia',72,1262);
  return canvas;
}
function dailyCardBlob(){
  return new Promise((resolve,reject)=>{
    dailyCardCanvas().toBlob(blob=>blob?resolve(blob):reject(new Error('Falha ao gerar imagem')),'image/png');
  });
}
async function shareDailyCard(){
  if(!model)return;
  try{
    const blob=await dailyCardBlob();
    const file=new File([blob],'mphi-rio-negro-'+model.current.date+'.png',{type:'image/png'});
    if(navigator.canShare?.({files:[file]})){
      await navigator.share({files:[file]});
      setDailyFeedback('Imagem do cartão compartilhada.');
      return;
    }
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.download=file.name;link.href=url;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    setDailyFeedback('Este navegador não compartilha imagem direto; baixei o cartão para você enviar.');
  }catch(e){if(e?.name!=='AbortError')setDailyFeedback('Não foi possível compartilhar a imagem agora.');}
}
async function copyDailyCard(){
  if(!model)return;
  try{await navigator.clipboard.writeText(dailySummary(model.current,model.current.delta_cm));setDailyFeedback('Resumo copiado.');}
  catch(e){setDailyFeedback('Não foi possível copiar automaticamente.');}
}
async function downloadDailyCard(){
  if(!model)return;
  try{
    const blob=await dailyCardBlob();
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.download='mphi-rio-negro-'+model.current.date+'.png';
    link.href=url;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    setDailyFeedback('Imagem do cartão gerada.');
  }catch(e){setDailyFeedback('Não foi possível gerar a imagem agora.');}
}
function renderDailyReadings(observed, current){
  const levels=new Map(observed.map(row=>[row.date,row.level]));
  levels.set(current.date,current.level);
  const lastDay=Date.parse(current.date);
  const dateAt=offset=>new Date(lastDay-offset*86400000).toISOString().slice(0,10);
  const rows=[];
  const totalDays=chartRange==='all'?Math.max(1,Math.round((lastDay-Date.parse(observed[0]?.date||current.date))/86400000)+1):Number(chartRange);
  const caption=$('dailyReadingsCaption');
  if(caption)caption.textContent=chartRange==='all'?'Medições da série completa':'Medições dos últimos '+totalDays+' dias';
  for(let offset=0;offset<totalDays;offset++){
    const date=dateAt(offset);
    const level=levels.get(date);
    const previous=levels.get(dateAt(offset+1));
    const comparable=Number.isFinite(level)&&Number.isFinite(previous);
    const change=comparable?signed(Math.round((level-previous)*100))+' cm':'—';
    if(offset===0){
      $('historyLevel').textContent=fmt(level)+' m';
      $('historyComparison').textContent=fmtDate(date)+' · '+(comparable?change+' em relação ao dia anterior':'Sem medição no dia anterior para comparar');
    }
    rows.push(`<tr><th scope="row">${fmtDate(date)}</th><td>${Number.isFinite(level)?fmt(level)+' m':'Sem medição'}</td><td>${change}</td></tr>`);
  }
  $('dailyReadings').innerHTML=rows.join('');
}
function renderValidation(){
  const panel=document.querySelector('.panel.validation');
  const projectionGrid=panel?.querySelector('#projectionValidationGrid');
  const alertGrid=panel?.querySelector('#alertValidationGrid');
  if(!panel||!projectionGrid||!alertGrid)return;
  const statusEl=$('validationStatus'),retryBtn=$('validationRetry');
  if(!validationData){
    $('technicalMetrics').innerHTML='';
    if(validationState==='loading'){
      if(statusEl)statusEl.textContent='Carregando os indicadores de confiabilidade…';
      projectionGrid.innerHTML='<div><span>Validação</span><b>carregando…</b><small>buscando os registros de comparação</small></div>';
    }else if(validationState==='error'){
      if(statusEl)statusEl.textContent='Não foi possível carregar os indicadores agora. O restante da página continua disponível.';
      projectionGrid.innerHTML='<div><span>Validação</span><b>indisponível</b><small>falha ao buscar os dados de controle</small></div>';
    }else{
      if(statusEl)statusEl.textContent='Indicadores carregam ao abrir esta seção.';
      projectionGrid.innerHTML='<div><span>Validação</span><b>sob demanda</b><small>abra a seção para carregar</small></div>';
    }
    if(retryBtn)retryBtn.hidden=validationState!=='error';
    alertGrid.innerHTML='<div><span>Alertas</span><b>em coleta</b><small>aguardando base independente</small></div>';
    return;
  }
  if(statusEl)statusEl.textContent='Indicadores carregados.';
  if(retryBtn)retryBtn.hidden=true;
  renderTechnicalMetrics();
  const h7=validationData.by_horizon?.['7']||{n:0};
  const h15=validationData.by_horizon?.['15']||{n:0};
  const h30=validationData.by_horizon?.['30']||{n:0};
  const metric=h=>h.n?`${fmt(h.mae_m*100,1)} cm`:'em coleta';
  const coverage=h=>h.n?`${fmt(h.envelope_coverage_pct,1)}%`:'em coleta';
  const lead=validationData.alert_validation?.lead_time?.value_days;
  const falseAlerts=validationData.alert_validation?.false_alerts?.count;
  const missedAlerts=validationData.alert_validation?.missed_alerts?.count;

  projectionGrid.innerHTML=`
    <div><span>Previsões preservadas</span><b>${validationData.forecast_count??0}</b><small>projeção oficial</small></div>
    <div><span>Aferições concluídas</span><b>${validationData.matured_records??0}</b><small>comparações de 7, 15 e 30 dias</small></div>
    <div><span>Próxima comparação</span><b>${fmtDate(validationData.next_due)}</b><small>primeira projeção pendente</small></div>
    <div><span>Erro médio · 7 dias</span><b>${metric(h7)}</b><small>erro absoluto médio · ${h7.n||0} comparações</small></div>
    <div><span>Erro médio · 15 dias</span><b>${metric(h15)}</b><small>erro absoluto médio · ${h15.n||0} comparações</small></div>
    <div><span>Erro médio · 30 dias</span><b>${metric(h30)}</b><small>erro absoluto médio · ${h30.n||0} comparações</small></div>
    <div><span>Dentro da faixa · 7 dias</span><b>${coverage(h7)}</b><small>entre os cenários suave e estresse</small></div>`;

  alertGrid.innerHTML=`
    <div><span>Antecedência</span><b>${lead==null?'em coleta':fmt(lead,0)+' dias'}</b><small>lead time do sinal</small></div>
    <div><span>Falsos alertas</span><b>${falseAlerts==null?'em coleta':falseAlerts}</b><small>sinal sem evento observado</small></div>
    <div><span>Alertas perdidos</span><b>${missedAlerts==null?'em coleta':missedAlerts}</b><small>evento sem sinal prévio</small></div>`;

  let history=panel.querySelector('.validation-history');
  if(!history){
    history=document.createElement('div');
    history.className='validation-history';
    history.id='historico-afericoes';
    panel.insertBefore(history,panel.querySelector('.validation-section.alerts'));
  }
  const records=(validationData.latest_records||[]).slice(0,5);
  if(!records.length){
    history.innerHTML=`<div class="validation-history-head"><b>Histórico auditável</b><span>aguardando a primeira data-alvo</span></div><p class="validation-empty">As projeções já estão preservadas. A primeira comparação automática está prevista para <b>${fmtDate(validationData.next_due)}</b>.</p>`;
  }else{
    history.innerHTML=`<div class="validation-history-head"><b>Histórico auditável</b><span>comparações mais recentes</span></div><div class="validation-list">${records.map(r=>`<div class="validation-row"><span>${fmtDate(r.forecast_date)} · ${r.horizon_days}d · alvo ${fmtDate(r.target_date)}</span><span>projeção <b>${fmt(r.forecast_central_m)} m</b></span><span>observado <b>${fmt(r.observed_m)} m</b></span><span>erro <b>${fmt(r.absolute_error_m*100,1)} cm</b></span><span class="${r.inside_envelope?'inside':'outside'}">${r.inside_envelope?'dentro':'fora'} da faixa</span></div>`).join('')}</div>`;
  }
}

// Etapa 3: profundidade sob demanda. validation.json (207 KB) só é buscado
// ao abrir a confiabilidade, ao rolar até ela ou via link âncora — nunca na abertura.
function loadValidation(){
  if(validationData)return Promise.resolve(validationData);
  if(validationPromise)return validationPromise;
  validationState='loading';renderValidation();
  validationPromise=fetchJSON('data/validation.json',false)
    .then(data=>{
      if(!data)throw new Error('validation indisponível');
      validationData=data;validationState='loaded';renderValidation();
      if(typeof location!=='undefined'&&location.hash==='#historico-afericoes'){
        document.getElementById('historico-afericoes')?.scrollIntoView({block:'start'});
      }
      return data;
    })
    .catch(()=>{validationState='error';validationPromise=null;renderValidation();return null;});
  return validationPromise;
}
function openDepthFromHash(){
  if(typeof location==='undefined')return;
  const hash=location.hash;
  if(hash==='#confiabilidade'||hash==='#historico-afericoes'||hash==='#previsoes-preservadas'){
    const details=document.querySelector('.validation-details');
    if(details&&!details.open)details.open=true;
    loadValidation();
  }
  if(hash==='#metodo'){
    const method=document.querySelector('.method-details');
    if(method&&!method.open)method.open=true;
  }
}
function initDepthSections(){
  const details=document.querySelector('.validation-details');
  if(details)details.addEventListener('toggle',()=>{if(details.open)loadValidation();});
  const retry=$('validationRetry');
  if(retry)retry.addEventListener('click',()=>loadValidation());
  const section=document.getElementById('confiabilidade');
  if(section&&typeof IntersectionObserver!=='undefined'){
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){loadValidation();observer.disconnect();}
    },{rootMargin:'400px 0px'});
    observer.observe(section);
  }
  if(typeof window!=='undefined')window.addEventListener('hashchange',openDepthFromHash);
  if(typeof document!=='undefined')document.addEventListener('click',event=>{
    const link=event.target.closest?.('a[href^="#"]');
    if(!link)return;
    const hash=link.getAttribute('href');
    if(hash==='#confiabilidade'||hash==='#historico-afericoes'||hash==='#previsoes-preservadas'){
      const d=document.querySelector('.validation-details');
      if(d&&!d.open)d.open=true;
      loadValidation();
    }
    if(hash==='#metodo'){
      const m=document.querySelector('.method-details');
      if(m&&!m.open)m.open=true;
    }
  });
  openDepthFromHash();
}

function drawChart(){
  const canvas=$('riverChart'),ctx=canvas.getContext('2d'),rect=canvas.getBoundingClientRect(),dpr=window.devicePixelRatio||1;
  if(!rect.width||!rect.height)return;
  canvas.width=rect.width*dpr;canvas.height=rect.height*dpr;ctx.scale(dpr,dpr);
  const W=rect.width,H=rect.height,pad={l:44,r:20,t:27,b:28};
  let pts=model.series.filter(x=>Number.isFinite(x.level));
  if(chartRange!=='all'){const cutoff=Date.parse(model.current.date)-(Number(chartRange)-1)*86400000;pts=pts.filter(p=>Date.parse(p.date)>=cutoff);}
  if(!pts.length){$('chartSummary').textContent='Não há medições disponíveis neste período.';return;}
  const sea=model.seasonal[model.current.date.slice(5,7)],values=pts.map(p=>p.level);
  if(sea)values.push(sea.q1,sea.median);
  const min=Math.floor(Math.min(...values)-.5),max=Math.ceil(Math.max(...values)+.5);
  const first=Date.parse(pts[0].date),last=Date.parse(pts.at(-1).date),span=Math.max(last-first,86400000);
  const x=date=>pad.l+(Date.parse(date)-first)*(W-pad.l-pad.r)/span,y=v=>pad.t+(max-v)*(H-pad.t-pad.b)/(max-min);
  ctx.clearRect(0,0,W,H);ctx.font='10px system-ui';ctx.fillStyle='#547890';ctx.strokeStyle='#c0dce9';ctx.lineWidth=1;
  const step=Math.max(1,Math.ceil((max-min)/5));
  for(let v=min;v<=max;v+=step){ctx.beginPath();ctx.moveTo(pad.l,y(v));ctx.lineTo(W-pad.r,y(v));ctx.stroke();ctx.fillText(v+' m',2,y(v)+3);}
  if(sea){[['q1','#3694c3'],['median','#8dafc7']].forEach(([key,color])=>{ctx.setLineDash([4,5]);ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(pad.l,y(sea[key]));ctx.lineTo(W-pad.r,y(sea[key]));ctx.stroke();});ctx.setLineDash([]);}
  ctx.beginPath();ctx.moveTo(x(pts[0].date),y(pts[0].level));pts.slice(1).forEach(p=>ctx.lineTo(x(p.date),y(p.level)));ctx.lineTo(x(pts.at(-1).date),H-pad.b);ctx.lineTo(x(pts[0].date),H-pad.b);ctx.closePath();ctx.fillStyle='rgba(48,147,195,.13)';ctx.fill();
  ctx.lineWidth=2.5;ctx.strokeStyle='#167eac';
  // Dashed segments indicate gaps; no synthetic observations are inserted.
  for(let i=1;i<pts.length;i++){ctx.setLineDash(Date.parse(pts[i].date)-Date.parse(pts[i-1].date)>86400000?[4,4]:[]);ctx.beginPath();ctx.moveTo(x(pts[i-1].date),y(pts[i-1].level));ctx.lineTo(x(pts[i].date),y(pts[i].level));ctx.stroke();}ctx.setLineDash([]);
  const end=pts.at(-1);ctx.fillStyle='#167eac';ctx.beginPath();ctx.arc(x(end.date),y(end.level),4,0,Math.PI*2);ctx.fill();ctx.font='600 11px system-ui';ctx.fillStyle='#164d71';ctx.textAlign='right';ctx.fillText(fmt(end.level)+' m',x(end.date),y(end.level)-12);
  const ticks=W<500?3:5;ctx.fillStyle='#547890';ctx.font='9px system-ui';ctx.textAlign='center';
  for(let i=0;i<ticks;i++){const p=pts[Math.round(i*(pts.length-1)/(ticks-1))];ctx.fillText(fmtDate(p.date).slice(0,5),x(p.date),H-5);}
  const summary=`${pts.length} medições de ${fmtDate(pts[0].date)} a ${fmtDate(end.date)}. Última cota: ${fmt(end.level)} m. Trechos pontilhados indicam intervalos sem medição.`;
  $('chartSummary').textContent=summary;canvas.setAttribute('aria-label',summary);
}

function renderTechnicalMetrics(){
  const metrics=validationData.by_horizon||{};
  $('technicalMetrics').innerHTML=`<table class="metrics-table"><caption>Validação prospectiva · Praevia</caption><thead><tr><th scope="col">Horizonte</th><th scope="col">Comparações</th><th scope="col">Erro médio (cm)</th><th scope="col">Viés (cm)</th><th scope="col">Erro típico alto (cm)</th><th scope="col">Dentro da faixa</th></tr></thead><tbody>${['7','15','30'].map(h=>{const m=metrics[h]||{},n=m.n||0;const cm=k=>n&&Number.isFinite(m[k])?fmt(m[k]*100,1):'—';return `<tr><td>+${h} dias</td><td>${n}</td><td>${cm('mae_m')}</td><td>${cm('bias_m')}</td><td>${cm('rmse_m')}</td><td>${n?fmt(m.envelope_coverage_pct,1)+'%':'—'}</td></tr>`;}).join('')}</tbody></table><p class="metrics-note">Viés = observado − previsto. “Dentro da faixa” = observações entre os cenários. Ausências não são zero. <a href="#previsoes-preservadas">Previsões congeladas ↓</a></p>`;
}
function drawProjectionChart(){
  const canvas=$('projectionChart');if(!canvas||!model)return;
  const rect=canvas.getBoundingClientRect();if(!rect.width)return;
  const ctx=canvas.getContext('2d'),dpr=window.devicePixelRatio||1;
  canvas.width=rect.width*dpr;canvas.height=rect.height*dpr;ctx.scale(dpr,dpr);
  const W=rect.width,H=rect.height,pad={l:44,r:24,t:18,b:28};
  const points=[{day:0,central:model.current.level,soft:model.current.level,stress:model.current.level},...Object.entries(model.projections).map(([day,p])=>({day:Number(day),...p}))];
  const values=points.flatMap(p=>[p.central,p.soft,p.stress]).filter(Number.isFinite);
  const min=Math.floor(Math.min(...values)-.3),max=Math.ceil(Math.max(...values)+.3);
  const x=d=>pad.l+d/30*(W-pad.l-pad.r),y=v=>pad.t+(max-v)/(max-min)*(H-pad.t-pad.b);
  ctx.clearRect(0,0,W,H);ctx.font='10px system-ui';ctx.strokeStyle='#c0dce9';ctx.fillStyle='#547890';ctx.lineWidth=1;
  for(let v=min;v<=max;v+=Math.max(1,Math.ceil((max-min)/4))){ctx.beginPath();ctx.moveTo(pad.l,y(v));ctx.lineTo(W-pad.r,y(v));ctx.stroke();ctx.fillText(v+' m',2,y(v)+3);}
  ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(x(p.day),y(Math.max(p.soft,p.stress,p.central))):ctx.moveTo(x(p.day),y(p.soft)));
  [...points].reverse().forEach(p=>ctx.lineTo(x(p.day),y(Math.min(p.soft,p.stress,p.central))));ctx.closePath();ctx.fillStyle='#167eac20';ctx.fill();
  for(const key of ['soft','stress','central']){ctx.beginPath();ctx.lineWidth=key==='central'?2:1;ctx.strokeStyle=key==='central'?'#0c709e':'#63a4c4';ctx.setLineDash(key==='central'?[5,4]:[2,4]);points.forEach((p,i)=>i?ctx.lineTo(x(p.day),y(p[key])):ctx.moveTo(x(p.day),y(p[key])));ctx.stroke();}
  ctx.setLineDash([]);ctx.textAlign='center';ctx.font='10px system-ui';
  points.forEach(p=>{ctx.fillStyle='#547890';ctx.fillText(p.day?'+'+p.day+' dias':'Base',x(p.day),H-6);ctx.fillStyle='#167fae';ctx.beginPath();ctx.arc(x(p.day),y(p.central),3,0,Math.PI*2);ctx.fill();});
  canvas.setAttribute('aria-label','Projeção condicional a partir de '+fmtDate(model.current.date)+'. '+points.slice(1).map(p=>'Em '+p.day+' dias: central '+fmt(p.central)+' m; faixa de cenários '+fmt(Math.min(p.soft,p.stress,p.central))+' a '+fmt(Math.max(p.soft,p.stress,p.central))+' m').join('. ')+'. As linhas apenas conectam os horizontes; não são previsões diárias.');
}


// Leitura de fatores — sinais associados, nunca causa medida nem score novo.
// Quem classifica é scripts/build_factors.py; aqui só verbalizamos o JSON.
const FACTOR_CLASS_LABEL={favorecendo_subida:'favorecendo a subida',dificultando_subida:'dificultando a subida',neutro:'neutro',misto:'misto',sem_dado:'sem dado recente',subindo:'subindo',subindo_e_acelerando:'subindo e acelerando',descendo:'descendo',descendo_e_acelerando:'descendo e acelerando',estavel:'estável'};
function factorPositionClause(posicao){
  if(!posicao)return 'ainda não comparo essas estações com o normal da época delas, então leio só a direção';
  if(posicao.startsWith('baixa'))return 'embora a maioria ainda esteja baixa para a época';
  if(posicao.startsWith('alta'))return 'com a maioria alta para a época';
  return 'com a maioria dentro do normal para a época';
}
function upstreamSentence(f){
  if(!f||f.classe==='sem_dado')return 'Sem leitura recente das estações do alto e médio Negro; a leitura de hoje usa só os demais fatores.';
  const ritmo=f.tend7_mediana_cm_dia==null?'':' (ritmo mediano de '+signed(f.tend7_mediana_cm_dia,1)+' cm/dia)';
  const posicao=', '+factorPositionClause(f.posicao_epoca);
  if(f.classe==='favorecendo_subida')return 'A água que vem de cima está ajudando: '+f.estacoes_subindo+' estações do alto e médio Negro subindo na última semana'+ritmo+posicao+'.';
  if(f.classe==='dificultando_subida')return 'A água que vem de cima não está ajudando: '+f.estacoes_descendo+' estações do alto e médio Negro descendo na última semana'+ritmo+posicao+'.';
  if(f.classe==='misto')return 'Os sinais de cima estão mistos: '+f.estacoes_subindo+' estações do Negro subindo e '+f.estacoes_descendo+' descendo na última semana'+ritmo+posicao+'.';
  return 'As estações do alto e médio Negro estão perto do normal e sem movimento claro na última semana'+ritmo+posicao+'.';
}
function backwaterSentence(f,station){
  if(!f||f.classe==='sem_dado')return 'Sem leitura recente do Solimões em Manacapuru'+(f?.data?' desde '+fmtDate(f.data):'')+'; a leitura de hoje usa só os demais fatores.';
  let text='Na foz, o Solimões em Manacapuru está em '+fmt(f.nivel_m)+' m na régua local';
  const base=station?.normal?.base_period?', base '+station.normal.base_period[0]+'–'+station.normal.base_period[1]:'';
  if(f.posicao_epoca==='baixa')text+=' — abaixo do normal para a época (mediana de '+fmt(f.normal_mediana_m)+' m nesta data'+base+'), o que é compatível com um represamento mais fraco que o normal e tende a segurar a subida aqui';
  else if(f.posicao_epoca==='alta')text+=' — acima do normal para a época (mediana de '+fmt(f.normal_mediana_m)+' m nesta data'+base+'), o que é compatível com um represamento mais forte que o normal e tende a segurar o nível alto aqui';
  else if(f.posicao_epoca==='normal')text+=' — dentro do normal para a época (mediana de '+fmt(f.normal_mediana_m)+' m nesta data'+base+')';
  else text+=' — ainda sem comparação com o normal da época desta estação, então leio só a direção';
  text+='.';
  const change=f.change_7d_cm;
  if(change!=null){
    if(change>=14)text+=f.posicao_epoca==='baixa'?' Mas ele já subiu '+fmtDistanceCm(change)+' em 7 dias: o freio está soltando.':' E segue subindo: '+fmtDistanceCm(change,true)+' em 7 dias.';
    else if(change<=-14)text+=f.posicao_epoca==='alta'?' Mas ele já desceu '+fmtDistanceCm(change)+' em 7 dias: o empurrão do remanso está acabando.':' E segue descendo: '+fmtDistanceCm(change,true)+' em 7 dias.';
    else text+=' Na última semana, ficou praticamente estável ('+fmtDistanceCm(change,true)+').';
  }
  return text;
}
function renderFactors(){
  const box=$('plainFactors');
  if(!box)return;
  const f=factorsData?.fatores;
  const usable=f&&(f.agua_de_cima?.classe!=='sem_dado'||f.remanso_solimoes?.classe!=='sem_dado');
  if(!usable){box.hidden=true;return;}
  const openers={concordante_subida:'Os sinais apontam no mesmo sentido: os dois favorecem a subida.',concordante_descida:'Os sinais apontam no mesmo sentido: os dois seguram o rio embaixo.',conflito:'Os sinais estão em conflito.',mista:'A leitura de hoje é mista: nem tudo empurra para o mesmo lado.',incompleta_sem_dado:'A leitura de hoje é parcial, por falta de dado recente.',neutra:'Os sinais estão perto do normal para a época.'};
  const station=(factorsData.stations||[]).find(s=>s.code==='14100000');
  const ritmo=f.ritmo_local?.tend7_cm_dia;
  $('factorsText').textContent=(openers[f.leitura]||'')+' '+upstreamSentence(f.agua_de_cima)+' '+backwaterSentence(f.remanso_solimoes,station)+(ritmo==null?'':' Aqui em Manaus, o ritmo é de '+signed(ritmo,1)+' cm/dia na última semana.')+' Quanto é de cada fator, esses dados não separam: é leitura de sinais associados, não causa medida.';
  const up=f.agua_de_cima,rem=f.remanso_solimoes,loc=f.ritmo_local;
  const lines=[
    ['Água vindo de cima',FACTOR_CLASS_LABEL[up.classe]||up.classe,up.classe==='sem_dado'?'':up.estacoes_subindo+' estações subindo · mediana '+signed(up.tend7_mediana_cm_dia,1)+' cm/dia'+(up.posicao_epoca?' · posição: '+up.posicao_epoca:'')],
    ['Remanso do Solimões (Manacapuru)',FACTOR_CLASS_LABEL[rem.classe]||rem.classe,rem.classe==='sem_dado'?(rem.data?'última leitura em '+fmtDate(rem.data):'') :fmt(rem.nivel_m)+' m · '+(rem.posicao_epoca?rem.posicao_epoca+' para a época (mediana '+fmt(rem.normal_mediana_m)+' m)':'sem normal da época')+' · '+fmtDistanceCm(rem.change_7d_cm,true)+' em 7 dias'],
    ['Ritmo local em Manaus (resultado, não causa)',FACTOR_CLASS_LABEL[loc.classe]||loc.classe,loc.tend7_cm_dia==null?'':signed(loc.tend7_cm_dia,1)+' cm/dia na última semana']
  ];
  $('factorsList').innerHTML=lines.map(([name,classe,detail])=>'<li><b>'+esc(name)+'</b> — '+esc(classe)+(detail?' · '+esc(detail):'')+'</li>').join('');
  const dates=(factorsData.stations||[]).filter(s=>s.usable).map(s=>s.date).sort();
  const oldest=dates[0],reference=model?.current?.date;
  const ageDays=oldest&&reference?Math.round((Date.parse(reference)-Date.parse(oldest))/86400000):0;
  $('factorsSource').textContent='Estações ANA/SGB de '+(oldest?fmtDate(oldest):'data não informada')+(ageDays>1?' — leitura defasada, pode ter mudado':'')+'. Cotas em réguas próprias: compara-se cada estação com o seu normal e o seu ritmo, nunca a altura entre estações. Estes fatores explicam o movimento; não mudam a previsão pública. Estação sem leitura recente fica fora da leitura, não entra como neutra.';
  box.hidden=false;
}
function factorsChatBlock(factors){
  const f=factors?.fatores;
  if(!f)return null;
  return {
    data:factors.reference_date||null,
    leitura:f.leitura,
    agua_de_cima:{classe:f.agua_de_cima.classe,tend7_cm_dia:f.agua_de_cima.tend7_mediana_cm_dia??null,estacoes_subindo:f.agua_de_cima.estacoes_subindo||null,posicao_epoca:(f.agua_de_cima.posicao_epoca||'').replace(/^normal na maioria \((\d+) baixa, (\d+) alta de (\d+)\)$/,'normal na maioria ($1 baixa de $3)')||null},
    remanso_solimoes:{classe:f.remanso_solimoes.classe,tend7_cm_dia:f.remanso_solimoes.tend7_cm_dia??null,posicao_epoca:f.remanso_solimoes.posicao_epoca||null,nivel_m:f.remanso_solimoes.nivel_m??null,normal_mediana_m:f.remanso_solimoes.normal_mediana_m??null},
    ritmo_local:{classe:f.ritmo_local.classe,tend7_cm_dia:f.ritmo_local.tend7_cm_dia??null},
    regra:'sinal associado, não causa medida; não quantificar contribuição em cm/%; separar nível p/ época de tendência (baixo mas subindo = freio soltando); declarar dado ausente/defasado; réguas próprias'
  };
}

// Pergunta pro rio — o endpoint é o proxy público; a chave da API fica só no servidor do proxy.
const PRAEVIA_CHAT_ENDPOINT='https://praevia-pergunta.edney-queiroz.workers.dev';
function buildRiverChatContext(source=model,signal=activeSignal,history=droughtContext,factors=factorsData){
  if(!source?.current)return null;
  const c=source.current;
  const sea=source.seasonal?.[c.date.slice(5,7)]||{};
  const acc=accumulatedMovement(c,source);
  const forecasts={};
  for(const days of ['7','15','30']){
    const p=source.projections?.[days];
    forecasts['em_'+days+'_dias_m']=p&&Number.isFinite(p.central)?Number(p.central.toFixed(2)):null;
    forecasts['faixa_'+days+'_dias_m']=p?[Number(Math.min(p.soft,p.stress,p.central).toFixed(2)),Number(Math.max(p.soft,p.stress,p.central).toFixed(2))]:null;
  }
  const historical={};
  const currentYear=Number(c.date.slice(0,4));
  const sameDaySource=history?.sameDay&&Object.keys(history.sameDay).length
    ? history.sameDay
    : Object.fromEntries(['2021','2022','2023','2024']
        .filter(year=>Number.isFinite(history?.['y'+year]))
        .map(year=>[year,history['y'+year]]));
  const sameDayEntries=Object.entries(sameDaySource)
    .map(([year,value])=>[Number(year),value])
    .filter(([year,value])=>year<currentYear&&Number.isFinite(value)&&value>0)
    .sort((a,b)=>a[0]-b[0]);
  if(sameDayEntries.length){
    // Todos os anos do mesmo dia/mês, compactos para caber no teto do Worker.
    historical.mesmo_dia_todos_anos_m=sameDayEntries
      .map(([year,value])=>year+'='+value.toFixed(2))
      .join(';');
    historical.mesmo_dia_todos_anos_formato='ano=cota_m, separados por ;';
    const sortedValues=sameDayEntries.map(([,value])=>value).sort((a,b)=>a-b);
    const middle=Math.floor(sortedValues.length/2);
    const median=sortedValues.length%2?sortedValues[middle]:(sortedValues[middle-1]+sortedValues[middle])/2;
    const [maxYear,maxValue]=sameDayEntries.reduce((best,entry)=>entry[1]>best[1]?entry:best);
    const [minYear,minValue]=sameDayEntries.reduce((best,entry)=>entry[1]<best[1]?entry:best);
    historical.mesmo_dia_resumo_todos_anos={
      anos_registrados:sameDayEntries.length,
      maior_cota:{ano:maxYear,cota_m:Number(maxValue.toFixed(2))},
      menor_cota:{ano:minYear,cota_m:Number(minValue.toFixed(2))},
      mediana_m:Number(median.toFixed(2))
    };
  }
  if(history?.records)historical.recordes_gerais=history.records;
  if(history?.annualExtremes&&Object.keys(history.annualExtremes).length){
    historical.extremos_anuais_ultimos_10_anos=history.annualExtremes;
  }
  const observed=(source.series||[]).filter(x=>Number.isFinite(x.level));
  let cycle=null;
  if(observed.length){
    const minimum=observed.reduce((best,x)=>x.level<best.level?x:best,observed[0]);
    const maximum=observed.reduce((best,x)=>x.level>best.level?x:best,observed[0]);
    cycle={
      minima:{data:minimum.date,cota_m:Number(minimum.level.toFixed(2))},
      maxima:{data:maximum.date,cota_m:Number(maximum.level.toFixed(2))}
    };
  }
  const context={
    fonte:'Praevia — dados publicados do Porto de Manaus',
    data_medicao:c.date,
    cota_m:Number(c.level.toFixed(2)),
    variacao_dia_cm:Number.isFinite(c.delta_cm)?c.delta_cm:null,
    ritmo_7_dias_cm_dia:Number.isFinite(c.avg7)?Number(c.avg7.toFixed(2)):null,
    fase:displayPhase(c,sea),
    indice_tipo:signal?.type||null,
    indice_pontos:signal?.score??null,
    indice_status:signal?.status||c.status||null,
    acumulado_desde_virada:acc?accumulatedLabel(c,source):null,
    normal_epoca_m:Number.isFinite(sea.median)?Number(sea.median.toFixed(2)):null,
    distancia_normal_cm:Number.isFinite(sea.median)?Math.round((c.level-sea.median)*100):null,
    previsoes:forecasts,
    ciclo_atual:cycle,
    contexto_historico:historical
  };
  const fatores=factorsChatBlock(factors);
  if(fatores)context.fatores=fatores;
  // Trava de teto: o Worker recusa contexto acima de 4.000 caracteres.
  // Degradar os fatores antes de estourar; nunca truncar JSON no meio.
  if(JSON.stringify(context).length>3800&&context.fatores){
    context.fatores={data:fatores.data,leitura:fatores.leitura,classes:{agua_de_cima:fatores.agua_de_cima.classe,remanso_solimoes:fatores.remanso_solimoes.classe,ritmo_local:fatores.ritmo_local.classe},regra:fatores.regra};
  }
  if(JSON.stringify(context).length>3800)delete context.fatores;
  const sameDay=context.contexto_historico?.mesmo_dia_todos_anos_m;
  if(JSON.stringify(context).length>3950&&sameDay){
    const entries=sameDay.split(';');
    while(entries.length>30&&JSON.stringify(context).length>3950){
      entries.shift();
      context.contexto_historico.mesmo_dia_todos_anos_m=entries.join(';');
    }
  }
  return context;
}
function setRiverChatAnswer(text,state='ready'){
  const el=$('riverChatAnswer');
  if(!el)return;
  el.textContent=text;
  el.dataset.state=state;
}
async function askRiver(question){
  const clean=String(question||'').trim().slice(0,240);
  if(!clean){setRiverChatAnswer('Escreva uma pergunta para o rio.','error');return;}
  if(!PRAEVIA_CHAT_ENDPOINT){
    setRiverChatAnswer('A conversa está em ativação. Em breve, o rio responde por aqui.','pending');
    return;
  }
  const context=buildRiverChatContext();
  if(!context){setRiverChatAnswer('Aguarde os dados do rio carregarem e tente de novo.','error');return;}
  const input=$('riverChatQuestion'),count=$('riverChatCount');
  const wasFocused=Boolean(input&&document.activeElement===input);
  if(input)input.value='';
  if(count)count.textContent='0';
  const submit=$('riverChatSubmit');
  if(submit)submit.disabled=true;
  setRiverChatAnswer('O rio está pensando…','loading');
  try{
    const response=await fetch(PRAEVIA_CHAT_ENDPOINT,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({question:clean,context}),
      signal:AbortSignal.timeout(20000)
    });
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data?.answer)throw new Error('chat unavailable');
    setRiverChatAnswer(String(data.answer).trim());
  }catch(e){
    setRiverChatAnswer('Não consegui responder agora. Tente novamente em instantes.','error');
  }finally{
    if(submit)submit.disabled=false;
    if(wasFocused&&input&&typeof input.focus==='function')input.focus();
  }
}
function initRiverChat(){
  const form=$('riverChatForm'),input=$('riverChatQuestion'),count=$('riverChatCount');
  if(!form||!input)return;
  const updateCount=()=>{if(count)count.textContent=String((input.value||'').length);};
  input.addEventListener('input',updateCount);
  form.addEventListener('submit',event=>{event.preventDefault();askRiver(input.value);});
  document.querySelectorAll('[data-river-question]').forEach(button=>button.addEventListener('click',()=>{
    input.value=button.dataset.riverQuestion||'';
    updateCount();
    askRiver(input.value);
  }));
  if(!PRAEVIA_CHAT_ENDPOINT)setRiverChatAnswer('A conversa está em ativação. Em breve, o rio responde por aqui.','pending');
  updateCount();
}

// Keep the navigation aligned with the section at the top of the viewport.
const sectionLinks=Array.from(document.querySelectorAll('.site-header nav a'));
if(sectionLinks.length){
  const header=document.querySelector('.site-header');
  const sections=sectionLinks.map(link=>document.getElementById(link.hash.slice(1)));
  let pending=false;
  const updateSection=()=>{
    pending=false;
    const edge=header.getBoundingClientRect().bottom+32;
    let current=0;
    sections.forEach((section,index)=>{
      if(section.getBoundingClientRect().top<=edge)current=index;
    });
    if(window.scrollY+window.innerHeight>=document.documentElement.scrollHeight-2)current=sections.length-1;
    sectionLinks.forEach((link,index)=>{
      if(index===current)link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    });
  };
  const scheduleUpdate=()=>{
    if(!pending){pending=true;window.requestAnimationFrame(updateSection);}
  };
  window.addEventListener('scroll',scheduleUpdate,{passive:true});
  window.addEventListener('resize',scheduleUpdate);
  window.addEventListener('load',scheduleUpdate);
  updateSection();
}

let resizeTimer;
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(model){drawChart();drawProjectionChart();}},120);});
document.querySelectorAll('[data-range]').forEach(button=>button.addEventListener('click',()=>{chartRange=button.dataset.range;document.querySelectorAll('[data-range]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));if(model){drawChart();renderDailyReadings(model.series.filter(x=>Number.isFinite(x.level)),model.current);}}));
$('retryBtn').addEventListener('click',load);
initDepthSections();
initRiverChat();
$('shareDailyCard')?.addEventListener('click',shareDailyCard);
$('copyDailyCard')?.addEventListener('click',copyDailyCard);
$('downloadDailyCard')?.addEventListener('click',downloadDailyCard);
// Reads the already-published snapshot; never manufactures a collection timestamp.
setInterval(()=>{if(!document.hidden)load();},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
load();


if (typeof navigator!=="undefined" && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then((r)=>r.update()).catch(()=>{});
