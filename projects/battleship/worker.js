import {infer,recommend,exactEndgame} from './engine.js';
self.onmessage=({data})=>{
  try{
    const start=performance.now(),budget=data.timeMs??3000;
    const inferenceBudget=data.planning?Math.max(100,budget-Math.min(500,budget*.4)):budget;
    const result=infer(data.config,{timeMs:inferenceBudget});
    self.postMessage({type:'probabilities',id:data.id,result:{...result,pool:undefined}});
    let plan=null;
    if(data.planning){
      plan=result.forced?.length?{cell:result.forced[0],forced:true,scores:[]}:exactEndgame(data.config,result,{timeMs:Math.max(1,Math.min(160,(budget-(performance.now()-start))*.35))});
      if(!plan)plan=recommend(data.config,result,{timeMs:Math.max(1,budget-(performance.now()-start))});
    }
    self.postMessage({type:'complete',id:data.id,plan});
  }catch(error){self.postMessage({type:'error',id:data.id,error:error.message});}
};
