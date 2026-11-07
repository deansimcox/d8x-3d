import {Html} from '@react-three/drei';
import {AnimatePresence,motion,useReducedMotion} from 'motion/react';
import {useExperience} from '../store';
import {mountainSummit} from './terrain';

const beaconPosition:[number,number,number]=[mountainSummit.x,mountainSummit.y+3.2,mountainSummit.z];

export function SummitBeacon(){
  const ready=useExperience(state=>state.ready);
  const reduced=useReducedMotion();
  return <Html position={beaconPosition} center zIndexRange={[7,7]} style={{pointerEvents:'none'}}>
    <AnimatePresence>
      {!ready&&<motion.div
        className="summit-beacon"
        aria-hidden="true"
        initial={false}
        animate={{opacity:1}}
        exit={{opacity:0,scale:1.18,transition:{duration:.45,ease:'easeOut'}}}
      >
        <motion.span
          className="beacon-halo"
          animate={reduced?undefined:{scale:[1,1.16,1],opacity:[.55,.9,.55]}}
          transition={{duration:2.6,repeat:Infinity,ease:'easeInOut'}}
        />
        <motion.span
          className="beacon-orbit"
          animate={reduced?undefined:{rotate:360}}
          transition={{duration:3.8,repeat:Infinity,ease:'linear'}}
        >
          <span className="beacon-spark"/>
        </motion.span>
        <motion.span
          className="beacon-star"
          animate={reduced?undefined:{rotate:[45,45,135,45],scale:[1,1.12,1]}}
          transition={{duration:3.2,repeat:Infinity,ease:'easeInOut'}}
        />
        <motion.span
          className="beacon-twinkle"
          animate={reduced?undefined:{opacity:[0,.85,0],scale:[.6,1.25,.6]}}
          transition={{duration:2.2,repeat:Infinity,ease:'easeInOut',delay:.7}}
        />
      </motion.div>}
    </AnimatePresence>
  </Html>;
}
