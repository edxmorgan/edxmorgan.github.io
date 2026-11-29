import {placements,prepare,bit,randomFleet,sunkOptions} from './engine.js';
const titles=[
  "Operation: Sink Deeja",
  "How to Sink a Deeja",
  "Deeja Didn’t Stand a Chance",
  "Deeja’s Fleet Retirement Plan",
  "Sorry, Deeja. It’s Just Probability.",
  "Beat Deeja at Battleship: An Unfair Advantage",
  "Deeja vs. Math",
  "Deeja’s Sinking Feeling",
  "Unsinkable? Tell That to Deeja.",
  "Deeja, We Need to Talk About Your Fleet.",
  "Deeja’s Boats Have Left the Chat",
  "The Hunt for Red Deeja",
  "Deeja’s Nautical Nightmare",
  "Deeja, Your Ships Are Showing",
  "A Series of Unfortunate Coordinates",
  "Deeja’s Fleet: Now with Extra Water",
  "Twenty Thousand Leaks Under Deeja",
  "Deeja’s Guide to Underwater Parking",
  "Deeja and the Terrible, Horrible, No Good Fleet",
  "Mission: Improbable for Deeja",
  "Deeja’s Ships Took a Personal Day",
  "Finding Deeja’s Fleet",
  "Deeja’s Unscheduled Submarine Collection",
  "Deeja’s Boats Are Going Through Something",
  "Fleet Today, Reef Tomorrow",
  "Deeja’s Maritime Miscalculation",
  "The Probability of Annoying Deeja",
  "Deeja’s Fleet Meets Its Spreadsheet",
  "Deeja Brought Boats. We Brought Math.",
  "Deeja’s Defense Has Some Holes",
  "The Curious Case of Deeja’s Missing Fleet",
  "Deeja’s Boats Need Floaties",
  "A Titanic Misunderstanding, Deeja",
  "Deeja’s Fleet Is Taking on Feedback",
  "Deeja’s All-Inclusive Seabed Vacation",
  "Deeja’s Ships Are Social Distancing from the Surface",
  "The Odds Are Not in Deeja’s Favor",
  "Deeja’s Fleet Has a Scheduling Conflict with Victory",
  "Deeja’s Boat Insurance Simulator",
  "Deeja’s Ships: Some Assembly No Longer Required",
  "Deeja’s Cruise Has Been Cancelled",
  "Deeja’s Fleet Has Entered Airplane Mode",
  "Deeja, That’s Not a Parking Spot",
  "Deeja’s Hulls Have Trust Issues",
  "The Great Deeja Boat Disappearance",
  "Deeja’s Fleet: An Underwater Documentary",
  "Deeja’s Ships Have Found Their Depth",
  "Deeja’s Floating Assets Are Depreciating",
  "Deeja’s Navy Has a Liquidity Problem",
  "Deeja’s Fleet Is Under New Water",
  "Deeja’s Boats Are Exploring Other Levels",
  "Deeja’s Strategic Splash Zone",
  "Deeja’s Ships Have Hit Rock Bottom",
  "Deeja, We Found Your Weak Spot",
  "Deeja’s Battleship Exit Interview",
  "Deeja’s Boats Are Updating Their Résumés",
  "Deeja’s Fleet Has Been Reclassified as Scenery",
  "Deeja’s Ships Are Working Remotely from the Seabed",
  "Deeja’s Fleet: Going Down in History",
  "The Last Float of Deeja’s Navy",
  "Deeja’s Victory Has Been Delayed Indefinitely",
  "Deeja’s Boats Are in Their Sinking Era",
  "Deeja’s Fleet Has Lost Surface Privileges",
  "Deeja’s Ships Have Chosen the Quiet Life",
  "Deeja’s Navy Needs a Bigger Bucket",
  "Deeja, Please Keep Your Ships Inside the Grid",
  "Deeja’s Boats Are No Longer Buoyant About This",
  "Deeja’s Fleet Has a Water Retention Problem",
  "Deeja’s Naval Budget Went Overboard",
  "Deeja’s Ships Are Just Visiting the Bottom",
  "Deeja’s Fleet: Five Stars, Zero Buoyancy",
  "Deeja’s Boats Have Developed an Open Floor Plan",
  "Deeja’s Fleet Is Having a Hull of a Day",
  "Deeja’s Ships Have Become Ocean Furniture",
  "Deeja’s Fleet Is Taking the Scenic Route Down",
  "Deeja’s Boats Are Experiencing Technical Depths",
  "Deeja’s Navy Has Gone Off the Deep End",
  "Deeja’s Fleet: Out of Office, Under the Ocean",
  "Deeja’s Ships Are Practicing Their Dive",
  "Deeja’s Boats Are Feeling a Little Board",
  "Deeja’s Fleet Has Been Marked for Delivery",
  "Deeja’s Ships Are Learning to Let Go",
  "Deeja’s Navy Has a Hole New Problem",
  "Deeja’s Boats Are Having a Sink-About-It Moment",
  "Deeja’s Fleet Is Making Waves, Briefly",
  "Deeja’s Battleships Are Now Battle-Submarines",
  "Deeja’s Fleet: Plot Twist, It Sinks",
  "Deeja’s Ships Are Conducting Seafloor Research",
  "Deeja’s Boats Have Entered the Splash Zone",
  "Deeja’s Fleet Is Down for Maintenance",
  "Deeja’s Ships Are Taking a Deep Breath",
  "Deeja’s Navy Has Left the Surface Group Chat",
  "Deeja’s Boats Are Collecting Frequent Diver Miles",
  "Deeja’s Fleet Is Not Waving, It’s Buffering",
  "Deeja’s Boats Are Reconsidering Their Career Path",
  "Deeja’s Fleet Has a Date with Gravity",
  "Deeja’s Ships Are Testing the Water, Permanently",
  "Deeja’s Fleet: Coordinates of Regret",
  "Deeja’s Boats Have Been Promoted to Reefs",
  "Deeja’s Fleet Wishes This Were Checkers"
];
const pageTitle=titles[Math.floor(Math.random()*titles.length)];
document.querySelector('header h1').textContent=pageTitle;
document.title=pageTitle;
const $=id=>document.getElementById(id),coord=i=>String.fromCharCode(65+Math.floor(i/state.size))+(i%state.size+1);
let state={size:10,fleet:[4,3,3,2,2,2,1,1,1,1],noTouch:false,board:Array(100).fill(0),sunk:[],practice:false,hidden:null},started=false,tool='menu',selected=[],history=[],result=null,plan=null,worker=null,job=0,timer=null,busy=false;
const defaultRows=[{length:4,count:1},{length:3,count:2},{length:2,count:3},{length:1,count:4}];let rows=defaultRows.map(x=>({...x}));
function save(){try{localStorage.setItem('fleet-signal-v1',JSON.stringify(state));}catch{/* Storage can be disabled. */}}
function status(message,type=''){ $('status').textContent=message;$('status').className='status '+type;}
function stop(){clearTimeout(timer);worker?.terminate();worker=null;job++;busy=false;$('calculate').textContent='Update';}
function invalidate(){stop();result=null;plan=null;render();status('Board changed. Calculate to refresh probabilities.');if($('auto').checked)timer=setTimeout(calculate,180);}
function snapshot(){history.push(JSON.stringify(state));if(history.length>100)history.shift();}
function changed(){selected=[];tool='menu';save();invalidate();}
function render(){
  $('hover-info').textContent=state.practice?'Select an untried square to fire.':'Select a square to record an observation.';
  $('session-mode').textContent=state.practice?'HIDDEN FLEET PRACTICE':'BOARD ASSISTANT';
  const shots=state.board.filter(v=>v!==0).length;$('shot-count').textContent=shots+' shot'+(shots===1?'':'s');
  $('fleet-summary').textContent=state.fleet.length+' ships · '+state.fleet.reduce((a,b)=>a+b,0)+' occupied squares';
  $('rule-note').textContent=state.size+' × '+state.size+' board · '+(state.noTouch?'Ships cannot touch':'Ships may touch');
  const counts={};state.fleet.forEach(n=>counts[n]=(counts[n]||0)+1);
  $('fleet-list').replaceChildren();Object.keys(counts).map(Number).sort((a,b)=>b-a).forEach(n=>{const sunk=state.sunk.filter(s=>s.length===n).length,row=document.createElement('div');row.className='fleet-item'+(sunk===counts[n]?' done':'');row.innerHTML='<div class="ship-cells">'+Array(n).fill('<i></i>').join('')+'</div><span class="fleet-count">'+(counts[n]-sunk)+' / '+counts[n]+' afloat</span>';$('fleet-list').append(row);});
  $('tools').hidden=state.practice;$('tool-help').textContent=state.practice?'Select an untried square to fire. Results are recorded automatically.':'Choose a mark, then select a square.';
  $('sunk-actions').hidden=tool!=='sunk'||state.practice;$('undo').disabled=!history.length;
  $('sunk-list').replaceChildren();state.sunk.forEach((s,k)=>{if(state.practice)return;const b=document.createElement('button');b.className='text-button';b.textContent='Clear sunk length '+s.length+' ship';b.onclick=()=>{snapshot();s.forEach(i=>state.board[i]=0);state.sunk.splice(k,1);changed();};$('sunk-list').append(b);});
  const board=$('board');board.style.gridTemplateColumns=`22px repeat(${state.size},minmax(0,1fr))`;board.style.gridTemplateRows=`20px repeat(${state.size},minmax(0,1fr))`;board.replaceChildren();
  const axis=t=>{const s=document.createElement('span');s.className='axis';s.textContent=t;board.append(s);};axis('');for(let c=1;c<=state.size;c++)axis(c);
  const max=result?Math.max(...result.probabilities.filter((p,i)=>state.board[i]===0)):0;
  const recommended=plan?[plan.cell]:result?.best??[];
  for(let r=0;r<state.size;r++){axis(String.fromCharCode(65+r));for(let c=0;c<state.size;c++){
    const i=r*state.size+c,v=state.board[i],p=result?.probabilities[i],b=document.createElement('button');b.className='cell'+(v===1?' miss':v===2?' hit':v===3?' sunk':'')+(recommended.includes(i)?' best':'')+(selected.includes(i)?' selected':'');
    if(v===0&&p!==undefined){const t=max?p/max:0;b.style.background=`rgb(${Math.round(245+10*t)} ${Math.round(245-100*t)} ${Math.round(245-125*t)})`;b.style.color='#333';}
    b.textContent=v===1?'•':v===2?'×':v===3?'▰':p!==undefined&&$('percentages').checked?(p*100).toFixed(p<.1?1:0)+'%':'';
    const label=coord(i)+': '+(['untried','miss','hit','sunk'][v])+(v===0&&p!==undefined?', '+(p*100).toFixed(1)+'% ship probability':'')+(recommended.includes(i)?', recommended':'');b.setAttribute('aria-label',label);b.title=label;b.dataset.cell=i;b.onclick=()=>chooseSquare(i);b.onmouseenter=()=>{$('hover-info').textContent=label;};b.onfocus=()=>{$('hover-info').textContent=label;};b.onkeydown=e=>{const d={ArrowLeft:-1,ArrowRight:1,ArrowUp:-state.size,ArrowDown:state.size}[e.key];if(d){e.preventDefault();const target=i+d;if(target>=0&&target<state.board.length)$('board').querySelector(`[data-cell="${target}"]`)?.focus();}};board.append(b);
  }}
  renderResults();
}
function renderResults(){
  const next=plan?.cell??result?.best[0];$('next-coordinate').textContent=next===undefined?'—':coord(next);$('next-probability').textContent=next===undefined?'Awaiting calculation':(result.probabilities[next]*100).toFixed(1)+'% hit probability';
  $('next-description').textContent=next===undefined?'Record observations to narrow the possibilities.':plan?.forced?'This square is guaranteed occupied by the recorded hits and sinking rules.':plan?(plan.exact?`Optimal binary-feedback endgame: ${(plan.scores.find(s=>s.cell===plan.cell)?.shots??plan.scores[0].shots).toFixed(1)} expected remaining shots.`:`Finite-panel estimate: ${(plan.scores.find(s=>s.cell===plan.cell)?.shots??plan.scores[0].shots).toFixed(1)} shots in the sampled model; this estimate can be optimistic.`):result.best.length>1?`${result.best.length} squares tie for the highest measured hit probability.`:'Highest measured chance of a hit.';
  $('fire').hidden=!state.practice||next===undefined||busy;$('fire').textContent=next===undefined?'Fire at recommendation':'Fire at '+coord(next);$('fire').onclick=()=>mark(next);
  $('method').textContent=result?(result.analytic?'Exact formula':result.exact?'Exact':'Weighted sampling'):'—';$('sample-label').textContent=result?.exact?'Legal labeled fleets':'Valid samples';$('sample-count').textContent=result?(result.exactCount?BigInt(result.exactCount).toLocaleString():result.count.toLocaleString()):'—';$('ess').textContent=result&&!result.exact?Math.round(result.ess).toLocaleString():'—';
  $('confidence').textContent=result?(result.analytic?'Exact probabilities from a closed-form singleton calculation.':result.exact?'All legal labeled configurations counted.':result.ess<200?'Low effective sample size. Ranking may be unstable; try a longer calculation.':'Sampled estimates. Close probabilities may change on recalculation.')+(plan?(plan.forced?' A guaranteed occupied square was deduced.':plan.exact?' Endgame decision tree solved exactly for hit/miss feedback.':` Planner: ${plan.rounds} trials per shot, ${plan.panelSize} fleet particles. Estimates can be optimistic when the panel is small.`):''):'';
  $('shortlist').replaceChildren();if(result){const ranked=result.probabilities.flatMap((p,i)=>state.board[i]===0&&p>0?[{p,i}]:[]).sort((a,b)=>b.p-a.p).slice(0,5);for(const {p,i} of ranked){const row=document.createElement('div');row.className='shortlist-row';row.innerHTML=`<span>${coord(i)}${i===next?' ◇':''}</span><span class="prob-bar"><i style="width:${p*100}%"></i></span><span>${(p*100).toFixed(1)}%</span>`;$('shortlist').append(row);}}
}
function mark(i){
  if(!started||i===undefined)return;
  if(state.practice){if(state.board[i]!==0)return;snapshot();const ship=state.hidden.find(s=>s.includes(i));state.board[i]=ship?2:1;
    if(ship&&ship.every(k=>state.board[k]===2)){ship.forEach(k=>state.board[k]=3);state.sunk.push([...ship]);}
    changed();if(state.hidden.every(s=>s.every(k=>state.board[k]===3))){stop();status('Fleet sunk in '+state.board.filter(v=>v!==0).length+' shots. Start a new session to play again.');}return;
  }
  if(tool==='sunk'){if(state.board[i]===1||state.board[i]===3){status('Select unknown or hit squares for the sunk ship.','error');return;}selected=selected.includes(i)?selected.filter(k=>k!==i):[...selected,i];render();return;}
  if(state.board[i]===3){status('Restore this sunk ship to hits before changing its squares.','error');return;}
  const v=Number(tool);if(state.board[i]===v)return;snapshot();state.board[i]=v;changed();
}
function calculate(){
  if(!started)return;stop();busy=true;const id=job;let activeWorker=null;status('Checking complete fleet configurations…','busy');$('calculate').textContent='Update';renderResults();
  const fail=message=>{if(id!==job)return;activeWorker?.terminate();worker=null;job++;busy=false;result=null;plan=null;render();status(message,'error');};
  try{
    activeWorker=new Worker('./worker.js',{type:'module'});worker=activeWorker;
    activeWorker.onmessage=({data})=>{
      if(id!==job||data.id!==id)return;
      if(data.type==='error'){fail(data.error);return;}
      if(data.type==='probabilities'){result=data.result;plan=null;render();status($('planning').checked?'Probabilities ready. Comparing future shots…':'Probabilities ready.','busy');}
      if(data.type==='complete'){
        if(!result){fail('The calculation returned incomplete results. Please try Update again.');return;}
        plan=data.plan;busy=false;render();const remaining=state.fleet.length-state.sunk.length;
        status(remaining===0?'All ships have been sunk.':!result.best.length?'All remaining ship squares have been hit. Confirm any sunk ships.':`${result.exact?'Exact calculation':'Sampling'} complete in ${(result.elapsedMs/1000).toFixed(2)}s.${plan?' Shot planning complete.':''}`);
        activeWorker.terminate();worker=null;job++;
      }
    };
    activeWorker.onerror=()=>fail('The calculation worker could not run. Reload or try Update again. Serve local files over HTTP; see README.');
    activeWorker.postMessage({id,config:state,timeMs:Number($('budget').value),planning:$('planning').checked});
  }catch(error){fail('The calculation worker could not start. Reload or try Update again. Serve local files over HTTP; see README.');}
}
function editor(){
  $('fleet-editor').replaceChildren();rows.forEach((row,index)=>{const el=document.createElement('div');el.className='editor-row';for(const [key,label] of [['length','Ship length'],['count','Quantity']]){const input=document.createElement('input');input.type='number';input.min=1;input.max=key==='length'?$('size').value:20;input.value=row[key];input.setAttribute('aria-label',label+' for ship type '+(index+1));input.oninput=()=>{row[key]=Number(input.value);totals();};el.append(input);}const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','Remove ship type '+(index+1));remove.onclick=()=>{rows.splice(index,1);editor();};el.append(remove);$('fleet-editor').append(el);});totals();
}
function totals(){const ships=rows.reduce((n,r)=>n+r.count,0),cells=rows.reduce((n,r)=>n+r.count*r.length,0);$('setup-total').textContent=ships+' ships · '+cells+' occupied squares · '+Math.round(cells/(Number($('size').value)**2)*100)+'% of the board';}
function openSetup(useDefaults=false){if($('controls-dialog').open)$('controls-dialog').close();stop();if(started){$('size').value=useDefaults?10:state.size;$('touching').value=state.noTouch?'forbid':'allow';$('practice').checked=state.practice;const counts={};(useDefaults?defaultRows.flatMap(r=>Array(r.count).fill(r.length)):state.fleet).forEach(n=>counts[n]=(counts[n]||0)+1);rows=Object.entries(counts).map(([n,count])=>({length:Number(n),count})).sort((a,b)=>b.length-a.length);}$('setup-error').textContent='';$('close-setup').hidden=!started;editor();$('setup').showModal();}
function hiddenFleet(config){const lists=config.fleet.map(n=>placements(config.size,n));const chosen=[];let nodes=0;
  function visit(d,forbidden){if(++nodes>150000)throw Error('This fleet is difficult to place. Reduce the number of ships or allow touching.');if(d===lists.length)return true;
    const options=[...lists[d]];for(let i=options.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[options[i],options[j]]=[options[j],options[i]];}
    for(const p of options){if(p.mask&forbidden)continue;chosen.push(p.cells);if(visit(d+1,forbidden|(config.noTouch?p.halo:p.mask)))return true;chosen.pop();}return false;
  }if(!visit(0,0n))throw Error('This fleet cannot fit with these placement rules.');return chosen;
}
$('setup-form').onsubmit=e=>{e.preventDefault();try{
  if(!rows.length||rows.some(r=>!Number.isInteger(r.length)||!Number.isInteger(r.count)||r.count<1||r.count>20))throw Error('Add ship types with whole-number lengths and quantities from 1 to 20.');
  const fleet=rows.flatMap(r=>Array(r.count).fill(r.length)),size=Number($('size').value),next={size,fleet,noTouch:$('touching').value==='forbid',board:Array(size*size).fill(0),sunk:[],practice:$('practice').checked,hidden:null};prepare(next);
  // A feasibility witness prevents impossible no-touch fleets from starting.
  const witness=hiddenFleet(next);if(next.practice)next.hidden=randomFleet(next);
  state=next;started=true;history=[];selected=[];tool='menu';result=null;plan=null;save();$('setup').close();render();calculate();
}catch(error){$('setup-error').textContent=error.message;}};
function resumeSession(){render();if(!result&&$('auto').checked)calculate();else status(result?'Calculation ready.':'Calculate to refresh probabilities.');}
$('close-setup').onclick=()=>{$('setup').close();resumeSession();};$('setup').addEventListener('cancel',e=>{if(!started)e.preventDefault();else setTimeout(resumeSession,0);});
$('new-game').onclick=()=>openSetup(true);$('edit-fleet').onclick=()=>openSetup();$('add-type').onclick=()=>{rows.push({length:2,count:1});editor();};$('size').onchange=editor;
$('tools').onclick=e=>{const b=e.target.closest('[data-tool]');if(!b)return;tool=b.dataset.tool;selected=[];document.querySelectorAll('[data-tool]').forEach(el=>el.classList.toggle('active',el===b));render();};
$('confirm-sunk').onclick=()=>{try{if(!selected.length)throw Error('Select every square of the sunk ship first.');confirmSunk(selected);}catch(error){status('The selected footprint is incomplete or conflicts with other hits. Select the whole ship, including its earlier hits, then confirm.','error');}};
$('cancel-sunk').onclick=()=>{selected=[];tool='menu';render();status('Sunk-ship selection cancelled. Click the final hit and choose Hit & sunk to detect the full ship.');};$('undo').onclick=()=>{if(!history.length)return;state=JSON.parse(history.pop());changed();};$('calculate').onclick=calculate;$('percentages').onchange=render;$('planning').onchange=()=>{if(started)calculate();};$('budget').onchange=()=>{if(started&&$('auto').checked)calculate();};$('auto').onchange=()=>{if(!$('auto').checked){clearTimeout(timer);timer=null;}else if(started&&!result&&!busy)calculate();};
// Validate saved structure separately from logical observations. A mistaken mark
// must remain recoverable instead of silently deleting the user's whole game.
function restoreSession(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Array.isArray(raw.board)||!Array.isArray(raw.fleet)||!Array.isArray(raw.sunk??[]))throw Error('Invalid session structure.');
  if((raw.noTouch!==undefined&&typeof raw.noTouch!=='boolean')||(raw.practice!==undefined&&typeof raw.practice!=='boolean'))throw Error('Invalid session settings.');
  const candidate={size:raw.size,fleet:[...raw.fleet],board:[...raw.board],sunk:(raw.sunk??[]).map(s=>{if(!Array.isArray(s))throw Error('Invalid sunk footprint.');return [...s];}),noTouch:raw.noTouch??false,practice:raw.practice??false,hidden:null};
  if(!Number.isInteger(candidate.size)||candidate.size<2||candidate.size>12||candidate.board.length!==candidate.size**2||candidate.board.some(v=>![0,1,2,3].includes(v)))throw Error('Invalid saved board.');
  prepare({...candidate,board:Array(candidate.size**2).fill(0),sunk:[]});
  const remaining=[...candidate.fleet],covered=new Set();
  for(const cells of candidate.sunk){
    const index=remaining.indexOf(cells.length);
    if(index<0||new Set(cells).size!==cells.length||!placements(candidate.size,cells.length).some(p=>p.cells.every(i=>cells.includes(i)))||cells.some(i=>covered.has(i)||candidate.board[i]!==3))throw Error('Invalid saved sunk footprint.');
    remaining.splice(index,1);cells.forEach(i=>covered.add(i));
  }
  if(candidate.board.some((v,i)=>v===3&&!covered.has(i)))throw Error('Missing saved sunk footprint.');
  if(candidate.practice){
    if(!Array.isArray(raw.hidden)||raw.hidden.length!==candidate.fleet.length||raw.hidden.some(s=>!Array.isArray(s)))throw Error('Invalid hidden fleet.');
    candidate.hidden=raw.hidden.map(s=>[...s]);const occupied=new Set(candidate.hidden.flat()),witness=candidate.board.map((_,i)=>occupied.has(i)?3:0);
    prepare({...candidate,board:witness,sunk:candidate.hidden});
    const same=(a,b)=>a.length===b.length&&a.every(i=>b.includes(i));
    if(candidate.board.some((v,i)=>v===1&&occupied.has(i)||(v===2||v===3)&&!occupied.has(i))||candidate.sunk.some(s=>!candidate.hidden.some(h=>same(s,h)))||candidate.hidden.some(s=>s.every(i=>candidate.board[i]>=2)&&!candidate.sunk.some(h=>same(s,h))))throw Error('Saved practice observations do not match the hidden fleet.');
  }
  return candidate;
}
let restoreError=false;
try{const saved=JSON.parse(localStorage.getItem('fleet-signal-v1'));if(saved){state=restoreSession(saved);started=true;}}catch{restoreError=true;}
render();if(started)calculate();else{openSetup();if(restoreError)$('setup-error').textContent='The saved session could not be restored. Choose a fleet to start again.';}

// Board-first interaction, matching the reference calculator's square menu.
let activeSquare=null;
function chooseSquare(i){
  if(state.practice||tool==='sunk'){mark(i);return;}
  activeSquare=i;
  $('square-coordinate').textContent=coord(i);$('square-choices').hidden=false;$('sunk-options').hidden=true;$('manual-sunk').hidden=true;
  $('square-help').textContent=state.board[i]===3?'This square belongs to a confirmed sunk ship. Restore the ship through Fleet & options to edit it.':'Choose Hit if the ship is still afloat; Hit & sunk for its final square.';
  document.querySelectorAll('[data-outcome]').forEach(b=>b.disabled=state.board[i]===3);
  $('square-dialog').showModal();
}
function confirmSunk(cells){
  const next=structuredClone(state);cells.forEach(i=>next.board[i]=3);next.sunk.push([...cells]);prepare(next);snapshot();state=next;changed();
}
function offerSunk(){
  const options=sunkOptions(state,activeSquare);
  const remaining=[...state.fleet];for(const ship of state.sunk)remaining.splice(remaining.indexOf(ship.length),1);
  const ambiguousSingleton=options.length===1&&options[0].length===1&&remaining.some(n=>n>1);
  if(options.length===1&&!ambiguousSingleton){try{confirmSunk(options[0].cells);$('square-dialog').close();}catch(error){$('square-help').textContent=error.message;}return;}
  $('square-choices').hidden=true;$('sunk-options').hidden=false;$('manual-sunk').hidden=false;$('sunk-options').replaceChildren();
  $('square-help').textContent=options.length?'Which ship sank? Choose its length and squares.':'Record the earlier hits first, or select the complete ship manually.';
  for(const option of options){const button=document.createElement('button');button.textContent=`Length ${option.length}: ${option.cells.map(coord).join(', ')}`;button.onclick=()=>{try{confirmSunk(option.cells);$('square-dialog').close();}catch(error){$('square-help').textContent=error.message;}};$('sunk-options').append(button);}
}
document.querySelectorAll('[data-outcome]').forEach(b=>b.onclick=()=>{
  if(b.dataset.outcome==='sunk'){offerSunk();return;}
  tool=b.dataset.outcome;$('square-dialog').close();mark(activeSquare);
});
$('manual-sunk').onclick=()=>{tool='sunk';selected=[activeSquare];$('square-dialog').close();render();status('Select every square of the sunk ship, including previous hits, then confirm.');};
$('square-cancel').onclick=()=>$('square-dialog').close();
$('clear-board').onclick=()=>$('clear-dialog').showModal();
$('cancel-clear').onclick=()=>$('clear-dialog').close();
$('confirm-clear').onclick=()=>{snapshot();state.board.fill(0);state.sunk=[];$('clear-dialog').close();changed();};
$('show-insights').onclick=()=>$('insights').showModal();
$('close-insights').onclick=()=>$('insights').close();
$('manage-sunk').onclick=()=>$('insights').showModal();
const sidebar=document.querySelector('.left-column'),workspace=document.querySelector('.workspace'),smallScreen=matchMedia('(max-width: 760px)');
function placeSidebar(){if(smallScreen.matches)$('controls-content').append(sidebar);else{if($('controls-dialog').open)$('controls-dialog').close();workspace.append(sidebar);}}
smallScreen.addEventListener('change',placeSidebar);placeSidebar();
$('open-controls').onclick=()=>$('controls-dialog').showModal();
$('close-controls').onclick=()=>$('controls-dialog').close();
