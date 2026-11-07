import {useMemo,useRef} from 'react';
import {useFrame} from '@react-three/fiber';
import {Color,MathUtils,Vector2,Vector3,type Mesh} from 'three';
import {useExperience} from '../store';
import {useReducedMotion} from './motion';

const vertex=`
  varying vec2 screen;
  void main(){
    screen=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }
`;

const fragment=`
  varying vec2 screen;
  uniform vec2 center;
  uniform vec2 extent;
  uniform float time;
  uniform float opening;
  uniform vec3 light;
  uniform vec3 shade;

  float hash(vec2 p){
    return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);
  }
  float noise(vec2 p){
    vec2 cell=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(cell),hash(cell+vec2(1,0)),f.x),
      mix(hash(cell+vec2(0,1)),hash(cell+vec2(1,1)),f.x),f.y);
  }
  float bank(vec2 p){
    float shape=noise(p*3.2)*.27+noise(p*7.1+4.)*.1;
    return 1.-smoothstep(.62,1.16,length(p)+shape-.18);
  }
  void main(){
    vec2 p=(screen-center)/extent;
    float windward=smoothstep(0.,.92,opening);
    float leeward=smoothstep(.12,1.,opening);
    float a=bank(p+vec2(.35+windward*1.34,-.05-windward*.28)+vec2(sin(time*.45)*.1,0.));
    float b=bank(p*vec2(.92,1.12)-vec2(.34+leeward*1.62,.04+leeward*.52)+vec2(0.,cos(time*.38)*.08));
    a*=1.-smoothstep(.27,.94,opening);
    b*=1.-smoothstep(.39,1.,opening);
    float cover=1.-(1.-a)*(1.-b);
    float folds=noise(p*3.1+vec2(time*.09,5.))*.7+noise(p*6.3-2.)*.3;
    float lightness=smoothstep(-.5,.78,p.y*.55+folds-.2);
    vec3 color=mix(shade,light,.24+lightness*.76);
    gl_FragColor=vec4(color,cover*.66);
    #include <colorspace_fragment>
  }
`;

export function LoadingClouds(){
  const mesh=useRef<Mesh>(null);
  const releaseTime=useRef<number|null>(null);
  const reduced=useReducedMotion();
  const uniforms=useMemo(()=>({
    center:{value:new Vector2(.5,.5)},extent:{value:new Vector2(.5,.4)},
    time:{value:0},opening:{value:0},
    light:{value:new Color('#fff6e4')},shade:{value:new Color('#b7c7c7')},
  }),[]);
  const projected=useMemo(()=>new Vector3(),[]);

  useFrame(({camera,clock,size},delta)=>{
    if(!mesh.current)return;
    const {ready,mode}=useExperience.getState();
    if(ready){
      releaseTime.current??=clock.elapsedTime;
      uniforms.opening.value=reduced?1:Math.min(1,(clock.elapsedTime-releaseTime.current)/1.5);
    }else{
      releaseTime.current=null;
      uniforms.opening.value=0;
    }
    mesh.current.visible=uniforms.opening.value<1;
    if(!mesh.current.visible)return;
    // A delayed frame pauses the orbit briefly instead of jumping it ahead.
    uniforms.time.value=reduced?0:uniforms.time.value+Math.min(delta,.05);
    camera.updateMatrixWorld();
    const wide=mode==='welcome'||mode==='overview';
    if(wide){
      projected.set(0,4,0).project(camera);
      uniforms.center.value.set(MathUtils.clamp((projected.x+1)/2,.2,.8),MathUtils.clamp((projected.y+1)/2,.32,.75));
    }
    const portrait=size.width<size.height;
    uniforms.extent.value.set(portrait?.47:.34,wide?(portrait?.15:.22):.38);
  });

  return <mesh ref={mesh} renderOrder={100} frustumCulled={false}>
    <planeGeometry args={[2,2]}/>
    <shaderMaterial uniforms={uniforms} vertexShader={vertex} fragmentShader={fragment} transparent depthTest={false} depthWrite={false}/>
  </mesh>;
}
