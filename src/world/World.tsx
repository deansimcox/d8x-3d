import {Suspense,useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Canvas,useFrame,useThree} from '@react-three/fiber';
import {Html} from '@react-three/drei';
import * as THREE from 'three';
import {sceneIds,scenes} from '../content';
import {useExperience} from '../store';
import {anchors,poses} from './layout';
import {CameraRig} from './CameraRig';
import {Terrain} from './terrain';
import {Atmosphere,Avatar,dusk} from './atmosphere';
import {Vegetation} from './vegetation';
import {Workshop,Home} from './cottages';
import {City} from './city';
import {Stadium} from './stadium';
import {Picnic,Trails,Waterside} from './waterside';
import {useReducedMotion} from './motion';
import {windClock,windEnabled} from './wind';
import {WoodlandDeer} from './woodlandDeer';
import {RiversideRobin} from './riversideRobin';
import {DestinationDetail} from './DestinationDetail';
import {LoadingClouds} from './LoadingClouds';

function Wind(){
  const reduced=useReducedMotion();
  useFrame(({clock})=>{windClock.value=clock.elapsedTime;windEnabled.value=reduced?0:1},-2);
  return null;
}

function Markers({terrain}: {terrain:React.RefObject<THREE.Group>}) {
  const mode=useExperience(s=>s.mode),go=useExperience(s=>s.go);
  const {size,invalidate}=useThree();
  // The HTML labels mount in a separate DOM root. Request an extra frame after
  // commit so they follow the resized camera even in demand-rendering mode.
  useLayoutEffect(()=>{if(mode==='overview')invalidate(2)},[mode,size.width,size.height,invalidate]);
  if(mode!=='overview')return null;
  return <group>{sceneIds.map((id,index)=><Html key={`${id}:${size.width}x${size.height}`} position={[anchors[id][0],anchors[id][1]+(id==='nature'?8.8:10),anchors[id][2]]} center occlude={[terrain]} zIndexRange={[3,1]}>
    <button className="world-marker" data-destination={id} style={{animationDelay:`${index*60}ms`}} onClick={()=>go(id)} aria-label={scenes[id].label}><span className="marker-dot" style={{backgroundColor:scenes[id].color}}/><span className="marker-name">{scenes[id].label}</span><span className="marker-number" aria-hidden="true">{scenes[id].index}</span></button>
  </Html>)}</group>;
}
function Ready({onCompiled}:{onCompiled:()=>void}){
  const setReady=useExperience(s=>s.setReady),{gl,scene,camera,invalidate}=useThree();
  const welcome=useExperience(s=>s.mode==='welcome');
  const compiled=useRef(false);
  useEffect(()=>{
    let cancelled=false;
    const finish=()=>{
      if(cancelled)return;
      compiled.current=true;
      onCompiled();
      setReady(true);
      gl.shadowMap.needsUpdate=true;
      invalidate();
    };
    // Keep the heavy scene hidden while the driver links the programs. The
    // loading cloud stays on screen and can animate because the scene is not
    // being drawn yet. compileAsync polls KHR_parallel_shader_compile.
    gl.compileAsync(scene,camera).then(finish,finish);
    return ()=>{cancelled=true;setReady(false)};
  },[gl,scene,camera,invalidate,onCompiled,setReady]);
  useEffect(()=>{if(!compiled.current)return;gl.shadowMap.needsUpdate=true;invalidate()},[gl,invalidate,welcome]);
  return null;
}
function ContextWatcher(){
  const {gl}=useThree(),fail=useExperience(s=>s.fail);
  const mode=useExperience(s=>s.mode);
  useEffect(()=>{
    const canvas=gl.domElement;
    canvas.tabIndex=0;
    canvas.addEventListener('webglcontextlost',fail);
    return()=>canvas.removeEventListener('webglcontextlost',fail);
  },[gl,fail]);
  useEffect(()=>{
    gl.domElement.setAttribute('aria-label',mode==='overview'
      ?'Island overview. Drag sideways or use left and right to rotate. Scroll, pinch, or use plus and minus to zoom. Press Home to reset the view.'
      :mode==='flight'?'Air Mail flight. Drag or use the arrow keys to steer. Press Escape to exit.'
      :mode==='welcome'?'Island intro. Drag sideways or use left and right to rotate.'
      :'Island view. Drag or use arrow keys to look around. Scroll, pinch, or use plus and minus to zoom. Press Home to reset the view.');
  },[gl,mode]);
  return null;
}
function FrameMetrics(){
  const elapsed=useRef(0),frames=useRef(0);
  const enabled=import.meta.env.DEV||new URLSearchParams(location.search).has('metrics');
  useFrame(({gl},delta)=>{
    if(!enabled)return;
    elapsed.current+=delta;frames.current++;
    if(elapsed.current>2){gl.domElement.dataset.renderStats=JSON.stringify({fps:Math.round(frames.current/elapsed.current),dpr:gl.getPixelRatio(),calls:gl.info.render.calls,triangles:gl.info.render.triangles,textures:gl.info.memory.textures,geometries:gl.info.memory.geometries});elapsed.current=0;frames.current=0}
  });return null;
}
function AdaptiveQuality({dpr,onLower}:{dpr:number;onLower:()=>void}){
  const reduced=useReducedMotion(),ready=useExperience(s=>s.ready);
  const monitor=useRef({elapsed:0,frames:0,low:0,steps:0});
  useFrame((_,delta)=>{
    const state=monitor.current;
    if(reduced||!ready||state.steps>=4||dpr<=.4)return;
    state.elapsed+=delta;state.frames++;
    if(state.elapsed<2)return;
    const fps=state.frames/state.elapsed;
    state.elapsed=0;state.frames=0;
    state.low=fps<22?state.low+1:0;
    if(state.low<3)return;
    state.low=0;state.steps++;onLower();
  });
  return null;
}
function FrameGate({active,onLower,onSettled}:{active:boolean;onLower:()=>void;onSettled:()=>void}){
  const reduced=useReducedMotion();
  const state=useRef({start:0,warmup:0,frames:0,total:0,steps:0,done:false});
  useEffect(()=>{if(active&&reduced)onSettled()},[active,reduced,onSettled]);
  useFrame((_,delta)=>{
    const gate=state.current;
    if(!active||reduced||gate.done)return;
    const now=performance.now();
    const ms=delta*1000;
    if(!gate.start){
      if(ms>500)return;
      gate.start=now;
      return;
    }
    if(now-gate.start>10000){gate.done=true;onSettled();return}
    if(ms>500)return;
    if(gate.warmup<8){gate.warmup++;return}
    gate.frames++;gate.total+=ms;
    if(gate.frames<12)return;
    const average=gate.total/gate.frames;
    gate.frames=0;gate.total=0;gate.warmup=0;
    if(average<=18){gate.done=true;onSettled();return}
    if(gate.steps<4){gate.steps++;onLower();}
    else{gate.done=true;onSettled()}
  });
  return null;
}
function ViewDpr({baseDpr,overviewDpr,onDpr}:{baseDpr:number;overviewDpr:number;onDpr:(dpr:number)=>void}){
  const mode=useExperience(s=>s.mode),target=useExperience(s=>s.target),destination=useExperience(s=>s.destination);
  const category=mode==='welcome'?'welcome':(mode==='transitioning'?target:destination)==='overview'?'overview':'scene';
  const last=useRef<string|null>(null);
  useEffect(()=>{
    if(last.current===category)return;
    last.current=category;
    onDpr(category==='overview'?overviewDpr:baseDpr);
  },[category,overviewDpr,baseDpr,onDpr]);
  return null;
}
function DetailReady({group,onCompiled}:{group:React.RefObject<THREE.Group|null>;onCompiled:()=>void}){
  const {gl,scene,camera,invalidate}=useThree();
  useEffect(()=>{
    const target=group.current;
    if(!target)return;
    let cancelled=false;
    const finish=()=>{
      if(cancelled)return;
      onCompiled();
      gl.shadowMap.needsUpdate=true;
      invalidate();
    };
    gl.compileAsync(target,camera,scene).then(finish,finish);
    return ()=>{cancelled=true};
  },[gl,scene,camera,invalidate,group,onCompiled]);
  return null;
}
function Scene({onLower}:{onLower:()=>void}){
  const terrain=useRef<THREE.Group>(null);
  const detail=useRef<THREE.Group>(null);
  const skyLight=useRef<THREE.HemisphereLight>(null),sun=useRef<THREE.DirectionalLight>(null),fill=useRef<THREE.DirectionalLight>(null);
  const mode=useExperience(s=>s.mode);
  const welcome=mode==='welcome';
  const setReady=useExperience(s=>s.setReady);
  const ready=useExperience(s=>s.ready);
  const reduced=useReducedMotion();
  const [compiling,setCompiling]=useState(true);
  const [heroReady,setHeroReady]=useState(false);
  const [showDetail,setShowDetail]=useState(false);
  const [detailReady,setDetailReady]=useState(false);
  const finishCompile=useCallback(()=>{setCompiling(false);setHeroReady(true)},[]);
  const finishDetail=useCallback(()=>setDetailReady(true),[]);
  const settleDetail=useCallback(()=>setReady(true),[setReady]);
  useEffect(()=>{if(!welcome)setShowDetail(true)},[welcome]);
  useEffect(()=>{if(showDetail&&heroReady&&!detailReady)setReady(false)},[showDetail,heroReady,detailReady,setReady]);
  useFrame((_,delta)=>{
    const state=useExperience.getState();
    const night=(state.mode==='transitioning'?state.target:state.destination)==='stadium'?1:0;
    dusk.value=reduced?night:THREE.MathUtils.damp(dusk.value,night,2.5,delta);
    if(skyLight.current)skyLight.current.intensity=THREE.MathUtils.lerp(1.75,.52,dusk.value);
    if(sun.current)sun.current.intensity=THREE.MathUtils.lerp(2.13,.10,dusk.value);
    if(fill.current)fill.current.intensity=THREE.MathUtils.lerp(.75,.22,dusk.value);
  },-2);
  const shadowSize=window.matchMedia('(max-width: 800px)').matches?1024:2048;
  return <>
    <fog attach="fog" args={['#d9e0cd',123,265]}/>
    <hemisphereLight ref={skyLight} args={['#fff5e2','#83947d',1.75]}/>
    <directionalLight ref={sun} position={[-65,64,40]} intensity={2.13} color="#ffe3bb" castShadow shadow-mapSize={[shadowSize,shadowSize]} shadow-camera-left={-69} shadow-camera-right={69} shadow-camera-top={65} shadow-camera-bottom={-66} shadow-camera-far={200} shadow-normalBias={.055} shadow-bias={-.0003}/>
    <directionalLight ref={fill} position={[44,24,-45]} intensity={.75} color="#c5ddd1"/>
    <group name="atmosphere"><Atmosphere/></group>
    <group visible={!compiling} name="hero">
      <group ref={terrain} name="terrain"><Terrain/></group><group name="trails"><Trails/></group>
      <Suspense fallback={null}>
        <group name="vegetation"><Vegetation/></group>
        <group name="waterside"><Waterside/></group>
        <group name="avatar">{welcome&&<Avatar/>}</group>
        <Ready onCompiled={finishCompile}/>
      </Suspense>
    </group>
    {showDetail&&heroReady&&<Suspense fallback={null}>
      <group ref={detail} name="detail" visible={detailReady}>
        <group name="workshop"><Workshop/></group>
        <group name="city"><City/></group>
        <group name="stadium"><Stadium/></group>
        <group name="picnic"><Picnic/></group>
        <group name="home"><Home/></group>
        <group name="wildlife"><DestinationDetail id="nature"><WoodlandDeer/></DestinationDetail>`n    <DestinationDetail id="nature"><RiversideRobin/></DestinationDetail></group>
        <group name="markers"><Markers terrain={terrain}/></group>
      </group>
      <DetailReady group={detail} onCompiled={finishDetail}/>
      <FrameGate active={showDetail&&detailReady&&!ready} onLower={onLower} onSettled={settleDetail}/>
    </Suspense>}
    <group name="loading-clouds"><LoadingClouds/></group>
  </>;
}
export function World(){
  const reduced=useReducedMotion();
  const flight=useExperience(s=>s.mode==='flight');
  const mobile=window.matchMedia('(max-width: 800px)').matches;
  const memory=(navigator as unknown as {deviceMemory?:number}).deviceMemory??8;
  const cores=navigator.hardwareConcurrency||8;
  const baseDpr=Math.min(window.devicePixelRatio||1,memory<=4||cores<=4?1:mobile?1.15:1.5);
  const [renderDpr,setRenderDpr]=useState(baseDpr);
  const [overviewDpr,setOverviewDpr]=useState(Math.min(baseDpr,1));
  const dprRef=useRef(baseDpr);
  const applyDpr=useCallback((value:number)=>{dprRef.current=value;setRenderDpr(value)},[]);
  const lowerDpr=useCallback(()=>{
    const next=Math.max(.4,Math.round((dprRef.current-.15)*100)/100);
    if(next<dprRef.current)applyDpr(next);
  },[applyDpr]);
  const lowerOverview=useCallback(()=>{
    const next=Math.max(.4,Math.round((dprRef.current-.15)*100)/100);
    if(next<dprRef.current){setOverviewDpr(next);applyDpr(next)}
  },[applyDpr]);
  return <Canvas shadows="soft" dpr={renderDpr} frameloop={reduced&&!flight?'demand':'always'} gl={{antialias:true,alpha:false,powerPreference:'high-performance'}} camera={{position:poses.welcome.position,fov:42,near:.2,far:720}} onCreated={({gl})=>{gl.toneMapping=THREE.ACESFilmicToneMapping;gl.toneMappingExposure=1.05;gl.outputColorSpace=THREE.SRGBColorSpace;gl.shadowMap.autoUpdate=false}}>
    <Wind/><CameraRig/><ContextWatcher/><FrameMetrics/><AdaptiveQuality dpr={renderDpr} onLower={lowerDpr}/><ViewDpr baseDpr={baseDpr} overviewDpr={overviewDpr} onDpr={applyDpr}/><Scene onLower={lowerOverview}/>
  </Canvas>;
}
