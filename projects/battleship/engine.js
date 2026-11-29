// Joint fleet inference. Equal-length ships are labeled internally; their constant
// permutation multiplicity cancels from probabilities under the uniform prior.
export const bit = i => 1n << BigInt(i);
const placementCache=new Map();
const pop32=n=>{n-=n>>>1&0x55555555;n=(n&0x33333333)+(n>>>2&0x33333333);return ((n+(n>>>4)&0x0f0f0f0f)*0x01010101)>>>24;};
export function placements(size, length) {
  const key=size+":"+length;if(placementCache.has(key))return placementCache.get(key);
  const out = [];
  for (let r=0;r<size;r++) for(let c=0;c<size;c++) for(const [dr,dc] of (length===1?[[0,1]]:[[0,1],[1,0]])) {
    if(r+dr*(length-1)>=size || c+dc*(length-1)>=size) continue;
    const cells=Array.from({length},(_,k)=>(r+dr*k)*size+c+dc*k);
    let mask=0n, halo=0n;
    for(const i of cells) {mask |= bit(i); const y=Math.floor(i/size),x=i%size;
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) if(y+dy>=0&&y+dy<size&&x+dx>=0&&x+dx<size) halo |= bit((y+dy)*size+x+dx);
    }
    const words=Array.from({length:5},(_,k)=>Number(mask>>BigInt(k*32)&0xffffffffn)),blocks=Array.from({length:5},(_,k)=>Number(halo>>BigInt(k*32)&0xffffffffn));
    Object.freeze(cells);Object.freeze(words);Object.freeze(blocks);out.push(Object.freeze({cells,mask,halo,words,blocks}));
  }
  Object.freeze(out);placementCache.set(key,out);return out;
}
export function prepare(config) {
  const {size,fleet,board,sunk=[],noTouch=false}=config;
  if(!Number.isInteger(size)||size<2||size>12||board.length!==size*size||board.some(v=>![0,1,2,3].includes(v))) throw Error('Invalid board.');
  if(!fleet.length||fleet.length>20||fleet.some(n=>!Number.isInteger(n)||n<1||n>size)||fleet.reduce((a,b)=>a+b,0)>size*size) throw Error('Choose a fleet of 1–20 ships that fits on the board.');
  let misses=0n,hits=0n,fixed=0n,blocked=0n; const remaining=[...fleet];
  board.forEach((v,i)=>{if(v===1)misses|=bit(i);if(v===2)hits|=bit(i);});
  for(const cells of sunk) {
    const at=remaining.indexOf(cells.length);
    const p=placements(size,cells.length).find(p=>p.cells.length===cells.length&&p.cells.every(i=>cells.includes(i)));
    if(at<0||!p||p.cells.some(i=>board[i]!==3)||(p.mask & (noTouch?blocked:fixed))) throw Error('Sunk ships must be straight, separate ships matching your fleet.');
    fixed|=p.mask; blocked|=p.halo;remaining.splice(at,1);
  }
  if(board.some((v,i)=>v===3&&!(fixed&bit(i))))throw Error('Every sunk square must belong to a confirmed ship.');
  const ships=remaining.map(length=>({length,list:placements(size,length).filter(p=>!(p.mask & (misses|(noTouch?blocked:fixed)))&&(p.mask&~hits)!==0n&&(!noTouch||!(p.halo&hits&~p.mask)))})).sort((a,b)=>a.list.length-b.list.length);
  if(ships.some(s=>!s.list.length))throw Error('No ship configuration matches this board. Check misses, sunk ships, and fleet settings.');
  if(hits&&ships.length&&ships.every(s=>s.length===1))throw Error('Only length-one ships remain. Each hit sinks one: mark those squares with Hit & sunk.');
  const unions=Array(ships.length+1).fill(0n);
  for(let i=ships.length-1;i>=0;i--)unions[i]=unions[i+1]|ships[i].list.reduce((a,p)=>a|p.mask,0n);
  let forcedMask=0n;
  for(let i=0;i<board.length;i++)if(board[i]===2){let common=null;const b=bit(i);for(const ship of ships)for(const p of ship.list)if(p.mask&b)common=common===null?p.mask:common&p.mask;
    if(common===null)throw Error('No valid fleet can cover every hit. Check Hit versus Hit & sunk.');forcedMask|=common;
  }
  const forced=board.flatMap((v,i)=>v===0&&(forcedMask&bit(i))?[i]:[]);
  return {size,board,ships,hits,fixed,noTouch,unions,forced};
}
function accumulator(size,rng,limit=4000) {
  let maxLog=-Infinity,sum=0,sum2=0,count=0;const locations=new Map(),pool=[];
  return {add(selected,logWeight){
    if(logWeight>maxLog){const f=Math.exp(maxLog-logWeight);sum*=f;sum2*=f*f;for(const [p,w] of locations)locations.set(p,w*f);maxLog=logWeight;}
    const w=Math.exp(logWeight-maxLog);sum+=w;sum2+=w*w;count++;
    for(const p of selected)locations.set(p,(locations.get(p)||0)+w);
    const index=pool.length<limit?pool.length:Math.floor(rng()*count);
    // Build the occupancy mask only for particles actually retained.
    if(index<limit){let mask=0n;for(const p of selected)mask|=p.mask;pool[index]={mask,logWeight};}
  },result(){const freq=Array(size*size).fill(0);for(const [p,w] of locations)for(const i of p.cells)freq[i]+=w;return {probabilities:freq.map(v=>sum?v/sum:0),count,ess:sum2?sum*sum/sum2:0,pool};}};
}
export function infer(config,options={}) {
  if(!Number.isFinite(options.hitGuidance??8)||(options.hitGuidance??8)<0||(options.hitGuidance??8)>1e6)throw Error('Sampling guidance must be finite and between 0 and 1000000.');
  const start=performance.now(),model=prepare(config),{ships,hits,noTouch,unions}=model;
  const rng=options.rng??Math.random;
  if(!noTouch&&ships.length&&ships.every(s=>s.length===1))return singletonInference(config,model,rng,start);
  const totalMs=options.timeMs??2300,exactMs=options.exactMs??Math.min(300,totalMs*.2),maxNodes=options.maxNodes??100000;
  let nodes=0,interrupted=false; const chosen=[],indices=[];
  const previous=ships.map((s,i)=>ships.findLastIndex((other,j)=>j<i&&other.length===s.length));
  let multiplicity=1n;const groups=new Map();for(const ship of ships){const n=(groups.get(ship.length)||0)+1;groups.set(ship.length,n);multiplicity*=BigInt(n);}let acc=accumulator(config.size,rng);
  function visit(depth,occupied,forbidden){
    if(++nodes>maxNodes||(nodes%128===0&&performance.now()-start>exactMs)){interrupted=true;return;}
    if(hits & ~(occupied|unions[depth]))return;
    if(depth===ships.length){if(!(hits&~occupied))acc.add(chosen,0);return;}
    const list=ships[depth].list,first=previous[depth]<0?0:indices[previous[depth]]+1;
    for(let index=first;index<list.length;index++){const p=list[index];if(p.mask&forbidden)continue;indices[depth]=index;chosen.push(p);visit(depth+1,occupied|p.mask,forbidden|(noTouch?p.halo:p.mask));chosen.pop();if(interrupted)return;}
  }
  visit(0,0n,0n);
  let attempts=0;
  if(interrupted){
    // Never use a truncated DFS prefix as a probability sample.
    acc=accumulator(config.size,rng);
    const deadline=start+totalMs,maxAttempts=options.maxAttempts??1000000;
    const hitWords=Array.from({length:5},(_,k)=>Number(hits>>BigInt(k*32)&0xffffffffn));
    const capacity=Array(ships.length+1).fill(0);for(let d=ships.length-1;d>=0;d--)capacity[d]=capacity[d+1]+ships[d].length;
    // Keep public cached data immutable without using frozen arrays in hot loops.
    const proposalShips=ships.map(s=>s.list.map(p=>({placement:p,words:[...p.words],blocks:[...p.blocks]})));
    const candidateIds=ships.map(s=>new Int32Array(s.list.length)),candidateScores=ships.map(s=>new Float64Array(s.list.length));
    const missing=new Uint32Array(5),forbidden=new Uint32Array(5),guide=options.hitGuidance??8;
    while(attempts<maxAttempts&&(attempts%32!==0||performance.now()<deadline)){
      attempts++;missing.set(hitWords);forbidden.fill(0);let missingCount=hitWords.reduce((n,w)=>n+pop32(w),0),logWeight=0,valid=true;chosen.length=0;
      for(let d=0;d<ships.length;d++){
        const list=proposalShips[d],ids=candidateIds[d],scores=candidateScores[d];let count=0,totalScore=0;
        for(let j=0;j<list.length;j++){
          const w=list[j].words;
          if((w[0]&forbidden[0])||(w[1]&forbidden[1])||(w[2]&forbidden[2])||(w[3]&forbidden[3])||(w[4]&forbidden[4]))continue;
          let gain=0;if(missingCount)for(let k=0;k<5;k++)gain+=pop32(w[k]&missing[k]);
          if(missingCount-gain>capacity[d+1])continue;
          const score=1+guide*gain;ids[count]=j;scores[count++]=score;totalScore+=score;
        }
        if(!count){valid=false;break;}
        let at=0,pick=rng()*totalScore;while(at<count-1&&pick>=scores[at])pick-=scores[at++];
        const entry=list[ids[at]],p=entry.placement,w=entry.words,block=noTouch?entry.blocks:w;
        // Correct the guided sequential proposal, including all constraints.
        logWeight+=Math.log(totalScore/scores[at]);chosen.push(p);
        for(let k=0;k<5;k++){missingCount-=pop32(missing[k]&w[k]);missing[k]&=~w[k];forbidden[k]|=block[k];}
      }
      if(valid&&!missingCount)acc.add(chosen,logWeight);
    }
  }

  const result=acc.result();
  result.probabilities=result.probabilities.map((p,i)=>config.board[i]===2?1:Math.max(0,Math.min(1,p)));
  if(!result.count){if(!interrupted)throw Error('No valid fleet exists for these observations. Undo a mark or check the fleet.');throw Error('No valid samples found in this time budget. Try a longer calculation or check your marks. This does not prove the board is impossible.');}
  for(const i of model.forced)result.probabilities[i]=1;
  let max=0;result.probabilities.forEach((p,i)=>{if(config.board[i]===0)max=Math.max(max,p);});
  const best=result.probabilities.flatMap((p,i)=>config.board[i]===0&&p>0&&Math.abs(p-max)<1e-12?[i]:[]);
  const poolComplete=!interrupted&&result.count<=result.pool.length;
  if(!interrupted){result.exactCount=(BigInt(result.count)*multiplicity).toString();result.count=Number(result.exactCount);result.ess=null;}
  return {...result,best,forced:model.forced,poolComplete,exact:!interrupted,nodes,attempts,elapsedMs:performance.now()-start};
}
// Typed occupancy arrays and incremental counts avoid BigInt work in rollouts.
// Common random trials compare all candidates against the same hidden fleet.
export function recommend(config,result,options={}) {
  if(result.analyticPlan)return result.analyticPlan;
  const rng=options.rng??Math.random,start=performance.now(),budget=options.timeMs??550,pool=result.pool;
  if(!pool.length)return null;
  const maxLog=Math.max(...pool.map(p=>p.logWeight)),weights=pool.map(p=>Math.exp(p.logWeight-maxLog)),total=weights.reduce((a,b)=>a+b,0);
  const panel=[],panelSize=Math.min(options.panelSize??800,pool.length),offset=rng()*total/panelSize;let j=0,cumulative=weights[0];
  const unknown=config.board.flatMap((v,i)=>v===0?[i]:[]),n=unknown.length;
  for(let k=0;k<panelSize;k++){const target=offset+k*total/panelSize;while(cumulative<=target&&j<pool.length-1)cumulative+=weights[++j];const mask=pool[j].mask,cells=[];for(let a=0;a<n;a++)if(mask&bit(unknown[a]))cells.push(a);panel.push(cells);}
  const occupancy=new Uint8Array(panelSize*n),initial=new Int32Array(n);
  panel.forEach((cells,k)=>cells.forEach(a=>{occupancy[k*n+a]=1;initial[a]++;}));
  if(!panel.some(c=>c.length))return null;
  const ranked=unknown.map((cell,a)=>a).filter(a=>result.probabilities[unknown[a]]>0).sort((a,b)=>result.probabilities[unknown[b]]-result.probabilities[unknown[a]]);
  const candidates=ranked.slice(0,4);
  for(let quadrant=0;quadrant<4;quadrant++){const a=ranked.find(a=>{const cell=unknown[a],r=Math.floor(cell/config.size),c=cell%config.size;return (r>=config.size/2?2:0)+(c>=config.size/2?1:0)===quadrant;});if(a!==undefined&&!candidates.includes(a))candidates.push(a);}
  const sums=new Float64Array(candidates.length),deltaSums=new Float64Array(candidates.length),deltaSquares=new Float64Array(candidates.length);let rounds=0;
  const baseline=candidates.indexOf(ranked[0]),live=new Int32Array(panelSize),counts=new Int32Array(n),tried=new Uint8Array(n),costs=new Float64Array(candidates.length);
  outer:for(;rounds<(options.rounds??256);rounds++){
    const truth=Math.floor(rng()*panelSize),target=panel[truth].length;
    for(let c=0;c<candidates.length;c++){
      if(performance.now()-start>budget)break outer;
      counts.set(initial);tried.fill(0);for(let k=0;k<panelSize;k++)live[k]=k;let size=panelSize,hits=0,cost=0,shot=candidates[c];
      while(hits<target&&cost<n){
        cost++;tried[shot]=1;const hit=occupancy[truth*n+shot];hits+=hit;
        if(hits===target)break;
        let write=0;for(let k=0;k<size;k++){const index=live[k];if(occupancy[index*n+shot]===hit)live[write++]=index;else for(const a of panel[index])counts[a]--;}
        size=write;let score=-1,prior=-1;
        for(let a=0;a<n;a++)if(!tried[a]&&(counts[a]>score||(counts[a]===score&&result.probabilities[unknown[a]]>prior))){score=counts[a];prior=result.probabilities[unknown[a]];shot=a;}
      }costs[c]=cost;
    }
    for(let c=0;c<candidates.length;c++){sums[c]+=costs[c];const delta=costs[c]-costs[baseline];deltaSums[c]+=delta;deltaSquares[c]+=delta*delta;}
  }
  if(!rounds)return null;
  const scores=candidates.map((a,c)=>({cell:unknown[a],shots:sums[c]/rounds})).sort((a,b)=>a.shots-b.shots);
  // Compare paired completion costs. The default conservative mode requires a
  // two-standard-error improvement over the highest-probability baseline.
  let best=baseline;
  for(let c=0;c<candidates.length;c++)if(c!==baseline&&rounds>1){const mean=deltaSums[c]/rounds,variance=Math.max(0,(deltaSquares[c]-rounds*mean*mean)/(rounds-1)),margin=(options.conservative===false?0:2)*Math.sqrt(variance/rounds);if(mean+margin<0&&(best===baseline||sums[c]<sums[best]))best=c;}
  return {cell:unknown[candidates[best]],scores,rounds,panelSize,elapsedMs:performance.now()-start};
}
// Exact binary-feedback endgame planning. Returns null if time or state limits
// prevent a complete proof, rather than returning a partial optimum.
export function exactEndgame(config,result,options={}) {
  if(result.exact&&result.analyticPlan)return result.analyticPlan;
  const unknown=config.board.flatMap((v,i)=>v===0&&result.probabilities[i]>0?[i]:[]);
  if(!result.exact||!(result.poolComplete??result.count<=result.pool.length)||unknown.length>18||!unknown.length)return null;
  const start=performance.now(),budget=options.timeMs??180,memo=new Map();let nodes=0;
  const masks=result.pool.map(p=>unknown.reduce((m,i,j)=>p.mask&bit(i)?m|(1<<j):m,0));
  const pop=n=>{let c=0;while(n){n&=n-1;c++;}return c;},needed=pop(masks[0]);
  if(!needed)return null;
  function value(live,tried,hitMask){
    if(pop(hitMask)===needed)return 0;
    if(++nodes%64===0&&performance.now()-start>budget)throw Error('budget');
    const key=tried+':'+hitMask;if(memo.has(key))return memo.get(key);
    let best=Infinity;
    for(let a=0;a<unknown.length;a++){
      const b=1<<a;if(tried&b)continue;const yes=[],no=[];
      for(const index of live)(masks[index]&b?yes:no).push(index);
      if(!yes.length)continue;
      if(!no.length){const cost=1+value(yes,tried|b,hitMask|b);memo.set(key,cost);return cost;}
      const cost=1+(yes.length*value(yes,tried|b,hitMask|b)+(no.length?no.length*value(no,tried|b,hitMask):0))/live.length;
      best=Math.min(best,cost);
    }memo.set(key,best);return best;
  }
  try{const live=masks.map((_,i)=>i),scores=unknown.map((cell,a)=>{const b=1<<a,yes=live.filter(i=>masks[i]&b),no=live.filter(i=>!(masks[i]&b));return {cell,shots:1+(yes.length*value(yes,b,b)+(no.length?no.length*value(no,b,0):0))/live.length};}).sort((a,b)=>a.shots-b.shots);
    return {cell:scores[0].cell,scores,exact:true,nodes,elapsedMs:performance.now()-start};
  }catch{return null;}
}
// Independent placement rejection gives uniform legal labeled fleets, unlike
// sequentially selecting only compatible placements.
export function randomFleet(config,options={}) {
  const rng=options.rng??Math.random,lists=config.fleet.map(n=>placements(config.size,n)),start=performance.now();
  for(let attempt=0;attempt<(options.maxAttempts??200000);attempt++){
    if(performance.now()-start>(options.timeMs??800))break;
    let forbidden=0n;const chosen=[];let valid=true;
    for(const list of lists){const p=list[Math.floor(rng()*list.length)];if(!p||p.mask&forbidden){valid=false;break;}chosen.push([...p.cells]);forbidden|=config.noTouch?p.halo:p.mask;}
    if(valid)return chosen;
  }
  throw Error('Could not generate a uniform practice fleet in the time limit. Reduce fleet density or allow ships to touch.');
}

// With only non-touch-restricted single-cell ships, conditioning on hits leaves
// a uniform subset of unknown cells. Compute marginals and shot cost directly.
function singletonInference(config,model,rng,start){
  const required=model.board.flatMap((v,i)=>v===2?[i]:[]),available=model.ships[0].list.map(p=>p.cells[0]).filter(i=>model.board[i]===0),k=model.ships.length-required.length;
  if(k<0||k>available.length)throw Error('No valid fleet exists for these observations. Undo a mark or check the fleet.');
  const probabilities=Array(config.size**2).fill(0);required.forEach(i=>probabilities[i]=1);available.forEach(i=>probabilities[i]=k/available.length);
  let combinationCount=1n;for(let j=1;j<=k;j++)combinationCount=combinationCount*BigInt(available.length-j+1)/BigInt(j);
  const combinations=Number(combinationCount);let multiplicity=1n;for(let j=2;j<=model.ships.length;j++)multiplicity*=BigInt(j);
  const exactCount=(combinationCount*multiplicity).toString();
  const pool=[];let requiredMask=required.reduce((m,i)=>m|bit(i),0n);
  if(combinations<=4000){function visit(at,left,mask){if(!left){pool.push({mask,logWeight:0});return;}for(let j=at;j<=available.length-left;j++)visit(j+1,left-1,mask|bit(available[j]));}visit(0,k,requiredMask);}
  else for(let n=0;n<2000;n++){const cells=[...available];let mask=requiredMask;for(let j=0;j<k;j++){const index=j+Math.floor(rng()*(cells.length-j));[cells[j],cells[index]]=[cells[index],cells[j]];mask|=bit(cells[j]);}pool.push({mask,logWeight:0});}
  const best=k?available:[],shots=k*(available.length+1)/(k+1);
  return {probabilities,count:Number(exactCount),exactCount,ess:null,pool,poolComplete:combinations<=4000,best,exact:true,analytic:true,nodes:0,attempts:0,elapsedMs:performance.now()-start,
    analyticPlan:best.length?{cell:best[0],scores:best.map(cell=>({cell,shots})),exact:true,analytic:true,elapsedMs:0}:null};
}

// Final-hit entry: complete a sunk footprint from previously recorded hits.
// Return every locally valid interpretation; never silently choose an ambiguous one.
export function sunkOptions(config,cell){
  if(!Number.isInteger(cell)||cell<0||cell>=config.board.length||![0,2].includes(config.board[cell]))return [];
  const remaining=[...config.fleet];for(const ship of config.sunk??[]){const at=remaining.indexOf(ship.length);if(at>=0)remaining.splice(at,1);}
  const options=[];
  for(const length of [...new Set(remaining)].sort((a,b)=>b-a))for(const p of placements(config.size,length)){
    if(!p.cells.includes(cell)||p.cells.some(i=>i!==cell&&config.board[i]!==2))continue;
    const next={...config,board:[...config.board],sunk:[...(config.sunk??[]),[...p.cells]]};p.cells.forEach(i=>next.board[i]=3);
    try{prepare(next);options.push({length,cells:[...p.cells]});}catch{/* Incompatible partial footprints are not offered. */}
  }return options;
}
