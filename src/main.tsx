import React,{Suspense,lazy,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {animate} from 'motion/mini';
import {ArrowLeft,ArrowRight,Volume2,VolumeX,Mountain,House,Building2,Trees,Trophy,Heart,SkipForward,MoveUpRight,Minus,Plus,Plane,RotateCcw,Github,Linkedin,Info} from 'lucide-react';
import {sceneIds,scenes,type Destination} from './content';
import {useExperience} from './store';
import {airMailGates} from './airMail';
import {mixSound,setAudio} from './audio';
import {Details} from './Details';
import {Credits} from './Credits';
import {BrandExplainer} from './BrandExplainer';
import {useReducedMotion} from './world/motion';
import './style.css';

const World=lazy(()=>import('./world/World').then(module=>({default:module.World})));
const icons={office:House,city:Building2,stadium:Trophy,nature:Trees,family:Heart};
function linkedArchive():'office'|'city'|null{
  if(location.hash==='#projects')return 'office';
  if(location.hash==='#work')return 'city';
  return null;
}
const soundChoiceKey='d8x.sound-choice';
function readSoundChoice():'on'|'off'|null{
  try{const value=localStorage.getItem(soundChoiceKey);return value==='on'||value==='off'?value:null}catch{return null}
}
function rememberSound(enabled:boolean){
  try{localStorage.setItem(soundChoiceKey,enabled?'on':'off')}catch{/* Storage can be disabled. */}
}

class WorldBoundary extends React.Component<{children:React.ReactNode},{failed:boolean}>{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}}
  componentDidCatch(){useExperience.getState().fail()}
  render(){return this.state.failed?null:this.props.children}
}
function supportsWebGL(){
  try{
    const context=document.createElement('canvas').getContext('webgl2');
    if(!context)return false;
    context.getExtension('WEBGL_lose_context')?.loseContext();return true;
  }catch{return false}
}
function IslandIllustration(){return <img className="illustration" src={`${import.meta.env.BASE_URL}island-illustration.svg`} width="760" height="480" alt=""/>}
function Dock({active,move}: {active:Destination|null;move:(d:Destination)=>void}){
  const index=active&&active!=='overview'?sceneIds.indexOf(active)+1:0;
  return <nav className="dock" aria-label="Explore destinations" style={{'--dock-index':index} as React.CSSProperties}>
    <span className="dock-highlight" aria-hidden="true"/>
    <button className="dock-item" onClick={()=>move('overview')} aria-label="Island overview" aria-current={active==='overview'?'page':undefined}><Mountain size={19} aria-hidden="true" focusable="false"/><span>Overview</span></button>
    {sceneIds.map(id=>{const Icon=icons[id];return <button key={id} className="dock-item" data-destination={id} onClick={()=>move(id)} aria-current={active===id?'page':undefined}><Icon size={19} aria-hidden="true" focusable="false"/><span>{scenes[id].label}</span></button>})}
  </nav>;
}
function FlightComplete({onContinue,onExit}:{onContinue:()=>void;onExit:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element=dialog.current;
    element?.showModal();
    return ()=>element?.close();
  },[]);
  return <dialog ref={dialog} className="flight-complete" aria-labelledby="flight-complete-title" aria-describedby="flight-complete-copy"
    onCancel={event=>{event.preventDefault();onContinue()}}>
    <span className="eyebrow">ISLAND AIR MAIL</span>
    <h2 id="flight-complete-title">Good job!</h2>
    <p id="flight-complete-copy">You delivered mail all around the island.</p>
    <div className="flight-complete-actions">
      <button className="primary-button" onClick={onContinue}><Plane size={16} aria-hidden="true" focusable="false"/> Keep flying</button>
      <button className="detail-button" onClick={onExit}>Back to Overview</button>
    </div>
  </dialog>;
}

function SoundPrompt({onChoose}:{onChoose:(enabled:boolean)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const quiet=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const element=dialog.current;
    if(element&&!element.open)element.showModal();
    quiet.current?.focus({preventScroll:true});
    return ()=>element?.close();
  },[]);
  return <dialog ref={dialog} className="sound-prompt" aria-labelledby="sound-prompt-title" aria-describedby="sound-prompt-copy"
    onCancel={event=>{event.preventDefault();onChoose(false)}}
    onClick={event=>{if(event.target===event.currentTarget)onChoose(false)}}>
    <span className="eyebrow">AMBIENT SOUND</span>
    <h2 id="sound-prompt-title">Turn sound on for the full experience</h2>
    <p id="sound-prompt-copy">Add gentle wind, water and wildlife while you explore. You can change this any time from the speaker button.</p>
    <div className="sound-prompt-actions">
      <button className="primary-button" onClick={()=>onChoose(true)}><Volume2 size={17} aria-hidden="true" focusable="false"/> Sound on</button>
      <button ref={quiet} className="detail-button" onClick={()=>onChoose(false)}><VolumeX size={17} aria-hidden="true" focusable="false"/> Keep it quiet</button>
    </div>
  </dialog>;
}

function App(){
  const mode=useExperience(s=>s.mode),destination=useExperience(s=>s.destination),target=useExperience(s=>s.target),pending=useExperience(s=>s.pending),returning=useExperience(s=>s.returning);
  const go=useExperience(s=>s.go),skip=useExperience(s=>s.skip),ready=useExperience(s=>s.ready),failed=useExperience(s=>s.failed);
  const returnToIntro=useExperience(s=>s.returnToIntro);
  const sound=useExperience(s=>s.sound),setSound=useExperience(s=>s.setSound),panelOpen=useExperience(s=>s.panelOpen),togglePanel=useExperience(s=>s.togglePanel);
  const archive=useExperience(s=>s.archive),openArchive=useExperience(s=>s.openArchive),closeArchive=useExperience(s=>s.closeArchive);
  const startFlight=useExperience(s=>s.startFlight),exitFlight=useExperience(s=>s.exitFlight);
  const turnFlight=useExperience(s=>s.turnFlight);
  const continueFlight=useExperience(s=>s.continueFlight),freestyle=useExperience(s=>s.flightFreestyle);
  const rings=useExperience(s=>s.flightRings),delivered=useExperience(s=>s.flightDelivered);
  const [directArchive,setDirectArchive]=useState(linkedArchive);
  const [creditsOpen,setCreditsOpen]=useState(false);
  const [explainerOpen,setExplainerOpen]=useState(false);
  const [soundPrompt,setSoundPrompt]=useState(false);
  const [loadWorld,setLoadWorld]=useState(()=>!linkedArchive());
  const [audioError,setAudioError]=useState(false);
  const [available]=useState(supportsWebGL);
  const reducedMotion=useReducedMotion();
  const [cloudRevealReady,setCloudRevealReady]=useState(false);
  const fallback=failed||!available,loading=loadWorld&&!fallback&&(!ready||(!reducedMotion&&!cloudRevealReady));
  const [revealComplete,setRevealComplete]=useState(false);
  const revealing=loadWorld&&ready&&!loading&&!fallback&&!revealComplete;
  const scene=destination==='overview'?null:scenes[destination],active=pending??(mode==='welcome'||returning?null:mode==='transitioning'?target:destination);
  const move=(id:Destination)=>go(id);
  const overviewTitle=useRef<HTMLHeadingElement>(null),enterFocus=useRef(false);
  const flightButton=useRef<HTMLButtonElement>(null),restoreFlightFocus=useRef(false);
  const welcome=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const intro=welcome.current;
    if(!intro||reducedMotion)return;
    const beats=[
      ['.eyebrow, .welcome-bio',1.56,.42,'translateY(5px)'],
    ] as const;
    const animations=beats.map(([selector,delay,duration,from])=>animate(
      intro.querySelectorAll(selector),
      {opacity:[0,1],transform:[from,'none']},
      {delay,duration,ease:[.2,.72,.22,1],transform:{delay,duration,ease:[.22,1.48,.44,1]}},
    ));
    intro.querySelectorAll('.welcome-letter').forEach((letter,index)=>{
      const pauseAfterHi=index>=3?.22:0;
      animations.push(animate(letter,{opacity:[0,1]},{delay:.4+index*.062+pauseAfterHi,duration:.045}));
    });
    animations.push(animate(intro.querySelectorAll('.welcome-avatar'),{
      opacity:[0,1,1,1],
      transform:['translateY(.58em) scale(.24)','translateY(-.17em) scale(1.09)','translateY(.035em) scale(.98)','translateY(0) scale(1)'],
    },{delay:0,duration:.59,times:[0,.58,.83,1],ease:'easeOut'}));
    animations.push(animate(intro.querySelectorAll('.welcome-wave-slot'),{
      opacity:[0,1,1,1],
      transform:['translateY(.58em) scale(.24)','translateY(-.17em) scale(1.09)','translateY(.035em) scale(.98)','translateY(0) scale(1)'],
    },{delay:1.45,duration:.59,times:[0,.58,.83,1],ease:'easeOut'}));
    animations.push(animate(intro.querySelectorAll('.welcome-wave'),{
      transform:['rotate(0deg)','rotate(-22deg)','rotate(24deg)','rotate(-18deg)','rotate(19deg)','rotate(0deg)'],
    },{delay:2.13,duration:.95,ease:'easeInOut'}));
    return ()=>animations.forEach(animation=>animation.cancel());
  },[mode,reducedMotion]);
  useEffect(()=>{if(mode==='overview'&&enterFocus.current){overviewTitle.current?.focus({preventScroll:true});enterFocus.current=false}},[mode]);
  useEffect(()=>{
    if(mode==='flight')restoreFlightFocus.current=true;
    if(mode==='overview'&&restoreFlightFocus.current)flightButton.current?.focus({preventScroll:true});
    if(mode!=='flight'&&mode!=='transitioning')restoreFlightFocus.current=false;
  },[mode]);
  useEffect(()=>{if(!available)useExperience.getState().fail()},[available]);
  useEffect(()=>{
    if(!ready){setCloudRevealReady(false);return}
    if(reducedMotion){setCloudRevealReady(true);return}
    const timeout=window.setTimeout(()=>setCloudRevealReady(true),1250);
    return ()=>window.clearTimeout(timeout);
  },[ready,reducedMotion]);
  useEffect(()=>{
    if(!revealing)return;
    const timeout=window.setTimeout(()=>setRevealComplete(true),700);
    return ()=>window.clearTimeout(timeout);
  },[revealing]);
  useEffect(()=>mixSound(destination),[destination]);
  useEffect(()=>{
    const sync=()=>{
      const linked=linkedArchive();
      setDirectArchive(linked);
      if(!linked)setLoadWorld(true);
    };
    window.addEventListener('hashchange',sync);
    return ()=>window.removeEventListener('hashchange',sync);
  },[]);
  function closeDirectArchive(){
    history.replaceState(history.state,'',location.pathname+location.search);
    setDirectArchive(null);
    setLoadWorld(true);
  }
  async function applySound(enabled:boolean){
    setSound(enabled);setAudioError(false);rememberSound(enabled);
    try{await setAudio(enabled,destination)}catch{setSound(false);setAudioError(true);rememberSound(false)}
  }
  async function toggleSound(){await applySound(!sound)}
  function explore(){
    enterFocus.current=true;
    const choice=readSoundChoice();
    if(fallback||choice||sound){
      if(choice==='on'&&!sound)void applySound(true);
      else if(choice==='off'&&sound)void applySound(false);
      move('overview');return;
    }
    setSoundPrompt(true);
  }
  function chooseSound(enabled:boolean){
    setSoundPrompt(false);void applySound(enabled);move('overview');
  }
  return <main className={`app mode-${mode}${fallback?' guide-mode':''}${loading?' is-loading':''}${revealing?' is-revealing':''}`}>
    <div className="world-canvas" ref={node=>{if(node)node.inert=loading}}>{fallback||!loadWorld?<IslandIllustration/>:<WorldBoundary><Suspense fallback={null}><World/></Suspense></WorldBoundary>}</div>
    <div className="wash" aria-hidden="true"/>
    <header className="topbar">
      <button className="brand" onClick={()=>{enterFocus.current=false;returnToIntro()}} aria-label="d8x.dev, back to intro" title="Back to intro"><img className="brand-symbol" src={`${import.meta.env.BASE_URL}favicon.svg`} width="28" height="28" alt=""/><span className="brand-name">d8x.dev</span></button>
      <div className="header-actions">
        <span className="edition">DEAN / DEVELOPER PORTFOLIO</span>
        <button className="icon-button" onClick={toggleSound} aria-label="Ambient sound" aria-pressed={sound} title={sound?'Mute ambient sound':'Enable ambient sound'}>{sound?<Volume2 size={19} aria-hidden="true" focusable="false"/>:<VolumeX size={19} aria-hidden="true" focusable="false"/>}</button>
      </div>
    </header>
    {mode==='welcome'&&<section className="welcome" ref={welcome} aria-labelledby="welcome-title">
      <img className="welcome-avatar" src={`${import.meta.env.BASE_URL}dean-portrait.jpg`} width="96" height="96" alt="Photo of Dean"/>
      <div className="eyebrow">SENIOR FRONTEND ENGINEER</div>
      <h1 id="welcome-title" aria-label="Hi, I’m Dean."><span aria-hidden="true">
        {Array.from('Hi, I’m ',(letter,index)=><span key={index} className="welcome-letter">{letter}</span>)}
        <i>{Array.from('Dean.',(letter,index)=><span key={index} className="welcome-letter">{letter}</span>)}</i>{' '}
      </span><span className="welcome-wave-slot" aria-hidden="true"><svg className="welcome-wave" viewBox="0 0 32 32" focusable="false">
        <path d="M11 28c-2-1-3-3-4-5l-3-6a2 2 0 0 1 3-2l4 4-3-9a1.6 1.6 0 0 1 3-1l3 6-1-10a1.6 1.6 0 0 1 3 0l1 9 2-9a1.6 1.6 0 0 1 3 1l-1 9 3-6a1.6 1.6 0 0 1 3 1l-2 11c-1 6-5 9-10 9Z" fill="#ecd0a4" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
      </svg></span></h1>
      <div className="welcome-bio">
        <p>I build fast, accessible websites and apps with React, React Native and TypeScript. I enjoy the design and engineering work that makes a complicated task feel simple.</p>
        <p>Lately I’ve been building with Next.js and Expo. The island brings together some of that work and a few things I care about outside it.</p>
      </div>
      <div className="welcome-actions">
        <button className="primary-button" onClick={explore}>{fallback?'Explore the guide':'Explore my portfolio'} <ArrowRight size={18} aria-hidden="true" focusable="false"/></button>
        <div className="archive-shortcuts">
          <a href="#projects" aria-haspopup="dialog"><span className="link-underline">View projects</span></a>
          <a href="#work" aria-haspopup="dialog"><span className="link-underline">Work history</span></a>
        </div>
      </div>
      <nav className="profile-links" aria-label="Profiles and credits">
        <a href="https://www.linkedin.com/in/dean-simcox/" target="_blank" rel="noopener noreferrer"><Linkedin size={15} aria-hidden="true" focusable="false"/> <span className="link-underline">LinkedIn</span></a>
        <a href="https://github.com/deansimcox" target="_blank" rel="noopener noreferrer"><Github size={15} aria-hidden="true" focusable="false"/> <span className="link-underline">GitHub</span></a>
        <button className="intro-credits" aria-haspopup="dialog" onClick={()=>setCreditsOpen(true)}><span className="link-underline">Asset credits</span></button>
      </nav>
      <button className="brand-explainer" aria-haspopup="dialog" onClick={()=>setExplainerOpen(true)}><Info size={14} aria-hidden="true" focusable="false"/> Why d8x?</button>
      {fallback&&<span className="loading">3D is unavailable. The illustrated guide is open.</span>}
    </section>}
    {mode==='transitioning'&&<div className="transition-status" role="status"><span className="pulse-dot"/> {returning?'Back to the intro':target==='overview'?'Back to the island':`Travelling to ${scenes[target].label}`} <button onClick={skip}><SkipForward size={16} aria-hidden="true" focusable="false"/> Skip</button></div>}
    {mode==='overview'&&<section className="overview-intro" aria-labelledby="overview-title"><div className="eyebrow">MY PORTFOLIO</div><h2 id="overview-title" ref={overviewTitle} tabIndex={-1}>Work &amp;<br/> <i>life.</i></h2><p>{fallback?'Pick a stop to explore my work and life away from the desk.':'Drag to turn the island. Scroll or pinch to zoom.'}</p>
      {!fallback&&<button className="detail-button flight-launch" ref={flightButton} onClick={startFlight}><Plane size={16} aria-hidden="true" focusable="false"/> Fly the biplane</button>}
      <button className="text-button overview-back" onClick={returnToIntro}><ArrowLeft size={16} aria-hidden="true" focusable="false"/> Back to intro</button>
    </section>}
    {mode==='flight'&&(!delivered||freestyle)&&<section className="flight-hud" aria-labelledby="flight-title">
      <div><h2 id="flight-title">{freestyle?'Freestyle flight':'Island Air Mail'}</h2>
        <p role="status">{freestyle?'Drag or hold the arrow keys to steer.':rings===airMailGates.length?'Fly through the green ring by the lighthouse.':`${rings} / ${airMailGates.length} airmail rings`}</p>
        {!delivered&&<p>Drag or hold the arrow keys to steer. Miss a ring? Turn around or press R.</p>}
      </div>
      <div className="flight-hud-actions">
        {!freestyle&&<button className="detail-button" aria-keyshortcuts="R" onClick={turnFlight}><RotateCcw size={14} aria-hidden="true" focusable="false"/> Turn around</button>}
        <button className="detail-button" onClick={exitFlight}>{delivered?'Back to Overview':'End flight'}</button>
      </div>
    </section>}
    {mode==='flight'&&delivered&&!freestyle&&<FlightComplete onContinue={continueFlight} onExit={exitFlight}/>}
    {scene&&<section hidden={mode!=='scene'} className={`scene-panel${panelOpen?'':' collapsed'}`} aria-labelledby={panelOpen?'scene-title':undefined} aria-label={panelOpen?undefined:scene.title}>
      <div className="panel-top">{panelOpen?<span className="eyebrow">{scene.index} / 05 <span className="chapter-dot" style={{background:scene.color}}/></span>:<span className="collapsed-label" aria-hidden="true">{scene.title}</span>}<button className="panel-toggle" onClick={togglePanel} aria-expanded={panelOpen} aria-controls="scene-copy" aria-label={panelOpen?'Hide story':'Read story'}>{panelOpen?<Minus size={18} aria-hidden="true" focusable="false"/>:<Plus size={18} aria-hidden="true" focusable="false"/>}</button></div>
      <div className="scene-panel-body"><div id="scene-copy" ref={node=>{if(node)node.inert=!panelOpen}} aria-hidden={!panelOpen}><div className="eyebrow">{scene.eyebrow}</div><h2 id="scene-title">{scene.title}</h2><p>{scene.description}</p>
      {(destination==='office'||destination==='city')&&<button className="detail-button" onClick={()=>openArchive(destination)}>{destination==='office'?'View project details':'View work history'} <MoveUpRight size={15} aria-hidden="true" focusable="false"/></button>}
      <button className="text-button" onClick={()=>move('overview')}><ArrowLeft size={16} aria-hidden="true" focusable="false"/> Back to the island</button></div>
      </div>
    </section>}
    {audioError&&<p className="audio-note" role="status">Ambient sound is unavailable on this device.</p>}
    {directArchive?<Details key={directArchive} id={directArchive} direct onClose={closeDirectArchive}/>:archive&&<Details key={archive.id} {...archive} onClose={closeArchive}/>}
    {creditsOpen&&<Credits onClose={()=>setCreditsOpen(false)}/>}
    {explainerOpen&&<BrandExplainer onClose={()=>setExplainerOpen(false)}/>}
    {soundPrompt&&<SoundPrompt onChoose={chooseSound}/>}
    {loading&&<div className="island-loading" role="status">The island is coming into view</div>}
    <Dock active={active} move={move}/>
    <footer className="edge-mark"><svg width="9" height="9" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M6 0Q7 5 12 6Q7 7 6 12Q5 7 0 6Q5 5 6 0Z" fill="currentColor"/></svg> DEAN / SENIOR FRONTEND ENGINEER</footer>
  </main>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
