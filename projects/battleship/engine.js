// Joint fleet inference. Equal-length ships are labeled internally; their constant
// permutation multiplicity cancels from probabilities under the uniform prior.
export const bit = i => 1n << BigInt(i);
export function placements(size, length) {
  const out = [];
  for (let r=0;r<size;r++) for(let c=0;c<size;c++) for(const [dr,dc] of (length===1?[[0,1]]:[[0,1],[1,0]])) {
    if(r+dr*(length-1)>=size || c+dc*(length-1)>=size) continue;
    const cells=Array.from({length},(_,k)=>(r+dr*k)*size+c+dc*k);
    let mask=0n, halo=0n;
    for(const i of cells) {mask |= bit(i); const y=Math.floor(i/size),x=i%size;
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) if(y+dy>=0&&y+dy<size&&x+dx>=0&&x+dx<size) halo |= bit((y+dy)*size+x+dx);
    }
    out.push({cells,mask,halo});
  }
  return out;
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
  const ships=remaining.map(length=>({length,list:placements(size,length).filter(p=>!(p.mask & (misses|(noTouch?blocked:fixed))))})).sort((a,b)=>a.list.length-b.list.length);
  if(ships.some(s=>!s.list.length))throw Error('No ship configuration matches this board. Check misses, sunk ships, and fleet settings.');
  const unions=Array(ships.length+1).fill(0n);
  for(let i=ships.length-1;i>=0;i--)unions[i]=unions[i+1]|ships[i].list.reduce((a,p)=>a|p.mask,0n);
  return {size,board,ships,hits,fixed,noTouch,unions};
}
function accumulator(size,rng,limit=4000) {
  let maxLog=-Infinity,sum=0,sum2=0,count=0;const freq=Array(size*size).fill(0),pool=[];
  return {add(selected,logWeight){
    if(logWeight>maxLog){const f=Math.exp(maxLog-logWeight);sum*=f;sum2*=f*f;for(let i=0;i<freq.length;i++)freq[i]*=f;maxLog=logWeight;}
    const w=Math.exp(logWeight-maxLog);sum+=w;sum2+=w*w;count++;
    let mask=0n;for(const p of selected){mask|=p.mask;for(const i of p.cells)freq[i]+=w;}
    const item={mask,logWeight}; if(pool.length<limit)pool.push(item);else{const j=Math.floor(rng()*count);if(j<limit)pool[j]=item;}
  },result(){return {probabilities:freq.map(v=>sum?v/sum:0),count,ess:sum2?sum*sum/sum2:0,pool};}};
}
export function infer(config,options={}) {
  const start=performance.now(),model=prepare(config),{ships,hits,noTouch,unions}=model;
  const rng=options.rng??Math.random,totalMs=options.timeMs??2300,exactMs=options.exactMs??Math.min(300,totalMs*.2),maxNodes=options.maxNodes??100000;
  let nodes=0,interrupted=false; const chosen=[];let acc=accumulator(config.size,rng);
  function visit(depth,occupied,forbidden){
    if(++nodes>maxNodes||(nodes%128===0&&performance.now()-start>exactMs)){interrupted=true;return;}
    if(hits & ~(occupied|unions[depth]))return;
    if(depth===ships.length){if(!(hits&~occupied))acc.add(chosen,0);return;}
    for(const p of ships[depth].list){if(p.mask&forbidden)continue;chosen.push(p);visit(depth+1,occupied|p.mask,forbidden|(noTouch?p.halo:p.mask));chosen.pop();if(interrupted)return;}
  }
  visit(0,0n,0n);
  let attempts=0;
  if(interrupted){
    // Never use a truncated DFS prefix as a probability sample.
    acc=accumulator(config.size,rng);
    const deadline=start+totalMs,maxAttempts=options.maxAttempts??1000000;
    while(attempts<maxAttempts&&performance.now()<deadline){
      attempts++;let occupied=0n,forbidden=0n,logWeight=0,valid=true;chosen.length=0;
      for(let d=0;d<ships.length;d++){
        const choices=ships[d].list.filter(p=>!(p.mask&forbidden));
        if(!choices.length){valid=false;break;}
        // Proposal q(C)=product(1/available placements). Weight 1/q(C).
        logWeight+=Math.log(choices.length);const p=choices[Math.floor(rng()*choices.length)];chosen.push(p);occupied|=p.mask;forbidden|=noTouch?p.halo:p.mask;
        if(hits&~(occupied|unions[d+1])){valid=false;break;}
      }
      if(valid&&!(hits&~occupied))acc.add(chosen,logWeight);
    }
  }
  const result=acc.result();
  if(!result.count){if(!interrupted)throw Error('No valid fleet exists for these observations. Undo a mark or check the fleet.');throw Error('No valid samples found in this time budget. Try a longer calculation or check your marks. This does not prove the board is impossible.');}
  let max=0;result.probabilities.forEach((p,i)=>{if(config.board[i]===0)max=Math.max(max,p);});
  const best=result.probabilities.flatMap((p,i)=>config.board[i]===0&&p>0&&Math.abs(p-max)<1e-12?[i]:[]);
  return {...result,best,exact:!interrupted,nodes,attempts,elapsedMs:performance.now()-start};
}
// Greedy posterior rollouts on a finite, weighted posterior panel. All simulated
// actions depend on feedback, never on the true fleet's hidden coordinates.
export function recommend(config,result,options={}) {
  const rng=options.rng??Math.random,start=performance.now(),budget=options.timeMs??550;
  const pool=result.pool;if(!pool.length)return null;
  const maxLog=Math.max(...pool.map(p=>p.logWeight)),weights=pool.map(p=>Math.exp(p.logWeight-maxLog)),total=weights.reduce((a,b)=>a+b,0);
  const panel=[];let j=0,cumulative=weights[0];const panelSize=Math.min(options.panelSize??100,pool.length),offset=rng()*total/panelSize;
  for(let k=0;k<panelSize;k++){const target=offset+k*total/panelSize;while(cumulative<target&&j<pool.length-1)cumulative+=weights[++j];panel.push(pool[j].mask);}
  const unknown=config.board.flatMap((v,i)=>v===0?[i]:[]),targets=panel.map(m=>unknown.reduce((s,i)=>s+Number(!!(m&bit(i))),0));
  if(!targets.some(Boolean))return null;
  const ranked=unknown.filter(i=>result.probabilities[i]>0).sort((a,b)=>result.probabilities[b]-result.probabilities[a]);
  // Include a lower-probability, informative shot so recommendations aren't
  // restricted entirely to greedy choices.
  const informative=[...ranked].sort((a,b)=>Math.abs(result.probabilities[a]-.5)-Math.abs(result.probabilities[b]-.5));
  const candidates=[...new Set([...ranked.slice(0,5),...informative.slice(0,2)])],sums=candidates.map(()=>0);let rounds=0;
  outer:for(;rounds<(options.rounds??100);rounds++){
    const truthIndex=Math.floor(rng()*panel.length),truth=panel[truthIndex],costs=[];
    for(const first of candidates){
      if(performance.now()-start>budget)break outer;
      let live=panel,available=[...unknown],shot=first,hitCount=0,cost=0;
      while(hitCount<targets[truthIndex]&&available.length){
        cost++;const b=bit(shot),hit=!!(truth&b);if(hit)hitCount++;
        live=live.filter(m=>!!(m&b)===hit);available=available.filter(i=>i!==shot);
        if(hitCount===targets[truthIndex])break;
        let score=-1;
        for(const i of available){const ib=bit(i);let n=0;for(const m of live)if(m&ib)n++;if(n>score){score=n;shot=i;}}
      }
      costs.push(cost);
    }
    costs.forEach((v,i)=>sums[i]+=v);
  }
  if(!rounds)return null;
  const scores=candidates.map((cell,i)=>({cell,shots:sums[i]/rounds})).sort((a,b)=>a.shots-b.shots);
  return {cell:scores[0].cell,scores,rounds,panelSize,elapsedMs:performance.now()-start};
}
// Exact binary-feedback endgame planning. Returns null if time or state limits
// prevent a complete proof, rather than returning a partial optimum.
export function exactEndgame(config,result,options={}) {
  const unknown=config.board.flatMap((v,i)=>v===0&&result.probabilities[i]>0?[i]:[]);
  if(!result.exact||result.count>result.pool.length||unknown.length>12||!unknown.length)return null;
  const start=performance.now(),budget=options.timeMs??180,memo=new Map();let nodes=0;
  const masks=result.pool.map(p=>unknown.reduce((m,i,j)=>p.mask&bit(i)?m|(1<<j):m,0));
  const pop=n=>{let c=0;while(n){n&=n-1;c++;}return c;},needed=pop(masks[0]);
  if(!needed)return null;
  function value(live,tried,hits){
    if(hits===needed)return 0;
    if(++nodes%64===0&&performance.now()-start>budget)throw Error('budget');
    const key=tried+':'+live.join(',');if(memo.has(key))return memo.get(key);
    let best=Infinity;
    for(let a=0;a<unknown.length;a++){
      const b=1<<a;if(tried&b)continue;const yes=[],no=[];
      for(const index of live)(masks[index]&b?yes:no).push(index);
      if(!yes.length)continue;
      const cost=1+(yes.length*value(yes,tried|b,hits+1)+(no.length?no.length*value(no,tried|b,hits):0))/live.length;
      best=Math.min(best,cost);
    }memo.set(key,best);return best;
  }
  try{const live=masks.map((_,i)=>i),scores=unknown.map((cell,a)=>{const b=1<<a,yes=live.filter(i=>masks[i]&b),no=live.filter(i=>!(masks[i]&b));return {cell,shots:1+(yes.length*value(yes,b,1)+(no.length?no.length*value(no,b,0):0))/live.length};}).sort((a,b)=>a.shots-b.shots);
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
    for(const list of lists){const p=list[Math.floor(rng()*list.length)];if(!p||p.mask&forbidden){valid=false;break;}chosen.push(p.cells);forbidden|=config.noTouch?p.halo:p.mask;}
    if(valid)return chosen;
  }
  throw Error('Could not generate a uniform practice fleet in the time limit. Reduce fleet density or allow ships to touch.');
}
