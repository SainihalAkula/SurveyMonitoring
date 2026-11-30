'use strict';
const $=id=>document.getElementById(id), stations=['Petro Canada','Esso','Chevron'];
const stationAssets={
 'Petro Canada':{logo:'assets/petro-canada.png',className:'petro-canada'},
 'Esso':{logo:'assets/esso.png',className:'esso'},
 'Chevron':{logo:'assets/chevron.png',className:'chevron'}
};
const windows=[['am','5 AM – 8 AM',300,480,stations],['mid','10 AM – 12 PM',600,720,stations],['pm','2 PM – 4 PM',840,960,stations],['eve','6 PM – 8 PM',1080,1200,['Chevron']],['night','9 PM – 11 PM',1260,1380,['Chevron']]];
let token='',user=null,role='',view='today',data=null,week='',start='',today='',busy=false,epoch=0; let selectedSurvey=null,adminRequest=null,reportFilter="Missed",period="weekly",reportPage=0; const pageSize=50; let drillStack=[],dayScope="";
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shift=(s,n)=>{const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const weekday=s=>new Date(s+'T12:00:00Z').getUTCDay();const monday=s=>shift(s,-((weekday(s)+6)%7));
const fmt=s=>new Date(s+'T12:00:00Z').toLocaleDateString('en-CA',{weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const longFmt=s=>new Date(s+'T12:00:00Z').toLocaleDateString('en-CA',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
const time=s=>s?new Date(s).toLocaleTimeString('en-CA',{hour:'numeric',minute:'2-digit',timeZone:'America/Vancouver'}):'—';
const counts=rows=>Object.fromEntries(['Completed','Missed','Pending','Upcoming'].map(s=>[s,rows.filter(r=>r.status===s).length]));
const stationLogo=station=>{const info=stationAssets[station];return info?`<img class="station-logo ${info.className}" src="${info.logo}" alt="${esc(station)} logo">`:`<div class="station-fallback">${esc(station.slice(0,2).toUpperCase())}</div>`;};
const surveyMeta=r=>r.confirmed?`<div class="survey-meta"><span class="meta-chip"><span class="meta-label">Confirmed by</span><strong>${esc(r.completedBy||'Legacy confirmation')}</strong></span><span class="meta-chip"><span class="meta-label">Time</span><strong>${esc(time(r.confirmed))} PT</strong></span></div>`:'';
async function api(action,args={}){
 if(!/^https:\/\/script\.google\.com\/(?:macros\/s\/|a\/macros\/[^/]+\/s\/)[^/]+\/exec$/.test(window.SURVEY_API||''))throw Error('Google Sheets is not connected. Follow README setup instructions.');
 const res=await fetch(window.SURVEY_API,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({...args,action,token}),credentials:'omit',redirect:'follow'});if(!res.ok)throw Error('Google connection failed ('+res.status+'). Please refresh.');let result;try{result=await res.json()}catch{throw Error('Google did not return data. Check web app deployment access.')}if(!result.ok)throw Error(result.error||'Request failed');return result;}
function notice(msg='',err=false){$('notice').textContent=msg;$('notice').classList.toggle('error',err);}
function stat(label,val,cls='',sub=''){return `<div class="stat"><span>${label}</span><strong class="${cls}">${val}</strong><small>${sub}</small></div>`;}
function renderToday(){const rows=data.rows,c=counts(rows);$('dateLabel').innerHTML='<span class="context-label">Viewing survey date</span> '+esc(longFmt(data.clock.date))+' <span class="date-sep">•</span> Updated '+esc(data.clock.time)+' PT';$('todayStats').innerHTML=stat('Required',rows.length,'','Station surveys')+stat('Completed',c.Completed,'green','Within window')+stat('Missed',c.Missed,'red','Window closed')+stat('Remaining',c.Pending+c.Upcoming,'','Pending + upcoming');if(!rows.length){$('slots').innerHTML='<div class="panel empty-state">Official tracking begins '+esc(fmt(start))+'. No surveys are counted before this date.</div>';return;} $('slots').innerHTML=windows.map(([id,label])=>{const rr=rows.filter(r=>r.window===id),active=rr.some(r=>r.status==='Pending'),cc=counts(rr);return `<section class="panel slot ${active?'live':''}"><div class="slothead"><h2>${label}</h2><span class="small muted">${active?'Open now · ':''}${cc.Completed}/${rr.length} completed</span></div>${rr.map(r=>`<div class="station"><div class="station-brand">${stationLogo(r.station)}</div><div class="stationtext"><b>${esc(r.station)}</b><small class="grade-line">${esc(r.grades.join(' · '))}</small>${surveyMeta(r)}</div>${r.status==='Pending'?`<button class="primary confirm" data-window="${id}" data-station="${esc(r.station)}">Confirm</button>`:`<div class="station-actions"><span class="status ${r.status}">${r.status}</span>${r.canUndo?`<button class="danger-outline undo" data-window="${id}" data-station="${esc(r.station)}">Undo</button>`:''}</div>`}</div>`).join('')}</section>`}).join('');document.querySelectorAll('.confirm').forEach(b=>b.onclick=()=>askConfirm(b));document.querySelectorAll('.undo').forEach(b=>b.onclick=()=>askUndo(b));}
const periodNames={weekly:'week',monthly:'month',yearly:'year',all:'all time'};
function periodStart(d){return period==='weekly'?monday(d):period==='monthly'?d.slice(0,7)+'-01':period==='yearly'?d.slice(0,4)+'-01-01':start;}
function firstPeriod(){return periodStart(start)>periodStart(today)?periodStart(today):periodStart(start);}
function movePeriod(d,n){if(period==='weekly')return shift(d,n*7);const t=new Date(d+'T12:00:00Z');if(period==='monthly')t.setUTCMonth(t.getUTCMonth()+n);else t.setUTCFullYear(t.getUTCFullYear()+n);return t.toISOString().slice(0,10);}
const monthFmt=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-CA',{month:'long',year:'numeric',timeZone:'UTC'});
function reportStat(label,val,cls=''){
 const selected=reportFilter===label;
 return `<button type="button" class="stat report-stat ${selected?'selected':''}" data-filter="${label}" aria-pressed="${selected}" aria-controls="reportDetails"><span>${label}</span><strong class="${cls}">${val.toLocaleString('en-CA')}</strong><small class="stat-hint">${selected?'Viewing details':'View details →'}</small></button>`;
}
function reportReady(){return data&&data.period===period&&data.from===(period==='all'?start:week);}
function renderHistory(){
 if(view!=='week'||!reportReady())return;
 const filter=reportFilter,matches=data.rows.filter(r=>(!dayScope||r.date===dayScope)&&(filter==='Required'||(filter==='Remaining'?['Pending','Upcoming'].includes(r.status):r.status===filter)));
 $('dayScope').hidden=!dayScope;$('dayScopeLabel').textContent=dayScope?'Showing '+longFmt(dayScope):'';
 const pages=Math.max(1,Math.ceil(matches.length/pageSize));reportPage=Math.min(reportPage,pages-1);const pageRows=matches.slice(reportPage*pageSize,(reportPage+1)*pageSize);
 $('detailTitle').textContent=filter==='Required'?'All surveys':filter+' surveys';
 $('detailCount').textContent=`${matches.length.toLocaleString('en-CA')} ${matches.length===1?'survey':'surveys'} · ${matches.length?'Showing '+(reportPage*pageSize+1)+'–'+(reportPage*pageSize+pageRows.length):'No matching records'}`;
 $('history').innerHTML=pageRows.map(r=>`<tr><td data-label="Day &amp; date"><b>${esc(new Date(r.date+'T12:00:00Z').toLocaleDateString('en-CA',{weekday:'long',timeZone:'UTC'}))}</b><small>${esc(r.date)}</small></td><td data-label="Time window">${esc(r.label)}</td><td data-label="Station &amp; fuel grades"><div class="table-station">${stationLogo(r.station)}<div><b>${esc(r.station)}</b><small>${esc(r.grades.join(' · '))}</small></div></div></td><td data-label="Status"><span class="status ${esc(r.status)}">${esc(r.status)}</span></td><td data-label="Confirmed by / at">${r.status==='Completed'&&r.confirmed?'<b>'+esc(r.completedBy||'Legacy confirmation')+'</b><small>'+esc(time(r.confirmed))+' PT</small>':'—'}</td></tr>`).join('')||`<tr class="detail-empty"><td colspan="5">${filter==='Missed'?'No missed surveys for this period.':filter==='Completed'?'No completed surveys for this period.':filter==='Remaining'?'No surveys remaining for this period.':'No surveys tracked for this period.'}</td></tr>`;
 $('pageLabel').textContent=`Page ${reportPage+1} of ${pages}`;$('pagePrev').disabled=reportPage===0;$('pageNext').disabled=reportPage+1>=pages;
 $('weekStats').querySelectorAll('[data-filter]').forEach(b=>{const selected=b.dataset.filter===filter;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));b.querySelector('.stat-hint').textContent=selected?'Viewing details':'View details →';});
}
function renderWeek(){
 const rows=data.rows,c=counts(rows),remaining=c.Pending+c.Upcoming;week=data.from;
 $('weekLabel').textContent=period==='weekly'?fmt(data.from)+' – '+fmt(data.end):period==='monthly'?monthFmt(data.from):period==='yearly'?data.from.slice(0,4):start>today?'Tracking has not started':fmt(start)+' – '+fmt(data.end);
 $('rangeNote').textContent=start>today?'Official tracking starts '+fmt(start)+'. No surveys are counted yet.':period==='all'?'All tracked dates through today. Future days are excluded.':'Full selected period. Future scheduled surveys count as remaining; dates before official launch are excluded.';
 document.querySelectorAll('[data-period]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.period===period)));
 $('rangeControls').hidden=period==='all';$('rangeLabel').textContent='Viewing '+periodNames[period];$('rangeLabel').htmlFor=period==='yearly'?'yearDate':'weekDate';$('weekDate').hidden=period==='yearly';$('yearDate').hidden=period!=='yearly';
 if(period==='yearly'){const a=Number(firstPeriod().slice(0,4)),b=Number(today.slice(0,4));$('yearDate').replaceChildren(...Array.from({length:b-a+1},(_,i)=>new Option(String(b-i),String(b-i))));$('yearDate').value=week.slice(0,4);}
 else if(period!=='all'){$('weekDate').type=period==='monthly'?'month':'date';const val=d=>period==='monthly'?d.slice(0,7):d;$('weekDate').min=val(firstPeriod());$('weekDate').max=val(today);$('weekDate').value=val(week);}
 $('prev').disabled=period==='all'||week<=firstPeriod();$('next').disabled=period==='all'||week>=periodStart(today);$('current').textContent='This '+periodNames[period];$('export').disabled=!rows.length;
 $('weekStats').innerHTML=reportStat('Required',rows.length)+reportStat('Completed',c.Completed,'green')+reportStat('Missed',c.Missed,'red')+reportStat('Remaining',remaining);
 renderBreakdown(rows,c);renderDrillNav();renderHistory();}
function renderDrillNav(){
 const parent=drillStack[drillStack.length-1];$('drillNav').hidden=!parent;
 if(parent){$('drillBack').textContent='← Back to '+parent.label;$('drillContext').textContent=parent.period==='monthly'&&period==='weekly'?'Full Monday–Sunday week; may include dates outside the parent month.':'Opened from '+parent.label;}
}
function renderBreakdown(rows,c){
 const group=period==='all'?'Year':period==='yearly'?'Month':period==='monthly'?'Week':'Day';
 $('summaryTitle').textContent=({Year:'Annual breakdown',Month:'Monthly breakdown',Week:'Weekly breakdown',Day:'Daily breakdown'})[group];$('summaryColumn').textContent=group;
 $('summaryNote').textContent=group==='Week'?'All calendar weeks shown. Only tracked dates in this month count. Open a row for the full week.':group==='Day'?'Select a day to filter survey details.':group==='Month'?'Select a month to open its report. Future months are not yet available.':'Select a year to open its report.';
 const groups=new Map(),empty=()=>({Completed:0,Missed:0,Pending:0,Upcoming:0,first:null,last:null});
 // Seed the calendar, independent of which dates the backend actually tracks.
 if(group==='Week')for(let k=monday(data.from);k<=data.end;k=shift(k,7))groups.set(k,empty());
 for(const r of rows){const k=group==='Year'?r.date.slice(0,4)+'-01-01':group==='Month'?r.date.slice(0,7)+'-01':group==='Week'?monday(r.date):r.date;if(!groups.has(k))groups.set(k,empty());const cc=groups.get(k);cc[r.status]++;if(!cc.first||r.date<cc.first)cc.first=r.date;if(!cc.last||r.date>cc.last)cc.last=r.date;}
 const next=({Year:'yearly',Month:'monthly',Week:'weekly',Day:'day'})[group];const shortDate=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-CA',{month:'short',day:'numeric',timeZone:'UTC'});
 const num=n=>n.toLocaleString('en-CA');
 $('dayReport').innerHTML=Array.from(groups,([k,cc])=>{
  const first=group==='Week'?(k<data.from?data.from:k):cc.first,last=group==='Week'?(shift(k,6)>data.end?data.end:shift(k,6)):cc.last;
  const label=group==='Year'?k.slice(0,4):group==='Month'?monthFmt(k):group==='Week'?(first===last?shortDate(first):shortDate(first)+' – '+shortDate(last)):fmt(k);
  const total=cc.Completed+cc.Missed+cc.Pending+cc.Upcoming;
  if(group==='Week'&&!total){const reason=last<start?'Before tracking start':start>today?'Tracking not started':'No tracked surveys';return `<tr><td><span class="breakdown-future">${esc(label)}</span></td><td colspan="4" class="muted">${esc(reason)}</td></tr>`;}
  const future=k>today&&next!=='day',partial=group==='Week'&&start>first&&start<=last;
  const note=partial?`<span class="breakdown-future"><small>Tracking ${start>today?'starts':'began'} ${esc(shortDate(start))}</small></span>`:'';
  const link=future?`<span class="breakdown-future">${esc(label)}<small>Upcoming</small></span>`:`<button class="breakdown-link" data-drill="${next}" data-anchor="${k}" aria-label="${group==='Day'?'Show surveys for':'Open '+group.toLowerCase()+' report for'} ${esc(label)}">${esc(label)} <span aria-hidden="true">›</span></button>`;
  return `<tr><td>${link}${note}</td><td>${num(total)}</td><td class="green">${num(cc.Completed)}</td><td class="red">${num(cc.Missed)}</td><td>${num(cc.Pending+cc.Upcoming)}</td></tr>`;
 }).join('')+`<tr><td>Total</td><td>${num(rows.length)}</td><td class="green">${num(c.Completed)}</td><td class="red">${num(c.Missed)}</td><td>${num(c.Pending+c.Upcoming)}</td></tr>`;
}
function clearDrill(){drillStack=[];dayScope='';}
async function navigateReport(target,anchor,stack,filter='Missed'){
 if(busy||view!=='week'||!reportReady())return;
 const prior={period,week,drillStack,dayScope,reportFilter,reportPage};period=target;week=periodStart(anchor);drillStack=stack;dayScope='';reportFilter=filter;reportPage=0;$('export').disabled=true;
 if(!await load()&&view==='week'){({period,week,drillStack,dayScope,reportFilter,reportPage}=prior);if(reportReady())renderWeek();}
}
$('dayReport').onclick=e=>{const b=e.target.closest('button[data-drill]');if(!b||busy||!reportReady())return;const target=b.dataset.drill,anchor=b.dataset.anchor;if(target==='day'){dayScope=anchor;reportPage=0;renderHistory();$('reportDetails').scrollIntoView({block:'start'});return;}const label=period==='all'?'All time':period==='yearly'?week.slice(0,4):monthFmt(week);navigateReport(target,anchor,[...drillStack,{period,week,label,filter:reportFilter}],reportFilter);};
$('drillBack').onclick=()=>{const parent=drillStack[drillStack.length-1];if(parent)navigateReport(parent.period,parent.week,drillStack.slice(0,-1),parent.filter);};
$('clearDay').onclick=()=>{if(!busy&&reportReady()){dayScope='';reportPage=0;renderHistory();}};
function renderAdmin(){const locked=!!data.launchLocked;$('currentStart').textContent=fmt(start);$('launchState').textContent=locked?'Official launch locked':'Setup / testing controls available';$('startDate').min=today;$('startDate').value=start<today?shift(today,1):start;$('saveStart').disabled=locked;$('startDate').disabled=locked;$('clearTesting').disabled=locked||today>=start||!data.excludedCount;$('testCount').textContent=data.excludedCount+' confirmation(s) before the official start date';$('lockLaunch').disabled=locked;}
function applyResult(result){if(!['staff','manager'].includes(result.role))throw Error('Backend needs the V4 update. Please deploy the supplied Code.gs first.');data=result;role=result.role;user=result.user;today=result.clock.date;start=result.trackingStart;$('connection').textContent=user.name+' · '+(role==='manager'?'Manager':'Staff');$('adminTab').hidden=role!=='manager';$('usersTab').hidden=role!=='manager';$('pendingBadge').textContent=result.pendingCount?'('+result.pendingCount+')':'';}
async function load(silent=false){if(busy)return;if(view==='account'){notice();return;}busy=true;const stamp=epoch;try{const result=await api(view==='week'?'report':view,view==='week'?{period,anchor:period==='all'?today:week}:{});if(stamp!==epoch)return;applyResult(result);if(view==='today')renderToday();else if(view==='week')renderWeek();else if(view==='users')renderUsers();else renderAdmin();if(!silent)notice(today<start?'Tracking starts '+fmt(start)+'. No earlier surveys count.':'');return true;}catch(e){if(stamp===epoch){if(/Session expired|access revoked/.test(e.message)){localLogout(e.message);return;}notice(e.message+' — Refresh to check the latest saved status.',true);if(view==='today')document.querySelectorAll('.confirm,.undo').forEach(b=>b.disabled=true);}}finally{busy=false;}}
function askConfirm(b){
 if(busy||!data||view!=='today')return;
 const row=data.rows.find(r=>r.window===b.dataset.window&&r.station===b.dataset.station&&r.status==='Pending');
 if(!row)return;
 selectedSurvey={date:row.date,window:row.window,station:row.station,acknowledged:true};
 $('dialogStation').textContent=row.station;
 $('dialogWindow').textContent=fmt(row.date)+' · '+row.label+' PT';
 $('dialogGrades').replaceChildren(...row.grades.map(g=>{const li=document.createElement('li');li.textContent=g;return li}));
 $('confirmDialog').showModal();
}
$('cancelConfirm').onclick=()=>$('confirmDialog').close();
$('confirmDialog').addEventListener('close',()=>{selectedSurvey=null;});
$('acceptConfirm').onclick=()=>{
 if(busy||!selectedSurvey)return;
 const request={...selectedSurvey};$('confirmDialog').close();confirmRow(request);
};
async function confirmRow(request){
 if(busy)return;busy=true;const token=epoch;
 document.querySelectorAll('.confirm').forEach(x=>{x.disabled=true;if(x.dataset.window===request.window&&x.dataset.station===request.station)x.textContent='Saving…'});
 let error='',already=false;
 try{const result=await api('confirm',request);already=!!result.already;}catch(e){error=e.message;}
 finally{busy=false;if(token===epoch){const refreshed=await load(true);if(error)notice(error+' — Check the refreshed status before retrying.',true);else if(refreshed)notice(already?'Survey was already completed. Record unchanged.':'Survey confirmed. Only you or the manager can undo during this window.');else notice('Confirmation saved, but the dashboard could not refresh. Use Refresh to check the record.',true);}}
}
function showView(v){view=v;epoch++;for(const name of ['today','week','admin','users','account']){$(name+'View').hidden=name!==v;$(name+'Tab').classList.toggle('active',name===v);}}
function setView(v){if(busy||['admin','users'].includes(v)&&role!=='manager')return;showView(v);if(v==='week'){clearDrill();reportFilter='Missed';reportPage=0;if(!week||week<firstPeriod()||week>periodStart(today))week=periodStart(today);$('export').disabled=true;}load();}
async function enter(){if(busy)return;busy=true;const btn=$('loginForm').querySelector('button');btn.disabled=true;try{const auth=await api('login',{role:document.querySelector('[name=loginRole]:checked').value,pin:$('code').value});if(!auth.token)throw Error('Deploy V4 backend first.');token=auth.token;const result=await api('today');applyResult(result);period='weekly';clearDrill();week=monday(today);$('code').value='';$('login').hidden=true;$('dashboard').hidden=false;$('logout').hidden=false;showView('today');renderToday();notice(today<start?'Tracking starts '+fmt(start)+'. No earlier surveys count.':'');}catch(e){$('setupHint').textContent=e.message;token='';}finally{busy=false;btn.disabled=false;}}
$('loginForm').onsubmit=e=>{e.preventDefault();enter();};
function localLogout(message='Signed out. Enter your PIN to continue.'){epoch++;token='';user=null;role='';data=null;week='';$('code').value='';$('pinForm').reset();$('slots').innerHTML='';$('history').innerHTML='';$('dashboard').hidden=true;$('login').hidden=false;$('logout').hidden=true;$('adminTab').hidden=true;$('usersTab').hidden=true;$('connection').textContent='Not connected';$('setupHint').textContent=message;}
$('logout').onclick=async()=>{if(busy)return;busy=true;try{await api('logout');}catch(e){}finally{busy=false;localLogout();}};
$('switchRegister').onclick=()=>{const open=$('registerForm').hidden;$('registerForm').hidden=!open;$('loginForm').hidden=open;$('switchRegister').textContent=open?'Back to login':'Register as staff';$('setupHint').textContent='';$('code').value='';$('regPin').value='';};
$('registerForm').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;const btn=e.currentTarget.querySelector('button');btn.disabled=true;try{await api('register',{name:$('regName').value,pin:$('regPin').value});$('regName').value='';$('switchRegister').click();$('setupHint').textContent='Request submitted. Ask your manager to approve your account.';}catch(err){$('setupHint').textContent=err.message;}finally{busy=false;btn.disabled=false;}};
$('todayTab').onclick=()=>setView('today');$('weekTab').onclick=()=>setView('week');$('adminTab').onclick=()=>setView('admin');$('usersTab').onclick=()=>setView('users');$('accountTab').onclick=()=>setView('account');$('usersRefresh').onclick=()=>load();$('refresh').onclick=()=>load();$('weekStats').onclick=e=>{const button=e.target.closest('button[data-filter]');if(!button||busy||!reportReady())return;reportFilter=button.dataset.filter;reportPage=0;renderHistory();};
function pick(w){if(busy||period==='all'||w<firstPeriod()||w>periodStart(today))return;navigateReport(period,w,[],reportFilter);}
$('prev').onclick=()=>pick(movePeriod(week,-1));$('next').onclick=()=>pick(movePeriod(week,1));$('current').onclick=()=>pick(periodStart(today));$('weekDate').onchange=()=>{if($('weekDate').value)pick(periodStart(period==='monthly'?$('weekDate').value+'-01':$('weekDate').value));};$('yearDate').onchange=()=>pick($('yearDate').value+'-01-01');
document.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>{if(busy||period===b.dataset.period)return;navigateReport(b.dataset.period,today,[],reportFilter);});
$('pagePrev').onclick=()=>{if(!busy&&reportReady()&&reportPage>0){reportPage--;renderHistory();}};$('pageNext').onclick=()=>{if(!busy&&reportReady()){reportPage++;renderHistory();}};
$('export').onclick=()=>{if(busy||view!=='week'||!reportReady()||!data.rows.length)return;const csv=[['Date','Window','Station','Fuel grades','Status','Confirmed UTC','Completed by'],...data.rows.map(r=>[r.date,r.label,r.station,r.grades.join(', '),r.status,r.confirmed||'',r.completedBy||''])].map(r=>r.map(x=>'"'+String(x).replace(/^[=+@-]/,m=>"'"+m).replace(/"/g,'""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`surveys-${period}-${data.from}-to-${data.end}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
function askAdmin(action,args,title,text){if(busy||role!=='manager'||!data||data.launchLocked)return;adminRequest={action,args:{...args,acknowledged:true}};$('adminDialogTitle').textContent=title;$('adminDialogText').textContent=text;$('adminDialog').showModal();}
$('saveStart').onclick=()=>{const date=$('startDate').value;if(!date||date<today){notice('Choose today or a future date.',true);return;}askAdmin('setStart',{start:date},'Set official start date?','All dates before '+date+' will be excluded from reports. Existing confirmations will remain in the spreadsheet unless you separately archive the testing data.');};
$('clearTesting').onclick=()=>askAdmin('clearTesting',{},'Clear testing confirmations?','Only records dated before the official start date will be archived to a backup tab, then removed from Confirmations. This cannot be undone in the app.');
$('lockLaunch').onclick=()=>askAdmin('lockLaunch',{},'Lock the official launch?','This permanently disables start-date changes and testing resets through the app. Make sure the launch date is correct.');
$('cancelAdmin').onclick=()=>$('adminDialog').close();$('adminDialog').addEventListener('close',()=>{adminRequest=null;});
$('acceptAdmin').onclick=async()=>{if(busy||!adminRequest)return;const request=adminRequest; $('adminDialog').close();busy=true;let result,error;try{result=await api(request.action,request.args);}catch(e){error=e.message;}finally{busy=false;}const refreshed=await load(true);if(error)notice(error,true);else if(!refreshed)notice('Change saved. Refresh to verify.',true);else notice(request.action==='undo'?'Confirmation undone.':request.action==='approve'?'Staff account approved.':request.action==='reject'?'Request rejected.':request.action==='deleteUser'?'Staff access revoked.':request.action==='clearTesting'?`${result.cleared} testing record(s) archived${result.backup?' to '+result.backup:''}.`:request.action==='lockLaunch'?'Official launch locked.':'Tracking start date updated.');};
$('setupHint').textContent=window.SURVEY_API?'Use your personal four-digit PIN.':'Google Sheets is not configured. Follow the setup guide.';
function autoRefresh(){if(!$('dashboard').hidden&&view!=='admin'&&view!=='account'&&!$('resetPinDialog').open&&!$('confirmDialog').open&&!$('adminDialog').open&&document.visibilityState==='visible')load(true);}
setInterval(autoRefresh,30000);document.addEventListener('visibilitychange',autoRefresh);

function actionDialog(action,args,title,text){if(busy)return;adminRequest={action,args:{...args,acknowledged:true}};$('adminDialogTitle').textContent=title;$('adminDialogText').textContent=text;$('adminDialog').showModal();}
function askUndo(b){if(busy||view!=='today'||!data)return;const r=data.rows.find(x=>x.station===b.dataset.station&&x.window===b.dataset.window&&x.canUndo);if(r)actionDialog('undo',{date:r.date,window:r.window,station:r.station,confirmationId:r.confirmationId},'Undo confirmation?','This will reopen '+r.station+' · '+r.label+'. The original confirmation will remain in the audit history.');}
function renderUsers(){const uu=data.users||[];const row=(u,buttons)=>`<div class="team-row"><div><b>${esc(u.name)}</b><small>${esc(u.role)} · ${esc(u.status)} · ${esc(u.requested?time(u.requested):'')}</small></div><div class="team-actions">${buttons}</div></div>`;const btn=(act,u,label,cls='secondary')=>`<button class="${cls}" data-user-action="${act}" data-user-id="${esc(u.id)}">${label}</button>`;$('pendingUsers').innerHTML=uu.filter(u=>u.status==='Pending').map(u=>row(u,btn('approve',u,'Approve','primary')+btn('reject',u,'Reject','danger-outline'))).join('')||'<p class="muted">No pending requests.</p>';$('activeUsers').innerHTML=uu.filter(u=>u.status==='Active').map(u=>row(u,u.role==='staff'?btn('resetPin',u,'Reset PIN')+btn('deleteUser',u,'Remove','danger-outline'):'<span class="status Completed">Manager</span>')).join('')||'<p class="muted">No accounts.</p>';$('inactiveUsers').innerHTML=uu.filter(u=>['Rejected','Deleted'].includes(u.status)).map(u=>row(u,'')).join('')||'<p class="muted">No inactive accounts.</p>';}
let resetId='';$('usersView').onclick=e=>{const b=e.target.closest('[data-user-action]');if(!b||busy||role!=='manager'||!data||!data.users)return;const u=data.users.find(x=>x.id===b.dataset.userId);if(!u)return;const a=b.dataset.userAction;if(a==='resetPin'){resetId=u.id;$('resetPinName').textContent='Set a new PIN for '+u.name+'. Existing sessions will be revoked.';$('staffNewPin').value='';$('resetPinDialog').showModal();return;}actionDialog(a,{userId:u.id},({approve:'Approve',reject:'Reject',deleteUser:'Remove'})[a]+' '+u.name+'?',a==='deleteUser'?'Access will be revoked immediately. Past confirmations are preserved.':'Confirm this registration decision.');};
$('cancelResetPin').onclick=()=>$('resetPinDialog').close();$('resetPinForm').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;try{await api('resetPin',{userId:resetId,newPin:$('staffNewPin').value,acknowledged:true});$('resetPinDialog').close();$('staffNewPin').value='';busy=false;await load(true);notice('Staff PIN updated. Existing sessions revoked.');}catch(err){$('resetPinDialog').close();notice(err.message,true);}finally{busy=false;}};
$('pinForm').onsubmit=async e=>{e.preventDefault();if(busy)return;if($('newPin').value!==$('repeatPin').value){notice('New PINs do not match.',true);return;}busy=true;try{await api('changePin',{currentPin:$('oldPin').value,newPin:$('newPin').value,acknowledged:true});e.target.reset();localLogout('PIN updated. Sign in with your new PIN.');}catch(err){notice(err.message,true);}finally{busy=false;}};
