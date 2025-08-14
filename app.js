
// Auto-refresh every 5 seconds (user requested). Be mindful of API rate limits; this demo uses public endpoints.
const FNG_URL = 'https://api.alternative.me/fng/?limit=1&format=json';
const CG_GLOBAL = 'https://api.coingecko.com/api/v3/global';
const BIN_KLINES = (sym, intv, limit=200) => `https://api.binance.com/api/v3/klines?symbol=${sym}&interval=${intv}&limit=${limit}`;
const BIN_TICKER = (sym) => `https://api.binance.com/api/v3/ticker/24hr?symbol=${sym}`;

let symbols = JSON.parse(localStorage.getItem('symbols') || '["BTCUSDT","ETHUSDT","SOLUSDT"]');
const TIMEFRAMES = ['1m','5m','15m','30m','1h'];
let defaultTF = localStorage.getItem('defaultTF') || '5m';
const REFRESH_SEC = 5; // 5 seconds auto-refresh

// Helpers
const $ = s => document.querySelector(s);
const el = (tag, cls='') => { const d = document.createElement(tag); if(cls) d.className = cls; return d; };
const fmtUSD = n => '$' + (Number(n)||0).toLocaleString(undefined,{maximumFractionDigits:0});
const pct = n => (Number(n)||0).toFixed(2) + '%';

// Technical helpers (same as earlier implementations)
function calcEMA(data, period){
  const k = 2/(period+1);
  let ema = [], prev = data[0].close;
  for(let i=0;i<data.length;i++){
    const price = data[i].close;
    prev = i===0?price:price*k + prev*(1-k);
    ema.push(prev);
  }
  return ema;
}
function calcRSI(data, period=14){
  let rsis = new Array(data.length).fill(null);
  let gains=0, losses=0;
  for(let i=1;i<=period;i++){
    const ch = data[i].close - data[i-1].close;
    if(ch>=0) gains+=ch; else losses-=ch;
  }
  let avgG=gains/period, avgL=losses/period;
  rsis[period]= 100 - (100/(1 + (avgG/(avgL||1e-9))));
  for(let i=period+1;i<data.length;i++){
    const ch = data[i].close - data[i-1].close;
    const g = Math.max(ch,0), l = Math.max(-ch,0);
    avgG = (avgG*(period-1)+g)/period;
    avgL = (avgL*(period-1)+l)/period;
    const rs = avgL===0 ? 100 : avgG/avgL;
    rsis[i] = 100 - (100/(1+rs));
  }
  return rsis;
}
function calcMACD(data, fast=12, slow=26, signal=9){
  const emaF = calcEMA(data, fast);
  const emaS = calcEMA(data, slow);
  const macd = emaF.map((v,i)=> v - emaS[i]);
  const signalLine = calcEMA(macd.map(v=>({close:v})), signal);
  const hist = macd.map((v,i)=> v - (signalLine[i]||0));
  return {macd, signal: signalLine, hist};
}

// AI heuristic signal
function aiSignal(data){
  const last = data[data.length-1];
  const ema12 = calcEMA(data, 12).slice(-1)[0];
  const ema26 = calcEMA(data, 26).slice(-1)[0];
  const rsi = calcRSI(data,14).slice(-1)[0];
  const macd = calcMACD(data).hist.slice(-1)[0];
  if(rsi<=30) return {label:'Oversold - Watch/DCA', cls:'buy', conf:'Medium'};
  if(ema12>ema26 && macd>0 && rsi>40 && rsi<70) return {label:'Buy (trend+mom)', cls:'buy', conf:'High'};
  if(ema12<ema26 && macd<0 && rsi>60) return {label:'Sell (weak)', cls:'sell', conf:'High'};
  if(rsi>=75) return {label:'Overbought - Take Profit', cls:'sell', conf:'High'};
  return {label:'Neutral', cls:'neutral', conf:'Low'};
}

// DOM build
function buildCard(sym){
  const card = el('div','card');
  const head = el('div','cardHead');
  head.innerHTML = `<div class="sym">${sym}</div>
    <div class="right">
      <span id="badg-${sym}" class="badge neutral">Loading</span>
      <button class="remove" data-rm="${sym}">Remove</button>
    </div>`;
  card.appendChild(head);

  const body = el('div','cardBody');
  // timeframe chips
  const chips = el('div','chips');
  TIMEFRAMES.forEach(tf=>{
    const c = el('button','chip'); c.textContent = tf; c.dataset.tf = tf;
    if(tf===defaultTF) c.classList.add('active');
    c.addEventListener('click', ()=> { card.querySelectorAll('.chip').forEach(x=>x.classList.remove('active')); c.classList.add('active'); loadAndRender(sym, tf, card); });
    chips.appendChild(c);
  });
  body.appendChild(chips);
  // chart
  const chartBox = el('div','chartBox'); chartBox.id = `chart-${sym}`;
  body.appendChild(chartBox);
  // indicators row
  const ind = el('div','indics'); ind.id = `ind-${sym}`; ind.textContent = 'RSI: -- | MACD Hist: -- | EMA12/26: --/--';
  body.appendChild(ind);

  card.appendChild(body);
  return card;
}

async function fetchKlines(sym, tf){
  const url = BIN_KLINES(sym, tf, 200);
  const r = await fetch(url);
  if(!r.ok) throw new Error('Fetch failed '+r.status);
  const raw = await r.json();
  return raw.map(k => ({ time: Math.floor(k[0]/1000), open:+k[1], high:+k[2], low:+k[3], close:+k[4], volume:+k[5] }));
}

async function loadAndRender(sym, tf, cardEl){
  try{
    const data = await fetchKlines(sym, tf, 200);
    const chartContainer = cardEl.querySelector(`#chart-${sym}`);
    chartContainer.innerHTML='';
    const chart = LightweightCharts.createChart(chartContainer, { width: chartContainer.clientWidth, height: 240, layout:{ background:'#071122', textColor:'#e6eef8' }, rightPriceScale:{ borderVisible:false } });
    const cs = chart.addCandlestickSeries({ upColor:'#2ee47d', downColor:'#ff637a', borderVisible:false, wickUpColor:'#2ee47d', wickDownColor:'#ff637a' });
    const vol = chart.addHistogramSeries({ priceFormat:{type:'volume'}, color:'#26a69a', priceScaleId:'' });
    cs.setData(data);
    vol.setData(data.map(d=>({time:d.time, value:d.volume, color:d.close>=d.open? '#26a69a':'#ef5350'})));
    // indicators
    const rsiArr = calcRSI(data,14);
    const macd = calcMACD(data);
    const ema12 = calcEMA(data,12);
    const ema26 = calcEMA(data,26);
    const lastRsi = rsiArr[rsiArr.length-1];
    const lastMacdHist = macd.hist[macd.hist.length-1];
    const lastE12 = ema12[ema12.length-1];
    const lastE26 = ema26[ema26.length-1];
    const ai = aiSignal(data);
    const badge = cardEl.querySelector(`#badg-${sym}`);
    badge.textContent = ai.label;
    badge.className = 'badge ' + ai.cls;
    const ind = cardEl.querySelector(`#ind-${sym}`);
    ind.textContent = `RSI: ${lastRsi?lastRsi.toFixed(1):'--'} | MACD Hist: ${lastMacdHist?lastMacdHist.toFixed(4):'--'} | EMA12/26: ${lastE12?lastE12.toFixed(2):'--'}/${lastE26?lastE26.toFixed(2):'--'}`;
    // return some values for plan
    return {price: data[data.length-1].close, ai: ai};
  }catch(e){
    console.error('loadAndRender',sym,e);
    const badge = cardEl.querySelector(`#badg-${sym}`);
    if(badge) { badge.textContent = 'Err'; badge.className='badge neutral'; }
    return null;
  }
}

async function refreshMetrics(){
  try{
    const [fngRaw, gRaw] = await Promise.all([fetch(FNG_URL).then(r=>r.json()), fetch(CG_GLOBAL).then(r=>r.json())]);
    const fng = Number(fngRaw.data[0].value);
    $('#fngVal').textContent = fng; $('#fngText').textContent = fng<=24?'Extreme Fear': fng<=49?'Fear': fng<75?'Greed':'Extreme Greed';
    const g = gRaw.data;
    const totalMC = g.total_market_cap.usd; const totalVol = g.total_volume.usd;
    const btcDom = g.market_cap_percentage.btc; const ethDom = g.market_cap_percentage.eth;
    const othersDom = 100 - btcDom - ethDom; const othersMC = totalMC*(othersDom/100);
    $('#totalMC').textContent = fmtUSD(totalMC); $('#totalVol').textContent = 'Vol 24h: '+fmtUSD(totalVol);
    $('#btcDom').textContent = pct(btcDom); $('#ethDom').textContent = 'ETH: '+pct(ethDom);
    $('#othersDom').textContent = pct(othersDom); $('#othersMC').textContent = fmtUSD(othersMC);
  }catch(e){ console.error('refreshMetrics', e); }
}

async function buildUI(){
  const cards = $('#cards'); cards.innerHTML='';
  for(const s of symbols){
    const card = buildCard(s);
    cards.appendChild(card);
  }
  // attach remove handlers globally
  cards.addEventListener('click', (ev)=>{
    const rm = ev.target.getAttribute('data-rm');
    if(rm){
      symbols = symbols.filter(x=> x!==rm);
      localStorage.setItem('symbols', JSON.stringify(symbols));
      buildUI(); refreshAll();
    }
  });
  // load initial charts sequentially to avoid rate bursts
  await refreshAll();
}

async function refreshAll(){
  const cardEls = document.querySelectorAll('.card');
  for(const card of cardEls){
    const sym = card.querySelector('.sym').textContent.trim();
    const activeChip = Array.from(card.querySelectorAll('.chip')).find(c=>c.classList.contains('active')) || card.querySelector('.chip');
    const tf = activeChip ? activeChip.dataset.tf : defaultTF;
    await loadAndRender(sym, tf, card);
    await new Promise(r=>setTimeout(r, 300)); // slight delay to be kind to API
  }
  document.getElementById('updated').textContent = 'Updated: ' + new Date().toLocaleString();
  populatePlanTable();
}

function populatePlanTable(){
  const tbody = document.querySelector('#planTable tbody');
  tbody.innerHTML='';
  const cards = document.querySelectorAll('.card');
  cards.forEach(card=>{
    const sym = card.querySelector('.sym').textContent.trim();
    const badge = card.querySelector('.badge').textContent;
    fetch(BIN_TICKER(sym)).then(r=>r.json()).then(t=>{
      const last = t.lastPrice ? Number(t.lastPrice) : '--';
      const aiLabel = badge;
      const sl = (last*(1-0.015)).toFixed(6);
      const tp1 = (last*(1+0.015)).toFixed(6);
      const tp2 = (last*(1+0.03)).toFixed(6);
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${sym}</td><td>${aiLabel}</td><td>${last}</td><td>${sl}</td><td>${tp1}</td><td>${tp2}</td><td>Medium</td>`;
      tbody.appendChild(tr);
    }).catch(e=>{
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${sym}</td><td>Err</td><td>--</td><td>--</td><td>--</td><td>--</td><td>--</td>`;
      tbody.appendChild(tr);
    });
  });
}

function bind(){
  $('#addBtn').addEventListener('click', ()=>{
    const v = $('#symInput').value.trim().toUpperCase();
    if(v && !symbols.includes(v)){
      symbols.push(v); localStorage.setItem('symbols', JSON.stringify(symbols));
      buildUI();
    }
    $('#symInput').value='';
  });
  $('#clearBtn').addEventListener('click', ()=>{ if(confirm('Clear all symbols?')){ symbols=[]; localStorage.setItem('symbols', JSON.stringify(symbols)); buildUI(); } });
  $('#refreshBtn').addEventListener('click', ()=> refreshAll());
  $('#planBtn').addEventListener('click', ()=> { document.getElementById('planModal').style.display='flex'; });
  document.getElementById('closePlan').addEventListener('click', ()=> { document.getElementById('planModal').style.display='none'; });
  document.getElementById('exportPlan').addEventListener('click', ()=> exportPlanCSV());
}

function exportPlanCSV(){
  const rows = Array.from(document.querySelectorAll('#planTable tbody tr')).map(tr=>Array.from(tr.children).map(td=>td.textContent));
  let csv = rows.map(r=> r.map(c=> `"${c.replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], {type:'text/csv'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'daily_trade_plan.csv'; a.click(); URL.revokeObjectURL(url);
}

// init
window.addEventListener('load', async ()=>{
  try{ bind(); await refreshMetrics(); await buildUI(); }catch(e){ console.error(e); }
  setInterval(async ()=>{ await refreshMetrics(); await refreshAll(); }, REFRESH_SEC*1000);
});
