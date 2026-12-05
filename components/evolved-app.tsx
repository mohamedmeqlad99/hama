"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { initialAuthUrl, supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { createTimerState, isFreshFocusStart, needsCompletionRecord, nextMode, pauseTimer, resetTimer, startTimer, tickTimer, TimerMode, TimerState, STORAGE_KEY } from "@/lib/timer";
import { isValidUsername, readAuthRedirectError, resolveScreen, sanitizeUsername } from "@/lib/auth-flow";
import { localStats, minutesOnDay, SessionRecord, Stats, streakDays, weekChart, xpForSession } from "@/lib/progress";
import { cancelFocusSession, completeFocusSession, createCategory, deleteCategory, deleteTask, fetchCategories, fetchTaskFocus, setSessionGalaxyKind, TaskCategory, TaskPatch, updateTask, fetchStats, fetchTasks, insertTask, listGroups, setRoomPresence, setTaskDone, startFocusSession, Task } from "@/lib/hama-data";
import { autoStatusFor, getOpenRoom, setAutoStatus } from "@/lib/focus-presence";
import { FullProfile, getMyProfile, incomingRequestCount, syncTimezone, touchLastSeen } from "@/lib/social-data";
import { parseRoute, Route, routePath, sameRoute, View } from "@/lib/routes";
import { GroupsView } from "@/components/social-views";
import { Avatar, LevelBadge, NavContext, PremiumBadge, Slogan, XpBar } from "@/components/game-ui";
import { GalaxyPage } from "@/components/galaxy";
import { WelcomeSlides } from "@/components/welcome-slides";
import { InstallApp } from "@/components/install-app";
import { NotificationSettings } from "@/components/notification-settings";
import { showLocalNotification } from "@/lib/push";
import { sessionDoneMessage } from "@/lib/push-messages";
import { kindInfo } from "@/lib/galaxy";
import { readGalaxyKind } from "@/lib/galaxy";
import { UpgradePage } from "@/components/upgrade-page";
import { TaskFocus, TasksPage } from "@/components/tasks-page";
import { InsightsPage } from "@/components/insights-page";
import { AdminPage } from "@/components/admin-page";
import { AccountStatus, accountStatus, recordVisit } from "@/lib/admin-data";
import { AchievementsPage } from "@/components/achievements-page";
import { markRewardsSeen, RewardCenter } from "@/components/reward-center";
import { getMyProgress, linkedProviders, linkProvider, OAuthProvider, Progress, RewardEvent, signInWithProvider } from "@/lib/progression-data";
import { Completion, CompletionResult, FocusMode, SessionSummary } from "@/components/focus-mode";
import { Dashboard } from "@/components/dashboard";
import { ProfilePage } from "@/components/profile-page";
import { DiscoverPage, FriendsPage, LeaderboardPage } from "@/components/community-pages";
import { Award, Ban, BarChart3, Check, Crown, ChevronRight, Compass, Flame, Home, Orbit, Languages, LogOut, Menu, Moon, Settings, Shield, Sun, Trophy, UserRound, Users, X } from "lucide-react";

interface Profile { id:string; username:string|null; display_name:string|null; avatar:string; bio:string; is_public:boolean }
interface SessionUser { id:string; email?:string }

const defaultDurations: Record<TimerMode,number>={focus:25,shortBreak:5,longBreak:15};
const backend=Boolean(supabase);
const HEARTBEAT_MS=120_000;

function readJson<T>(key:string,fallback:T):T{
  if(typeof window==="undefined")return fallback;
  try{const raw=localStorage.getItem(key);return raw?JSON.parse(raw) as T:fallback}catch{return fallback}
}
// Older builds stored {id,duration(minutes),date}; local mode keeps using them.
const readLocalSessions=():SessionRecord[]=>readJson<Array<SessionRecord|{duration:number;date:string}>>("hama.sessions",[])
  .map(s=>"seconds" in s?s:{startedAt:s.date,seconds:s.duration*60});
const isTyping=(target:EventTarget|null)=>{const el=target as HTMLElement|null;return !!el&&(el.isContentEditable||["INPUT","TEXTAREA","SELECT"].includes(el.tagName))};

function playChime(){
  try{const context=new AudioContext();[523.25,659.25,783.99,1046.5].forEach((frequency,index)=>{const oscillator=context.createOscillator();const gain=context.createGain();oscillator.frequency.value=frequency;gain.gain.setValueAtTime(.0001,context.currentTime+index*.12);gain.gain.exponentialRampToValueAtTime(.16,context.currentTime+index*.12+.02);gain.gain.exponentialRampToValueAtTime(.0001,context.currentTime+index*.12+.45);oscillator.connect(gain);gain.connect(context.destination);oscillator.start(context.currentTime+index*.12);oscillator.stop(context.currentTime+index*.12+.46)});setTimeout(()=>void context.close(),1500)}catch{}
}

const toResult=(data:Record<string,unknown>):CompletionResult|null=>data.already_completed?null:({
  xp:Number(data.xp||0),level:Number(data.level||1),previous_level:Number(data.previous_level||data.level||1),total_xp:Number(data.total_xp||0),
  streak:Number(data.streak||0),achievements:Array.isArray(data.achievements)?data.achievements as string[]:[],task_id:(data.task_id as string)||null,
  task_sessions:Number(data.task_sessions||0),today_seconds:Number(data.today_seconds||0),duration_seconds:Number(data.duration_seconds||0),
  
  events:Array.isArray(data.events)?(data.events as RewardEvent[]):[],previous_total_xp:Number(data.previous_total_xp||0),
});

export default function EvolvedApp(){
  const [lang,setLang]=useState<Language>(()=>typeof window!=="undefined"?(localStorage.getItem("hama.lang") as Language)||"ar":"ar");
  const [theme,setTheme]=useState<"dark"|"light">(()=>typeof window!=="undefined"?(localStorage.getItem("hama.theme") as "dark"|"light")||"dark":"dark");
  const [sessionUser,setSessionUser]=useState<SessionUser|null>(null);
  const [authReady,setAuthReady]=useState(()=>!supabase);
  const [redirectError]=useState(()=>readAuthRedirectError(initialAuthUrl.hash,initialAuthUrl.search));
  const [recovering,setRecovering]=useState(()=>/type=recovery/.test(initialAuthUrl.hash));
  const [wantsAuth,setWantsAuth]=useState(()=>Boolean(redirectError));
  const [authMode,setAuthMode]=useState<"signup"|"login">(()=>redirectError?"login":"signup");
  const [localStarted,setLocalStarted]=useState(false);
  const [route,setRoute]=useState<Route>(()=>typeof window!=="undefined"?parseRoute(window.location.pathname):{view:"home"});
  const [mobileNav,setMobileNav]=useState(false);
  const [leaving,setLeaving]=useState(false);
  const [profileState,setProfileState]=useState<{userId:string;profile:Profile|null}|null>(null);
  const [me,setMe]=useState<{userId:string;profile:FullProfile}|null>(null);
  const [meVersion,setMeVersion]=useState(0);
  const [incoming,setIncoming]=useState(0);
  const [remoteStats,setRemoteStats]=useState<{userId:string;stats:Stats}|null>(null);
  const [statsVersion,setStatsVersion]=useState(0);
  const [remoteTasks,setRemoteTasks]=useState<{userId:string;tasks:Task[]}|null>(null);
  const [localTasks,setLocalTasks]=useState<Task[]>(()=>readJson<Task[]>("hama.tasks",[]));
  const [localSessions,setLocalSessions]=useState<SessionRecord[]>(readLocalSessions);
  const [durations,setDurations]=useState<Record<TimerMode,number>>(()=>readJson("hama.durations",defaultDurations));
  const [timer,setTimer]=useState<TimerState>(()=>{const saved=readJson<TimerState|null>(STORAGE_KEY,null);if(saved)return tickTimer(saved);return createTimerState(readJson("hama.durations",defaultDurations).focus*60)});
  const [focusTaskId,setFocusTaskId]=useState<string|null>(()=>readJson<string|null>("hama.focus.task",null));
  const [completion,setCompletion]=useState<Completion|null>(null);
  const [progressState,setProgressState]=useState<{userId:string;progress:Progress}|null>(null);
  const [progressVersion,setProgressVersion]=useState(0);
  const [rewardPulse,setRewardPulse]=useState(0);
  const [syncError,setSyncError]=useState("");
  const userId=sessionUser?.id??null;
  const ar=lang==="ar";
  const routeRef=useRef(route);
  useEffect(()=>{routeRef.current=route},[route]);

  // ------------------------------------------------------------ routing
  const go=useCallback((next:Route)=>{
    setMobileNav(false);
    if(sameRoute(routeRef.current,next))return;
    window.history.pushState(null,"",routePath(next));
    setRoute(next);
    window.scrollTo({top:0});
  },[]);
  useEffect(()=>{
    const onPop=()=>setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate",onPop);
    return()=>window.removeEventListener("popstate",onPop);
  },[]);

  useEffect(()=>{
    if(!supabase)return;
    if(initialAuthUrl.hash.includes("error"))window.history.replaceState(null,"",window.location.pathname);
    supabase.auth.getSession().then(({data})=>{setSessionUser(data.session?.user?{id:data.session.user.id,email:data.session.user.email}:null);setAuthReady(true)});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      setSessionUser(current=>session?.user?(current?.id===session.user.id&&current.email===session.user.email?current:{id:session.user.id,email:session.user.email}):null);
      if(event==="PASSWORD_RECOVERY")setRecovering(true);
      if(event==="SIGNED_OUT"){
        setRecovering(false);setWantsAuth(false);setProfileState(null);setMe(null);setRemoteStats(null);setRemoteTasks(null);setCompletion(null);setIncoming(0);
        window.history.replaceState(null,"","/");setRoute({view:"home"});
        // Don't carry one account's running session into the next sign-in.
        setTimer(v=>v.sessionId?createTimerState(readJson("hama.durations",defaultDurations).focus*60):v);
      }
    });
    return ()=>subscription.unsubscribe();
  },[]);

  useEffect(()=>{document.documentElement.lang=lang;document.documentElement.dir=ar?"rtl":"ltr";localStorage.setItem("hama.lang",lang)},[lang,ar]);
  useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem("hama.theme",theme)},[theme]);
  useEffect(()=>{localStorage.setItem("hama.tasks",JSON.stringify(localTasks))},[localTasks]);
  useEffect(()=>{localStorage.setItem(STORAGE_KEY,JSON.stringify(timer))},[timer]);
  useEffect(()=>{localStorage.setItem("hama.sessions",JSON.stringify(localSessions))},[localSessions]);
  useEffect(()=>{localStorage.setItem("hama.durations",JSON.stringify(durations))},[durations]);
  useEffect(()=>{localStorage.setItem("hama.focus.task",JSON.stringify(focusTaskId))},[focusTaskId]);
  useEffect(()=>{if(timer.status!=="running")return;const id=setInterval(()=>setTimer(v=>tickTimer(v)),250);return()=>clearInterval(id)},[timer.status]);

  // ------------------------------------------------------------ signed-in data
  useEffect(()=>{
    if(!supabase||!userId)return;
    let current=true;
    supabase.from("profiles").select("id,username,display_name,avatar,bio,is_public").eq("id",userId).maybeSingle()
      .then(({data})=>{if(current)setProfileState({userId,profile:data as Profile|null})});
    return()=>{current=false};
  },[userId]);
  useEffect(()=>{
    if(!supabase||!userId)return;
    let current=true;
    getMyProfile(supabase).then(p=>{if(current&&p)setMe({userId,profile:p})}).catch(()=>undefined);
    return()=>{current=false};
  },[userId,meVersion,statsVersion]);
  useEffect(()=>{
    if(!supabase||!userId)return;
    let current=true;
    getMyProgress(supabase).then(p=>{if(current)setProgressState({userId,progress:p})}).catch(()=>undefined);
    return()=>{current=false};
  },[userId,statsVersion,progressVersion]);
  useEffect(()=>{
    if(!supabase||!userId)return;
    let current=true;
    fetchStats(supabase,userId).then(stats=>{if(current)setRemoteStats({userId,stats})}).catch(()=>{if(current)setSyncError(ar?"تعذّر تحميل إحصاءاتك.":"Couldn't load your stats.")});
    return()=>{current=false};
  },[userId,statsVersion,ar]);
  useEffect(()=>{
    const client=supabase;
    if(!client||!userId)return;
    let current=true;
    (async()=>{
      // One-time move of tasks created before tasks were synced, into the first account that signs in here.
      if(!localStorage.getItem("hama.tasks.importedTo")){
        localStorage.setItem("hama.tasks.importedTo",userId);
        for(const task of readJson<Task[]>("hama.tasks",[]).slice().reverse()){
          try{const saved=await insertTask(client,userId,task.title.slice(0,300));if(task.done)await setTaskDone(client,saved.id,true)}catch{/* keep going */}
        }
      }
      const tasks=await fetchTasks(client,userId);
      if(current)setRemoteTasks({userId,tasks});
    })().catch(()=>{if(current)setSyncError(ar?"تعذّر تحميل مهامك.":"Couldn't load your tasks.")});
    return()=>{current=false};
  },[userId,ar]);
  // Admin role / suspension, and the anonymous per-day visit counter.
  const [statusState,setStatusState]=useState<{userId:string;status:AccountStatus}|null>(null);
  const account=statusState&&statusState.userId===userId?statusState.status:null;
  useEffect(()=>{
    const client=supabase;
    if(!client)return;
    recordVisit(client,userId);
    if(!userId)return;
    let current=true;
    // Re-check now, every minute and when the tab regains focus, so premium or
    // suspension changes apply without signing out.
    const load=()=>{accountStatus(client).then(status=>{if(current)setStatusState({userId,status})}).catch(()=>undefined)};
    load();
    const id=setInterval(load,60_000);
    const onFocus=()=>{if(document.visibilityState==="visible")load()};
    window.addEventListener("focus",onFocus);document.addEventListener("visibilitychange",onFocus);
    return()=>{current=false;clearInterval(id);window.removeEventListener("focus",onFocus);document.removeEventListener("visibilitychange",onFocus)};
  },[userId]);
  // Presence heartbeat, timezone for streak days, friend-request badge.
  useEffect(()=>{
    const client=supabase;
    if(!client||!userId)return;
    let current=true;
    void syncTimezone(client,userId).catch(()=>undefined);
    const beat=()=>{void touchLastSeen(client).catch(()=>undefined);incomingRequestCount(client).then(n=>{if(current)setIncoming(n)}).catch(()=>undefined)};
    beat();
    const id=setInterval(beat,HEARTBEAT_MS);
    return()=>{current=false;clearInterval(id)};
  },[userId]);

  // ------------------------------------------------------------ group presence follows the timer
  // Running focus → "focusing" in every group you belong to; break → "break";
  // paused/stopped → offline. Refreshed every minute (rooms treat >3 min as stale).
  const autoStatus=autoStatusFor(timer.mode,timer.status);
  useEffect(()=>{setAutoStatus(autoStatus)},[autoStatus]);
  const wasActive=useRef(false);
  useEffect(()=>{
    const client=supabase;
    if(!client||!userId)return;
    if(autoStatus==="idle"&&!wasActive.current)return;
    wasActive.current=autoStatus!=="idle";
    let cancelled=false;
    const publish=async()=>{
      try{
        const groups=(await listGroups(client)).filter(g=>g.is_member&&g.id!==getOpenRoom());
        if(cancelled)return;
        await Promise.all(groups.map(g=>setRoomPresence(client,userId,g.id,autoStatus==="idle"?"offline":autoStatus)));
      }catch(err){console.warn("[hama] group presence update failed",err)}
    };
    void publish();
    if(autoStatus==="idle")return()=>{cancelled=true};
    const id=setInterval(()=>void publish(),60_000);
    return()=>{cancelled=true;clearInterval(id)};
  },[autoStatus,userId]);

  // ------------------------------------------------------------ focus sessions
  // Record a finished focus run exactly once (the flag is persisted, so reloads don't repeat it).
  useEffect(()=>{
    if(!authReady||!needsCompletionRecord(timer))return;
    const {sessionId,duration}=timer;
    const client=supabase;
    const taskId=focusTaskId;
    const id=setTimeout(()=>{
      setTimer(v=>({...v,recorded:true}));
      playChime();
      if(!client){
        const before=localStats(localSessions);
        const sessions=[{startedAt:new Date(Date.now()-duration*1000).toISOString(),seconds:duration},...localSessions];
        const after=localStats(sessions);
        setLocalSessions(sessions);
        setCompletion({duration,taskId,pending:false,failed:false,local:true,result:{xp:after.totalXp-before.totalXp,level:after.level,previous_level:before.level,total_xp:after.totalXp,streak:streakDays(sessions),achievements:[],task_id:taskId,task_sessions:0,today_seconds:minutesOnDay(sessions,new Date())*60,duration_seconds:duration}});
        return;
      }
      if(!userId||!sessionId){setCompletion({duration,taskId,pending:false,failed:true,result:null});return}
      setCompletion({duration,taskId,pending:true,failed:false,result:null});
      // Tell the user when the session ends while Hama is in the background.
      if(document.visibilityState!=="visible")void showLocalNotification(sessionDoneMessage(Math.round(duration/60),kindInfo(readGalaxyKind(Number.MAX_SAFE_INTEGER))[lang],lang)).catch(()=>undefined);
      completeFocusSession(client,sessionId)
        .then(data=>{const result=toResult(data);if(result?.events?.length)markRewardsSeen(userId,Math.max(...result.events.map(e=>Number(e.id)||0)));setCompletion(c=>c&&{...c,pending:false,result});setStatsVersion(v=>v+1);setRewardPulse(v=>v+1)})
        .catch(()=>setCompletion(c=>c&&{...c,pending:false,failed:true}));
    },0);
    return()=>clearTimeout(id);
  },[timer,authReady,userId,focusTaskId,localSessions,lang]);

  const beginFrom=(state:TimerState)=>{
    const fresh=isFreshFocusStart(state)||(state.mode==="focus"&&state.status==="idle"&&!state.sessionId);
    const started=startTimer(state);
    setTimer(started);
    if(fresh&&started.mode==="focus"&&supabase&&userId){
      startFocusSession(supabase,started.duration,focusTaskId)
        .then(id=>{const client=supabase;if(client)void setSessionGalaxyKind(client,id,readGalaxyKind(Number.MAX_SAFE_INTEGER)).catch(()=>undefined);setTimer(v=>v.mode==="focus"&&v.status!=="idle"&&!v.sessionId&&v.duration===started.duration?{...v,sessionId:id}:v)})
        .catch(()=>setSyncError(ar?"لن تُحفظ هذه الجلسة في حسابك (تعذّر الاتصال).":"This session won't be saved to your account (connection failed)."));
    }
  };
  // A new focus session always starts from the setup screen (body kind, duration, task), never directly (#32).
  const openFocusSetup=(state:TimerState)=>{
    setTimer({...createTimerState(durations.focus*60),completedFocusSessions:state.completedFocusSessions});
    if(routeRef.current.view!=="focus")go({view:"focus"});
  };
  // "Focus on this": pick the task and open the setup screen (or return to a running session).
  const focusOnTask=(task:Task)=>{
    if(timer.status==="running"||timer.status==="paused"||timer.mode!=="focus"){enterFocus();return}
    setFocusTaskId(task.id);
    openFocusSetup(timer);
  };
  const toggleTimer=()=>{
    if(timer.status==="running"){setTimer(pauseTimer(timer));return}
    // Outside Focus Mode, Space on an idle focus timer opens the setup instead of starting.
    if(timer.mode==="focus"&&timer.status==="idle"&&routeRef.current.view!=="focus"){enterFocus();return}
    beginFrom(timer);
  };
  // "Start focus" after a break / "Skip break": breaks may start right away, focus goes through setup.
  const skipMode=()=>{
    const next=nextMode(timer,durations);
    if(next.mode==="focus"){openFocusSetup(next);return}
    beginFrom(next);
  };
  const endSession=()=>{
    if(supabase&&timer.sessionId)void cancelFocusSession(supabase,timer.sessionId).catch(()=>undefined);
    setTimer(resetTimer(timer,durations));
  };
  const setFocusMinutes=(minutes:number)=>{const value=Math.max(1,Math.min(180,minutes));setDurations(v=>({...v,focus:value}));setTimer(t=>({...createTimerState(value*60),completedFocusSessions:t.completedFocusSessions}))};
  const enterFocus=()=>{
    if(routeRef.current.view==="focus")return;
    setLeaving(true);
    setTimeout(()=>{setLeaving(false);go({view:"focus"})},380);
  };
  const exitFocus=()=>go({view:"home"});
  const summaryAction=(action:"again"|"break"|"home")=>{
    setCompletion(null);
    if(action==="again"){openFocusSetup({...timer,completedFocusSessions:timer.completedFocusSessions+1});return}
    const next=nextMode(timer,durations);
    if(action==="break"){beginFrom(next);return}
    setTimer(next);
    if(routeRef.current.view==="focus")go({view:"home"});
  };

  // Keyboard: Space start/pause, F focus mode, N new task. (Focus Mode adds Esc and M.)
  const keyActions=useRef({toggle:toggleTimer,enterFocus,go});
  useEffect(()=>{keyActions.current={toggle:toggleTimer,enterFocus,go}});
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if(e.metaKey||e.ctrlKey||e.altKey||isTyping(e.target)||document.querySelector(".game-modal"))return;
      if(e.code==="Space"){e.preventDefault();keyActions.current.toggle()}
      else if(e.key.toLowerCase()==="f")keyActions.current.enterFocus();
      else if(e.key.toLowerCase()==="n"){keyActions.current.go({view:"tasks"});setTimeout(()=>document.getElementById("task-input")?.focus(),50)}
    };
    window.addEventListener("keydown",onKey);
    return()=>window.removeEventListener("keydown",onKey);
  },[]);

  const signedIn=Boolean(userId);
  const profile=profileState&&profileState.userId===userId?profileState.profile:null;
  const myProfile=me&&me.userId===userId?me.profile:null;
  const screen=resolveScreen({backendConfigured:backend,authReady,signedIn,hasUsername:profileState&&profileState.userId===userId?Boolean(profile?.username):null,recovering,wantsAuth,localStarted});
  const stats:Stats|null=backend?(remoteStats&&remoteStats.userId===userId?remoteStats.stats:null):localStats(localSessions);
  const myProgress=progressState&&progressState.userId===userId?progressState.progress:null;
  const baseStats=stats??localStats([]);
  const shownStats:Stats=myProgress?{...baseStats,level:myProgress.level,totalXp:myProgress.total_xp}:baseStats;
  const refreshProgress=useCallback(()=>{setProgressVersion(v=>v+1);setRewardPulse(v=>v+1)},[]);
  const onRewardsArrived=useCallback(()=>setProgressVersion(v=>v+1),[]);
  const tasks=backend?(remoteTasks&&remoteTasks.userId===userId?remoteTasks.tasks:[]):localTasks;
  const onOwnProfileChanged=useCallback((p:FullProfile)=>{if(userId)setMe({userId,profile:p})},[userId]);

  // Focus time per task and the user's task lists, refreshed after each completed session.
  const [taskExtras,setTaskExtras]=useState<{userId:string;focus:TaskFocus;categories:TaskCategory[]}|null>(null);
  useEffect(()=>{
    const client=supabase;
    if(!client||!userId)return;
    let current=true;
    Promise.all([fetchTaskFocus(client,userId),fetchCategories(client,userId)])
      .then(([focus,categories])=>{if(current)setTaskExtras({userId,focus,categories})}).catch(()=>undefined);
    return()=>{current=false};
  },[userId,statsVersion]);
  const extras=taskExtras&&taskExtras.userId===userId?taskExtras:{focus:{},categories:[]};
  const updateRemoteTasks=(update:(tasks:Task[])=>Task[])=>setRemoteTasks(r=>r&&{...r,tasks:update(r.tasks)});
  const taskError=()=>setSyncError(ar?"تعذّر حفظ التغيير على المهمة.":"Couldn't save the task change.");
  const addTask=(title:string,patch:TaskPatch={})=>{
    const clean=title.trim().slice(0,300);if(!clean)return;
    if(!supabase||!userId){setLocalTasks(v=>[{id:crypto.randomUUID(),title:clean,priority:"medium",done:false,completedAt:null,createdAt:new Date().toISOString(),estimate:1,...patch},...v]);return}
    insertTask(supabase,userId,clean,patch).then(task=>updateRemoteTasks(v=>[task,...v])).catch(taskError);
  };
  const editTask=(task:Task,patch:TaskPatch)=>{
    const apply=(v:Task[])=>v.map(t=>t.id===task.id?{...t,...patch}:t);
    if(!supabase||!userId){setLocalTasks(apply);return}
    updateRemoteTasks(apply);
    updateTask(supabase,task.id,patch).catch(()=>{updateRemoteTasks(v=>v.map(t=>t.id===task.id?task:t));taskError()});
  };
  const addCategory=(name:string,color:string)=>{
    if(!supabase||!userId)return;
    const uid=userId;
    createCategory(supabase,uid,name,color).then(c=>setTaskExtras(x=>x&&x.userId===uid?{...x,categories:[...x.categories,c]}:x)).catch(taskError);
  };
  const removeCategory=(id:string)=>{
    if(!supabase||!userId)return;
    deleteCategory(supabase,id).then(()=>{setTaskExtras(x=>x&&{...x,categories:x.categories.filter(c=>c.id!==id)});updateRemoteTasks(v=>v.map(t=>t.categoryId===id?{...t,categoryId:null}:t))}).catch(taskError);
  };
  const toggleTask=(task:Task)=>{
    const flip=(v:Task[])=>v.map(t=>t.id===task.id?{...t,done:!task.done,completedAt:task.done?null:new Date().toISOString()}:t);
    if(!supabase||!userId){setLocalTasks(flip);return}
    updateRemoteTasks(flip);
    setTaskDone(supabase,task.id,!task.done).then(()=>{if(!task.done)refreshProgress()}).catch(()=>{updateRemoteTasks(v=>v.map(t=>t.id===task.id?task:t));taskError()});
  };
  const removeTask=(task:Task)=>{
    if(!supabase||!userId){setLocalTasks(v=>v.filter(t=>t.id!==task.id));return}
    updateRemoteTasks(v=>v.filter(t=>t.id!==task.id));
    deleteTask(supabase,task.id).catch(()=>{updateRemoteTasks(v=>[task,...v]);taskError()});
  };

  const titles:Record<View,{ar:string;en:string}>={home:{ar:"الرئيسية",en:"Home"},focus:{ar:"التركيز",en:"Focus"},world:{ar:"مجرتك",en:"Galaxy"},tasks:{ar:"المهام",en:"Tasks"},groups:{ar:"المجموعات",en:"Study groups"},friends:{ar:"الأصدقاء",en:"Friends"},leaderboard:{ar:"المتصدرون",en:"Leaderboard"},discover:{ar:"اكتشف",en:"Discover"},achievements:{ar:"الإنجازات",en:"Achievements"},profile:{ar:"الملف الشخصي",en:"Profile"},settings:{ar:"الإعدادات",en:"Settings"},admin:{ar:"لوحة الإدارة",en:"Admin"},insights:{ar:"التحليلات",en:"Insights"},upgrade:{ar:"المميز",en:"Premium"}};
  const navCtx={go,lang,myAvatarPath:myProfile?.avatar_path??null,myId:userId,myLook:myProgress?{frame:myProgress.equipped.frame,effect:myProgress.equipped.effect}:undefined,notifyProgress:refreshProgress};

  if(screen==="boot")return <div className="boot"><div className="brand-mark large">هـ</div></div>;
  if(screen==="welcome")return <Welcome lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} onAuth={(mode)=>{setAuthMode(mode);setWantsAuth(true)}} />;
  if(screen==="auth")return <AuthView mode={authMode} lang={lang} setMode={setAuthMode} initialMessage={redirectError?(ar?"رابط البريد غير صالح أو منتهي الصلاحية. اطلب رابطاً جديداً.":"That email link is invalid or has expired. Request a new one."):""} onBack={()=>setWantsAuth(false)} onSuccess={()=>{if(!supabase)setLocalStarted(true)}} />;
  if(screen==="recovery")return <RecoveryView lang={lang} onDone={()=>setRecovering(false)}/>;
  if(screen==="onboarding")return <Onboarding lang={lang} userId={userId!} onComplete={saved=>{setProfileState({userId:userId!,profile:saved});setMeVersion(v=>v+1)}}/>;

  const time=`${String(Math.floor(timer.remaining/60)).padStart(2,"0")}:${String(timer.remaining%60).padStart(2,"0")}`;
  const signOut=()=>void supabase?.auth.signOut();
  const view=route.view;
  const showOverlaySummary=completion&&view!=="focus"&&timer.mode==="focus"&&timer.status==="completed";

  // Today's numbers for Focus Mode: real saved sessions; XP from the server ledger when signed in.
  const isToday=(iso:string)=>new Date(iso).toDateString()===new Date().toDateString();
  const todaySessions=shownStats.sessions.filter(x=>isToday(x.startedAt));
  const today={
    seconds:todaySessions.reduce((sum,x)=>sum+x.seconds,0),
    sessions:todaySessions.length,
    xp:myProgress?myProgress.recent.filter(e=>isToday(e.created_at)).reduce((sum,e)=>sum+e.xp,0):todaySessions.reduce((sum,x)=>sum+xpForSession(x.seconds),0),
    streak:myProfile?.stats?.current_streak??myProgress?.streak??streakDays(shownStats.sessions),
    week:weekChart(shownStats.sessions,ar?"ar":"en"),
  };
  if(view==="focus")return <NavContext.Provider value={navCtx}>
    <FocusMode categories={extras.categories} premium={!!account?.premium} shareName={myProfile?.display_name||myProfile?.username||null} lang={lang} timer={timer} time={time} durations={durations} level={shownStats.level} totalXp={shownStats.totalXp} today={today} tasks={tasks} taskId={focusTaskId} onSelectTask={setFocusTaskId}
      onToggle={toggleTimer} onEnd={endSession} onSkip={skipMode} onExit={exitFocus} onSetFocusMinutes={setFocusMinutes}
      completion={completion} onSummaryAction={summaryAction} onCompleteTask={task=>{if(!task.done)toggleTask(task)}}/>
  </NavContext.Provider>;

  const nav:{key:View;icon:typeof Home;badge?:number}[]=[{key:"home",icon:Home},{key:"focus",icon:Flame},{key:"world",icon:Orbit},{key:"tasks",icon:Check},{key:"groups",icon:Users},{key:"friends",icon:UserRound,badge:incoming},{key:"leaderboard",icon:Trophy},{key:"discover",icon:Compass},{key:"achievements",icon:Award},{key:"profile",icon:Settings},...(userId?[{key:"insights" as View,icon:BarChart3},{key:"upgrade" as View,icon:Crown}]:[]),{key:"settings",icon:Settings},...(account?.admin?[{key:"admin" as View,icon:Shield}]:[])];
  const navGo=(key:View)=>key==="focus"?enterFocus():key==="profile"?go({view:"profile",username:myProfile?.username||profile?.username||undefined}):go({view:key});
  const timerActive=timer.status==="running"||timer.status==="paused";

  return <NavContext.Provider value={navCtx}>
  <div className={`evolved-shell game-shell ${leaving?"shell-leaving":""}`}>
    <div className="shell-sky" aria-hidden="true"/>
    <aside className={`evolved-sidebar game-rail ${mobileNav?"open":""}`}>
      <button className="mobile-close" onClick={()=>setMobileNav(false)} aria-label={ar?"إغلاق":"Close"}><X/></button>
      <div className="brand evolved-brand"><div className="brand-mark">هـ</div><span>{ar?"هَمّة":"Hama"}</span>{account?.premium&&<PremiumBadge lang={lang} compact/>}</div>
      <nav>{nav.map(item=>{const Icon=item.key==="profile"?null:item.icon;return <button key={item.key} className={view===item.key?"e-nav active":"e-nav"} onClick={()=>navGo(item.key)} aria-current={view===item.key?"page":undefined}>
        {Icon?<Icon size={18}/>:<Avatar path={myProfile?.avatar_path} glyph={myProfile?.avatar} name={myProfile?.username||profile?.username} userId={userId} size={20}/>}<span>{titles[item.key][lang]}</span>{item.badge?<b className="nav-count">{item.badge}</b>:null}</button>})}</nav>
      <Slogan size="sm" showTranslation={false} className="rail-slogan"/>
      <button className="rail-player" onClick={()=>navGo("profile")}>
        <Avatar path={myProfile?.avatar_path} glyph={myProfile?.avatar||profile?.avatar} name={myProfile?.username||profile?.username} userId={userId} size={38} level={shownStats.level}/>
        <span><strong>{myProfile?.display_name||profile?.display_name||profile?.username||(ar?"مسافر":"Explorer")}</strong><XpBar xp={shownStats.totalXp} lang={lang} compact/></span>
      </button>
      {backend&&<button className="rail-signout" onClick={signOut}><LogOut size={15}/>{ar?"تسجيل الخروج":"Sign out"}</button>}
    </aside>
    <main className="evolved-main game-main">
      <header className="e-header game-header"><button className="menu-button" onClick={()=>setMobileNav(true)} aria-label={ar?"القائمة":"Menu"}><Menu/></button><h1 className="gh-title">{titles[view][lang]}</h1>
        <div className="header-tools">
          {timerActive&&<button className="timer-chip" onClick={enterFocus}><span className={timer.status==="running"?"pulse-dot":"pulse-dot paused"}/>{time}</button>}
          <span className="xp-chip"><LevelBadge level={shownStats.level} small/><XpBar xp={shownStats.totalXp} lang={lang} compact/></span>
          <button onClick={()=>setLang(ar?"en":"ar")}><Languages size={17}/>{ar?"EN":"ع"}</button>
          <button onClick={()=>setTheme(theme=== "dark"?"light":"dark")} aria-label={ar?"تبديل المظهر":"Toggle theme"}>{theme=== "dark"?<Sun size={18}/>:<Moon size={18}/>}</button>
        </div></header>
      {syncError&&<p className="sync-error" role="alert">{syncError}<button onClick={()=>setSyncError("")} aria-label={ar?"إغلاق":"Dismiss"}><X size={14}/></button></p>}
      {account?.suspended&&<p className="sync-error suspended-banner" role="alert"><Ban size={15}/>{ar?"حسابك موقوف، يمكنك التصفح فقط.":"Your account is suspended — you can browse but not post or focus."}{account.reason?` (${account.reason})`:""}</p>}
      <div className="view-stage" key={view+(route.username||"")}>
      {view==="home"&&<Dashboard lang={lang} me={myProfile} progress={myProgress} stats={shownStats} statsLoading={!stats} timer={timer} time={time} userId={userId} tasks={tasks} onAdd={addTask} onToggleTask={toggleTask} onEnterFocus={enterFocus}/>}
      {view==="world"&&<GalaxyPage lang={lang} level={shownStats.level} signedIn={!!userId} premium={!!account?.premium}/>}
      {view==="tasks"&&<TasksPage lang={lang} tasks={tasks} focus={extras.focus} categories={extras.categories} onAdd={addTask} onToggle={toggleTask} onRemove={removeTask} onUpdate={editTask}
        onFocusTask={focusOnTask} onCreateCategory={backend&&userId?addCategory:undefined} onDeleteCategory={backend&&userId?removeCategory:undefined}/>}
      {view==="upgrade"&&<UpgradePage lang={lang} userId={userId} premium={!!account?.premium} premiumUntil={account?.premium_until??null}/>}
      {view==="insights"&&<InsightsPage lang={lang} userId={userId} premium={!!account?.premium}/>}
      {view==="admin"&&<AdminPage lang={lang} isAdmin={!!account?.admin}/>}
      {view==="groups"&&<GroupsView lang={lang} userId={userId}/>}
      {view==="friends"&&<FriendsPage lang={lang} userId={userId} onIncomingCount={setIncoming}/>}
      {view==="leaderboard"&&<LeaderboardPage lang={lang} userId={userId}/>}
      {view==="discover"&&<DiscoverPage lang={lang} userId={userId}/>}
      {view==="achievements"&&<AchievementsPage lang={lang} userId={userId} progress={myProgress} onChanged={refreshProgress}/>}
      {view==="profile"&&<ProfilePage lang={lang} username={route.username||null} userId={userId} onOwnProfileChanged={onOwnProfileChanged}/>}
      {view==="settings"&&<SettingsView onUpgrade={userId?()=>go({view:"upgrade"}):undefined} premium={account?.premium?{until:account.premium_until??null}:null} signedIn={signedIn} lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} email={sessionUser?.email} onSignOut={backend?signOut:undefined} onPrivacy={signedIn?()=>navGo("profile"):undefined}/>}
      </div>
    </main>
    <nav className="mobile-dock" aria-label={ar?"التنقل":"Navigation"}>
      {(["home","leaderboard","focus","friends"] as View[]).map(key=>{const item=nav.find(n=>n.key===key)!;const Icon=item.icon;return <button key={key} className={`${view===key?"on":""} ${key==="focus"?"dock-focus":""}`} onClick={()=>navGo(key)} aria-label={titles[key][lang]}><Icon size={key==="focus"?24:20}/><span>{titles[key][lang]}</span>{item.badge?<b className="nav-count">{item.badge}</b>:null}</button>})}
      <button onClick={()=>setMobileNav(true)} aria-label={ar?"المزيد":"More"}><Menu size={20}/><span>{ar?"المزيد":"More"}</span></button>
    </nav>
    {mobileNav&&<div className="drawer-veil" onClick={()=>setMobileNav(false)}/>}
  </div>
  <RewardCenter lang={lang} userId={userId} pulse={rewardPulse} paused={Boolean(showOverlaySummary)} onNewEvents={onRewardsArrived}/>
  {showOverlaySummary&&<div className="modal-veil summary-veil"><SessionSummary lang={lang} completion={completion} task={tasks.find(t=>t.id===completion.taskId)||null} onAction={summaryAction} onCompleteTask={task=>{if(!task.done)toggleTask(task)}}/></div>}
  </NavContext.Provider>
}

function Welcome({lang,setLang,theme,setTheme,onAuth}:{lang:Language;setLang:(v:Language)=>void;theme:"dark"|"light";setTheme:(v:"dark"|"light")=>void;onAuth:(m:"signup"|"login")=>void}){
 const ar=lang=== "ar";
 return <main className="welcome"><div className="welcome-tools"><button onClick={()=>setLang(ar?"en":"ar")}><Languages size={16}/>{ar?"English":"العربية"}</button><button onClick={()=>setTheme(theme=== "dark"?"light":"dark")} aria-label={ar?"تبديل المظهر":"Toggle theme"}>{theme=== "dark"?<Sun size={17}/>:<Moon size={17}/>}</button></div><section className="welcome-copy"><div className="welcome-brand"><div className="brand-mark large">هـ</div><strong>Hama | هَمّة</strong></div><Slogan size="xl" lang={lang} className="welcome-slogan"/><p className="welcome-kicker">{ar?"رحلتك تبدأ بخطوة":"Your journey starts with one step"}</p><h1>{ar?"ابنِ مجرتك بالتركيز":"Build a galaxy through focus"}</h1><p className="welcome-desc">{ar?"كل جلسة تركيز تضيف نجماً أو كوكباً إلى مجرتك، مع مهام ذات معنى ومجتمع يساندك.":"Every focus session adds a star or a planet to your galaxy, alongside meaningful tasks and a community that keeps you accountable."}</p><div className="welcome-actions"><button className="primary-cta" onClick={()=>onAuth("signup")}>{ar?"إنشاء حساب":"Create account"}<ChevronRight size={18}/></button><button className="secondary-cta" onClick={()=>onAuth("login")}>{ar?"تسجيل الدخول":"Log in"}</button></div><InstallApp lang={lang} className="welcome-install"/></section><WelcomeSlides lang={lang}/></main>
}

function AuthView({mode,lang,setMode,initialMessage,onBack,onSuccess}:{mode:"signup"|"login";lang:Language;setMode:(m:"signup"|"login")=>void;initialMessage:string;onBack:()=>void;onSuccess:()=>void}){
 const ar=lang=== "ar"; const [email,setEmail]=useState("");const [password,setPassword]=useState("");const [confirmPassword,setConfirmPassword]=useState("");const [username,setUsername]=useState("");const [error,setError]=useState(initialMessage);const [busy,setBusy]=useState(false);
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setError("");
  try{
   if(!supabase){onSuccess();return}
   if(mode=== "signup"){
    if(!isValidUsername(username)){setError(ar?"اسم المستخدم يجب أن يكون من 3 إلى 24 حرفاً (أحرف إنجليزية وأرقام و _)":"Username must be 3–24 letters, numbers or _");return}
    if(password!==confirmPassword){setError(ar?"كلمتا المرور غير متطابقتين":"Passwords do not match");return}
    const {data:available,error:availabilityError}=await supabase.rpc("is_username_available",{candidate:username});
    if(availabilityError){setError(availabilityError.message);return}
    if(available===false){setError(ar?"اسم المستخدم مستخدم بالفعل":"Username is already taken");return}
    const {data,error}=await supabase.auth.signUp({email,password,options:{data:{username},emailRedirectTo:window.location.origin}});
    if(error)setError(error.message);else if(data.session)onSuccess();else setError(ar?"تم إنشاء الحساب. تحقق من بريدك لإكمال التسجيل.":"Account created. Check your email to verify your account.");
   }else{const {error}=await supabase.auth.signInWithPassword({email,password});if(error)setError(error.message);else onSuccess()}
  }finally{setBusy(false)}
 };
 const resetPassword=async()=>{if(!supabase||!email){setError(ar?"أدخل البريد الإلكتروني أولاً":"Enter your email first");return}setBusy(true);const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin});setError(error?.message||(ar?"إذا كان البريد مسجلاً، فستصلك رسالة لإعادة التعيين.":"If that email is registered, a reset link is on its way."));setBusy(false)};
 return <main className="auth-screen"><button className="auth-back" onClick={onBack}>{ar?"→":"←"} {ar?"العودة":"Back"}</button><form className="auth-card" onSubmit={submit}><div className="brand evolved-brand"><div className="brand-mark">هـ</div><strong>Hama | هَمّة</strong></div><Slogan size="sm" lang={lang} showTranslation={false} className="auth-slogan"/><p className="auth-kicker">{mode=== "signup"?(ar?"ابدأ رحلتك":"Create your journey"):(ar?"مرحباً بعودتك":"Welcome back")}</p><h1>{mode=== "signup"?(ar?"إنشاء حساب":"Create account"):(ar?"تسجيل الدخول":"Log in")}</h1>{supabase&&<OAuthButtons lang={lang} onError={setError}/>}{mode=== "signup"&&<label>{ar?"اسم المستخدم":"Username"}<input value={username} onChange={e=>setUsername(sanitizeUsername(e.target.value))} placeholder="hamafocus" minLength={3} maxLength={24} autoComplete="username" required dir="ltr"/></label>}<label>{ar?"البريد الإلكتروني":"Email"}<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required dir="ltr"/></label><label>{ar?"كلمة المرور":"Password"}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={6} autoComplete={mode==="signup"?"new-password":"current-password"} required dir="ltr"/></label>{mode=== "signup"&&<label>{ar?"تأكيد كلمة المرور":"Confirm password"}<input type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} minLength={6} autoComplete="new-password" required dir="ltr"/></label>}{error&&<p className="auth-error" role="alert">{error}</p>}<button className="primary-cta auth-submit" disabled={busy}>{busy?(ar?"جارٍ التحميل…":"Loading…"):(mode=== "signup"?(ar?"إنشاء حساب":"Create account"):(ar?"تسجيل الدخول":"Log in"))}</button>{mode=== "login"&&<button type="button" className="auth-switch" onClick={resetPassword}>{ar?"نسيت كلمة المرور؟":"Forgot password?"}</button>}<button type="button" className="auth-switch" onClick={()=>{setError("");setMode(mode=== "signup"?"login":"signup")}}>{mode=== "signup"?(ar?"لديك حساب؟ تسجيل الدخول":"Already have an account? Log in"):(ar?"مستخدم جديد؟ إنشاء حساب":"New here? Create account")}</button></form></main>
}

function RecoveryView({lang,onDone}:{lang:Language;onDone:()=>void}){
 const ar=lang=== "ar";const [password,setPassword]=useState("");const [confirm,setConfirm]=useState("");const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 const submit=async(e:React.FormEvent)=>{e.preventDefault();if(!supabase)return;
  if(password!==confirm){setError(ar?"كلمتا المرور غير متطابقتين":"Passwords do not match");return}
  setBusy(true);const {error}=await supabase.auth.updateUser({password});setBusy(false);
  if(error)setError(error.message);else onDone();
 };
 return <main className="auth-screen"><form className="auth-card" onSubmit={submit}><div className="brand evolved-brand"><div className="brand-mark">هـ</div><strong>Hama | هَمّة</strong></div><p className="auth-kicker">{ar?"استعادة الحساب":"Account recovery"}</p><h1>{ar?"كلمة مرور جديدة":"Set a new password"}</h1><label>{ar?"كلمة المرور الجديدة":"New password"}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={6} autoComplete="new-password" required dir="ltr"/></label><label>{ar?"تأكيد كلمة المرور":"Confirm password"}<input type="password" value={confirm} onChange={e=>setConfirm(e.target.value)} minLength={6} autoComplete="new-password" required dir="ltr"/></label>{error&&<p className="auth-error" role="alert">{error}</p>}<button className="primary-cta auth-submit" disabled={busy}>{busy?(ar?"جارٍ الحفظ…":"Saving…"):(ar?"حفظ كلمة المرور":"Save password")}</button></form></main>
}

function Onboarding({lang,userId,onComplete}:{lang:Language;userId:string;onComplete:(profile:Profile)=>void}){
 const ar=lang=== "ar";const [username,setUsername]=useState("");const [avatar,setAvatar]=useState("◉");const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 const submit=async()=>{
  if(!supabase)return;
  if(!isValidUsername(username)){setError(ar?"اسم المستخدم يجب أن يكون من 3 إلى 24 حرفاً (أحرف إنجليزية وأرقام و _)":"Username must be 3–24 letters, numbers or _");return}
  setBusy(true);setError("");
  const {data,error}=await supabase.from("profiles").upsert({id:userId,username,display_name:username,avatar}).select("id,username,display_name,avatar,bio,is_public").single();
  setBusy(false);
  if(error){setError(error.code==="23505"?(ar?"اسم المستخدم مستخدم بالفعل":"Username is already taken"):(ar?"تعذّر حفظ الملف الشخصي":"Couldn't save your profile"));return}
  onComplete(data as Profile);
 };
 return <main className="onboarding"><div className="onboarding-card"><p className="auth-kicker">{ar?"خطوة أخيرة":"One final step"}</p><h1>{ar?"عرفنا بك":"Meet your character"}</h1><div className="avatar-picker">{["◉","◆","▲","✦","●","■"].map(item=> <button key={item} className={avatar===item?"selected":""} onClick={()=>setAvatar(item)} aria-pressed={avatar===item}>{item}</button>)}</div><label>{ar?"اسم المستخدم":"Username"}<input value={username} onChange={e=>setUsername(sanitizeUsername(e.target.value))} placeholder="hamafocus" maxLength={24} dir="ltr"/></label>{error&&<p className="auth-error" role="alert">{error}</p>}<p className="onboarding-note">{ar?"رحلتك تبدأ عند أول جلسة تركيز.":"Your journey begins with your first focus session."}</p><button className="primary-cta auth-submit" disabled={busy} onClick={submit}>{ar?"دخول إلى عالمي":"Enter my world"}<ChevronRight size={18}/></button></div></main>
}



function SettingsView({premium,onUpgrade,signedIn,lang,setLang,theme,setTheme,email,onSignOut,onPrivacy}:{premium?:{until:string|null}|null;onUpgrade?:()=>void;signedIn?:boolean;lang:Language;setLang:(v:Language)=>void;theme:"dark"|"light";setTheme:(v:"dark"|"light")=>void;email?:string;onSignOut?:()=>void;onPrivacy?:()=>void}){const ar=lang=== "ar";return <div className="game-page"><header className="page-hero"><div><p>{ar?"هَمّة":"Hama"}</p><h1>{ar?"الإعدادات":"Settings"}</h1></div></header><div className="settings-stack">
<InstallApp lang={lang} className="settings-install"/>
{signedIn&&<NotificationSettings lang={lang}/>}
{signedIn&&<section className={`glass-panel setting-v2 plan-row ${premium?"is-premium":""}`}><div><h3>{ar?"خطتك":"Your plan"}{premium&&<PremiumBadge lang={lang}/>}</h3><p>{premium?(premium.until?(ar?`مميز حتى ${new Date(premium.until).toLocaleDateString("ar",{day:"numeric",month:"long",year:"numeric"})}`:`Premium until ${new Date(premium.until).toLocaleDateString("en",{day:"numeric",month:"long",year:"numeric"})}`):(ar?"مميز بلا تاريخ انتهاء":"Premium, no end date")):(ar?"مجانية":"Free")}</p></div>{onUpgrade&&<button className={premium?"btn-ghost":"btn-glow"} onClick={onUpgrade}><Crown size={15}/>{premium?(ar?"تجديد":"Renew"):(ar?"ترقية":"Upgrade")}</button>}</section>}
<section className="glass-panel setting-v2"><div><h3>{ar?"اللغة":"Language"}</h3><p>العربية / English</p></div><div className="seg-tabs small"><button className={lang=== "ar"?"on":""} onClick={()=>setLang("ar")}>العربية</button><button className={lang=== "en"?"on":""} onClick={()=>setLang("en")}>English</button></div></section>
<section className="glass-panel setting-v2"><div><h3>{ar?"المظهر":"Appearance"}</h3><p>{ar?"داكن أو فاتح":"Dark or light"}</p></div><div className="seg-tabs small"><button className={theme=== "dark"?"on":""} onClick={()=>setTheme("dark")}><Moon size={15}/>{ar?"داكن":"Dark"}</button><button className={theme=== "light"?"on":""} onClick={()=>setTheme("light")}><Sun size={15}/>{ar?"فاتح":"Light"}</button></div></section>
{onPrivacy&&<section className="glass-panel setting-v2"><div><h3>{ar?"الخصوصية ولوحة المتصدرين":"Privacy & leaderboards"}</h3><p>{ar?"من يرى ملفك، وهل تظهر في الترتيب":"Who sees your profile and whether you appear in rankings"}</p></div><button className="btn-ghost" onClick={onPrivacy}>{ar?"تعديل من ملفك":"Edit in your profile"}<ChevronRight size={15} className="flip-rtl"/></button></section>}
<section className="glass-panel setting-v2"><div><h3>{ar?"اختصارات لوحة المفاتيح":"Keyboard shortcuts"}</h3><p>{ar?"مسافة: تشغيل/إيقاف · F: وضع التركيز · N: مهمة جديدة · M: الصوت · Esc: خروج":"Space: start/pause · F: Focus Mode · N: new task · M: sound · Esc: exit"}</p></div></section>
{signedIn&&supabase&&<ConnectedAccounts lang={lang}/>}
{onSignOut&&<section className="glass-panel setting-v2"><div><h3>{ar?"الحساب":"Account"}</h3><p dir="ltr">{email}</p></div><button className="btn-ghost" onClick={onSignOut}><LogOut size={15}/>{ar?"تسجيل الخروج":"Sign out"}</button></section>}
</div></div>}

const GoogleLogo=()=><svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>;
const XLogo=()=><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>;
const PROVIDER_LABEL:Record<OAuthProvider,{ar:string;en:string}>={google:{ar:"المتابعة باستخدام Google",en:"Continue with Google"},x:{ar:"المتابعة باستخدام X",en:"Continue with X"}};

function OAuthButtons({lang,onError}:{lang:Language;onError:(m:string)=>void}){
 const ar=lang==="ar";const [busy,setBusy]=useState<OAuthProvider|null>(null);
 const go=async(provider:OAuthProvider)=>{if(!supabase)return;setBusy(provider);onError("");
  try{await signInWithProvider(supabase,provider)}catch{setBusy(null);onError(ar?"تعذّر بدء تسجيل الدخول. تأكد من تفعيل هذا المزوّد ثم حاول مجدداً.":"Couldn't start sign-in. Make sure this provider is enabled, then try again.")}};
 return <div className="oauth-block"><div className="oauth-buttons">
  {(["google","x"] as OAuthProvider[]).map(p=><button key={p} type="button" className={`oauth-btn oauth-${p}`} disabled={busy!==null} onClick={()=>go(p)}>{busy===p?<span className="oauth-spinner" aria-hidden="true"/>:p==="google"?<GoogleLogo/>:<XLogo/>}<span>{busy===p?(ar?"جارٍ التحويل…":"Redirecting…"):PROVIDER_LABEL[p][lang]}</span></button>)}
 </div><p className="oauth-or"><span>{ar?"أو بالبريد الإلكتروني":"or with email"}</span></p></div>
}

function ConnectedAccounts({lang}:{lang:Language}){
 const ar=lang==="ar";const [linked,setLinked]=useState<string[]|null>(null);const [error,setError]=useState("");const [busy,setBusy]=useState<OAuthProvider|null>(null);
 useEffect(()=>{if(!supabase)return;let active=true;linkedProviders(supabase).then(l=>{if(active)setLinked(l)}).catch(()=>{if(active)setLinked([])});return()=>{active=false}},[]);
 const link=async(p:OAuthProvider)=>{if(!supabase)return;setBusy(p);setError("");try{await linkProvider(supabase,p)}catch{setBusy(null);setError(ar?"تعذّر الربط. قد يكون الربط اليدوي غير مفعّل في إعدادات المصادقة.":"Couldn't link. Manual identity linking may be disabled in Supabase Auth settings.")}};
 return <section className="glass-panel setting-v2"><div><h3>{ar?"الحسابات المرتبطة":"Connected accounts"}</h3><p>{ar?"سجّل الدخول بأي حساب مرتبط. الحسابات التي تحمل نفس البريد الموثّق تُربط تلقائياً.":"Sign in with any linked account. Accounts with the same verified email are linked automatically."}</p>{error&&<p className="form-error">{error}</p>}</div>
  <div className="linked-list">{(["google","x"] as OAuthProvider[]).map(p=>{const on=linked?.includes(p)||(p==="x"&&linked?.includes("twitter"));return <div key={p} className={`linked-item ${on?"on":""}`}>{p==="google"?<GoogleLogo/>:<XLogo/>}<span>{p==="google"?"Google":"X"}</span>
   {linked===null?<small>…</small>:on?<small className="linked-ok"><Check size={13}/>{ar?"مرتبط":"Linked"}</small>:<button className="btn-ghost" disabled={busy!==null} onClick={()=>link(p)}>{busy===p?(ar?"جارٍ التحويل…":"Redirecting…"):(ar?"ربط":"Link")}</button>}</div>})}</div></section>
}
