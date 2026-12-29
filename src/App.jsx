import { menCount } from './scheduleUtils.js';
import { useState, useEffect, useRef, Fragment, lazy, Suspense } from 'react';
import { initAuth, login, isConfigured } from './auth.js';
import { emptyStore, loadProfiles, foremanNames, giveForemenCrews, PROFILE_PATH } from './profiles.js';
import { fetchVersions, LIVE_CHECK_MS, LIVE_MAX_WAIT_MS } from './liveSync.js';

// Loaded on demand — these panels are only opened deliberately, so they
// stay out of the initial bundle the TV/kiosk view has to download.
const ProfilesPanel = lazy(() => import('./ProfilesPanel.jsx'));
const TeamsMessagePanel = lazy(() => import('./TeamsMessagePanel.jsx'));

function PanelFallback(){
  return <div style={{padding:"60px",display:"flex",justifyContent:"center"}}><Spinner size={22}/></div>;
}
import { fetchScheduleFromSharePoint } from './sharepoint.js';
import { isStoreWeek, STORE_START_SAT, loadStoreWeek, saveStoreWeek, cloneWeek, composeWeek, emptyRoster, rosterFromWeek,
  loadRoster, saveRoster, createSeason, rebuildBackups, refreshBackup, backupIsBehind, seasonSaturdays, listStoreWeeks, snapshotFile, dataPath, ROSTER_PATH, loadHistory, appendHistory, loadSettingsFile, saveSettingsFile, SETTINGS_PATH } from './weekStore.js';
import { upsertJob, deleteJob, setOut, setNotes, addCopies, datesByWeek, applySeriesToWeek } from './weekEdits.js';
import { EditBar, SeasonPanel, BackupBanner, JobEditorSheet, RosterEditorSheet, OutSheet, NotesSheet } from './editing/WeekEditing.jsx';
import { JobSeriesSheet } from './editing/JobSeriesSheet.jsx';
import {
  DAY_ORDER, PM_COLORS, SYS, foremanColor, REFRESH_MS, getTodayDayName, formatDate, getWeekLabel, getSaturdayKey,
  satKeyToLabel, isStopLabel, isNonPerson, canonicalName, isOvertimeStart, prevWeekSatKey, hasTruck, todayIso, isoDate, splitCrew,
} from './scheduleUtils.js';
import MonthSearch from './MonthSearch.jsx';
import { A, APPLE_CSS, Icon, Segmented, Sheet, ChipBar, Spinner, QualBadge, PMBadge, FolderIcon, Capsule, TintedButton, CircleButton, PlainButton, tint } from './ui/apple.jsx';
import SchedulePage, { WeekStrip } from './SchedulePage.jsx';
import SignIn from './SignIn.jsx';
import { useTheme, ThemeToggle } from './ui/theme.jsx';
import { longDate, dayNameOf } from './ui/DateJump.jsx';
import RosterTab from './tabs/RosterTab.jsx';
import WeekTab from './tabs/WeekTab.jsx';
import MonthTab from './tabs/MonthTab.jsx';
import ChangesTab from './tabs/ChangesTab.jsx';
import TVMode from './tabs/TVMode.jsx';
import { loadChangeLog, saveChangeLog, diffJobFields } from './changeLog.js';
import { diffWeeks, revertEntry, revertLabel } from './historyDiff.js';
import ChangesPanel from './ChangesPanel.jsx';
import { TipLayer, TIP_CSS, HelpDot } from './ui/Tooltip.jsx';
import HelpSheet from './help/HelpSheet.jsx';
import SettingsSheet from './help/SettingsSheet.jsx';
import Tour, { tourSeen } from './help/Tour.jsx';
import { SITE, applySettings } from './siteConfig.js';
import { profileFor, rosterKey } from './profiles.js';

// The week that contains today. Always evaluated when needed (never cached at
// load) so a dashboard left open past midnight still means the real "today".
const thisWeekSat=()=>getSaturdayKey();
const STALE_KEY="hub-dash-stale-backups";
const BEHIND="it was saved after the Excel was last written";
const WRITING="the page closed while it was still updating";

// ── Responsive hook ──────────────────────────────────────────
function useIsMobile(){
  const [m,setM]=useState(()=>typeof window!=="undefined"&&window.matchMedia("(max-width: 768px)").matches);
  useEffect(()=>{
    const mq=window.matchMedia("(max-width: 768px)");
    const h=e=>setM(e.matches);
    mq.addEventListener("change",h);
    return()=>mq.removeEventListener("change",h);
  },[]);
  return m;
}

// ── Connection status (thin toolbar line) ────────────────────
function ConnectionBar({lastRefresh,nextRefresh,onRefresh,error,fileMeta,isRefreshing,isMobile,theme}){
  const liveSite=fileMeta?.source==="site";
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[]);
  const dot=error?SYS.red:SYS.green;
  const ago=lastRefresh?Math.floor((now-lastRefresh)/1000):null;
  const agoStr=ago==null?"":ago<60?`${ago}s ago`:`${Math.floor(ago/60)} min ago`;
  const next=nextRefresh?Math.max(0,Math.floor((nextRefresh-now)/1000)):null;
  return(
    <div role="status" className="glass-bar" style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:isMobile?"6px 16px":"6px 28px",fontSize:12,
      color:A.label2,backgroundImage:error?`linear-gradient(${tint(SYS.red,0.14)},${tint(SYS.red,0.14)})`:"none",borderBottom:`0.5px solid ${A.sep}`,minHeight:42}}>
      <div style={{display:"flex",alignItems:"center",gap:8,minWidth:0,overflow:"hidden",whiteSpace:"nowrap"}}>
        <span style={{width:7,height:7,borderRadius:"50%",background:dot,flexShrink:0,boxShadow:`0 0 0 3px ${tint(dot,0.2)}`}}/>
        <span style={{color:error?SYS.red:A.label,fontWeight:500}}>{error?`Couldn’t refresh: ${error}`:fileMeta?.source==="site"?"Live · site data":"Live from SharePoint"}</span>
        {!isMobile&&fileMeta?.fileName&&!error&&<span title={fileMeta?.matchedBy?`Matched by: ${fileMeta.matchedBy}`:undefined} style={{overflow:"hidden",textOverflow:"ellipsis"}}>{fileMeta.fileName}</span>}
        {!isMobile&&fileMeta?.lastModified&&<span>Saved {new Date(fileMeta.lastModified).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})}</span>}
      </div>
      <div className="tnum" style={{display:"flex",alignItems:"center",gap:10,flexShrink:0}}>
        {!isMobile&&liveSite&&!error&&<span>Changes show up within seconds</span>}
        {!isMobile&&!liveSite&&agoStr&&<span>Updated {agoStr}{next!=null&&` · next in ${Math.floor(next/60)}:${String(next%60).padStart(2,"0")}`}</span>}
        <button type="button" onClick={onRefresh} disabled={isRefreshing} className="ap-btn ap-press" aria-label="Refresh now" title="Refresh now" style={{
          display:"inline-flex",alignItems:"center",gap:5,background:"none",border:"none",color:isRefreshing?A.label3:A.tint,cursor:isRefreshing?"default":"pointer",fontSize:12,padding:"2px 4px"}}>
          {isRefreshing?<Spinner size={13}/>:<Icon name="refresh" size={14} weight={2.2}/>}{!isMobile&&(isRefreshing?"Refreshing…":"Refresh")}
        </button>
        <ThemeToggle theme={theme} size={30}/>
      </div>
    </div>
  );
}


// ── Mobile tab bar (UITabBar) ────────────────────────────────
function BottomNav({tabs,activeGroup,onPick}){
  return(
    <nav aria-label="Sections" data-tour="nav" className="glass-bar" style={{position:"fixed",bottom:0,left:0,right:0,zIndex:500,display:"flex",
      borderTop:`0.5px solid ${A.sep}`,paddingBottom:"env(safe-area-inset-bottom)"}}>
      {tabs.map(t=>{
        const active=activeGroup===t.id;
        return(
          <button key={t.id} type="button" onClick={()=>onPick(t.id)} aria-current={active?"page":undefined} className="ap-btn" style={{
            flex:1,minWidth:0,display:"flex",flexDirection:"column",alignItems:"center",gap:3,padding:"7px 0 5px",background:"transparent",
            border:"none",cursor:"pointer",color:active?A.tint:"#8E8E93",position:"relative"}}>
            <Icon name={t.icon} size={24} weight={active?2.1:1.7}/>
            <span style={{fontSize:10,fontWeight:500,letterSpacing:0.1}}>{t.l}</span>
            {t.badge>0&&<span className="tnum" style={{position:"absolute",top:3,left:"calc(50% + 6px)",minWidth:17,height:17,borderRadius:999,background:SYS.red,color:"#fff",fontSize:11,fontWeight:600,display:"flex",alignItems:"center",justifyContent:"center",padding:"0 5px"}}>{t.badge}</span>}
          </button>
        );
      })}
    </nav>
  );
}

// ── Main App ─────────────────────────────────────────────────
function readPersonLink(){
  if(typeof window==="undefined") return null;
  const p=new URLSearchParams(window.location.hash.slice(1));
  const pm=(p.get("pm")||"").trim().toUpperCase();
  if(pm) return {key:`pm:${pm}`,view:"pm"};
  const person=(p.get("person")||"").trim();
  if(person) return {key:rosterKey(person),view:"journeyman"};
  return null;
}

export default function App(){
  const theme=useTheme();
  const [weeksCache,setWeeksCache]=useState({});
  const [currentWeekSat,setCurrentWeekSat]=useState(thisWeekSat);
  const [loadingWeek,setLoadingWeek]=useState(null);
  const currentWeekSatRef=useRef(currentWeekSat);
  const data=weeksCache[currentWeekSat]||{};
  const [selectedDay,setSelectedDay]=useState(getTodayDayName());
  // "checking" → looking for an existing Microsoft session; "signedOut" → show the
  // sign-in screen; "live" → the dashboard. There is no demo mode: the schedule only
  // ever comes from SharePoint.
  const [mode,setMode]=useState(()=>isConfigured()?"checking":"signedOut");
  const [signingIn,setSigningIn]=useState(false);
  // Today's date, kept current so "Today" and the highlighted day are right after midnight
  const [todayKey,setTodayKey]=useState(todayIso);
  useEffect(()=>{
    const t=setInterval(()=>setTodayKey(k=>{const n=todayIso();return n===k?k:n;}),30000);
    return()=>clearInterval(t);
  },[]);
  // The date picked in a month view (jump / Today / tapped). `seq` re-triggers scrolling to it.
  const [focus,setFocus]=useState(null);
  const [lastRefresh,setLastRefresh]=useState(Date.now());
  const [nextRefresh,setNextRefresh]=useState(Date.now()+REFRESH_MS);
  // Deep links (#pm=D, #person=Name) open that person's month on the Roster page
  const [initialLink]=useState(readPersonLink);
  const [activeTab,setActiveTab]=useState(()=>initialLink?"roster":"schedule");
  // Roster page: this week's crews, or a month of foremen / journeymen / apprentices / PMs (and one person's month)
  const [crewMonth,setCrewMonth]=useState(()=>initialLink?{view:initialLink.view,person:initialLink.key}:{view:"week",person:null});
  const [changesOpen,setChangesOpen]=useState(false);
  const [error,setError]=useState(null);
  const [fileMeta,setFileMeta]=useState(null);
  const [isRefreshing,setIsRefreshing]=useState(false);
  const [flashedJobs,setFlashedJobs]=useState(new Set());
  const isMobile=useIsMobile();
  const [helpOpen,setHelpOpen]=useState(false);
  const [tourOpen,setTourOpen]=useState(false);
  // Calendar and Crew each hold two views; remember which one was open last
  const [lastSub,setLastSub]=useState({calendar:"week",crew:"roster"});
  const touchRef=useRef(null);
  const [tvMode,setTvMode]=useState(()=>typeof window!=="undefined"&&window.location.hash==="#tv");
  const [changeLog,setChangeLog]=useState(loadChangeLog);
  const [monthCursor,setMonthCursor]=useState(()=>{const t=new Date();return new Date(t.getFullYear(),t.getMonth(),1);});
  // Load state per week file: 'loading' | 'loaded' | 'failed' (drives month search progress)
  const [weekStatus,setWeekStatus]=useState({});
  // Site-owned weeks: SharePoint eTag + whether the file exists, per week
  const [storeMeta,setStoreMeta]=useState({});
  const [saveState,setSaveState]=useState(null);
  // Weeks whose backup Excel is missing saved changes: {satKey: reason}.
  // Kept across reloads and retried until the write succeeds.
  const [staleBackups,setStaleBackups]=useState(()=>{
    try{ return JSON.parse(localStorage.getItem(STALE_KEY))||{}; }catch{ return {}; }
  });
  const [retryingBackups,setRetryingBackups]=useState(false);
  const retryingRef=useRef(false);
  const writingRef=useRef({}); // backup writes running right now, per week
  const checkedBackups=useRef(new Set());
  const [editing,setEditing]=useState(null); // {kind:'job'|'roster'|'out'|'notes', day, job, tab}
  // One roster for every site-owned week (Schedule/Site Data/roster.json)
  const [master,setMaster]=useState(null); // {roster, eTag, exists}
  const masterRef=useRef(null);
  const masterPromise=useRef(null);
  const [seasonStatus,setSeasonStatus]=useState({});
  const weeksCacheRef=useRef(weeksCache);
  const editSatRef=useRef(null);
  // Saves in progress / made, per week, so a slower read never undoes one
  const savingRef=useRef({});
  const savedCountRef=useRef({});
  // What is open right now, for code that runs on a timer
  const openRef=useRef({});
  useEffect(()=>{weeksCacheRef.current=weeksCache;},[weeksCache]);
  // Schedule search: query + Day/Month scope + month view (jobs or a role) + open person.
  // Lives here so it survives switching tabs.
  // Deep links: #pm=D or #person=<roster name> open that person's month
  // (PMs can bookmark their own link).
  const [search,setSearch]=useState(()=>{
    return {query:"",scope:"day",view:"jobs",person:null,fromMonth:false};
  });
  // Installer profiles — shared by the profiles editor and the Teams composer
  // so real names show up in messages without reloading the file each time.
  const [profiles,setProfiles]=useState(emptyStore());
  useEffect(()=>{
    if(mode!=="live") return;
    let alive=true;
    loadProfiles().then(p=>{ if(alive) setProfiles(p); }).catch(()=>{ /* first run: no file yet */ });
    return()=>{alive=false;};
  },[mode]);
  useEffect(()=>{saveChangeLog(changeLog);},[changeLog]);
  // Retry failed backup writes on their own. Ones only spotted on load wait
  // for the button, so no sign-in popup appears out of nowhere.
  const failedBackups=Object.fromEntries(Object.entries(staleBackups).filter(([k])=>!writingRef.current[k]));
  const retryKeys=Object.keys(failedBackups).filter(k=>failedBackups[k]!==BEHIND).join();
  useEffect(()=>{
    if(mode!=="live"||!retryKeys) return;
    const timer=setInterval(()=>retryBackups(retryKeys.split(",")),30000);
    return()=>clearInterval(timer);
  },[mode,retryKeys]);
  const savedWeek=!!storeMeta[currentWeekSat]?.exists;
  useEffect(()=>{
    if(mode!=="live"||!savedWeek||checkedBackups.current.has(currentWeekSat)) return;
    checkedBackups.current.add(currentWeekSat);
    backupIsBehind(currentWeekSat)
      .then(behind=>{ if(behind&&!staleBackups[currentWeekSat]&&!writingRef.current[currentWeekSat]) noteBackup(currentWeekSat,BEHIND); })
      .catch(e=>console.warn("Backup check failed",e));
  },[mode,currentWeekSat,savedWeek]);
  // Company settings (Site Data/settings.json): load once signed in. Missing
  // file = built-in values. settingsRev re-renders everything after a change.
  const [settingsFile,setSettingsFile]=useState(null);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [,setSettingsRev]=useState(0);
  useEffect(()=>{
    if(mode!=="live") return;
    loadSettingsFile().then(f=>{ applySettings(f.exists?f.settings:null); setSettingsFile(f); setSettingsRev(r=>r+1); })
      .catch(e=>console.warn("Settings not loaded, using built-in values:",e));
  },[mode]);
  async function saveSettings(next){
    const f=settingsFile||{};
    try{
      const saved=await saveSettingsFile(next,{eTag:f.eTag,exists:!!f.exists});
      const had=new Set(SITE.foremen.map(x=>rosterKey(x.name)));
      const fresh=saved.settings.foremen.map(x=>x.name).filter(n=>!had.has(rosterKey(n)));
      applySettings(saved.settings); setSettingsFile(saved); setSettingsRev(r=>r+1);
      if(fresh.length){
        const r=await addForemanCrews(fresh,foremanNames(profiles));
        if(r.error) window.alert(`Settings saved, but the new crew wasn’t added: ${r.error}`);
      }
      return true;
    }catch(e){
      if(e.conflict){
        try{ const fresh=await loadSettingsFile(); if(fresh.exists) applySettings(fresh.settings); setSettingsFile(fresh); setSettingsRev(r=>r+1); }catch{ /* keep ours */ }
        return "Someone else saved the settings a moment ago. Their version is loaded now: close this, check it and make your change again.";
      }
      return e.message;
    }
  }
  // Keep #tv in the URL so a kiosk machine can bookmark TV mode directly
  useEffect(()=>{
    if(tvMode){
      if(window.location.hash!=="#tv") window.history.replaceState(null,"","#tv");
    } else if(window.location.hash==="#tv"){
      window.history.replaceState(null,"",window.location.pathname+window.location.search);
    }
  },[tvMode]);
  // Keep the address bar pointing at the open person/PM month so it can be bookmarked
  useEffect(()=>{
    if(tvMode) return;
    const p=activeTab==="roster"&&crewMonth.view!=="week"&&crewMonth.person;
    const want=p?(p.startsWith("pm:")?`#pm=${encodeURIComponent(p.slice(3))}`:`#person=${encodeURIComponent(p)}`):"";
    const curHash=window.location.hash;
    if(want&&curHash!==want) window.history.replaceState(null,"",want);
    else if(!want&&/^#(pm|person)=/.test(curHash)) window.history.replaceState(null,"",window.location.pathname+window.location.search);
  },[tvMode,activeTab,crewMonth.view,crewMonth.person]);
  function enterTV(){
    setTvMode(true);
    document.documentElement.requestFullscreen?.().catch(()=>{});
  }
  function exitTV(){
    setTvMode(false);
    if(document.fullscreenElement) document.exitFullscreen?.().catch(()=>{});
  }

  // Try auto-login on mount
  useEffect(()=>{
    if(!isConfigured()) return;
    (async()=>{
      try {
        const token = await initAuth();
        if(token){
          const sat=thisWeekSat();
          setMode("live");
          setCurrentWeekSat(sat);
          currentWeekSatRef.current=sat;
          await refreshData();
        } else setMode("signedOut");
      } catch(e){ console.log("Auto-login skipped:", e); setMode("signedOut"); }
    })();
  },[]);

  // First visit: once the schedule has loaded, walk the person through the page
  const hasData=Object.keys(weeksCache).length>0;
  useEffect(()=>{
    if(mode!=="live"||!hasData||tvMode||tourSeen()) return;
    const t=setTimeout(()=>setTourOpen(true),900);
    return()=>clearTimeout(t);
  },[mode,hasData,tvMode]);

  // Auto-refresh
  useEffect(()=>{
    if(mode!=="live") return;
    const t=setInterval(()=>refreshData(), REFRESH_MS);
    return()=>clearInterval(t);
  },[mode]);

  // Near-instant updates (liveSync.js): every few seconds compare version
  // tags and download only what someone else changed. The 2-minute refresh
  // above stays as a safety net, and for the older Excel weeks.
  const liveRef=useRef(null);
  const actedRef=useRef({}); // tag already downloaded, per file
  liveRef.current=async()=>{
    const sats=Object.keys(weeksCacheRef.current).filter(k=>isStoreWeek(k)&&storeMeta[k]);
    const years=[...new Set([currentWeekSat,...sats].filter(isStoreWeek).map(k=>k.slice(0,4)))].sort();
    if(!years.length) return;
    const tags=await fetchVersions(years);
    const changed=(path,known)=>(tags[path]||null)!==(known||null)&&actedRef.current[path]!==(tags[path]||null);
    const done=path=>{actedRef.current[path]=tags[path]||null;};

    const m=masterRef.current;
    if(m&&tags[ROSTER_PATH]&&openRef.current.editing!=="roster"&&changed(ROSTER_PATH,m.eTag)){
      const f=await loadRoster();
      if(f.exists&&masterRef.current===m&&openRef.current.editing!=="roster"){ applyMaster(f); recomposeAll(f.roster); done(ROSTER_PATH); }
    }

    let updated=false;
    for(const sat of sats){
      const path=dataPath(sat);
      if(savingRef.current[sat]||!changed(path,storeMeta[sat].eTag)) continue;
      const unchanged=weekGuard(sat);
      const week=await loadStoreWeek(sat,masterRef.current?.roster);
      if(!unchanged()) continue;
      const meta=week._meta; delete week._meta;
      setStoreMeta(st=>({...st,[sat]:meta}));
      ingestWeek(sat,week);
      done(path); updated=true;
      if(sat===currentWeekSatRef.current) setFileMeta(meta);
      if(openRef.current.changes&&sat===currentWeekSatRef.current) loadWeekHistory(sat);
    }
    if(updated) setLastRefresh(Date.now());

    // Open settings keep their version, so saving notices the other change
    if(settingsFile&&!openRef.current.settings&&changed(SETTINGS_PATH,settingsFile.eTag)){
      const f=await loadSettingsFile();
      if(!openRef.current.settings){ applySettings(f.exists?f.settings:null); setSettingsFile(f); setSettingsRev(r=>r+1); done(SETTINGS_PATH); }
    }
    if(changed(PROFILE_PATH,profiles.eTag)){
      const p=await loadProfiles();
      setProfiles(p); done(PROFILE_PATH);
    }
  };
  useEffect(()=>{
    if(mode!=="live") return;
    let stopped=false,busy=false,timer=null,fails=0;
    const tick=async()=>{
      if(stopped||busy) return;
      clearTimeout(timer);
      // A tab nobody can see waits; it checks the moment it's shown again
      if(document.hidden) return;
      busy=true;
      let wait=LIVE_CHECK_MS;
      try{
        await liveRef.current();
        if(fails>=3) setError(null);
        fails=0;
      }catch(e){
        fails++;
        wait=Math.min(LIVE_MAX_WAIT_MS,Math.max(e.retryAfter||0,LIVE_CHECK_MS*2**fails));
        console.warn("Live check failed",e);
        if(fails===3) setError(e.message);
      }
      busy=false;
      if(!stopped) timer=setTimeout(tick,wait);
    };
    const wake=()=>{ if(!document.hidden&&!fails) tick(); };
    document.addEventListener("visibilitychange",wake);
    window.addEventListener("focus",wake);
    window.addEventListener("online",wake);
    timer=setTimeout(tick,LIVE_CHECK_MS);
    return()=>{
      stopped=true;clearTimeout(timer);
      document.removeEventListener("visibilitychange",wake);
      window.removeEventListener("focus",wake);
      window.removeEventListener("online",wake);
    };
  },[mode]);

  // (Removed) The dashboard previously auto-switched the selected day to
  // the real-world "today" every minute. That overrode a scheduler's
  // manual day choice, so it's gone — the selected day now stays put until
  // the user changes it. Initial default is still today (see useState above).

  // Prefetch the prior week so Monday's "new job" / "moved crew" checks can
  // compare against last week's Friday + Saturday. Runs whenever the viewed
  // week changes in live mode; fetchWeek no-ops if it's already cached.
  useEffect(()=>{
    if(mode!=="live") return;
    const prevSat=prevWeekSatKey(currentWeekSat);
    if(prevSat&&!weeksCache[prevSat]) fetchWeek(prevSat,{once:true});
  },[mode,currentWeekSat]);

  // 2027 onward the site owns the data (JSON in SharePoint); earlier weeks
  // still come from the Excel log books.
  async function loadWeekData(satKey,{freshRoster=false}={}){
    if(isStoreWeek(satKey)){
      let m=await ensureMaster();
      if(freshRoster){
        // Pick up roster changes other people saved (not while the roster
        // editor is open: saving must still notice the other change)
        try{ const f=await loadRoster(); if(f.exists&&f.eTag!==m.eTag&&openRef.current.editing!=="roster"){ applyMaster(f); recomposeAll(f.roster); m=f; } }catch{ /* keep the one we have */ }
      }
      return loadStoreWeek(satKey,m.roster);
    }
    return fetchScheduleFromSharePoint(new Date(satKey+'T12:00:00'));
  }
  function applyMaster(m){ masterRef.current=m; setMaster(m); }
  // Load the global roster; the first time, start it from the newest
  // Excel log book roster and save it so everyone shares the same one.
  async function ensureMaster(){
    if(masterRef.current) return masterRef.current;
    if(!masterPromise.current) masterPromise.current=(async()=>{
      let m=await loadRoster();
      if(!m.exists){
        const roster=(await bootstrapRoster())||emptyRoster();
        try{ m=await saveRoster(roster,{exists:false}); }
        catch(e){ m=e.conflict?await loadRoster():{roster,eTag:null,exists:false}; }
      }
      applyMaster(m);
      return m;
    })().catch(e=>{masterPromise.current=null;throw e;});
    return masterPromise.current;
  }
  async function bootstrapRoster(){
    const cache=weeksCacheRef.current;
    const keys=Object.keys(cache).filter(k=>!isStoreWeek(k)).sort().reverse();
    for(const k of keys){ const r=rosterFromWeek(cache[k]); if(r) return r; }
    const nowSat=thisWeekSat();
    let sat=nowSat<STORE_START_SAT?nowSat:prevWeekSatKey(STORE_START_SAT);
    for(let i=0;i<10&&sat;i++,sat=prevWeekSatKey(sat)){
      try{ const w=await fetchScheduleFromSharePoint(new Date(sat+'T12:00:00')); const r=rosterFromWeek(w); if(r) return r; }catch{ /* try the week before */ }
    }
    return null;
  }

  async function refreshData(){
    const satKey=currentWeekSatRef.current;
    try {
      setError(null);
      setIsRefreshing(true);
      const unchanged=weekGuard(satKey);
      const newData=await loadWeekData(satKey,{freshRoster:true});
      if(!unchanged()) return;
      let meta=null;
      if(newData._meta){meta=newData._meta;delete newData._meta;}
      if(meta) setFileMeta(meta);
      if(meta?.source==="site") setStoreMeta(st=>({...st,[satKey]:meta}));
      ingestWeek(satKey,newData);
      setWeekStatus(st=>({...st,[satKey]:"loaded"}));
      setLastRefresh(Date.now());
      setNextRefresh(Date.now()+REFRESH_MS);
    } catch(e){
      console.error("Refresh failed:",e);
      setError(e.message);
    } finally {
      setIsRefreshing(false);
    }
  }

  // False once this site saved (or is saving) the week after the call
  function weekGuard(satKey){
    const n=savedCountRef.current[satKey]||0;
    return()=>!savingRef.current[satKey]&&(savedCountRef.current[satKey]||0)===n;
  }

  // Put a week into the cache, flashing and logging what changed
  function ingestWeek(satKey,newData){
      setWeeksCache(prev=>{
        const oldData=prev[satKey]||{};
        const changed=new Set();
        const entries=[];
        const hadAny=DAY_ORDER.some(day=>(oldData[day]?.jobs||[]).length>0);
        for(const day of DAY_ORDER){
          const oldJobs=oldData[day]?.jobs||[];
          const newJobs=newData[day]?.jobs||[];
          for(const nj of newJobs){
            const oj=oldJobs.find(j=>j.num===nj.num);
            if(!oj){
              changed.add(`${day}-${nj.num}`);
              if(hadAny) entries.push({ts:Date.now(),day,num:nj.num,customer:nj.customer,kind:"added",details:[`${nj.onsiteTime||"TBD"}${nj.location?` · ${nj.location}`:""}`]});
            } else if(JSON.stringify(oj)!==JSON.stringify(nj)){
              changed.add(`${day}-${nj.num}`);
              if(hadAny){
                const details=diffJobFields(oj,nj);
                if(details.length) entries.push({ts:Date.now(),day,num:nj.num,customer:nj.customer,kind:"changed",details});
              }
            }
          }
          if(hadAny){
            for(const oj of oldJobs){
              if(!newJobs.find(j=>j.num===oj.num)){
                entries.push({ts:Date.now(),day,num:oj.num,customer:oj.customer,kind:"removed",details:[]});
              }
            }
          }
        }
        if(changed.size>0){setFlashedJobs(changed);setTimeout(()=>setFlashedJobs(new Set()),4000);}
        if(entries.length>0) setChangeLog(log=>[...entries,...log].slice(0,100));
        return{...prev,[satKey]:newData};
      });
  }

  // ── Editing (site-owned weeks) ─────────────────────────────
  // `mutate` is a pure edit on a copy of the week. If someone else saved
  // first, the latest copy is loaded and the same edit is replayed once.
  // Shared change history (Site Data/History/<year>/<week>.json), per week
  const [history,setHistory]=useState({});
  async function loadWeekHistory(satKey){
    if(mode!=="live"||!isStoreWeek(satKey)) return;
    setHistory(h=>({...h,[satKey]:{...(h[satKey]||{entries:[]}),state:"loading"}}));
    try{ const r=await loadHistory(satKey); setHistory(h=>({...h,[satKey]:{entries:r.entries,state:"ready"}})); }
    catch(e){ setHistory(h=>({...h,[satKey]:{...(h[satKey]||{entries:[]}),state:"error",error:e.message}})); }
  }
  // After a save: write what changed to the shared history. A failed history
  // write never undoes the save; it only shows on the Changes panel.
  function recordHistory(satKey,before,after,extra){
    let entries;
    try{ entries=diffWeeks(before,after); }catch(e){ console.warn("History diff failed",e); return; }
    if(!entries.length) return;
    if(extra) entries=entries.map(e=>({...e,...extra}));
    appendHistory(satKey,entries)
      .then(all=>{ if(all) setHistory(h=>({...h,[satKey]:{entries:all,state:"ready"}})); })
      .catch(e=>setHistory(h=>({...h,[satKey]:{...(h[satKey]||{entries:[]}),state:"error",error:`Saved, but the change history couldn’t be updated: ${e.message}`}})));
  }
  // Undo one history entry: back up the week file first, then save the
  // week with that one change put back. Returns true or an error message.
  async function revertChange(satKey,entry){
    try{ await snapshotFile(dataPath(satKey)); }catch(e){ return e.message; }
    let base=weeksCache[satKey], meta=storeMeta[satKey];
    if(!base||!meta){
      try{ const fresh=await loadStoreWeek(satKey,masterRef.current?.roster); meta=fresh._meta||{}; delete fresh._meta; base=fresh; }
      catch(e){ return e.message; }
    }
    const r=await editWeek(satKey,w=>revertEntry(w,entry),{base,meta,quiet:true,historyExtra:{revertOf:entry.id,revertNote:revertLabel(entry)}});
    return r.ok?true:r.error;
  }
  function noteBackup(satKey,error){
    setStaleBackups(st=>{
      if(!error&&!(satKey in st)) return st;
      const next={...st};
      if(error) next[satKey]=error; else delete next[satKey];
      try{ localStorage.setItem(STALE_KEY,JSON.stringify(next)); }catch{ /* kept for this visit only */ }
      return next;
    });
  }
  // The backup is written after the save returns. It stays marked until it
  // lands, so closing the page part-way is picked up next time.
  function followBackup(satKey,backup){
    writingRef.current[satKey]=(writingRef.current[satKey]||0)+1;
    noteBackup(satKey,WRITING);
    return backup.catch(e=>({ok:false,error:e.message})).then(b=>{
      if(--writingRef.current[satKey]===0) delete writingRef.current[satKey];
      if(!b.superseded) noteBackup(satKey,b.ok?null:b.error);
      return b;
    });
  }
  async function retryBackups(satKeys){
    if(retryingRef.current) return;
    retryingRef.current=true;setRetryingBackups(true);
    try{
      const m=await ensureMaster();
      for(const sat of satKeys){
        if(writingRef.current[sat]) continue;
        try{ const b=await refreshBackup(sat,m.roster); noteBackup(sat,b.ok?null:b.error); }
        catch(e){ noteBackup(sat,e.message); }
      }
    }catch(e){ console.warn("Backup retry failed",e); }
    finally{ retryingRef.current=false;setRetryingBackups(false); }
  }
  async function editWeek(satKey,mutate,opts={}){
    savingRef.current[satKey]=(savingRef.current[satKey]||0)+1;
    try{ return await writeWeek(satKey,mutate,opts); }
    finally{
      savedCountRef.current[satKey]=(savedCountRef.current[satKey]||0)+1;
      if(--savingRef.current[satKey]===0) delete savingRef.current[satKey];
    }
  }
  async function writeWeek(satKey,mutate,{base:givenBase,meta:givenMeta,quiet=false,historyExtra=null}){
    if(!quiet) setSaveState({status:"saving"});
    let base=givenBase||weeksCache[satKey]||{};
    let meta=givenMeta||storeMeta[satKey]||{};
    for(let attempt=0;attempt<2;attempt++){
      try{
        const next=mutate(cloneWeek(base));
        const {week,backup}=await saveStoreWeek(satKey,next,{eTag:meta.eTag,exists:!!meta.exists,roster:masterRef.current?.roster});
        const m=week._meta; delete week._meta;
        const written=followBackup(satKey,backup);
        recordHistory(satKey,base,week,historyExtra);
        setStoreMeta(st=>({...st,[satKey]:m}));
        ingestWeek(satKey,week);
        setWeekStatus(st=>({...st,[satKey]:"loaded"}));
        if(satKey===currentWeekSatRef.current) setFileMeta(m);
        if(!quiet){
          const at=Date.now();
          setSaveState({status:"saved",at});
          written.then(b=>setSaveState(st=>st?.status==="saved"&&st.at===at&&!b.superseded?{...st,backup:b}:st));
        }
        return quiet?{ok:true}:true;
      }catch(e){
        if(e.conflict&&attempt===0){
          try{
            const fresh=await loadStoreWeek(satKey,masterRef.current?.roster);
            meta=fresh._meta||{}; delete fresh._meta; base=fresh;
            continue;
          }catch(e2){ if(!quiet) setSaveState({status:"error",message:e2.message}); return quiet?{ok:false,error:e2.message}:false; }
        }
        if(!quiet) setSaveState({status:"error",message:e.message});
        return quiet?{ok:false,error:e.message}:false;
      }
    }
    return false;
  }
  // After a Teams send: tick "Guys know" on that job. One at a time, each
  // on a fresh copy of the week, so quick sends don't collide.
  const tellQueue=useRef(Promise.resolve());
  function markCrewTold(satKey,day,jobId){
    const next=tellQueue.current.then(async()=>{
      const m=await ensureMaster();
      const fresh=await loadStoreWeek(satKey,m.roster);
      const meta=fresh._meta||{};delete fresh._meta;
      const r=await editWeek(satKey,w=>{ const j=w[day]?.jobs.find(x=>x.id===jobId); if(j) j.crewTold=true; return w; },{base:fresh,meta,quiet:true});
      return r.ok;
    }).catch(e=>{ console.warn("Couldn't tick Guys know",e); return false; });
    tellQueue.current=next;
    return next;
  }
  // Save a job, then copy it onto dates in other weeks (month-wide add).
  // Each other week is read fresh from SharePoint and copied to Snapshots
  // before it is changed; a week whose backup copy fails is left alone.
  async function saveJobWithCopies(day,job,opts){
    const {alsoDates=[],moveAway=false,...rest}=opts||{};
    const noFolderDates=rest.noFolderDates||[];
    // Moving to another week: copy there first, remove the original only if every copy landed
    if(moveAway&&!Object.keys(datesByWeek(alsoDates,ds=>getSaturdayKey(new Date(ds+"T12:00:00")))).every(k=>isStoreWeek(k)&&k!==editSatRef.current)){
      setSaveState({status:"error",message:"That date is outside the weeks the site can write to."});return false;
    }
    const ok=moveAway?true:await editWeek(editSatRef.current,w=>upsertJob(w,day,job,rest));
    if(!ok||!alsoDates.length) return ok;
    const roster=masterRef.current?.roster;
    const groups=datesByWeek(alsoDates,ds=>getSaturdayKey(new Date(ds+"T12:00:00")));
    const sats=Object.keys(groups).filter(k=>isStoreWeek(k)&&k!==editSatRef.current).sort();
    const failed=[];let done=0;
    const copy={...job,id:undefined};
    for(const sat of sats){
      setSaveState({status:"copying",done,total:sats.length});
      try{
        await snapshotFile(dataPath(sat));
        const fresh=await loadStoreWeek(sat,roster);
        const meta=fresh._meta||{};delete fresh._meta;
        const r=await editWeek(sat,w=>addCopies(w,copy,groups[sat],noFolderDates),{base:fresh,meta,quiet:true});
        if(!r.ok) failed.push(`${satKeyToLabel(sat)}: ${r.error}`);
      }catch(e){ failed.push(`${satKeyToLabel(sat)}: ${e.message}`); }
      done++;
    }
    if(moveAway&&!failed.length){
      const gone=await editWeek(editSatRef.current,w=>deleteJob(w,rest.fromDay,job.id));
      if(!gone) return false;
    }
    setSaveState({status:"copied",total:sats.length,failed,at:Date.now()});
    return !(moveAway&&failed.length);
  }
  // Shift and/or mass edit the days of one job (see jobSeries.js). Every week
  // involved is copied to Snapshots, then read fresh and written. Weeks that
  // receive days are written first (they also drop the days leaving them);
  // weeks that only lose days are written last, so a failure never loses a job.
  async function applySeriesItems(items){
    const roster=masterRef.current?.roster;
    const sats=[...new Set(items.flatMap(i=>[i.fromSat,i.toSat]))].sort();
    if(!sats.every(isStoreWeek)){setSaveState({status:"error",message:"One of those dates is outside the weeks the site can write to."});return false;}
    const incoming=new Set(items.map(i=>i.toSat));
    const order=[...sats.filter(s=>incoming.has(s)),...sats.filter(s=>!incoming.has(s))];
    const failed=[];let done=0;
    for(const sat of order){
      setSaveState({status:"series",done,total:order.length});
      try{
        await snapshotFile(dataPath(sat));
        const fresh=await loadStoreWeek(sat,roster);
        const meta=fresh._meta||{};delete fresh._meta;
        const remove=items.filter(i=>i.fromSat===sat).map(i=>({day:i.fromDay,id:i.id}));
        const place=items.filter(i=>i.toSat===sat).map(i=>({day:i.toDay,job:i.job}));
        const r=await editWeek(sat,w=>applySeriesToWeek(w,{remove,place}),{base:fresh,meta,quiet:true,historyExtra:{series:true}});
        if(!r.ok){failed.push(`${satKeyToLabel(sat)}: ${r.error}`);break;}
      }catch(e){failed.push(`${satKeyToLabel(sat)}: ${e.message}`);break;}
      done++;
    }
    setSaveState({status:"seriesDone",total:order.length,done,failed,at:Date.now()});
    return !failed.length;
  }
  // Save the global roster, show it on every loaded week, then rewrite
  // the backup log books from this week on in the background.
  async function editRoster(input){
    const m=masterRef.current||{};
    // A foreman never sits in Unassigned: they get their own crew
    const {roster}=giveForemenCrews(input,[],foremanNames(profiles));
    // Copy the current roster.json aside before changing it
    try{ await snapshotFile(ROSTER_PATH); }catch(e){ return e.message; }
    let saved;
    try{ saved=await saveRoster(roster,{eTag:m.eTag,exists:!!m.exists}); }
    catch(e){
      if(e.conflict){
        try{ const fresh=await loadRoster(); applyMaster(fresh); recomposeAll(fresh.roster); }catch{ /* keep ours */ }
        return "Someone else changed the roster while you were editing. Their version is loaded — close this and make your change again.";
      }
      return e.message;
    }
    applyMaster(saved);
    recomposeAll(saved.roster);
    const nowSat=thisWeekSat();
    const fromSat=nowSat>STORE_START_SAT?nowSat:STORE_START_SAT;
    setSaveState({status:"rebuilding",done:0,total:0});
    rebuildBackups(fromSat,saved.roster,{onProgress:p=>setSaveState({status:"rebuilding",...p})})
      .then(r=>{ r.behind.forEach(b=>noteBackup(b.satKey,b.error)); setSaveState({status:"rebuilt",total:r.total,failed:r.failed}); })
      .catch(e=>setSaveState({status:"rebuilt",total:0,failed:[e.message]}));
    return true;
  }
  // Give each new foreman (and any sitting in Unassigned) their own crew, on
  // the roster as it is in SharePoint right now. No site roster yet = nothing.
  async function addForemanCrews(names,foremen){
    try{
      const f=await loadRoster();
      if(!f.exists) return {added:[]};
      applyMaster(f); recomposeAll(f.roster);
      const {roster,added}=giveForemenCrews(f.roster,names,foremen);
      if(!added.length) return {added};
      const res=await editRoster(roster);
      return res===true?{added}:{added:[],error:res};
    }catch(e){ return {added:[],error:e.message}; }
  }
  // Foremen already waiting in Unassigned, once per visit
  const crewsChecked=useRef(false);
  useEffect(()=>{
    if(mode!=="live"||tvMode||crewsChecked.current||!master?.exists||!profiles.exists) return;
    crewsChecked.current=true;
    if(giveForemenCrews(master.roster,[],foremanNames(profiles)).added.length)
      addForemanCrews([],foremanNames(profiles)).then(r=>{ if(r.error) console.warn("Foreman crews not added:",r.error); });
  },[mode,tvMode,master,profiles]);
  // People tab: read the site roster without creating it (read only)
  async function loadSiteRoster(){
    if(masterRef.current) return;
    try{ const f=await loadRoster(); if(f.exists&&!masterRef.current) applyMaster(f); }catch{ /* crews just aren't offered */ }
  }
  function recomposeAll(roster){
    setWeeksCache(prev=>{
      const next={...prev};
      for(const k of Object.keys(prev)) if(isStoreWeek(k)&&Object.keys(prev[k]||{}).length) next[k]=composeWeek(k,roster,prev[k]);
      return next;
    });
  }
  async function checkSeason(year){
    setSeasonStatus(st=>({...st,[year]:{...(st[year]||{}),state:st[year]?.state==="creating"?"creating":"checking"}}));
    try{
      const sats=seasonSaturdays(year);
      const have=await listStoreWeeks([...new Set(sats.map(x=>x.slice(0,4)))]);
      setSeasonStatus(st=>({...st,[year]:{...(st[year]||{}),state:st[year]?.state==="creating"?"creating":"ready",total:sats.length,existing:sats.filter(x=>have.has(x)).length}}));
    }catch(e){ setSeasonStatus(st=>({...st,[year]:{state:"error",message:e.message}})); }
  }
  async function createAllWeeks(year){
    try{
      const m=await ensureMaster();
      setSeasonStatus(st=>({...st,[year]:{...(st[year]||{}),state:"creating",done:0,todo:0}}));
      const r=await createSeason(year,m.roster,{onProgress:p=>setSeasonStatus(st=>({...st,[year]:{...(st[year]||{}),state:"creating",done:p.done,todo:p.total}}))});
      r.behind.forEach(b=>noteBackup(b.satKey,b.error));
      setSeasonStatus(st=>({...st,[year]:{...(st[year]||{}),state:"ready",failed:r.failed}}));
      await checkSeason(year);
      if(isStoreWeek(currentWeekSatRef.current)) refreshData();
    }catch(e){ setSeasonStatus(st=>({...st,[year]:{state:"error",message:e.message}})); }
  }


  // Rewrite the backup Excel of every saved week from this one on, so files
  // written before a layout change get the new layout.
  async function rewriteBackups(){
    try{
      const m=await ensureMaster();
      const nowSat=thisWeekSat();
      setSaveState({status:"rebuilding",manual:true,done:0,total:0});
      const r=await rebuildBackups(nowSat>STORE_START_SAT?nowSat:STORE_START_SAT,m.roster,{onProgress:p=>setSaveState({status:"rebuilding",manual:true,...p})});
      r.behind.forEach(b=>noteBackup(b.satKey,b.error));
      setSaveState({status:"rebuilt",manual:true,total:r.total,failed:r.failed});
    }catch(e){ setSaveState({status:"rebuilt",manual:true,total:0,failed:[e.message]}); }
  }


  const fetchingRef=useRef(new Set());
  const attemptedRef=useRef(new Set());
  async function fetchWeek(satKey,opts={}){
    // opts.once: try a week at most once per session (background prefetch)
    // opts.force: re-download even if cached (month search "Reload month")
    if(fetchingRef.current.has(satKey)) return;
    if(!opts.force&&weeksCache[satKey]) return;
    if(!opts.force&&opts.once&&attemptedRef.current.has(satKey)) return;
    attemptedRef.current.add(satKey);
    fetchingRef.current.add(satKey);
    setLoadingWeek(satKey);
    setWeekStatus(st=>({...st,[satKey]:"loading"}));
    try {
      const newData=await loadWeekData(satKey);
      let meta=null;
      if(newData._meta){meta=newData._meta;delete newData._meta;}
      if(meta?.source==="site") setStoreMeta(st=>({...st,[satKey]:meta}));
      setWeeksCache(prev=>({...prev,[satKey]:newData}));
      setWeekStatus(st=>({...st,[satKey]:"loaded"}));
      if(satKey===currentWeekSatRef.current&&meta) setFileMeta(meta);
    } catch(e){
      console.error(`Failed to load week ${satKey}:`,e);
      setWeekStatus(st=>({...st,[satKey]:"failed"}));
      if(satKey===currentWeekSatRef.current&&!opts.once&&!opts.force) setError(e.message);
    } finally {
      fetchingRef.current.delete(satKey);
      setLoadingWeek(l=>l===satKey?null:l);
    }
  }

  function navigateWeek(dir){
    const cur=new Date(currentWeekSat+'T12:00:00');
    cur.setDate(cur.getDate()+dir*7);
    const newSat=getSaturdayKey(cur);
    setCurrentWeekSat(newSat);
    currentWeekSatRef.current=newSat;
    if(mode==='live'&&!weeksCache[newSat]) fetchWeek(newSat);
  }

  // Month views: select a date (any date — with or without jobs). Moves the month
  // to it and marks it; the month view scrolls it into sight.
  function jumpToDate(iso){
    const d=new Date(iso+"T12:00:00");
    if(Number.isNaN(d.getTime())) return;
    setMonthCursor(new Date(d.getFullYear(),d.getMonth(),1));
    setFocus(f=>({date:iso,seq:(f?.seq||0)+1}));
  }

  // "Today" everywhere: the real current date, not just the current week. It switches to
  // this week, selects today's day, and selects/scrolls to today in the month views.
  // Evaluated at click time so it is still right after midnight.
  function goToToday(){
    const sat=thisWeekSat();
    setCurrentWeekSat(sat);
    currentWeekSatRef.current=sat;
    if(mode==="live"&&!weeksCache[sat]) fetchWeek(sat);
    setSelectedDay(getTodayDayName());
    setSearch(st=>({...st,fromMonth:false}));
    jumpToDate(todayIso());
    if(activeTab==="schedule"&&search.scope==="day") window.scrollTo?.({top:0,behavior:"smooth"});
  }

  async function handleConnect(){
    if(!isConfigured()){
      setError("Update CLIENT_ID and TENANT_ID in src/auth.js first — see SETUP.md");
      return;
    }
    setSigningIn(true);
    try {
      setError(null);
      await login();
      const sat=thisWeekSat();
      setMode("live");
      setCurrentWeekSat(sat);
      currentWeekSatRef.current=sat;
      await refreshData();
    } catch(e){
      setError(e.message);
    } finally {
      setSigningIn(false);
    }
  }

  // Open a date in the Schedule day view. Works for any date: if its week has no log book
  // (or the day has no jobs) the day view says so instead of the date being unreachable.
  function pickCalendarDay(info){
    const satKey=getSaturdayKey(new Date(info.date+"T12:00:00"));
    setCurrentWeekSat(satKey);
    currentWeekSatRef.current=satKey;
    if(mode==="live"&&!weeksCache[satKey]) fetchWeek(satKey);
    setSelectedDay(info.day||dayNameOf(info.date));
    setActiveTab("schedule");
    setSearch(st=>({...st,scope:"day",fromMonth:false}));
    setFocus(f=>({date:info.date,seq:(f?.seq||0)+1}));
  }
  // Opening a day from month search keeps a way back to the results
  function openDayFromMonth(info){
    pickCalendarDay(info);
    setSearch(st=>({...st,scope:"day",fromMonth:true}));
    window.scrollTo?.({top:0,behavior:"smooth"});
  }
  function searchMonth(){
    setActiveTab("schedule");
    setSearch(st=>({...st,scope:"month",fromMonth:false}));
  }
  // From the roster: open someone's (or a PM's) whole month
  function openPersonMonth(sel){
    const ds=data[selectedDay]?.date;
    const d=ds?new Date(ds+"T12:00:00"):new Date();
    setMonthCursor(new Date(d.getFullYear(),d.getMonth(),1));
    const key=sel.kind==="pm"?`pm:${sel.code}`:rosterKey(profileFor(profiles,sel.name)?.rosterName||sel.name);
    setCrewMonth({view:sel.kind==="pm"?"pm":(sel.role||"journeyman"),person:key});
    setActiveTab("roster");
    window.scrollTo?.({top:0});
  }
  // From a month search result: open that person's month on the Roster page
  function openPersonFromSearch(p){
    setCrewMonth({view:p.isPM?"pm":p.role,person:p.key});
    setActiveTab("roster");
    window.scrollTo?.({top:0});
  }

  // Changes made today, shown as a badge on the Changes tab
  const todayChangeCount=changeLog.filter(e=>new Date(e.ts).toDateString()===new Date().toDateString()).length;

  // Swipe left/right between days on the mobile schedule view
  function onTouchStart(e){
    touchRef.current={x:e.touches[0].clientX,y:e.touches[0].clientY};
  }
  function onTouchEnd(e){
    if(!touchRef.current) return;
    const dx=e.changedTouches[0].clientX-touchRef.current.x;
    const dy=e.changedTouches[0].clientY-touchRef.current.y;
    touchRef.current=null;
    if(!isMobile||activeTab!=="schedule"||search.scope!=="day") return;
    if(Math.abs(dx)<60||Math.abs(dy)>50) return;
    const i=DAY_ORDER.indexOf(selectedDay);
    if(dx<0&&i<DAY_ORDER.length-1) setSelectedDay(DAY_ORDER[i+1]);
    else if(dx>0&&i>0) setSelectedDay(DAY_ORDER[i-1]);
  }

  const themeCss=<style>{APPLE_CSS+TIP_CSS+`@keyframes jobFlash{0%,65%{background-color:${tint(SYS.green,0.22)};}100%{background-color:transparent;}} .job-flash{animation:jobFlash 4s ease-out forwards;} @keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}`}</style>;

  // Not signed in (or still checking): the entry screen explains what this is and how to start
  if(mode!=="live"){
    return <>{themeCss}<SignIn checking={mode==="checking"} configured={isConfigured()} busy={signingIn} error={error} tvPending={tvMode}
      onSignIn={handleConnect} theme={theme} isMobile={isMobile}/></>;
  }

  const nowSat=getSaturdayKey(new Date(todayKey+"T12:00:00"));
  const todayName=dayNameOf(todayKey);
  if(tvMode){
    // TV always shows the current real week
    const tvData=weeksCache[nowSat]||data;
    return <>{themeCss}<TVMode data={tvData} onExit={exitTV} fileMeta={fileMeta} error={error} isRefreshing={isRefreshing}/></>;
  }

  const cur=data[selectedDay];
  const curActive=(cur?.jobs||[]).filter(j=>!j.cancelled);
  const totalJobs=curActive.length;
  const totalMen=curActive.reduce((s,j)=>s+menCount(j),0);
  const totalTrucks=curActive.filter(j=>hasTruck(j.trucks)).length;
  const totalDrivers=curActive.reduce((s,j)=>s+splitCrew(j.crew).drivers.length,0);
  const weekLabel=getWeekLabel(data)||satKeyToLabel(currentWeekSat);
  const pad=isMobile?16:28;
  // Five sections (Apple and Material both cap a tab bar at five). Calendar and
  // Crew each switch between two views with a smaller control under the title.
  const TABS=[
    {id:"schedule",l:"Schedule",icon:"listBullet",tip:"One day’s jobs, plus search"},
    {id:"calendar",l:"Calendar",icon:"calendar",tip:"The week at a glance, and month totals",
      sub:[{id:"week",label:"Week",hint:"Seven days side by side. Click a day to open it."},{id:"month",label:"Month",hint:"Jobs, men and overtime per day. Click a day to open it."}]},
    {id:"crew",l:"Crew",icon:"person2",tip:"Who’s under each foreman, and contact details",
      sub:[{id:"roster",label:"Roster",hint:"Crews this week, or anyone’s month by role."},{id:"people",label:"Profiles",hint:"Real names, phones and Teams emails for each roster name."}]},
    {id:"send",l:"Send",icon:"paperplane",tip:"Build and send the Teams job messages"},
  ];
  const activeGroup=(TABS.find(t=>t.id===activeTab||t.sub?.some(s=>s.id===activeTab))||TABS[0]).id;
  const activeSub=TABS.find(t=>t.id===activeGroup)?.sub;
  const pickGroup=id=>{const g=TABS.find(t=>t.id===id);setActiveTab(g.sub?(lastSub[id]||g.sub[0].id):id);};
  const pickSub=id=>{setLastSub(m=>({...m,[activeGroup]:id}));setActiveTab(id);};
  const CREW_VIEWS=[{id:"week",label:"This week",tip:"Who’s under each foreman this week"},{id:"foreman",label:"Foremen",tip:"Each foreman’s month"},{id:"journeyman",label:"Journeymen",tip:"Each journeyman’s month"},{id:"apprentice",label:"Apprentices",tip:"Each apprentice’s month"},{id:"pm",label:"PMs",tip:"Each project manager’s month of jobs"}];
  const roleMonth=activeTab==="roster"&&crewMonth.view!=="week";
  const weekNavTabs=activeTab==="week"||activeTab==="people"||activeTab==="send";
  // Offer "Today" whenever the view isn't already on today's date (other week, or another day of this week)
  const showToday=currentWeekSat!==nowSat||selectedDay!==todayName;
  const noWeekData=Object.keys(data).length===0;
  // The calendar date of the selected weekday in the viewed week (known even when that week has no log book)
  const selectedDate=(()=>{const d=new Date(currentWeekSat+"T12:00:00");d.setDate(d.getDate()-(6-DAY_ORDER.indexOf(selectedDay)));return isoDate(d);})();
  const stats=[
    {v:totalJobs,l:"Jobs",tip:"Jobs on this day, not counting cancelled ones"},
    {v:totalMen,l:"Men",tip:"Crew from the “# of men” column. Drivers are counted apart."},
    {v:totalDrivers,l:"Drivers",tip:"People driving (“-T” after their name)"},
    {v:totalTrucks,l:"Trucks",tip:"Jobs with a truck written in"},
  ];
  const storeWeek=isStoreWeek(currentWeekSat);
  const canEdit=mode==="live"&&storeWeek&&!!storeMeta[currentWeekSat]&&!!master;
  const editSat=currentWeekSat;
  editSatRef.current=editSat;
  const editor=canEdit?{
    saveState,
    onAddJob:()=>setEditing({kind:"job",day:selectedDay,job:null}),
    onEditJob:(job,tab)=>setEditing({kind:"job",day:selectedDay,job,tab:tab||"job"}),
    onEditSeries:(job,day)=>setEditing({kind:"series",day:day||selectedDay,job}),
    onEditRoster:()=>setEditing({kind:"roster",day:selectedDay}),
    onEditOut:()=>setEditing({kind:"out",day:selectedDay}),
    onEditNotes:()=>setEditing({kind:"notes",day:selectedDay}),
  }:null;
  const closeEditor=()=>setEditing(null);
  openRef.current={editing:editing?.kind||null,settings:settingsOpen,changes:changesOpen};

  return(
    <div style={{minHeight:"100vh",color:A.label,fontFamily:A.font,paddingBottom:isMobile?"calc(84px + env(safe-area-inset-bottom))":0}}>
      {themeCss}
      <ConnectionBar lastRefresh={lastRefresh} nextRefresh={nextRefresh} onRefresh={refreshData} error={error} fileMeta={fileMeta} isRefreshing={isRefreshing} isMobile={isMobile} theme={theme}/>

      {/* Large title header */}
      <header style={{padding:`${isMobile?14:24}px ${pad}px 0`,maxWidth:1600,margin:"0 auto"}}>
        <div style={{display:"flex",alignItems:"flex-end",justifyContent:"space-between",gap:16,flexWrap:"wrap"}}>
          <div>
            <div style={{fontSize:13,fontWeight:500,color:A.label2,marginBottom:2}}>{SITE.company} · {SITE.team}</div>
            <h1 style={{margin:0,fontSize:34,fontWeight:700,letterSpacing:"-0.025em",lineHeight:1.12}}>Daily Jobs</h1>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:isMobile?14:22}}>
            {((activeTab==="schedule"&&search.scope!=="month")||(activeTab==="roster"&&crewMonth.view==="week"))&&<div style={{display:"flex",gap:isMobile?16:22}} aria-label={`${selectedDay}: ${totalJobs} jobs, ${totalMen} men, ${totalDrivers} drivers, ${totalTrucks} trucks`}>
              {stats.map(s=>(
                <div key={s.l} data-tip={s.tip} style={{textAlign:"right",cursor:"help"}}>
                  <div className="tnum" style={{fontSize:isMobile?22:28,fontWeight:600,lineHeight:1,letterSpacing:"-0.02em"}}>{s.v}</div>
                  <div style={{fontSize:12,color:A.label2,marginTop:3}}>{s.l}</div>
                </div>
              ))}
            </div>}
            <div style={{display:"flex",gap:8}}>
              <button type="button" onClick={()=>setChangesOpen(true)} aria-label={`Changes${todayChangeCount?`, ${todayChangeCount} today`:""}`} title="What changed in the log book" className="ap-btn ap-press glass-pill" style={{
                position:"relative",display:"inline-flex",alignItems:"center",justifyContent:"center",gap:6,height:36,minWidth:36,padding:isMobile?0:"0 14px 0 11px",borderRadius:999,border:"none",cursor:"pointer",
                background:A.fill3,color:A.label,fontSize:14,fontWeight:500}}>
                <Icon name="clock" size={18}/>{!isMobile&&"Changes"}
                {todayChangeCount>0&&<span className="tnum" style={{position:isMobile?"absolute":"static",top:-4,right:-4,minWidth:17,height:17,borderRadius:999,background:SYS.red,color:"#fff",fontSize:11,fontWeight:600,display:"inline-flex",alignItems:"center",justifyContent:"center",padding:"0 5px"}}>{todayChangeCount}</span>}
              </button>
              <button type="button" onClick={enterTV} aria-label="TV mode" title="Full screen for the office TV. Bookmark with #tv at the end of the address to open straight into it." className="ap-btn ap-press glass-pill" style={{
                display:"inline-flex",alignItems:"center",gap:7,height:36,padding:isMobile?"0 10px":"0 14px",borderRadius:999,border:"none",cursor:"pointer",
                background:A.fill3,color:A.label,fontSize:14,fontWeight:500}}>
                <Icon name="tv" size={17}/>{!isMobile&&"TV mode"}
              </button>
              <button type="button" onClick={()=>setHelpOpen(true)} aria-label="Help and glossary" title="Help: what the badges mean, and a quick tour" data-tour="help" className="ap-btn ap-press glass-pill" style={{
                display:"inline-flex",alignItems:"center",justifyContent:"center",gap:6,height:36,minWidth:36,padding:isMobile?0:"0 14px 0 11px",borderRadius:999,border:"none",cursor:"pointer",
                background:A.fill3,color:A.label,fontSize:14,fontWeight:500}}>
                <Icon name="question" size={18}/>{!isMobile&&"Help"}
              </button>
            </div>
          </div>
        </div>
        {!isMobile&&(
          <div data-tour="nav" style={{marginTop:20,maxWidth:600}}>
            <Segmented size="lg" ariaLabel="Sections" value={activeGroup} onChange={pickGroup} options={TABS.map(t=>({id:t.id,label:t.l,badge:t.badge,tip:t.tip}))}/>
          </div>
        )}
      </header>

      {/* Content */}
      <main onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} style={{padding:`${isMobile?18:24}px ${pad}px ${isMobile?20:28}px`,maxWidth:1600,margin:"0 auto"}}>
        {activeSub&&(
          <div style={{display:"flex",alignItems:"center",gap:14,marginBottom:16,flexWrap:"wrap"}}>
            <Segmented ariaLabel={TABS.find(t=>t.id===activeGroup).l} value={activeTab} onChange={pickSub} options={activeSub.map(s=>({id:s.id,label:s.label}))}
              fullWidth={isMobile} style={{width:isMobile?"100%":220,flexShrink:0}}/>
            <span style={{fontSize:13,color:A.label2}}>{activeSub.find(s=>s.id===activeTab)?.hint}</span>
          </div>
        )}
        {mode==="live"&&<BackupBanner stale={failedBackups} busy={retryingBackups} labelOf={satKeyToLabel} onRetry={()=>retryBackups(Object.keys(failedBackups))}/>}
        {weekNavTabs&&(
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:16}}>
            <CircleButton icon="chevronLeft" onClick={()=>navigateWeek(-1)} ariaLabel="Previous week" size={30}/>
            <div className="tnum" style={{fontSize:15,fontWeight:600,minWidth:170,textAlign:"center"}}>{weekLabel}</div>
            <CircleButton icon="chevronRight" onClick={()=>navigateWeek(1)} ariaLabel="Next week" size={30}/>
            {showToday&&<PlainButton onClick={goToToday}>Today</PlainButton>}
            {loadingWeek===currentWeekSat&&<Spinner size={14}/>}
          </div>
        )}
        {(loadingWeek===currentWeekSat||isRefreshing)&&!weeksCache[currentWeekSat]&&activeTab!=="month"&&!(activeTab==="schedule"&&search.scope==="month")&&!roleMonth
          ? <div style={{padding:"80px 20px",textAlign:"center",color:A.label2}}>
              <div style={{display:"flex",justifyContent:"center",marginBottom:14}}><Spinner size={28}/></div>
              <div style={{fontSize:15}}>Loading {satKeyToLabel(currentWeekSat)}…</div>
            </div>
          : noWeekData&&!["month","people"].includes(activeTab)&&!(activeTab==="schedule"&&search.scope==="month")&&!roleMonth
            ? <div style={{padding:"72px 20px",textAlign:"center"}}>
                <div style={{fontSize:17,fontWeight:600}}>No log book for this week</div>
                <div style={{fontSize:14,color:A.label2,marginTop:6,maxWidth:440,marginInline:"auto",lineHeight:1.45}}>Nothing was found in SharePoint for {satKeyToLabel(currentWeekSat)}.{activeTab==="schedule"&&<> You’re looking at <b style={{color:A.label}}>{longDate(selectedDate)}</b>.</>}</div>
                <div style={{marginTop:16,display:"flex",gap:10,justifyContent:"center",flexWrap:"wrap"}}>
                  {showToday&&<TintedButton onClick={goToToday}>Go to today</TintedButton>}
                  {activeTab==="schedule"&&<TintedButton onClick={searchMonth} color={SYS.indigo}><Icon name="search" size={15} weight={2.2}/>Search a month</TintedButton>}
                </div>
              </div>
            : <>
                {activeTab==="schedule"&&<SchedulePage data={data} weeksCache={weeksCache} currentWeekSat={currentWeekSat} weekLabel={weekLabel}
                  selectedDay={selectedDay} setSelectedDay={setSelectedDay} onPrevWeek={()=>navigateWeek(-1)} onNextWeek={()=>navigateWeek(1)}
                  onToday={goToToday} showToday={showToday} focus={focus} onJumpDate={jumpToDate} loadingWeek={loadingWeek} flashedJobs={flashedJobs}
                  isMobile={isMobile} mode={mode} profiles={profiles} weekStatus={weekStatus} requestWeek={fetchWeek}
                  monthCursor={monthCursor} setMonthCursor={setMonthCursor} search={search} setSearch={setSearch} onOpenDay={openDayFromMonth} onOpenPerson={openPersonFromSearch} editor={editor} selectedDate={selectedDate}/>}
                {activeTab==="roster"&&<div style={{marginBottom:18}}>
                  {isMobile
                    ? <ChipBar options={CREW_VIEWS} value={crewMonth.view} onChange={v=>setCrewMonth({view:v,person:null})} ariaLabel="Show"/>
                    : <Segmented options={CREW_VIEWS} value={crewMonth.view} onChange={v=>setCrewMonth({view:v,person:null})} ariaLabel="Show" style={{maxWidth:640}}/>}
                </div>}
                {roleMonth&&<MonthSearch weeksCache={weeksCache} weekStatus={weekStatus} requestWeek={fetchWeek} mode={mode} profiles={profiles}
                  monthCursor={monthCursor} setMonthCursor={setMonthCursor} query="" focus={focus} onJumpDate={jumpToDate} onToday={goToToday}
                  view={crewMonth.view} setView={v=>setCrewMonth(c=>({...c,view:v}))} personKey={crewMonth.person} setPersonKey={k=>setCrewMonth(c=>({...c,person:k}))}
                  showRoleSwitch={false} onOpenDay={pickCalendarDay} isMobile={isMobile}/>}
                {activeTab==="roster"&&!roleMonth&&<>
                  <WeekStrip data={data} selectedDay={selectedDay} setSelectedDay={setSelectedDay} weekLabel={weekLabel}
                    onPrev={()=>navigateWeek(-1)} onNext={()=>navigateWeek(1)} onToday={goToToday} showToday={showToday}
                    loading={loadingWeek===currentWeekSat} isMobile={isMobile}/>
                  {editor&&<EditBar dayName={selectedDay} notes={cur?.notes} saveState={saveState} isMobile={isMobile} showAddJob={false} outCount={(cur?.out||[]).length}
                    onEditRoster={editor.onEditRoster} onEditOut={editor.onEditOut} onEditNotes={editor.onEditNotes}/>}
                  <RosterTab crews={cur?.crews} pools={cur?.pools} unavailable={cur?.unavailable} unassigned={cur?.unassigned} jobs={cur?.jobs} allData={data}
                    isMobile={isMobile} monthName={(cur?.date?new Date(cur.date+"T12:00:00"):new Date()).toLocaleDateString("en-US",{month:"long"})} onOpenMonth={openPersonMonth}/>
                </>}
                {activeTab==="week"&&<WeekTab data={data} selectedDay={selectedDay} isMobile={isMobile} onSelectDay={d=>{setSelectedDay(d);setActiveTab("schedule");setSearch(st=>({...st,scope:"day",fromMonth:false}));}}/>}
                {activeTab==="month"&&<MonthTab weeksCache={weeksCache} weekStatus={weekStatus} monthCursor={monthCursor} setMonthCursor={setMonthCursor} onPickDay={pickCalendarDay} mode={mode} requestWeek={fetchWeek} isMobile={isMobile} onSearchMonth={searchMonth} focus={focus} onJumpDate={jumpToDate} onToday={goToToday}
                  seasonPanel={mode==="live"&&monthCursor.getFullYear()>=+STORE_START_SAT.slice(0,4)?<SeasonPanel year={monthCursor.getFullYear()} status={seasonStatus[monthCursor.getFullYear()]}
                    onCheck={()=>checkSeason(monthCursor.getFullYear())} onCreate={()=>createAllWeeks(monthCursor.getFullYear())}
                    onRewrite={rewriteBackups} rewriting={saveState?.status==="rebuilding"}/>:null}/>}
                {activeTab==="people"&&<Suspense fallback={<PanelFallback/>}>
                  <ProfilesPanel weekData={data} latest={profiles} onStoreChange={setProfiles} siteRoster={master?.exists?master.roster:null} loadSiteRoster={loadSiteRoster} onSaveRoster={editRoster} onForemen={addForemanCrews}/>
                </Suspense>}
                {activeTab==="send"&&<Suspense fallback={<PanelFallback/>}>
                  <TeamsMessagePanel onSent={isStoreWeek(currentWeekSat)?(day,id)=>markCrewTold(currentWeekSat,day,id):null} weekData={data} selectedDay={selectedDay} profiles={profiles} weekLabel={getWeekLabel(data)}/>
                </Suspense>}
              </>
        }
      </main>

      {/* Legend */}
      <footer style={{padding:`0 ${pad}px 24px`,maxWidth:1600,margin:"0 auto"}}>
        <button type="button" onClick={()=>setHelpOpen(true)} className="ap-btn ap-press" style={{
          display:"inline-flex",alignItems:"center",gap:6,background:"none",border:"none",padding:"4px 0",color:A.label2,fontSize:13,cursor:"pointer"}}>
          <Icon name="question" size={15} weight={2}/>
          What the colors and badges mean
        </button>
      </footer>

      {canEdit&&<>
        <JobEditorSheet open={editing?.kind==="job"} onClose={closeEditor} isMobile={isMobile} week={data} dayName={editing?.day||selectedDay} job={editing?.job||null} initialTab={editing?.tab||"job"}
          weeksCache={weeksCache} requestWeek={fetchWeek} canWriteDate={ds=>isStoreWeek(getSaturdayKey(new Date(ds+"T12:00:00")))}
          onSave={saveJobWithCopies} onOpenSeries={(job,day)=>setEditing({kind:"series",day,job})}
          onDelete={(day,id)=>editWeek(editSat,w=>deleteJob(w,day,id))}/>
        <JobSeriesSheet open={editing?.kind==="series"} onClose={closeEditor} isMobile={isMobile} week={data} dayName={editing?.day||selectedDay} job={editing?.job||null}
          weeksCache={weeksCache} weekStatus={weekStatus} requestWeek={fetchWeek} canWriteDate={ds=>isStoreWeek(getSaturdayKey(new Date(ds+"T12:00:00")))}
          onApply={applySeriesItems}/>
        <RosterEditorSheet open={editing?.kind==="roster"} onClose={closeEditor} isMobile={isMobile} roster={master?.roster} onSave={editRoster} profiles={profiles}/>
        <OutSheet open={editing?.kind==="out"} onClose={closeEditor} isMobile={isMobile} roster={master?.roster} week={data} dayName={editing?.day||selectedDay}
          onSave={(out,also)=>editWeek(editSat,w=>setOut(w,editing.day,out,also))}/>
        <NotesSheet open={editing?.kind==="notes"} onClose={closeEditor} isMobile={isMobile} dayName={editing?.day||selectedDay} notes={data[editing?.day||selectedDay]?.notes}
          onSave={notes=>editWeek(editSat,w=>setNotes(w,editing.day,notes))}/>
      </>}
      {isMobile&&<BottomNav tabs={TABS} activeGroup={activeGroup} onPick={pickGroup}/>}
      <ChangesPanel open={changesOpen} onClose={()=>setChangesOpen(false)} isMobile={isMobile} satKey={currentWeekSat}
        history={history} loadHistory={loadWeekHistory} onRevert={revertChange} canRevert={mode==="live"}
        weeksCache={weeksCache} changeLog={changeLog} onClearDevice={()=>setChangeLog([])}/>
      <HelpSheet open={helpOpen} onClose={()=>setHelpOpen(false)} isMobile={isMobile} onTour={()=>setTourOpen(true)} onSettings={()=>setSettingsOpen(true)}/>
      <SettingsSheet open={settingsOpen} onClose={()=>setSettingsOpen(false)} isMobile={isMobile} file={settingsFile} onSave={saveSettings} canEdit={mode==="live"}/>
      <Tour open={tourOpen} onClose={()=>setTourOpen(false)} isMobile={isMobile}/>
      <TipLayer/>
    </div>
  );
}
