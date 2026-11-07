// Cold-boot performance profiler for the production island build.
//
// Usage (from the repo root):
//   PLAYWRIGHT_MODULE="C:/path/to/playwright/index.mjs" node scripts/profile-cold-boot.mjs
//
// Optional:
//   --root dist                 static build to serve (default: dist)
//   --profile-root dist-profile build used for the CPU-profile pass
//   --only desktop              run one scenario
//   --runs 3                    timing runs per scenario (default 3)
//   --no-profile                skip the CPU-profile pass
//   --no-3g                     skip the slow-network scenario
//
// Outputs land in artifacts/performance/.
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile,access} from 'node:fs/promises';
import {extname,resolve,sep,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const arg=(name,fallback)=>{const i=process.argv.indexOf(name);return i>=0?process.argv[i+1]:fallback};
const has=name=>process.argv.includes(name);
const out=resolve('artifacts/performance');
await mkdir(out,{recursive:true});
await mkdir(resolve(out,'runs'),{recursive:true});

const roots={timing:resolve(arg('--root','dist')),profile:resolve(arg('--profile-root','artifacts/performance/dist-profile'))};
const runs=Number(arg('--runs','3'));
const only=arg('--only',null);
const withProfile=!has('--no-profile');
const with3g=!has('--no-3g');
if(withProfile){try{await access(roots.profile)}catch{console.warn(`Profile build ${roots.profile} not found; profiling the timing build instead.`);roots.profile=roots.timing}}

const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.glb':'model/gltf-binary','.svg':'image/svg+xml','.json':'application/json','.woff2':'font/woff2','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.png':'image/png','.mp3':'audio/mpeg'};
const compressible=/\.(html|js|css|svg|json|txt)$/i;
const gzipCache=new Map();
let serverLog=[];
async function serve(req,res){
  const started=performance.now();
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=resolve(rootForRequest,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(rootForRequest+sep)){res.writeHead(404).end();return}
  try{
    let body=await readFile(file);
    const headers={'Cache-Control':'no-store','Content-Type':mime[extname(file)]||'application/octet-stream'};
    if(compressible.test(file)&&(req.headers['accept-encoding']||'').includes('gzip')){
      let zipped=gzipCache.get(file);
      if(!zipped){zipped=gzipSync(body,{level:6});gzipCache.set(file,zipped)}
      body=zipped;headers['Content-Encoding']='gzip';headers['Vary']='Accept-Encoding';
    }
    headers['Content-Length']=String(body.length);
    res.writeHead(200,headers);res.end(body);
    serverLog.push({path:pathname,bytes:body.length,ms:performance.now()-started});
  }catch{res.writeHead(404).end()}
}
let rootForRequest=roots.timing;
const server=createServer(serve);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}/`;

const scenarios={
  desktop:{label:'Desktop · cold cache · integrated GPU',viewport:{width:1440,height:900},dpr:1.5,mobile:false,cpu:1,network:null},
  mobile4g:{label:'Mobile · cold cache · 10 Mbps / 150 ms RTT / 4× CPU',viewport:{width:390,height:844},dpr:2,mobile:true,cpu:4,network:{latency:150,downloadThroughput:1_250_000,uploadThroughput:625_000}},
  mobile3g:{label:'Mobile · cold cache · 1.6 Mbps / 150 ms RTT / 4× CPU',viewport:{width:390,height:844},dpr:2,mobile:true,cpu:4,network:{latency:150,downloadThroughput:200_000,uploadThroughput:100_000}},
  desktopReduced:{label:'Desktop · reduced motion · cold cache',viewport:{width:1440,height:900},dpr:1.5,mobile:false,cpu:1,network:null,reduced:true},
  desktopDpr1:{label:'Desktop · DPR 1 sensitivity check',viewport:{width:1440,height:900},dpr:1,mobile:false,cpu:1,network:null},
};
const selected=only?{[only]:scenarios[only]}:scenarios;

function initScript(){
  const boot={start:performance.now(),phases:[],frames:[],tasks:[],loaf:[],lcp:[],cls:0,memory:[],canvasStats:[],canvasAt:null,errors:[]};
  window.__boot=boot;
  let phase='boot',last=0,lastMemory=0,lastStats='';
  const classify=()=>{
    const app=document.querySelector('.app');
    if(!app)return 'boot';
    if(app.classList.contains('is-loading'))return 'loading';
    if(app.classList.contains('is-revealing'))return 'reveal';
    return document.querySelector('.world-canvas canvas')?'ready':'ready-no-canvas';
  };
  const tick=t=>{
    const next=classify();
    if(next!==phase){phase=next;boot.phases.push({t:performance.now(),phase})}
    if(!boot.canvasAt&&document.querySelector('.world-canvas canvas'))boot.canvasAt=performance.now();
    if(last)boot.frames.push({t,gap:t-last,phase});
    last=t;
    if(t-lastMemory>500){
      lastMemory=t;
      if(performance.memory)boot.memory.push({t,used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize});
      const stats=document.querySelector('.world-canvas canvas')?.dataset.renderStats;
      if(stats&&stats!==lastStats){lastStats=stats;boot.canvasStats.push({t,stats:JSON.parse(stats)})}
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const observe=(type,target,map)=>{
    if(!PerformanceObserver.supportedEntryTypes?.includes(type))return;
    try{new PerformanceObserver(list=>target.push(...list.getEntries().map(map))).observe({type,buffered:true})}catch{}
  };
  observe('longtask',boot.tasks,e=>({start:e.startTime,duration:e.duration,attribution:e.attribution?.map(a=>({container:a.containerType,src:a.containerSrc}))}));
  observe('long-animation-frame',boot.loaf,e=>({
    start:e.startTime,duration:e.duration,blocking:e.blockingDuration??0,paint:e.paintTime,render:e.renderStart,style:e.styleAndLayoutStart,
    scripts:(e.scripts??[]).map(s=>({start:s.startTime,duration:s.duration,invoker:s.invoker,type:s.invokerType,source:s.sourceURL?.split('/').pop(),fn:s.sourceFunctionName,pos:s.sourceCharPosition})),
  }));
  observe('largest-contentful-paint',boot.lcp,e=>({start:e.startTime,size:e.size,tag:e.element?.tagName,cls:e.element?.className,url:e.url?.split('/').pop()}));
  observe('layout-shift',[{push(...entries){for(const e of entries)if(!e.hadRecentInput)boot.cls+=e.value}}],e=>e);
  window.__bootReport=()=>{
    const nav=performance.getEntriesByType('navigation')[0];
    const paints=performance.getEntriesByType('paint').map(e=>({name:e.name,start:e.startTime}));
    const resources=performance.getEntriesByType('resource').map(e=>({name:e.name.split('/').pop(),url:e.name,initiator:e.initiatorType,start:e.startTime,end:e.responseEnd,duration:e.duration,transfer:e.transferSize,encoded:e.encodedBodySize,decoded:e.decodedBodySize}));
    let renderer=null;
    const gl=document.querySelector('.world-canvas canvas')?.getContext('webgl2');
    if(gl){const debug=gl.getExtension('WEBGL_debug_renderer_info');renderer=debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)}
    return {...boot,timeOrigin:performance.timeOrigin,now:performance.now(),navigation:nav?{...nav.toJSON(),domContentLoaded:nav.domContentLoadedEventEnd,load:nav.loadEventEnd,responseEnd:nav.responseEnd,ttfb:nav.responseStart}:null,paints,resources,renderer,cls:boot.cls};
  };
}

async function run(scenarioName,index,{cpuProfile=false,root=roots.timing}={}){
  rootForRequest=root;serverLog=[];
  const scenario=scenarios[scenarioName];
  const browser=await chromium.launch({channel:'chrome',headless:true,args:[
    '--enable-webgl','--ignore-gpu-blocklist','--enable-gpu-rasterization','--enable-unsafe-swiftshader',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',
  ]});
  let cdp;
  try{
    const context=await browser.newContext({
      viewport:scenario.viewport,
      deviceScaleFactor:scenario.dpr,
      isMobile:scenario.mobile,
      hasTouch:scenario.mobile,
      reducedMotion:scenario.reduced?'reduce':'no-preference',
      colorScheme:'light',
    });
    await context.addInitScript(initScript);
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    cdp=await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
    await cdp.send('Network.clearBrowserCache');
    if(scenario.cpu>1)await cdp.send('Emulation.setCPUThrottlingRate',{rate:scenario.cpu});
    if(scenario.network)await cdp.send('Network.emulateNetworkConditions',{offline:false,...scenario.network});
    if(cpuProfile){
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval',{interval:1000});
      await cdp.send('Profiler.start');
    }
    const wallStart=Date.now();
    await page.goto(base+'?metrics=1',{waitUntil:'domcontentloaded',timeout:180000});
    await page.locator('.app.is-loading').waitFor({timeout:30000});
    await page.locator('canvas').waitFor({timeout:180000});
    await page.locator('.app:not(.is-loading):not(.is-revealing)').waitFor({timeout:240000});
    await page.waitForTimeout(2200);
    const report=await page.evaluate(()=>window.__bootReport());
    const metrics=(await cdp.send('Performance.enable').then(()=>cdp.send('Performance.getMetrics'))).metrics;
    const screenshot=resolve(out,'runs',`${scenarioName}-${index}.png`);
    await page.screenshot({path:screenshot,timeout:60000});
    let profile=null;
    if(cpuProfile){profile=(await cdp.send('Profiler.stop')).profile}
    const runData={scenario:scenarioName,scenarioLabel:scenario.label,index,root,wallMs:Date.now()-wallStart,errors,report,metrics:Object.fromEntries(metrics.map(m=>[m.name,m.value])),serverLog:[...serverLog],screenshot,profile:profile?undefined:undefined};
    if(profile)await writeFile(resolve(out,'runs',`${scenarioName}-${index}.cpuprofile.json`),JSON.stringify(profile));
    await writeFile(resolve(out,'runs',`${scenarioName}-${index}.json`),JSON.stringify(runData));
    return {...runData,profile};
  }finally{await browser.close()}
}

const ms=n=>n==null||Number.isNaN(n)?null:Math.round(n);
const quantile=(values,q)=>{if(!values.length)return null;const a=[...values].sort((x,y)=>x-y);return a[Math.min(a.length-1,Math.floor(q*(a.length-1)))]};
function summarize(data){
  const r=data.report;
  const phase=name=>r.phases.find(p=>p.phase===name);
  const phaseEnd=name=>{const i=r.phases.findIndex(p=>p.phase===name);return i>=0&&i+1<r.phases.length?r.phases[i+1].t:null};
  const glbs=r.resources.filter(x=>x.name.endsWith('.glb'));
  const js=r.resources.filter(x=>x.name.endsWith('.js'));
  const css=r.resources.filter(x=>x.name.endsWith('.css'));
  const media=r.resources.filter(x=>/\.(woff2|jpg|jpeg|webp|png|svg)$/.test(x.name));
  const audio=r.resources.filter(x=>x.name.endsWith('.mp3'));
  const loadingEnd=phaseEnd('loading');
  const readyFrames=r.frames.filter(f=>f.phase==='ready');
  const loadingFrames=r.frames.filter(f=>f.phase==='loading'||f.phase==='reveal');
  const gaps=arr=>arr.map(f=>f.gap);
  const blocked=arr=>arr.reduce((sum,f)=>sum+Math.max(0,f.gap-16.7),0);
  const longByPhase={};
  for(const t of r.tasks){
    const p=[...r.phases].reverse().find(x=>x.t<=t.start)?.phase??'boot';
    const e=longByPhase[p]??={count:0,total:0,max:0};e.count++;e.total+=t.duration;e.max=Math.max(e.max,t.duration);
  }
  const mainJs=js.find(x=>x.name.startsWith('index-'));
  const worldJs=js.find(x=>x.name.startsWith('World-'));
  const readyEstimate=scenarioHasReduced(data)?loadingEnd:(loadingEnd!=null?loadingEnd-1250:null);
  const lastGlb=glbs.length?Math.max(...glbs.map(x=>x.end)):null;
  const firstGlb=glbs.length?Math.min(...glbs.map(x=>x.start)):null;
  const stats=r.canvasStats.at(-1)?.stats??null;
  return {
    scenario:data.scenario,label:data.scenarioLabel,index:data.index,wallMs:data.wallMs,
    ttfb:r.navigation?.ttfb,domContentLoaded:r.navigation?.domContentLoaded,load:r.navigation?.load,
    fcp:r.paints.find(p=>p.name==='first-contentful-paint')?.start??null,
    firstPaint:r.paints.find(p=>p.name==='first-paint')?.start??null,
    lcp:r.lcp.at(-1)?.start??null,lcpSize:r.lcp.at(-1)?.size??null,lcpTag:r.lcp.at(-1)?.tag??null,lcpClass:r.lcp.at(-1)?.cls??null,cls:Number(r.cls.toFixed(4)),
    mainJsEnd:mainJs?.end??null,worldJsEnd:worldJs?.end??null,canvasAt:r.canvasAt,
    firstGlb,lastGlb,glbCount:glbs.length,glbBytes:glbs.reduce((s,x)=>s+(x.transfer||x.decoded||0),0),
    jsBytes:js.reduce((s,x)=>s+(x.transfer||x.encoded||0),0),cssBytes:css.reduce((s,x)=>s+(x.transfer||x.encoded||0),0),
    mediaBytes:media.reduce((s,x)=>s+(x.transfer||x.encoded||0),0),audioBytes:audio.reduce((s,x)=>s+(x.transfer||x.encoded||0),0),
    requestCount:r.resources.length,
    loadingEnd,readyEstimate,revealEnd:phaseEnd('reveal'),
    cloudGate:loadingEnd!=null&&readyEstimate!=null?loadingEnd-readyEstimate:null,
    networkWindow:firstGlb!=null&&lastGlb!=null?lastGlb-firstGlb:null,
    postAssetsToWorld:lastGlb!=null&&readyEstimate!=null?readyEstimate-lastGlb:null,
    longTaskCount:r.tasks.length,longTaskTotal:r.tasks.reduce((s,t)=>s+t.duration,0),longTaskMax:Math.max(0,...r.tasks.map(t=>t.duration)),
    longTasksByPhase:longByPhase,
    loafCount:r.loaf.length,loafBlocking:r.loaf.reduce((s,e)=>s+e.blocking,0),loafMax:Math.max(0,...r.loaf.map(e=>e.duration)),
    loadingFrames:loadingFrames.length,loadingLongFrames:loadingFrames.filter(f=>f.gap>50).length,loadingBlocked:blocked(loadingFrames),loadingWorst:Math.max(0,...gaps(loadingFrames)),
    readyFrames:readyFrames.length,readyFps:readyFrames.length?Math.round(1000/(readyFrames.reduce((s,f)=>s+f.gap,0)/readyFrames.length)):null,
    readyP95:quantile(gaps(readyFrames),.95),readyWorst:Math.max(0,...gaps(readyFrames)),
    heapUsed:r.memory.at(-1)?.used??null,heapPeak:Math.max(0,...r.memory.map(m=>m.used)),
    renderer:r.renderer,errorCount:data.errors.length,stats,
    topLongTasks:r.tasks.slice().sort((a,b)=>b.duration-a.duration).slice(0,5).map(t=>({start:ms(t.start),duration:ms(t.duration)})),
    slowestResources:r.resources.slice().sort((a,b)=>b.duration-a.duration).slice(0,8).map(x=>({name:x.name,start:ms(x.start),end:ms(x.end),ms:ms(x.duration),kb:Math.round((x.transfer||x.decoded||0)/1024)})),
  };
}
function scenarioHasReduced(data){return data.scenario==='desktopReduced'}

function analyzeProfile(profile){
  const nodes=new Map(profile.nodes.map(n=>[n.id,n]));
  const self=new Map(),inclusive=new Map();
  let sampled=0,idle=0;
  const nodeSelf=new Map();
  for(let i=0;i<profile.samples.length;i++){
    const id=profile.samples[i],dt=profile.timeDeltas[i]||0,node=nodes.get(id);
    if(!node)continue;
    sampled+=dt;nodeSelf.set(id,(nodeSelf.get(id)||0)+dt);
    const key=nodeKey(node);
    self.set(key,(self.get(key)||0)+dt);
    if(node.callFrame.functionName==='(idle)')idle+=dt;
  }
  const addInclusive=node=>{
    let total=nodeSelf.get(node.id)||0;
    for(const childId of node.children??[]){const child=nodes.get(childId);if(child)total+=addInclusive(child)}
    const key=nodeKey(node);
    inclusive.set(key,(inclusive.get(key)||0)+total);
    return total;
  };
  const childIds=new Set();
  for(const node of profile.nodes)for(const childId of node.children??[])childIds.add(childId);
  for(const node of profile.nodes)if(!childIds.has(node.id))addInclusive(node);
  const rows=map=>[...map.entries()].map(([key,us])=>({key,ms:Math.round(us/1000)})).sort((a,b)=>b.ms-a.ms).filter(x=>x.ms>0);
  const byUrl=new Map(),byCategory=new Map();
  for(const [key,us] of self){
    const [fn,url]=key.split(' @ ');
    const file=url==='(native)'?'native':url;
    byUrl.set(file,(byUrl.get(file)||0)+us);
    const category=classifyUrl(url);
    byCategory.set(category,(byCategory.get(category)||0)+us);
  }
  const toRows=map=>[...map.entries()].map(([key,us])=>({key,ms:Math.round(us/1000)})).sort((a,b)=>b.ms-a.ms);
  return {
    totalMs:Math.round(sampled/1000),idleMs:Math.round(idle/1000),startTime:profile.startTime,endTime:profile.endTime,
    sampleCount:profile.samples.length,
    topSelf:rows(self).slice(0,30),topInclusive:rows(inclusive).slice(0,30),
    byUrl:toRows(byUrl).slice(0,15),byCategory:toRows(byCategory),
  };
}
function nodeKey(node){
  const fn=node.callFrame.functionName||'(anonymous)',url=node.callFrame.url||'(native)';
  const loc=url==='(native)'?'':`:${node.callFrame.lineNumber+1}:${node.callFrame.columnNumber+1}`;
  return `${fn} @ ${shortUrl(url)}${loc}`;
}
function shortUrl(url){
  if(!url||url==='(native)')return '(native)';
  try{const u=new URL(url);const parts=u.pathname.split('/').filter(Boolean);return parts.at(-1)||url}catch{return basename(url)}
}
function classifyUrl(url){
  if(!url||url==='(native)')return 'native';
  if(url.includes('World-'))return 'World bundle (three + drei + scene)';
  if(url.includes('index-'))return 'Main bundle (React + UI)';
  return 'Other';
}

const summaries=[];
const cpuSummaries={};
for(const [name,scenario] of Object.entries(selected)){
  if(name==='mobile3g'&&!with3g)continue;
  const count=['mobile3g','desktopReduced','desktopDpr1'].includes(name)?1:runs;
  for(let i=1;i<=count;i++){
    process.stdout.write(`timing ${name} ${i}/${count} ... `);
    const data=await run(name,i);
    const summary=summarize(data);summaries.push(summary);
    console.log(`${summary.loadingEnd}ms to clear loading, ${summary.longTaskCount} long tasks`);
  }
  if(withProfile&&name!=='mobile3g'&&name!=='desktopDpr1'){
    process.stdout.write(`profile ${name} ... `);
    const data=await run(name,`profile`,{cpuProfile:true,root:roots.profile});
    const summary=summarize(data);summaries.push(summary);
    const cpu=analyzeProfile(data.profile);
    cpuSummaries[name]=cpu;
    await writeFile(resolve(out,`cpu-${name}.json`),JSON.stringify(cpu,null,2));
    console.log(`${summary.loadingEnd}ms to clear loading, ${cpu.sampleCount} samples`);
  }
}

const grouped={};
for(const s of summaries)(grouped[s.scenario]??=[]).push(s);
const medians={};
for(const [name,list] of Object.entries(grouped)){
  const med=k=>{const v=list.map(x=>x[k]).filter(x=>typeof x==='number'&&Number.isFinite(x));return v.length?Math.round(quantile(v,.5)):null};
  medians[name]={
    runs:list.length,label:list[0].label,
    ttfb:med('ttfb'),fcp:med('fcp'),lcp:med('lcp'),lcpSize:med('lcpSize'),domContentLoaded:med('domContentLoaded'),load:med('load'),
    mainJsEnd:med('mainJsEnd'),worldJsEnd:med('worldJsEnd'),canvasAt:med('canvasAt'),
    firstGlb:med('firstGlb'),lastGlb:med('lastGlb'),networkWindow:med('networkWindow'),postAssetsToWorld:med('postAssetsToWorld'),
    loadingEnd:med('loadingEnd'),readyEstimate:med('readyEstimate'),revealEnd:med('revealEnd'),cloudGate:med('cloudGate'),
    glbCount:med('glbCount'),glbBytes:med('glbBytes'),jsBytes:med('jsBytes'),requestCount:med('requestCount'),
    longTaskCount:med('longTaskCount'),longTaskTotal:med('longTaskTotal'),longTaskMax:med('longTaskMax'),
    loafBlocking:med('loafBlocking'),loadingBlocked:med('loadingBlocked'),loadingWorst:med('loadingWorst'),loadingLongFrames:med('loadingLongFrames'),
    readyFps:med('readyFps'),readyP95:med('readyP95'),readyWorst:med('readyWorst'),
    heapUsed:med('heapUsed'),heapPeak:med('heapPeak'),errors:med('errorCount'),
    renderer:list[0].renderer,
  };
}
const report={generatedAt:new Date().toISOString(),base,roots,runs:summaries,medians,cpu:cpuSummaries};
await writeFile(resolve(out,'summary.json'),JSON.stringify(report,null,2));

const kb=n=>n==null?'–':`${Math.round(n/1024)} KB`;
const mb=n=>n==null?'–':`${(n/1024/1024).toFixed(2)} MB`;
const fmt=n=>n==null?'–':`${Math.round(n)} ms`;
const table=(rows,cols)=>[
  `| ${cols.map(c=>c[0]).join(' | ')} |`,
  `| ${cols.map(c=>c[2]??'---').join(' | ')} |`,
  ...rows.map(row=>`| ${cols.map(c=>c[1](row)).join(' | ')} |`),
].join('\n');
const m=medians;
const md=[];
md.push('# Cold-boot performance profile','');
md.push(`Generated ${report.generatedAt} against a local static server (HTTP/1.1, gzip for text, no-store).`);
md.push('');
md.push('## Headline','');
md.push(table(Object.entries(m).map(([id,x])=>({id,...x})),[
  ['Scenario',x=>x.label,'---'],
  ['Runs',x=>x.runs,'---:'],
  ['FCP',x=>fmt(x.fcp),'---:'],
  ['LCP',x=>fmt(x.lcp),'---:'],
  ['Canvas mounted',x=>fmt(x.canvasAt),'---:'],
  ['All GLBs done',x=>fmt(x.lastGlb),'---:'],
  ['World ready (inferred)',x=>fmt(x.readyEstimate),'---:'],
  ['Loading overlay cleared',x=>fmt(x.loadingEnd),'---:'],
  ['Ready FPS',x=>x.readyFps??'–','---:'],
  ['Long tasks',x=>x.longTaskCount,'---:'],
  ['Renderer',x=>x.renderer??'–','---'],
]));
md.push('','## Loading timeline','');
md.push(table(Object.entries(m).map(([id,x])=>({id,...x})),[
  ['Scenario',x=>x.label,'---'],
  ['Main JS',x=>fmt(x.mainJsEnd),'---:'],
  ['World chunk',x=>fmt(x.worldJsEnd),'---:'],
  ['First GLB',x=>fmt(x.firstGlb),'---:'],
  ['Last GLB',x=>fmt(x.lastGlb),'---:'],
  ['GLB fetch window',x=>fmt(x.networkWindow),'---:'],
  ['Last GLB → ready',x=>fmt(x.postAssetsToWorld),'---:'],
  ['Cloud gate',x=>fmt(x.cloudGate),'---:'],
  ['Reveal ends',x=>fmt(x.revealEnd),'---:'],
]));
md.push('','## Payload','');
md.push(table(Object.entries(m).map(([id,x])=>({id,...x})),[
  ['Scenario',x=>x.label,'---'],
  ['Requests',x=>x.requestCount,'---:'],
  ['GLB count',x=>x.glbCount,'---:'],
  ['GLB transfer',x=>mb(x.glbBytes),'---:'],
  ['JS transfer',x=>kb(x.jsBytes),'---:'],
  ['Heap after ready',x=>mb(x.heapUsed),'---:'],
  ['Heap peak',x=>mb(x.heapPeak),'---:'],
]));
md.push('','## Main-thread health','');
md.push(table(Object.entries(m).map(([id,x])=>({id,...x})),[
  ['Scenario',x=>x.label,'---'],
  ['Long tasks',x=>x.longTaskCount,'---:'],
  ['Long-task total',x=>fmt(x.longTaskTotal),'---:'],
  ['Worst long task',x=>fmt(x.longTaskMax),'---:'],
  ['LoAF blocking',x=>fmt(x.loafBlocking),'---:'],
  ['Loading blocked',x=>fmt(x.loadingBlocked),'---:'],
  ['Worst loading frame',x=>fmt(x.loadingWorst),'---:'],
  ['Ready p95 frame',x=>fmt(x.readyP95),'---:'],
  ['Ready worst frame',x=>fmt(x.readyWorst),'---:'],
]));
md.push('','## CPU profile hot spots','');
for(const [name,cpu] of Object.entries(cpuSummaries)){
  md.push(`### ${name}`,'');
  md.push(`Sampled ${cpu.totalMs} ms, ${cpu.idleMs} ms idle, ${cpu.sampleCount} samples.`,'');
  md.push('| Self time | Function |','| ---: | --- |');
  for(const row of cpu.topSelf.slice(0,18).filter(x=>!x.key.startsWith('(idle)')).map(x=>`| ${x.ms} ms | \`${x.key}\` |`))md.push(row);
  md.push('','| Inclusive | Function |','| ---: | --- |');
  for(const row of cpu.topInclusive.slice(0,15).map(x=>`| ${x.ms} ms | \`${x.key}\` |`))md.push(row);
  md.push('','| Category | Self time |','| --- | ---: |');
  for(const row of cpu.byCategory.map(x=>`| ${x.key} | ${x.ms} ms |`))md.push(row);
  md.push('');
}
await writeFile(resolve(out,'REPORT.md'),md.join('\n'));
console.log('\nWrote artifacts/performance/REPORT.md and summary.json');
server.close();
