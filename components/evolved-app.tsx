"use client";

import { Dispatch, SetStateAction, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { createTimerState, nextMode, pauseTimer, startTimer, tickTimer, TimerMode, TimerState, STORAGE_KEY } from "@/lib/timer";
import { Check, ChevronRight, CirclePlus, Clock3, Focus, Globe2, Home, Languages, LockKeyhole, LogOut, Menu, Moon, RotateCcw, Settings, SkipForward, Sun, Target, Trophy, Users, X } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

interface Task { id:string; title:string; priority:"low"|"medium"|"high"; category:string; done:boolean }
interface Profile { id:string; username:string; display_name:string; avatar:string; bio:string; is_public:boolean }

const defaultDurations: Record<TimerMode,number>={focus:25,shortBreak:5,longBreak:15};

export default function EvolvedApp(){
  const [lang,setLang]=useState<Language>(()=>typeof window!=="undefined"?(localStorage.getItem("hama.lang") as Language)||"ar":"ar");
  const [theme,setTheme]=useState<"dark"|"light">(()=>typeof window!=="undefined"?(localStorage.getItem("hama.theme") as "dark"|"light")||"dark":"dark");
  const [sessionUser,setSessionUser]=useState<{id:string,email?:string}|null>(null);
  const [authReady,setAuthReady]=useState(()=>!supabase);
  const [welcome,setWelcome]=useState(true);
  const [authMode,setAuthMode]=useState<"signup"|"login">("signup");
  const [active,setActive]=useState("home");
  const [tasks,setTasks]=useState<Task[]>(()=>typeof window!=="undefined"&&localStorage.getItem("hama.tasks")?JSON.parse(localStorage.getItem("hama.tasks")!):[]);
  const [durations,setDurations]=useState<Record<TimerMode,number>>(()=>typeof window!=="undefined"&&localStorage.getItem("hama.durations")?JSON.parse(localStorage.getItem("hama.durations")!):defaultDurations);
  const [timer,setTimer]=useState<TimerState>(()=>{if(typeof window!=="undefined"&&localStorage.getItem(STORAGE_KEY))return tickTimer(JSON.parse(localStorage.getItem(STORAGE_KEY)!));if(typeof window!=="undefined"&&localStorage.getItem("hama.durations")){const saved=JSON.parse(localStorage.getItem("hama.durations")!) as Record<TimerMode,number>;return createTimerState(saved.focus*60)}return createTimerState(defaultDurations.focus*60)});
  const [onboarding,setOnboarding]=useState(false);
  const [mobileNav,setMobileNav]=useState(false);
  const [username,setUsername]=useState("");
  const [avatar,setAvatar]=useState("◉");
  const [profile,setProfile]=useState<Profile|null>(null);
  const [sessions,setSessions]=useState<{id:string;duration:number;date:string}[]>(()=>typeof window!=="undefined"&&localStorage.getItem("hama.sessions")?JSON.parse(localStorage.getItem("hama.sessions")!):[]);
  const [celebration,setCelebration]=useState(false);

  useEffect(()=>{
    if(supabase){
      supabase.auth.getSession().then(({data})=>{setSessionUser(data.session?.user?{id:data.session.user.id,email:data.session.user.email}:null);setAuthReady(true)});
      const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{setSessionUser(session?.user?{id:session.user.id,email:session.user.email}:null)});
      return ()=>subscription.unsubscribe();
    }
  },[]);

  useEffect(()=>{document.documentElement.lang=lang;document.documentElement.dir=lang==="ar"?"rtl":"ltr";localStorage.setItem("hama.lang",lang)},[lang]);
  useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem("hama.theme",theme)},[theme]);
  useEffect(()=>{localStorage.setItem("hama.tasks",JSON.stringify(tasks))},[tasks]);
  useEffect(()=>{localStorage.setItem(STORAGE_KEY,JSON.stringify(timer))},[timer]);
  const recordedCompletion=useRef(false);
  useEffect(()=>{if(timer.status!=="running")return;const id=setInterval(()=>setTimer(v=>tickTimer(v)),250);return()=>clearInterval(id)},[timer.status]);
  useEffect(()=>{
    if(timer.status!=="completed"||timer.mode!=="focus"||recordedCompletion.current)return;
    recordedCompletion.current=true;
    setCelebration(true);
    try{const context=new AudioContext();const notes=[523.25,659.25,783.99];notes.forEach((frequency,index)=>{const oscillator=context.createOscillator();const gain=context.createGain();oscillator.frequency.value=frequency;gain.gain.setValueAtTime(.0001,context.currentTime+index*.12);gain.gain.exponentialRampToValueAtTime(.16,context.currentTime+index*.12+.02);gain.gain.exponentialRampToValueAtTime(.0001,context.currentTime+index*.12+.35);oscillator.connect(gain);gain.connect(context.destination);oscillator.start(context.currentTime+index*.12);oscillator.stop(context.currentTime+index*.12+.36)});setTimeout(()=>void context.close(),1200)}catch{}
    const session={id:crypto.randomUUID(),duration:durations.focus,date:new Date().toISOString()};
    setSessions(v=>[session,...v]);
    const client=supabase;
    if(client&&sessionUser){
      void client.from("focus_sessions").insert({user_id:sessionUser.id,session_type:"focus",duration_seconds:session.duration*60,status:"completed",started_at:new Date(Date.now()-session.duration*60000).toISOString(),ended_at:session.date}).select("id").single().then(({data})=>{if(data)void client.rpc("award_focus_xp",{p_session_id:data.id})});
    }
  },[timer.status,timer.mode,sessionUser,durations.focus]);
  useEffect(()=>{if(timer.status!=="completed")recordedCompletion.current=false},[timer.status,timer.mode]);
  useEffect(()=>{localStorage.setItem("hama.sessions",JSON.stringify(sessions))},[sessions]);
  useEffect(()=>{localStorage.setItem("hama.durations",JSON.stringify(durations))},[durations]);

  const tr=(key:string)=> (translations as unknown as Record<string,string>)[`${lang}_${key}`]||key;
  const translations= lang=== "ar"?{
    ar_home:"الرئيسية",ar_focus:"التركيز",ar_world:"رحلتك",ar_tasks:"المهام",ar_groups:"المجموعات",ar_friends:"الأصدقاء",ar_profile:"الملف الشخصي",ar_settings:"الإعدادات",
    ar_welcome:"ابنِ عالمك بالتركيز",ar_desc:"حوّل وقتك ومرونة تركيزك إلى رحلة متقدمة، مهام ذات معنى، ومجتمعات دراسية حية.",ar_signup:"إنشاء حساب",ar_login:"تسجيل الدخول",ar_continue:"متابعة",
    ar_today:"اليوم",ar_start:"ابدأ التركيز",ar_pause:"إيقاف مؤقت",ar_resume:"استمرار",ar_quests:"المهام اليومية",ar_worldtitle:"عالمك النامي",ar_level:"المستوى",ar_xp:"خبرة",
  }:{
    en_home:"Home",en_focus:"Focus",en_world:"My Journey",en_tasks:"Tasks",en_groups:"Study Groups",en_friends:"Friends",en_profile:"Profile",en_settings:"Settings",
    en_welcome:"Build a world through focus",en_desc:"Turn focused time into a living journey, meaningful tasks, and real accountability communities.",en_signup:"Create account",en_login:"Log in",en_continue:"Continue",
    en_today:"Today",en_start:"Start focus",en_pause:"Pause",en_resume:"Resume",en_quests:"Daily quests",en_worldtitle:"Your growing world",en_level:"Level",en_xp:"XP",
  };

  useEffect(()=>{if(sessionUser){
    supabase?.from("profiles").select("*").eq("id",sessionUser.id).maybeSingle().then(({data})=>{
      setProfile(data as Profile|null); setOnboarding(!data?.username); setWelcome(false);
    });
  }},[sessionUser]);

  if(!authReady)return <div className="boot"><div className="brand-mark large">هـ</div></div>;
  if(welcome&&!sessionUser)return <Welcome lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} onAuth={(mode)=>{setAuthMode(mode);setWelcome(false);setActive("auth")}} />;

  if(active=== "auth")return <AuthView mode={authMode} lang={lang} setMode={setAuthMode} onBack={()=>setWelcome(true)} onSuccess={()=>{setActive("home");setWelcome(false)}} />;
  if(onboarding)return <Onboarding lang={lang} username={username} setUsername={setUsername} avatar={avatar} setAvatar={setAvatar} onComplete={async()=>{
    if(supabase&&sessionUser)await supabase.from("profiles").upsert({id:sessionUser.id,username:username||`explorer${Date.now().toString().slice(-4)}`,display_name:username,avatar,bio:"",is_public:true});
    setProfile({id:sessionUser?.id||"local",username:username||"explorer",display_name:username||"Explorer",avatar,bio:"",is_public:true});setOnboarding(false);
  }}/>

  const nav=[{key:"home",icon:Home},{key:"focus",icon:Focus},{key:"world",icon:Globe2},{key:"tasks",icon:Check},{key:"groups",icon:Users},{key:"friends",icon:Users},{key:"profile",icon:Trophy},{key:"settings",icon:Settings}];
  const time=`${String(Math.floor(timer.remaining/60)).padStart(2,"0")}:${String(timer.remaining%60).padStart(2,"0")}`;
  const focusMinutes=sessions.reduce((sum,session)=>sum+session.duration,0);
  const level=1+Math.floor(focusMinutes/120);

  return <>
  <div className="evolved-shell">
    <aside className={`evolved-sidebar ${mobileNav?"open":""}`}>
      <button className="mobile-close" onClick={()=>setMobileNav(false)}><X/></button>
      <div className="brand evolved-brand"><div className="brand-mark">هـ</div><span>Hama</span></div>
      <nav>{nav.map(item=>{const Icon=item.icon;return <button key={item.key} className={active===item.key?"e-nav active":"e-nav"} onClick={()=>{setActive(item.key);setMobileNav(false)}}><Icon size={18}/><span>{tr(item.key==="world"?"world":item.key)}</span></button>})}</nav>
      <div className="sidebar-player"><div className="mini-avatar">{profile?.avatar||avatar}</div><div><strong>{profile?.display_name||profile?.username||"مسافر"}</strong><small>{tr("level")} {level}</small></div><button onClick={()=>supabase?.auth.signOut()}><LogOut size={16}/></button></div>
    </aside>
    <main className="evolved-main">
      <header className="e-header"><button className="menu-button" onClick={()=>setMobileNav(true)}><Menu/></button><div><p>{tr("today")}</p><h1>{active=== "world"?tr("worldtitle"):tr(active)}</h1></div><div className="header-tools"><button onClick={()=>setLang(lang=== "ar"?"en":"ar")}><Languages size={17}/>{lang=== "ar"?"EN":"ع"}</button><button onClick={()=>setTheme(theme=== "dark"?"light":"dark")}>{theme=== "dark"?<Sun size={18}/>:<Moon size={18}/>}</button></div></header>
      {active=== "home"&&<HomeView lang={lang} tr={tr} timer={timer} setTimer={setTimer} time={time} tasks={tasks} setTasks={setTasks} sessions={sessions} level={level} setActive={setActive} durations={durations}/>}
      {active=== "world"&&<WorldView lang={lang} level={level} totalMinutes={focusMinutes}/>}

      {active=== "tasks"&&<TasksView tasks={tasks} setTasks={setTasks} lang={lang}/>}
      {active=== "groups"&&<GroupsView lang={lang}/>}
      {active=== "friends"&&<FriendsView lang={lang}/>}
      {active=== "profile"&&<ProfileView lang={lang} profile={profile} sessions={sessions} completedTasks={tasks.filter(t=>t.done).length}/>}
      {active=== "focus"&&<FocusView lang={lang} timer={timer} setTimer={setTimer} time={time} durations={durations}/>}
      {active=== "settings"&&<SettingsView lang={lang} setLang={setLang} theme={theme} setTheme={setTheme} durations={durations} setDurations={setDurations} setTimer={setTimer}/>}
    </main>
  </div>
  <TimerCelebrationHost visible={celebration} lang={lang} onClose={()=>setCelebration(false)}/>
  </>
}

function Welcome({lang,setLang,theme,setTheme,onAuth}:{lang:Language;setLang:(v:Language)=>void;theme:"dark"|"light";setTheme:(v:"dark"|"light")=>void;onAuth:(m:"signup"|"login")=>void}){
 const ar=lang=== "ar";
 return <main className="welcome"><div className="welcome-tools"><button onClick={()=>setLang(ar?"en":"ar")}><Languages size={16}/>{ar?"English":"العربية"}</button><button onClick={()=>setTheme(theme=== "dark"?"light":"dark")}>{theme=== "dark"?<Sun size={17}/>:<Moon size={17}/>}</button></div><section className="welcome-copy"><div className="welcome-brand"><div className="brand-mark large">هـ</div><strong>Hama | هَمّة</strong></div><p className="welcome-kicker">{ar?"رحلتك تبدأ بخطوة":"Your journey starts with one step"}</p><h1>{ar?"ابنِ عالمك بالتركيز":"Build a world through focus"}</h1><p className="welcome-desc">{ar?"حوّل وقت تركيزك إلى رحلة مرئية، مهام ذات معنى، ومجتمع يساندك.":"Turn focused time into a living world, meaningful tasks, and a community that keeps you accountable."}</p><div className="welcome-actions"><button className="primary-cta" onClick={()=>onAuth("signup")}>{ar?"إنشاء حساب":"Create account"}<ChevronRight size={18}/></button><button className="secondary-cta" onClick={()=>onAuth("login")}>{ar?"تسجيل الدخول":"Log in"}</button></div></section><section className="world-preview"><div className="sun-orb"/><div className="preview-skyline"><i/><i/><i/><i/><i/></div><div className="preview-land"><div className="campfire"><b/><span/></div><div className="preview-path"/><div className="preview-tree t1"/><div className="preview-tree t2"/><div className="preview-house"><i/><b/></div></div><div className="preview-level"><span>{ar?"المستوى 1":"Level 1"}</span><div><i/></div></div></section></main>
}

function AuthView({mode,lang,setMode,onBack,onSuccess}:{mode:"signup"|"login";lang:Language;setMode:(m:"signup"|"login")=>void;onBack:()=>void;onSuccess:()=>void}){
 const ar=lang=== "ar"; const [email,setEmail]=useState("");const [password,setPassword]=useState("");const [confirmPassword,setConfirmPassword]=useState("");const [username,setUsername]=useState("");const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setError(""); if(!supabase){onSuccess();setBusy(false);return}if(mode=== "signup"){  if(username.trim().length<3){setError(ar?"اسم المستخدم قصير":"Username must be at least 3 characters");setBusy(false);return}
  if(password!==confirmPassword){setError(ar?"كلمتا المرور غير متطابقتين":"Passwords do not match");setBusy(false);return}
  const {data:available,error:availabilityError}=await supabase.rpc("is_username_available",{candidate:username.trim()});
  if(availabilityError){setError(availabilityError.message);setBusy(false);return}
  if(available===false){setError(ar?"اسم المستخدم مستخدم بالفعل":"Username is already taken");setBusy(false);return}
  const {data,error}=await supabase.auth.signUp({email,password,options:{data:{username},emailRedirectTo:window.location.origin}});if(error)setError(error.message);else if(data.session)onSuccess();else setError(ar?"تم إنشاء الحساب. تحقق من بريدك لإكمال التسجيل.":"Account created. Check your email to verify your account.");
 }else{const {error}=await supabase.auth.signInWithPassword({email,password});if(error)setError(error.message);else onSuccess()}setBusy(false)};
 const resetPassword=async()=>{if(!supabase||!email){setError(ar?"أدخل البريد الإلكتروني أولاً":"Enter your email first");return}setBusy(true);const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin});setError(error?.message||(ar?"تم إرسال رابط إعادة التعيين":"Password reset link sent"));setBusy(false)};
 return <main className="auth-screen"><button className="auth-back" onClick={onBack}>← {ar?"العودة":"Back"}</button><form className="auth-card" onSubmit={submit}><div className="brand evolved-brand"><div className="brand-mark">هـ</div><strong>Hama | هَمّة</strong></div><p className="auth-kicker">{mode=== "signup"?(ar?"ابدأ رحلتك":"Create your journey"):(ar?"مرحباً بعودتك":"Welcome back")}</p><h1>{mode=== "signup"?(ar?"إنشاء حساب":"Create account"):(ar?"تسجيل الدخول":"Log in")}</h1>{mode=== "signup"&&<label>{ar?"اسم المستخدم":"Username"}<input value={username} onChange={e=>setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g,""))} placeholder="hamafocus" minLength={3} required/></label>}<label>{ar?"البريد الإلكتروني":"Email"}<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>{ar?"كلمة المرور":"Password"}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={6} required/></label>{mode=== "signup"&&<label>{ar?"تأكيد كلمة المرور":"Confirm password"}<input type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} minLength={6} required/></label>}{error&&<p className="auth-error">{error}</p>}<button className="primary-cta auth-submit" disabled={busy}>{busy?(ar?"جارٍ التحميل…":"Loading…"):(mode=== "signup"?(ar?"إنشاء حساب":"Create account"):(ar?"تسجيل الدخول":"Log in"))}</button>{mode=== "login"&&<button type="button" className="auth-switch" onClick={resetPassword}>{ar?"نسيت كلمة المرور؟":"Forgot password?"}</button>}<button type="button" className="auth-switch" onClick={()=>setMode(mode=== "signup"?"login":"signup")}>{mode=== "signup"?(ar?"لديك حساب؟ تسجيل الدخول":"Already have an account? Log in"):(ar?"مستخدم جديد؟ إنشاء حساب":"New here? Create account")}</button></form></main>
}

function Onboarding({lang,username,setUsername,avatar,setAvatar,onComplete}:{lang:Language;username:string;setUsername:(v:string)=>void;avatar:string;setAvatar:(v:string)=>void;onComplete:()=>void}){
 const ar=lang=== "ar";
 return <main className="onboarding"><div className="onboarding-card"><p className="auth-kicker">{ar?"خطوة أخيرة":"One final step"}</p><h1>{ar?"عرفنا بك":"Meet your character"}</h1><div className="avatar-picker">{["◉","◆","▲","✦","●","■"].map(item=> <button key={item} className={avatar===item?"selected":""} onClick={()=>setAvatar(item)}>{item}</button>)}</div><label>{ar?"اسم المستخدم":"Username"}<input value={username} onChange={e=>setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g,""))} placeholder="hamafocus"/></label><p className="onboarding-note">{ar?"رحلتك تبدأ عند أول جلسة تركيز.":"Your journey begins with your first focus session."}</p><button className="primary-cta auth-submit" onClick={onComplete}>{ar?"دخول إلى عالمي":"Enter my world"}<ChevronRight size={18}/></button></div></main>
}

function HomeView({lang,tr,timer,setTimer,time,tasks,setTasks,sessions,level,durations,setActive}:{lang:Language;tr:(k:string)=>string;timer:TimerState;setTimer:Dispatch<SetStateAction<TimerState>>;time:string;tasks:Task[];setTasks:Dispatch<SetStateAction<Task[]>>;sessions:{id:string;duration:number;date:string}[];level:number;durations:Record<TimerMode,number>;setActive:(v:string)=>void}){
 const ar=lang=== "ar";const [quick,setQuick]=useState("");const completed=tasks.filter(t=>t.done).length;
 const add=()=>{if(!quick.trim())return;setTasks((v:Task[])=>[{id:crypto.randomUUID(),title:quick.trim(),priority:"medium",category:"work",done:false},...v]);setQuick("")};
 const chart=["M","T","W","T","F","S","S"].map((name,index)=>{const day=new Date();day.setDate(day.getDate()-(6-index));const value=sessions.filter(session=>new Date(session.date).toDateString()===day.toDateString()).reduce((sum,session)=>sum+session.duration,0);return{name:ar?["س","ح","ن","ث","ج","س","أ"][index]:name,v:value}});
 return <div className="e-dashboard"><section className="main-hero"><div className="focus-panel"><div className="focus-mode-label"><span/><b>{ar?"جلسة تركيز":"Focus session"}</b></div><button className="game-timer" onClick={()=>setTimer((v:TimerState)=>v.status=== "running"?pauseTimer(v):startTimer(v))}><span>{time}</span><small>{timer.status=== "running"?(ar?"إيقاف":"Pause"):(ar?"ابدأ التركيز":"Start focus")}</small></button><div className="focus-actions"><button onClick={()=>setTimer(createTimerState(durations[timer.mode]*60))}><RotateCcw size={16}/></button><button onClick={()=>setTimer((v:TimerState)=>nextMode(v,durations))}><SkipForward size={16}/></button></div></div><WorldMini lang={lang} /></section>
 <section className="quest-grid"><div className="e-panel quests"><div className="panel-title"><div><p>{tr("today")}</p><h2>{tr("quests")}</h2></div><span>{sessions.length?"1":"0"}/3</span></div><Quest label={ar?"ركّز لمدة 60 دقيقة":"Focus for 60 minutes"} value={Math.min(60,sessions.filter(session=>new Date(session.date).toDateString()===new Date().toDateString()).reduce((sum,session)=>sum+session.duration,0))} max={60} xp={120}/><Quest label={ar?"أنجز مهمتين":"Complete 2 tasks"} value={completed} max={2} xp={80}/><Quest label={ar?"حضُر غرفة دراسة":"Join a study room"} value={0} max={1} xp={60}/></div>
 <div className="e-panel activity"><div className="panel-title"><div><p>{tr("today")}</p><h2>{ar?"نشاطك":"Your activity"}</h2></div><b>+{level*100} XP</b></div><div className="activity-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill:"var(--muted)"}}/><Tooltip/><Bar dataKey="v" fill="var(--accent)" radius={[7,7,2,2]}/></BarChart></ResponsiveContainer></div></div></section>
 <section className="e-panel task-strip"><div className="panel-title"><h2>{ar?"المهام القريبة":"Next tasks"}</h2><button onClick={()=>setActive("tasks")}>{ar?"عرض الكل":"View all"}</button></div><div className="quick-task"><CirclePlus size={17}/><input value={quick} onChange={e=>setQuick(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")add()}} placeholder={ar?"أضف مهمة جديدة…":"Add a new task…"}/><button onClick={add}>↵</button></div>{tasks.length===0?<p className="muted-center">{ar?"لا مهام معلقة":"No pending tasks"}</p>:tasks.slice(0,4).map(task=><div className="new-task-row" key={task.id}><button onClick={()=>setTasks((v:Task[])=>v.map(t=>t.id===task.id?{...t,done:!t.done}:t))} className={task.done?"done":""}>{task.done&&<Check size={12}/>}</button><span className={task.done?"task-done":""}>{task.title}</span><small>{task.priority}</small></div>)}</section></div>
}

function WorldMini({lang}:{lang:Language}){const ar=lang=== "ar";return <div className="world-mini"><div className="world-head"><div><p>{ar?"رحلتك":"Your journey"}</p><h3>{ar?"المخيم الأول":"The First Camp"}</h3></div><span>Lv. 1</span></div><div className="mini-island"><div className="island-glow"/><div className="house"><i/><b/></div><div className="path"><i/><i/><i/></div><div className="tree a"/><div className="tree b"/><div className="camp"><i/></div></div></div>}
function Quest({label,value,max,xp}:{label:string;value:number;max:number;xp:number}){return <div className="quest"><div className="quest-icon"><Target size={16}/></div><div><strong>{label}</strong><div className="quest-progress"><i style={{width:`${Math.min(100,value/max*100)}%`}}/></div></div><b>+{xp} XP</b></div>}

function WorldView({lang,level,totalMinutes}:{lang:Language;level:number;totalMinutes:number}){const ar=lang=== "ar";const stage=level<3?0:level<6?1:level<10?2:3;const names=ar?["المخيم","المستوطنة","القرية","المدينة"]:["Camp","Settlement","Village","City"];return <div className="journey-page"><div className="journey-header"><div><p>{ar?"رحلة همّتك":"Your Journey"}</p><h1>{names[stage]}</h1></div><div className="journey-level"><small>LV</small><strong>{level}</strong></div></div><div className="big-world"><div className="world-cloud c1"/><div className="world-cloud c2"/><div className="world-mountain m1"/><div className="world-mountain m2"/><div className="world-ground"><div className="large-path"/><div className="large-house"><i/><b/></div><div className="large-library"><i/><b/></div>{stage>1&&<div className="landmark"><i/></div>}<div className="world-tree wt1"/><div className="world-tree wt2"/><div className="world-tree wt3"/><div className="world-camp"><i/></div></div><div className="world-status"><Trophy size={16}/><span>{totalMinutes} {ar?"دقيقة مكتسبة":"focused minutes"}</span></div></div><div className="milestones"><h3>{ar?"محطات الرحلة":"Journey milestones"}</h3>{[0,5,20,50,100].map((n,i)=><div className={totalMinutes>=n*60?"milestone unlocked":"milestone"} key={n}><span>{i+1}</span><div><strong>{ar?["المخيم الأول","مدرسة صغيرة","القرية","المكتبة","المدينة"][i]:["First Camp","Small School","Village","Library","City"][i]}</strong><small>{n} {ar?"ساعة تركيز":"focus hours"}</small></div>{totalMinutes>=n*60?<Check size={16}/>:<LockKeyhole size={14}/>}</div>)}</div></div>}

function TasksView({tasks,setTasks,lang}:{tasks:Task[];setTasks:Dispatch<SetStateAction<Task[]>>;lang:Language}){const ar=lang=== "ar";const [title,setTitle]=useState("");const add=()=>{if(!title.trim())return;setTasks((v:Task[])=>[{id:crypto.randomUUID(),title:title.trim(),priority:"medium",category:"work",done:false},...v]);setTitle("")};return <div className="content-page"><div className="content-head"><div><p>{ar?"خطط ليومك":"Plan your day"}</p><h1>{ar?"المهام":"Tasks"}</h1></div><div className="task-add"><input value={title} onChange={e=>setTitle(e.target.value)} placeholder={ar?"مهمة جديدة":"New task"}/><button onClick={add}><CirclePlus size={18}/></button></div></div><div className="e-panel full-task-list">{tasks.length?tasks.map(task=><div className="new-task-row" key={task.id}><button onClick={()=>setTasks((v:Task[])=>v.map(t=>t.id===task.id?{...t,done:!t.done}:t))} className={task.done?"done":""}>{task.done&&<Check size={12}/>}</button><span className={task.done?"task-done":""}>{task.title}</span><b>{task.priority}</b></div>):<div className="empty-content"><Check size={30}/><h3>{ar?"لا توجد مهام بعد":"No tasks yet"}</h3></div>}</div></div>}

interface StudyGroup { id:string; name:string; category:string; members:number; live:number }

function GroupsView({lang}:{lang:Language}){const ar=lang=== "ar";const [groups,setGroups]=useState<StudyGroup[]>([]);const [joined,setJoined]=useState<string[]>([]);const [room,setRoom]=useState<string|null>(null);
 useEffect(()=>{let active=true;(async()=>{if(supabase){const {data}=await supabase.from("groups").select("id,name,category").eq("is_public",true).limit(12);if(active&&data)setGroups(data.map(g=>({id:g.id,name:g.name,category:g.category,members:0,live:0})));}else if(active)setGroups([]);})();return()=>{active=false}},[ar]);
 const createGroup=async()=>{const name=window.prompt(ar?"اسم المجموعة":"Group name")?.trim();if(!name)return;if(!supabase)return;const {data:{user}}=await supabase.auth.getUser();if(!user)return;const {data}=await supabase.from("groups").insert({name,description:"",category:"Study",is_public:true,owner_id:user.id}).select("id,name,category").single();if(data)setGroups(v=>[{id:data.id,name:data.name,category:data.category,members:1,live:0},...v]);};
 if(room)return <RoomView lang={lang} name={groups.find(g=>g.id===room)?.name||""} onLeave={()=>setRoom(null)}/>;
 return <div className="content-page"><div className="content-head"><div><p>{ar?"اعمل بجوار الآخرين":"Work beside others"}</p><h1>{ar?"مجموعات التركيز":"Study groups"}</h1></div><button className="primary-cta small" onClick={createGroup}>+ {ar?"إنشاء مجموعة":"Create group"}</button></div><div className="group-grid">{groups.length?groups.map(g=><article className="group-card" key={g.id}><div className="group-art"><Users/><b>{g.live} {ar?"يعملون":"focusing"}</b></div><p>{g.category}</p><h3>{g.name}</h3><div className="group-meta"><span><Users size={14}/>{g.members}</span><span><Clock3 size={14}/> 0h</span></div><button className={joined.includes(g.id)?"joined":"join"} onClick={()=>{setJoined(v=>v.includes(g.id)?v.filter(x=>x!==g.id):[...v,g.id]);setRoom(g.id)}}>{joined.includes(g.id)?(ar?"فتح الغرفة":"Open room"):(ar?"انضمام":"Join")}</button></article>):<div className="empty-content"><Users size={30}/><h3>{ar?"لا توجد مجموعات بعد":"No groups yet"}</h3></div>}</div></div>}

function RoomView({lang,name,onLeave}:{lang:Language;name:string;onLeave:()=>void}){
 const ar=lang=== "ar";const [status,setStatus]=useState<"idle"|"focusing"|"break">("idle");const [message,setMessage]=useState("");const [messages,setMessages]=useState<{id:string;text:string;own?:boolean}[]>([]);
 useEffect(()=>{const client=supabase;if(!client)return;const channel=client.channel(`hama-room-${name}`,{config:{presence:{key:crypto.randomUUID()}}});channel.on("broadcast",{event:"message"},({payload})=>setMessages(v=>[...v,{id:crypto.randomUUID(),text:String(payload.text)}])).subscribe();return()=>{void client.removeChannel(channel)}},[name]);
 const send=()=>{const text=message.trim();if(!text)return;setMessages(v=>[...v,{id:crypto.randomUUID(),text,own:true}]);setMessage("");const client=supabase;if(client){void client.channel(`hama-room-${name}`).send({type:"broadcast",event:"message",payload:{text}})}};
 return <div className="room-page"><header className="room-header"><div><p>{ar?"غرفة تركيز مباشرة":"Live focus room"}</p><h1>{name}</h1></div><button onClick={onLeave}>{ar?"مغادرة":"Leave"}</button></header><div className="room-layout"><section className="room-stage"><div className="room-lamps"/><div className="room-table"><div className="room-seat self"><span>هـ</span><b>{ar?"أنت":"You"}</b><small>{status}</small></div></div><div className="room-controls"><button className={status=== "focusing"?"active":""} onClick={()=>setStatus(status=== "focusing"?"idle":"focusing")}>{status=== "focusing"?(ar?"إنهاء":"Stop"):(ar?"تركيز":"Focus")}</button><button onClick={()=>setStatus(status=== "break"?"idle":"break")}>{ar?"استراحة":"Break"}</button></div></section><aside className="room-chat"><h3>{ar?"المحادثة":"Room chat"}</h3><div className="chat-messages">{messages.length?messages.map(m=><p className={m.own?"own":""} key={m.id}>{m.text}</p>):<p className="chat-empty">{ar?"ابدأ التشجيع بهدوء":"Send a quiet encouragement"}</p>}</div><div className="chat-input"><input value={message} onChange={e=>setMessage(e.target.value)} onKeyDown={e=>{if(e.key=== "Enter")send()}} placeholder={ar?"رسالة":"Message"}/><button onClick={send}>↑</button></div></aside></div></div>
}

function FriendsView({lang}:{lang:Language}){const ar=lang=== "ar";const [friends,setFriends]=useState<Profile[]>([]);useEffect(()=>{let active=true;if(supabase)supabase.from("profiles").select("id,username,display_name,avatar,bio,is_public").eq("is_public",true).limit(12).then(({data})=>{if(active)setFriends((data||[]) as Profile[])});return()=>{active=false}},[]);return <div className="content-page"><div className="content-head"><div><p>{ar?"المنحى المشترك":"Shared momentum"}</p><h1>{ar?"الأصدقاء":"Friends"}</h1></div></div>{friends.length?<div className="friend-grid">{friends.map(friend=><div className="e-panel friend-card" key={friend.id}><div className="friend-avatar">{friend.avatar||friend.username?.[0]?.toUpperCase()}</div><div><h3>{friend.display_name||friend.username}</h3><p>@{friend.username}</p></div></div>)}</div>:<div className="e-panel empty-content"><Users size={30}/><h3>{ar?"لا يوجد مستخدمون بعد":"No discoverable users yet"}</h3></div>}</div>}

function ProfileView({lang,profile,sessions,completedTasks}:{lang:Language;profile:Profile|null;sessions:{id:string;duration:number;date:string}[];completedTasks:number}){const ar=lang=== "ar";const focusHours=Math.floor(sessions.reduce((sum,session)=>sum+session.duration,0)/60);return <div className="profile-page"><div className="profile-hero"><div className="profile-avatar">{profile?.avatar||"◉"}<span>1</span></div><div><p>{ar?"مسافر":"Explorer"}</p><h1>{profile?.display_name||profile?.username|| (ar?"مستخدم هَمّة":"Hama user")}</h1><span>@{profile?.username||"explorer"}</span></div></div><div className="profile-stats"><Stat label={ar?"ساعات التركيز":"Focus hours"} value={String(focusHours)}/><Stat label={ar?"الجلسات":"Sessions"} value={String(sessions.length)}/><Stat label={ar?"سلسلة الأيام":"Streak"} value="0"/><Stat label={ar?"المهام":"Tasks"} value={String(completedTasks)}/></div><div className="profile-world"><WorldMini lang={lang}/></div></div>}
function Stat({label,value}:{label:string;value:string}){return <div><small>{label}</small><strong>{value}</strong></div>}


const TimerCelebrationHost=({visible,lang,onClose}:{visible:boolean;lang:Language;onClose:()=>void})=>visible ? <TimerCelebration lang={lang} onClose={onClose}/> : null;

const TimerCelebration=({lang,onClose}:{lang:Language;onClose:()=>void})=>{const ar=lang=== "ar";return <div className="timer-celebration" role="status"><div className="confetti c1"/><div className="confetti c2"/><div className="confetti c3"/><div className="confetti c4"/><div className="confetti c5"/><div className="celebration-card"><div className="celebration-ring">✓</div><p>{ar?"أحسنت!":"Well done!"}</p><h2>{ar?"أنهيت جلسة تركيز":"Focus session complete"}</h2><button onClick={onClose}>{ar?"متابعة":"Continue"}</button></div></div>};

function SettingsView({lang,setLang,theme,setTheme,durations,setDurations,setTimer}:{lang:Language;setLang:(v:Language)=>void;theme:"dark"|"light";setTheme:(v:"dark"|"light")=>void;durations:Record<TimerMode,number>;setDurations:Dispatch<SetStateAction<Record<TimerMode,number>>>;setTimer:Dispatch<SetStateAction<TimerState>>}){const ar=lang=== "ar";const setFocusMinutes=(minutes:number)=>{const value=Math.max(1,Math.min(180,minutes));setDurations(v=>({...v,focus:value}));setTimer(createTimerState(value*60))};return <div className="content-page"><div className="content-head"><div><p>Hama</p><h1>{ar?"الإعدادات":"Settings"}</h1></div></div><div className="settings-list"><div className="e-panel setting"><div><h3>{ar?"مدة التركيز":"Focus duration"}</h3><p>{durations.focus} {ar?"دقيقة":"minutes"}</p></div><div className="duration-control"><button onClick={()=>setFocusMinutes(durations.focus-5)}>−</button><input type="number" min="1" max="180" value={durations.focus} onChange={e=>setFocusMinutes(Number(e.target.value)||1)}/><button onClick={()=>setFocusMinutes(durations.focus+5)}>+</button></div></div><div className="e-panel setting"><div><h3>{ar?"اللغة":"Language"}</h3><p>العربية / English</p></div><div className="segmented"><button className={lang=== "ar"?"selected":""} onClick={()=>setLang("ar")}>العربية</button><button className={lang=== "en"?"selected":""} onClick={()=>setLang("en")}>English</button></div></div><div className="e-panel setting"><div><h3>{ar?"المظهر":"Appearance"}</h3><p>{ar?"داكن أو فاتح":"Dark or light"}</p></div><div className="segmented"><button className={theme=== "dark"?"selected":""} onClick={()=>setTheme("dark")}><Moon size={15}/>{ar?"داكن":"Dark"}</button><button className={theme=== "light"?"selected":""} onClick={()=>setTheme("light")}><Sun size={15}/>{ar?"فاتح":"Light"}</button></div></div></div></div>}

function FocusView({lang,timer,setTimer,time,durations}:{lang:Language;timer:TimerState;setTimer:Dispatch<SetStateAction<TimerState>>;time:string;durations:Record<TimerMode,number>}){const ar=lang=== "ar";return <div className="focus-page"><div className="focus-orb"><span>{time}</span><small>{timer.status=== "running"?(ar?"أنت تعمل الآن":"You are in flow"):(ar?"جاهز":"Ready")}</small></div><div className="focus-page-actions"><button onClick={()=>setTimer((v:TimerState)=>v.status=== "running"?pauseTimer(v):startTimer(v))}>{timer.status=== "running"?(ar?"إيقاف":"Pause"):(ar?"بدء":"Start")}</button><button onClick={()=>setTimer((v:TimerState)=>nextMode(v,durations))}><SkipForward/></button></div></div>}
