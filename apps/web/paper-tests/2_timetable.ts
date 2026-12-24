import { createTimetableSlotAction, getClassTimetableAction } from '../src/lib/timetable-actions';
import { writeFileSync } from 'fs';
let seed=7; const rnd=()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;}; const pick=<T,>(a:T[])=>a[Math.floor(rnd()*a.length)];
const days=['monday','tuesday','wednesday','thursday','friday','saturday'];
const hod=(d:string)=>({token:'',local:{id:'hod-'+d,role:'hod',departmentId:d}} as any);
const mm=(m:number)=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
// Task 6b: faculty and rooms are shared by all departments, so the expected result now also
// rejects a faculty member or room that is busy at an overlapping time in ANY earlier run (department).
(async()=>{ let n=0,bad=0,acc=0,rejCell=0,rejFac=0,rejRoom=0,room=0,cross=0,fa=0,fr=0; const lat:number[]=[]; const all:any[]=[];
 for(let run=0;run<20;run++){ const dept='R'+run; const kept:any[]=[];
  for(let i=0;i<500;i++){ const year=1+Math.floor(rnd()*4), sec=pick(['A','B','C']), day=pick(days), period=1+Math.floor(rnd()*7);
   const len=50, start=(year===1?540:560)+(period-1)*len + pick([0,0,0,10]); const type=pick(['lecture','lecture','lecture','lab','tutorial','break']); const L=type==='lab'?len*2:len;
   const teach=type!=='break'; const s:any={day,period,startTime:mm(start),endTime:mm(start+L),type,courseId:teach?'c1':undefined,courseCode:'C1',facultyId:teach?'f'+Math.floor(rnd()*25):undefined,facultyName:'F',room:teach?'r'+Math.floor(rnd()*20):undefined,section:sec};
   const cell=kept.some(o=>o.day===day&&o.year===year&&o.sec===sec&&o.period===period);
   const fac=teach&&all.some(o=>o.day===day&&o.fac===s.facultyId&&o.teach&&Math.max(o.a,start)<Math.min(o.b,start+L));
   const rm=teach&&all.some(o=>o.day===day&&o.room===s.room&&o.teach&&Math.max(o.a,start)<Math.min(o.b,start+L));
   const t0=performance.now(); const r=await createTimetableSlotAction(hod(dept),year,{...s}); lat.push(performance.now()-t0); n++;
   const want=!(cell||fac||rm); if(r.success!==want){bad++; if(r.success)fa++; else fr++;}
   if(cell)rejCell++; else if(fac)rejFac++; else if(rm)rejRoom++;
   if(r.success){acc++; if(teach&&all.some(o=>o.day===day&&o.room===s.room&&o.teach&&Math.max(o.a,start)<Math.min(o.b,start+L))) room++; const k={day,year,sec,period,fac:s.facultyId,teach,a:start,b:start+L,room:s.room}; kept.push(k); all.push(k);}
  } }
 // one faculty member in two departments at the same time
 const base:any={day:'monday',period:1,startTime:'09:00',endTime:'09:50',type:'lecture',courseId:'c',facultyId:'shared',section:'A'};
 const a=await createTimetableSlotAction(hod('X1'),1,{...base}); const b=await createTimetableSlotAction(hod('X2'),1,{...base});
 const o={n,bad,falseAccept:fa,falseReject:fr,accepted:acc,cellClashes:rejCell,facultyClashes:rejFac,roomClashes:rejRoom,roomDoubleBookedAccepted:room,crossDeptAccepted:a.success&&b.success};
 writeFileSync('paper-tests/results/timetable.json',JSON.stringify(o,null,1)); console.log(o); process.exit(0);})();
