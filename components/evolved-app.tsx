"use client";

import { useEffect, useState } from "react";
import { initialAuthUrl, supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { createTimerState, isFreshFocusStart, needsCompletionRecord, nextMode, pauseTimer, resetTimer, startTimer, tickTimer, TimerMode, TimerState, STORAGE_KEY } from "@/lib/timer";
import { isValidUsername, readAuthRedirectError, resolveScreen, sanitizeUsername } from "@/lib/auth-flow";
import { localStats, minutesOnDay, SessionRecord, Stats, streakDays, weekChart } from "@/lib/progress";
import { completeFocusSession, deleteTask, fetchStats, fetchTasks, insertTask, setTaskDone, startFocusSession, Task } from "@/lib/hama-data";
import { GroupsView, PeopleView } from "@/components/social-views";
import { Check, ChevronRight, CirclePlus, Focus, Globe2, Home, Languages, LockKeyhole, LogOut, Menu, Moon, RotateCcw, Settings, SkipForward, Sun, Target, Trash2, Trophy, UserRound, Users, X } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

interface Profile { id:string; username:string|null; display_name:string|null; avatar:string; bio:string; is_public:boolean }
interface SessionUser { id:string; email?:string }

const defaultDurations: Record<TimerMode,number>={focus:25,shortBreak:5,longBreak:15};
const STAGE_NAMES={ar:["المخيم الأول","مدرسة صغيرة","القرية","المكتبة","المدينة"],en:["First Camp","Small School","Village","Library","City"]};
const MILESTONE_HOURS=[0,5,20,50,100];
const backend=Boolean(supabase);

function readJson<T>(key:string,fallback:T):T{
  if(typeof window==="undefined")return fallback;
  try{const raw=localStorage.getItem(key);return raw?JSON.parse(raw) as T:fallback}catch{return fallback}
}
// Older builds stored {id,duration(minutes),date}; local mode keeps using them.
const readLocalSessions=():SessionRecord[]=>readJson<Array<SessionRecord|{duration:number;date:string}>>("hama.sessions",[])
  .map(s=>"seconds" in s?s:{startedAt:s.date,seconds:s.duration*60});
const sameDay=(iso:string|null,day=new Date())=>!!iso&&new Date(iso).toDateString()===day.toDateString();

function playChime(){
  try{const context=new AudioContext();[523.25,659.25,783.99].forEach((frequency,index)=>{const oscillator=context.createOscillator();const gain=context.createGain();oscillator.frequency.value=frequency;gain.gain.setValueAtTime(.0001,context.currentTime+index*.12);gain.gain.exponentialRampToValueAtTime(.16,context.currentTime+index*.12+.02);gain.gain.exponentialRampToValueAtTime(.0001,context.currentTime+index*.12+.35);oscillator.connect(gain);gain.connect(context.destination);oscillator.start(context.currentTime+index*.12);oscillator.stop(context.currentTime+index*.12+.36)});setTimeout(()=>void context.close(),1200)}catch{}
}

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
  const [active,setActive]=useState("home");
  const [mobileNav,setMobileNav]=useState(false);
  const [profileState,setProfileState]=useState<{userId:string;profile:Profile|null}|null>(null);
  const [remoteStats,setRemoteStats]=useState<{userId:string;stats:Stats}|null>(null);
  const [statsVersion,setStatsVersion]=useState(0);
  const [remoteTasks,setRemoteTasks]=useState<{userId:string;tasks:Task[]}|null>(null);
  const [localTasks,setLocalTasks]=useState<Task[]>(()=>readJson<Task[]>("hama.tasks",[]));
  const [localSessions,setLocalSessions]=useState<SessionRecord[]>(readLocalSessions);
  const [durations,setDurations]=useState<Record<TimerMode,number>>(()=>readJson("hama.durations",defaultDurations));
  const [timer,setTimer]=useState<TimerState>(()=>{const saved=readJson<TimerState|null>(STORAGE_KEY,null);if(saved)return tickTimer(saved);return createTimerState(readJson("hama.durations",defaultDurations).focus*60)});
  const [celebration,setCelebration]=useState<{xp:number|null;saveFailed:boolean}|null>(null);
  const [syncError,setSyncError]=useState("");
  const userId=sessionUser?.id??null;
  const ar=lang==="ar";

  useEffect(()=>{
    if(!supabase)return;
    if(initialAuthUrl.hash.includes("error"))window.history.replaceState(null,"",window.location.pathname);
    supabase.auth.getSession().then(({data})=>{setSessionUser(data.session?.user?{id:data.session.user.id,email:data.session.user.email}:null);setAuthReady(true)});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      setSessionUser(current=>session?.user?(current?.id===session.user.id&&current.email===session.user.email?current:{id:session.user.id,email:session.user.email}):null);
      if(event==="PASSWORD_RECOVERY")setRecovering(true);
      if(event==="SIGNED_OUT"){
        setRecovering(false);setWantsAuth(false);setActive("home");setProfileState(null);setRemoteStats(null);setRemoteTasks(null);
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
  useEffect(()=>{if(timer.status!=="running")return;const id=setInterval(()=>setTimer(v=>tickTimer(v)),250);return()=>clearInterval(id)},[timer.status]);

  // Signed-in data: profile, server-validated stats, tasks.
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

  // Record a finished focus run exactly once (the flag is persisted, so reloads don't repeat it).
  useEffect(()=>{
    if(!authReady||!needsCompletionRecord(timer))return;
    const {sessionId,duration}=timer;
    const client=supabase;
    const id=setTimeout(()=>{
      setTimer(v=>({...v,recorded:true}));
      playChime();
      if(!client){
        setLocalSessions(v=>[{startedAt:new Date(Date.now()-duration*1000).toISOString(),seconds:duration},...v]);
        setCelebration({xp:null,saveFailed:false});
        return;
      }
      if(!userId||!sessionId){setCelebration({xp:null,saveFailed:true});return}
      setCelebration({xp:null,saveFailed:false});
      completeFocusSession(client,sessionId)
        .then(({xp})=>{setCelebration(c=>c&&{...c,xp});setStatsVersion(v=>v+1)})
        .catch(()=>setCelebration(c=>c&&{...c,saveFailed:true}));
    },0);
    return()=>clearTimeout(id);
  },[timer,authReady,userId]);

  const toggleTimer=()=>{
    if(timer.status==="running"){setTimer(pauseTimer(timer));return}
    const fresh=isFreshFocusStart(timer);
    const started=startTimer(timer);
    setTimer(started);
    if(fresh&&supabase&&userId){
      startFocusSession(supabase,started.duration)
        .then(id=>setTimer(v=>v.mode==="focus"&&v.status!=="idle"&&!v.sessionId&&v.duration===started.duration?{...v,sessionId:id}:v))
        .catch(()=>setSyncError(ar?"لن تُحفظ هذه الجلسة في حسابك (تعذّر الاتصال).":"This session won't be saved to your account (connection failed)."));
    }
  };

  const signedIn=Boolean(userId);
  const profile=profileState&&profileState.userId===userId?profileState.profile:null;
  const screen=resolveScreen({backendConfigured:backend,authReady,signedIn,hasUsername:profileState&&profileState.userId===userId?Boolean(profile?.username):null,recovering,wantsAuth,localStarted});
  const stats:Stats|null=backend?(remoteStats&&remoteStats.userId===userId?remoteStats.stats:null):localStats(localSessions);
  const shownStats=stats??localStats([]);
  const tasks=backend?(remoteTasks&&remoteTasks.userId===userId?remoteTasks.tasks:[]):localTasks;

  const updateRemoteTasks=(update:(tasks:Task[])=>Task[])=>setRemoteTasks(r=>r&&{...r,tasks:update(r.tasks)});
  const taskError=()=>setSyncError(ar?"تعذّر حفظ التغيير على المهمة.":"Couldn't save the task change.");
  const addTask=(title:string)=>{
    const clean=title.trim().slice(0,300);if(!clean)return;
    if(!supabase||!userId){setLocalTasks(v=>[{id:crypto.randomUUID(),title:clean,priority:"medium",done:false,completedAt:null},...v]);return}
    insertTask(supabase,userId,clean).then(task=>updateRemoteTasks(v=>[task,...v])).catch(taskError);
  };
  const toggleTask=(task:Task)=>{
    const flip=(v:Task[])=>v.map(t=>t.id===task.id?{...t,done:!task.done,completedAt:task.done?null:new Date().toISOString()}:t);
    if(!supabase||!userId){setLocalTasks(flip);return}
    updateRemoteTasks(flip);
    setTaskDone(supabase,task.id,!task.done).catch(()=>{updateRemoteTasks(v=>v.map(t=>t.id===task.id?task:t));taskError()});
  };
  const removeTask=(task:Task)=>{
    if(!supabase||!userId){setLocalTasks(v=>v.filter(t=>t.id!==task.id));return}
    updateRemoteTasks(v=>v.filter(t=>t.id!==task.id));
    deleteTask(supabase,task.id).catch(()=>{updateRemoteTasks(v=>[task,...v]);taskError()});
  };

  const tr=(key:string)=> (translations as unknown as Record<string,string>)[`${lang}_${key}`]||key;
  const translations= ar?{
    ar_home:"الرئيسية",ar_focus:"التركيز",ar_world:"رحلتك",ar_tasks:"المهام",ar_groups:"المجموعات",ar_friends:"الأشخاص",ar_profile:"الملف الشخصي",ar_settings:"الإعدادات",
    ar_today:"اليوم",ar_quests:"أهداف اليوم",ar_worldtitle:"عالمك النامي",ar_level:"المستوى",
  }:{
    en_home:"Home",en_focus:"Focus",en_world:"My Journey",en_tasks:"Tasks",en_groups:"Study Groups",en_friends:"People",en_profile:"Profile",en_settings:"Settings",
    en_today:"Today",en_quests:"Today's goals",en_worldtitle:"Your growing world",en_level:"Level",
  };

  if(screen==="boot")return <div className="boot"><div className="brand-mark large">هـ</div></div>;
  if(screen==="welcome")return <Welcome lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} onAuth={(mode)=>{setAuthMode(mode);setWantsAuth(true)}} />;
  if(screen==="auth")return <AuthView mode={authMode} lang={lang} setMode={setAuthMode} initialMessage={redirectError?(ar?"رابط البريد غير صالح أو منتهي الصلاحية. اطلب رابطاً جديداً.":"That email link is invalid or has expired. Request a new one."):""} onBack={()=>setWantsAuth(false)} onSuccess={()=>{setActive("home");if(!supabase)setLocalStarted(true)}} />;
  if(screen==="recovery")return <RecoveryView lang={lang} onDone={()=>setRecovering(false)}/>;
  if(screen==="onboarding")return <Onboarding lang={lang} userId={userId!} onComplete={saved=>setProfileState({userId:userId!,profile:saved})}/>;

  const nav=[{key:"home",icon:Home},{key:"focus",icon:Focus},{key:"world",icon:Globe2},{key:"tasks",icon:Check},{key:"groups",icon:Users},{key:"friends",icon:UserRound},{key:"profile",icon:Trophy},{key:"settings",icon:Settings}];
  const time=`${String(Math.floor(timer.remaining/60)).padStart(2,"0")}:${String(timer.remaining%60).padStart(2,"0")}`;
  const signOut=()=>void supabase?.auth.signOut();

  return <>
  <div className="evolved-shell">
    <aside className={`evolved-sidebar ${mobileNav?"open":""}`}>
      <button className="mobile-close" onClick={()=>setMobileNav(false)} aria-label={ar?"إغلاق":"Close"}><X/></button>
      <div className="brand evolved-brand"><div className="brand-mark">هـ</div><span>Hama</span></div>
      <nav>{nav.map(item=>{const Icon=item.icon;return <button key={item.key} className={active===item.key?"e-nav active":"e-nav"} onClick={()=>{setActive(item.key);setMobileNav(false)}}><Icon size={18}/><span>{tr(item.key)}</span></button>})}</nav>
      <div className="sidebar-player"><div className="mini-avatar">{profile?.avatar||"◉"}</div><div><strong>{profile?.display_name||profile?.username||(ar?"مسافر":"Explorer")}</strong><small>{tr("level")} {shownStats.level}</small></div>{backend&&<button onClick={signOut} aria-label={ar?"تسجيل الخروج":"Sign out"}><LogOut size={16}/></button>}</div>
    </aside>
    <main className="evolved-main">
      <header className="e-header"><button className="menu-button" onClick={()=>setMobileNav(true)} aria-label={ar?"القائمة":"Menu"}><Menu/></button><div><p>{tr("today")}</p><h1>{active=== "world"?tr("worldtitle"):tr(active)}</h1></div><div className="header-tools"><button onClick={()=>setLang(ar?"en":"ar")}><Languages size={17}/>{ar?"EN":"ع"}</button><button onClick={()=>setTheme(theme=== "dark"?"light":"dark")} aria-label={ar?"تبديل المظهر":"Toggle theme"}>{theme=== "dark"?<Sun size={18}/>:<Moon size={18}/>}</button></div></header>
      {syncError&&<p className="sync-error" role="alert">{syncError}<button onClick={()=>setSyncError("")} aria-label={ar?"إغلاق":"Dismiss"}><X size={14}/></button></p>}
      {active=== "home"&&<HomeView lang={lang} tr={tr} timer={timer} onToggle={toggleTimer} onReset={()=>setTimer(resetTimer(timer,durations))} onSkip={()=>setTimer(v=>nextMode(v,durations))} time={time} tasks={tasks} onAdd={addTask} onToggleTask={toggleTask} stats={shownStats} loading={!stats} setActive={setActive}/>}
      {active=== "world"&&<WorldView lang={lang} stats={shownStats}/>}
      {active=== "tasks"&&<TasksView tasks={tasks} onAdd={addTask} onToggle={toggleTask} onRemove={removeTask} lang={lang}/>}
      {active=== "groups"&&<GroupsView lang={lang} userId={userId}/>}
      {active=== "friends"&&<PeopleView lang={lang} userId={userId}/>}
      {active=== "profile"&&<ProfileView lang={lang} profile={profile} stats={shownStats} completedTasks={tasks.filter(t=>t.done).length}/>}
      {active=== "focus"&&<FocusView lang={lang} timer={timer} onToggle={toggleTimer} onSkip={()=>setTimer(v=>nextMode(v,durations))} setTimer={setTimer} time={time} durations={durations} setDurations={setDurations}/>}
      {active=== "settings"&&<SettingsView lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} email={sessionUser?.email} onSignOut={backend?signOut:undefined}/>}
    </main>
  </div>
  {celebration&&<TimerCelebration lang={lang} xp={celebration.xp} saveFailed={celebration.saveFailed} onClose={()=>setCelebration(null)}/>}
  </>
}

function Welcome({lang,setLang,theme,setTheme,onAuth}:{lang:Language;setLang:(v:Language)=>void;theme:"dark"|"light";setTheme:(v:"dark"|"light")=>void;onAuth:(m:"signup"|"login")=>void}){
 const ar=lang=== "ar";
 return <main className="welcome"><div className="welcome-tools"><button onClick={()=>setLang(ar?"en":"ar")}><Languages size={16}/>{ar?"English":"العربية"}</button><button onClick={()=>setTheme(theme=== "dark"?"light":"dark")} aria-label={ar?"تبديل المظهر":"Toggle theme"}>{theme=== "dark"?<Sun size={17}/>:<Moon size={17}/>}</button></div><section className="welcome-copy"><div className="welcome-brand"><div className="brand-mark large">هـ</div><strong>Hama | هَمّة</strong></div><p className="welcome-kicker">{ar?"رحلتك تبدأ بخطوة":"Your journey starts with one step"}</p><h1>{ar?"ابنِ عالمك بالتركيز":"Build a world through focus"}</h1><p className="welcome-desc">{ar?"حوّل وقت تركيزك إلى رحلة مرئية، مهام ذات معنى، ومجتمع يساندك.":"Turn focused time into a living world, meaningful tasks, and a community that keeps you accountable."}</p><div className="welcome-actions"><button className="primary-cta" onClick={()=>onAuth("signup")}>{ar?"إنشاء حساب":"Create account"}<ChevronRight size={18}/></button><button className="secondary-cta" onClick={()=>onAuth("login")}>{ar?"تسجيل الدخول":"Log in"}</button></div></section><section className="world-preview"><div className="sun-orb"/><div className="preview-skyline"><i/><i/><i/><i/><i/></div><div className="preview-land"><div className="campfire"><b/><span/></div><div className="preview-path"/><div className="preview-tree t1"/><div className="preview-tree t2"/><div className="preview-house"><i/><b/></div></div><div className="preview-level"><span>{ar?"المستوى 1":"Level 1"}</span><div><i/></div></div></section></main>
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
 return <main className="auth-screen"><button className="auth-back" onClick={onBack}>{ar?"→":"←"} {ar?"العودة":"Back"}</button><form className="auth-card" onSubmit={submit}><div className="brand evolved-brand"><div className="brand-mark">هـ</div><strong>Hama | هَمّة</strong></div><p className="auth-kicker">{mode=== "signup"?(ar?"ابدأ رحلتك":"Create your journey"):(ar?"مرحباً بعودتك":"Welcome back")}</p><h1>{mode=== "signup"?(ar?"إنشاء حساب":"Create account"):(ar?"تسجيل الدخول":"Log in")}</h1>{mode=== "signup"&&<label>{ar?"اسم المستخدم":"Username"}<input value={username} onChange={e=>setUsername(sanitizeUsername(e.target.value))} placeholder="hamafocus" minLength={3} maxLength={24} autoComplete="username" required dir="ltr"/></label>}<label>{ar?"البريد الإلكتروني":"Email"}<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required dir="ltr"/></label><label>{ar?"كلمة المرور":"Password"}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={6} autoComplete={mode==="signup"?"new-password":"current-password"} required dir="ltr"/></label>{mode=== "signup"&&<label>{ar?"تأكيد كلمة المرور":"Confirm password"}<input type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} minLength={6} autoComplete="new-password" required dir="ltr"/></label>}{error&&<p className="auth-error" role="alert">{error}</p>}<button className="primary-cta auth-submit" disabled={busy}>{busy?(ar?"جارٍ التحميل…":"Loading…"):(mode=== "signup"?(ar?"إنشاء حساب":"Create account"):(ar?"تسجيل الدخول":"Log in"))}</button>{mode=== "login"&&<button type="button" className="auth-switch" onClick={resetPassword}>{ar?"نسيت كلمة المرور؟":"Forgot password?"}</button>}<button type="button" className="auth-switch" onClick={()=>{setError("");setMode(mode=== "signup"?"login":"signup")}}>{mode=== "signup"?(ar?"لديك حساب؟ تسجيل الدخول":"Already have an account? Log in"):(ar?"مستخدم جديد؟ إنشاء حساب":"New here? Create account")}</button></form></main>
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

function HomeView({lang,tr,timer,onToggle,onReset,onSkip,time,tasks,onAdd,onToggleTask,stats,loading,setActive}:{lang:Language;tr:(k:string)=>string;timer:TimerState;onToggle:()=>void;onReset:()=>void;onSkip:()=>void;time:string;tasks:Task[];onAdd:(title:string)=>void;onToggleTask:(task:Task)=>void;stats:Stats;loading:boolean;setActive:(v:string)=>void}){
 const ar=lang=== "ar";const [quick,setQuick]=useState("");
 const add=()=>{if(!quick.trim())return;onAdd(quick);setQuick("")};
 const chart=weekChart(stats.sessions,ar?"ar":"en");
 const focusedToday=minutesOnDay(stats.sessions,new Date());
 const tasksToday=tasks.filter(t=>t.done&&sameDay(t.completedAt)).length;
 const goals=[{label:ar?"ركّز لمدة 60 دقيقة":"Focus for 60 minutes",value:focusedToday,max:60},{label:ar?"أنجز مهمتين":"Complete 2 tasks",value:tasksToday,max:2}];
 const modeLabel=timer.mode==="focus"?(ar?"جلسة تركيز":"Focus session"):timer.mode==="shortBreak"?(ar?"استراحة قصيرة":"Short break"):(ar?"استراحة طويلة":"Long break");
 return <div className="e-dashboard"><section className="main-hero"><div className="focus-panel"><div className="focus-mode-label"><span/><b>{modeLabel}</b></div><button className="game-timer" onClick={onToggle}><span>{time}</span><small>{timer.status=== "running"?(ar?"إيقاف":"Pause"):(ar?"ابدأ":"Start")}</small></button><div className="focus-actions"><button onClick={onReset} aria-label={ar?"إعادة":"Reset"}><RotateCcw size={16}/></button><button onClick={onSkip} aria-label={ar?"تخطي":"Skip"}><SkipForward size={16}/></button></div></div><WorldMini lang={lang} level={stats.level} stage={stats.stage}/></section>
 <section className="quest-grid"><div className="e-panel quests"><div className="panel-title"><div><p>{tr("today")}</p><h2>{tr("quests")}</h2></div><span>{goals.filter(g=>g.value>=g.max).length}/{goals.length}</span></div>{goals.map(g=><Quest key={g.label} label={g.label} value={g.value} max={g.max}/>)}</div>
 <div className="e-panel activity"><div className="panel-title"><div><p>{ar?"آخر 7 أيام (دقائق)":"Last 7 days (minutes)"}</p><h2>{ar?"نشاطك":"Your activity"}</h2></div><b>{loading?"…":`${stats.totalXp} XP`}</b></div><div className="activity-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill:"var(--muted)"}}/><Tooltip/><Bar dataKey="v" name={ar?"دقائق":"Minutes"} fill="var(--accent)" radius={[7,7,2,2]}/></BarChart></ResponsiveContainer></div></div></section>
 <section className="e-panel task-strip"><div className="panel-title"><h2>{ar?"المهام القريبة":"Next tasks"}</h2><button onClick={()=>setActive("tasks")}>{ar?"عرض الكل":"View all"}</button></div><div className="quick-task"><CirclePlus size={17}/><input value={quick} maxLength={300} onChange={e=>setQuick(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")add()}} placeholder={ar?"أضف مهمة جديدة…":"Add a new task…"}/><button onClick={add} aria-label={ar?"إضافة":"Add"}>↵</button></div>{tasks.length===0?<p className="muted-center">{ar?"لا مهام معلقة":"No pending tasks"}</p>:tasks.slice(0,4).map(task=><div className="new-task-row" key={task.id}><button onClick={()=>onToggleTask(task)} className={task.done?"done":""} aria-pressed={task.done} aria-label={task.title}>{task.done&&<Check size={12}/>}</button><span className={task.done?"task-done":""}>{task.title}</span><small>{priorityLabel(task.priority,ar)}</small></div>)}</section></div>
}

const priorityLabel=(priority:Task["priority"],ar:boolean)=>({low:ar?"منخفضة":"Low",medium:ar?"متوسطة":"Medium",high:ar?"عالية":"High"})[priority];

function WorldMini({lang,level,stage}:{lang:Language;level:number;stage:number}){const ar=lang=== "ar";return <div className="world-mini"><div className="world-head"><div><p>{ar?"رحلتك":"Your journey"}</p><h3>{STAGE_NAMES[lang][stage-1]}</h3></div><span>{ar?"مستوى":"Lv."} {level}</span></div><div className="mini-island"><div className="island-glow"/><div className="house"><i/><b/></div><div className="path"><i/><i/><i/></div><div className="tree a"/><div className="tree b"/><div className="camp"><i/></div></div></div>}
function Quest({label,value,max}:{label:string;value:number;max:number}){return <div className="quest"><div className="quest-icon"><Target size={16}/></div><div><strong>{label}</strong><div className="quest-progress"><i style={{width:`${Math.min(100,value/max*100)}%`}}/></div></div><b>{Math.min(value,max)}/{max}</b></div>}

function WorldView({lang,stats}:{lang:Language;stats:Stats}){const ar=lang=== "ar";const {stage,level,journeyMinutes}=stats;return <div className="journey-page"><div className="journey-header"><div><p>{ar?"رحلة همّتك":"Your Journey"}</p><h1>{STAGE_NAMES[lang][stage-1]}</h1></div><div className="journey-level"><small>LV</small><strong>{level}</strong></div></div><div className="big-world"><div className="world-cloud c1"/><div className="world-cloud c2"/><div className="world-mountain m1"/><div className="world-mountain m2"/><div className="world-ground"><div className="large-path"/><div className="large-house"><i/><b/></div><div className="large-library"><i/><b/></div>{stage>=3&&<div className="landmark"><i/></div>}<div className="world-tree wt1"/><div className="world-tree wt2"/><div className="world-tree wt3"/><div className="world-camp"><i/></div></div><div className="world-status"><Trophy size={16}/><span>{journeyMinutes} {ar?"دقيقة تركيز محتسبة":"journey minutes"}</span></div></div><div className="milestones"><h3>{ar?"محطات الرحلة":"Journey milestones"}</h3>{MILESTONE_HOURS.map((hours,i)=><div className={journeyMinutes>=hours*60?"milestone unlocked":"milestone"} key={hours}><span>{i+1}</span><div><strong>{STAGE_NAMES[lang][i]}</strong><small>{hours} {ar?"ساعة تركيز":"focus hours"}</small></div>{journeyMinutes>=hours*60?<Check size={16}/>:<LockKeyhole size={14}/>}</div>)}</div><p className="journey-note">{ar?"الجلسات الأقصر من 5 دقائق تُسجَّل لكنها لا تُحتسب في الرحلة أو نقاط الخبرة.":"Sessions shorter than 5 minutes are recorded but don't count toward XP or your journey."}</p></div>
}

function TasksView({tasks,onAdd,onToggle,onRemove,lang}:{tasks:Task[];onAdd:(title:string)=>void;onToggle:(task:Task)=>void;onRemove:(task:Task)=>void;lang:Language}){const ar=lang=== "ar";const [title,setTitle]=useState("");const add=()=>{if(!title.trim())return;onAdd(title);setTitle("")};return <div className="content-page"><div className="content-head"><div><p>{ar?"خطط ليومك":"Plan your day"}</p><h1>{ar?"المهام":"Tasks"}</h1></div><div className="task-add"><input value={title} maxLength={300} onChange={e=>setTitle(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")add()}} placeholder={ar?"مهمة جديدة":"New task"} aria-label={ar?"مهمة جديدة":"New task"}/><button onClick={add} aria-label={ar?"إضافة":"Add"}><CirclePlus size={18}/></button></div></div><div className="e-panel full-task-list">{tasks.length?tasks.map(task=><div className="new-task-row" key={task.id}><button onClick={()=>onToggle(task)} className={task.done?"done":""} aria-pressed={task.done} aria-label={task.title}>{task.done&&<Check size={12}/>}</button><span className={task.done?"task-done":""}>{task.title}</span><b>{priorityLabel(task.priority,ar)}</b><button className="task-remove" onClick={()=>onRemove(task)} aria-label={ar?"حذف":"Delete"}><Trash2 size={14}/></button></div>):<div className="empty-content"><Check size={30}/><h3>{ar?"لا توجد مهام بعد":"No tasks yet"}</h3></div>}</div></div>}

function ProfileView({lang,profile,stats,completedTasks}:{lang:Language;profile:Profile|null;stats:Stats;completedTasks:number}){const ar=lang=== "ar";return <div className="profile-page"><div className="profile-hero"><div className="profile-avatar">{profile?.avatar||"◉"}<span>{stats.level}</span></div><div><p>{STAGE_NAMES[lang][stats.stage-1]} · {stats.totalXp} XP</p><h1>{profile?.display_name||profile?.username|| (ar?"مستخدم هَمّة":"Hama user")}</h1>{profile?.username&&<span>@{profile.username}</span>}</div></div><div className="profile-stats"><Stat label={ar?"ساعات التركيز":"Focus hours"} value={(stats.focusSeconds/3600).toFixed(1)}/><Stat label={ar?"الجلسات":"Sessions"} value={String(stats.sessionCount)}/><Stat label={ar?"سلسلة الأيام":"Day streak"} value={String(streakDays(stats.sessions))}/><Stat label={ar?"مهام منجزة":"Tasks done"} value={String(completedTasks)}/></div><div className="profile-world"><WorldMini lang={lang} level={stats.level} stage={stats.stage}/></div></div>}
function Stat({label,value}:{label:string;value:string}){return <div><small>{label}</small><strong>{value}</strong></div>}

function TimerCelebration({lang,xp,saveFailed,onClose}:{lang:Language;xp:number|null;saveFailed:boolean;onClose:()=>void}){const ar=lang=== "ar";return <div className="timer-celebration" role="status"><div className="confetti c1"/><div className="confetti c2"/><div className="confetti c3"/><div className="confetti c4"/><div className="confetti c5"/><div className="celebration-card"><div className="celebration-ring">✓</div><p>{ar?"أحسنت!":"Well done!"}</p><h2>{ar?"أنهيت جلسة تركيز":"Focus session complete"}</h2>{xp!==null&&xp>0&&<p className="celebration-xp">+{xp} XP</p>}{saveFailed&&<p className="auth-error">{ar?"تعذّر حفظ هذه الجلسة في حسابك.":"This session couldn't be saved to your account."}</p>}<button onClick={onClose}>{ar?"متابعة":"Continue"}</button></div></div>}

function SettingsView({lang,setLang,theme,setTheme,email,onSignOut}:{lang:Language;setLang:(v:Language)=>void;theme:"dark"|"light";setTheme:(v:"dark"|"light")=>void;email?:string;onSignOut?:()=>void}){const ar=lang=== "ar";return <div className="content-page"><div className="content-head"><div><p>Hama</p><h1>{ar?"الإعدادات":"Settings"}</h1></div></div><div className="settings-list"><div className="e-panel setting"><div><h3>{ar?"اللغة":"Language"}</h3><p>العربية / English</p></div><div className="segmented"><button className={lang=== "ar"?"selected":""} onClick={()=>setLang("ar")}>العربية</button><button className={lang=== "en"?"selected":""} onClick={()=>setLang("en")}>English</button></div></div><div className="e-panel setting"><div><h3>{ar?"المظهر":"Appearance"}</h3><p>{ar?"داكن أو فاتح":"Dark or light"}</p></div><div className="segmented"><button className={theme=== "dark"?"selected":""} onClick={()=>setTheme("dark")}><Moon size={15}/>{ar?"داكن":"Dark"}</button><button className={theme=== "light"?"selected":""} onClick={()=>setTheme("light")}><Sun size={15}/>{ar?"فاتح":"Light"}</button></div></div>{onSignOut&&<div className="e-panel setting"><div><h3>{ar?"الحساب":"Account"}</h3><p dir="ltr">{email}</p></div><div className="segmented"><button onClick={onSignOut}><LogOut size={15}/>{ar?"تسجيل الخروج":"Sign out"}</button></div></div>}</div></div>}

function FocusView({lang,timer,onToggle,onSkip,setTimer,time,durations,setDurations}:{lang:Language;timer:TimerState;onToggle:()=>void;onSkip:()=>void;setTimer:(v:TimerState)=>void;time:string;durations:Record<TimerMode,number>;setDurations:(update:(v:Record<TimerMode,number>)=>Record<TimerMode,number>)=>void}){const ar=lang=== "ar";const setFocusMinutes=(minutes:number)=>{const value=Math.max(1,Math.min(180,minutes));setDurations(v=>({...v,focus:value}));setTimer(createTimerState(value*60))};return <div className="focus-page"><div className="focus-orb"><span>{time}</span><small>{timer.status=== "running"?(ar?"أنت تعمل الآن":"You are in flow"):(ar?"جاهز":"Ready")}</small></div><div className="focus-duration-bar"><span>{ar?"مدة التركيز":"Focus duration"}</span><div className="duration-control"><button onClick={()=>setFocusMinutes(durations.focus-5)} aria-label={ar?"إنقاص":"Decrease"}>−</button><input type="number" min="1" max="180" value={durations.focus} onChange={e=>setFocusMinutes(Number(e.target.value)||1)} aria-label={ar?"مدة التركيز بالدقائق":"Focus minutes"}/><button onClick={()=>setFocusMinutes(durations.focus+5)} aria-label={ar?"زيادة":"Increase"}>+</button></div></div><div className="focus-page-actions"><button onClick={onToggle}>{timer.status=== "running"?(ar?"إيقاف":"Pause"):(ar?"بدء":"Start")}</button><button onClick={onSkip} aria-label={ar?"تخطي":"Skip"}><SkipForward/></button></div></div>}

