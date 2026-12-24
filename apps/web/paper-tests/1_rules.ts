// Audience/access rules, marks, window: exhaustive comparison with independently written oracles
import { visibleToStudent } from '../src/lib/server-viewer';
import { resolveAudience, isRecipient } from '../src/lib/announcement-rules';
import { validateAudience, canJoin, isInvited, canViewAttendance } from '../src/lib/meeting-rules';
import { planSelection } from '../src/lib/counselling-rules';
import { computeInternal, midMarks, assignmentMarks, attendanceMarks } from '../src/lib/internal-marks-rules';
import { windowState, percent } from '../src/lib/attendance-rules';
import { writeFileSync } from 'fs';
const out: any = {};
const subsets = <T,>(a: T[]) => { const r: T[][] = []; for (let m = 0; m < 1 << a.length; m++) r.push(a.filter((_, i) => m >> i & 1)); return r; };
// 1 content visibility
{ let n=0,bad=0,badComplete=0,open=0,nIncomplete=0; const ex:any[]=[];
  for (const iy of [undefined,1,2,3,4]) for (const is of subsets(['A','B','C'])) for (const id of [undefined,'d1','d2'])
  for (const vy of [undefined,1,2,3,4]) for (const vs of [undefined,'A','B','C']) for (const vd of [undefined,'d1','d2']) {
    const got = visibleToStudent({academicYear:iy,sections:is,departmentId:id},{id:'x',role:'student',name:'x',academicYear:vy,section:vs,departmentId:vd});
    // spec: every constraint set on the item must be met by a KNOWN attribute of the student (deny by default)
    const want = (iy===undefined||vy===iy)&&(is.length===0||(vs!==undefined&&is.includes(vs)))&&(id===undefined||vd===id);
    n++; const complete = vy!==undefined&&vs!==undefined&&vd!==undefined; if(!complete) nIncomplete++;
    if (got!==want){bad++; if(complete)badComplete++; if(got&&!want)open++; if(ex.length<2)ex.push({iy,is,id,vy,vs,vd});}
  } out.visibility={n,bad,badComplete,open,nIncomplete,ex}; }
// 2 announcements: authoring and reading
{ let n=0,bad=0; const rank:any={admin:3,hod:2,faculty:1,student:0};
  for (const role of ['admin','hod','faculty','student']) for (const sd of [null,'d1']) for (const rec of subsets(['hod','faculty','student','all','admin'])) for (const dep of [null,'d1','d2']) {
    const got=resolveAudience({role,departmentId:sd},{recipients:rec,departmentId:dep}); n++;
    // spec: only strictly lower roles may be addressed; non-admins stay in their own department
    const lower=['hod','faculty','student'].filter(r=>rank[r]<rank[role]);
    const ok = lower.length>0 && rec.length>0 && rec.every(r=>r==='all'||lower.includes(r)) && (role==='admin'||(!!sd&&(!dep||dep===sd)));
    if(got.ok!==ok) bad++; else if(got.ok){ const want=rec.includes('all')?lower:lower.filter(r=>rec.includes(r)); if([...got.recipientRoles].sort().join()!==want.sort().join()||got.departmentId!==(role==='admin'?dep:sd)) bad++; }
  }
  for (const rr of subsets(['hod','faculty','student'])) for (const d of [null,'d1','d2']) for (const r of ['admin','hod','faculty','student']) for (const vd of [null,'d1','d2']) for (const self of [0,1]) {
    const got=isRecipient({recipientRoles:rr as any,departmentId:d,senderId:'s'},{id:self?'s':'v',role:r,departmentId:vd}); n++;
    if(got!==(!self&&rr.includes(r)&&(d===null||d===vd))) bad++; }
  out.announcements={n,bad}; }
// 3 meetings
{ let n=0,bad=0; const T=Date.UTC(2026,0,5,4,0,0);
  for (const role of ['admin','hod','faculty','student']) for (const inv of ['none','all','selected']) for (const ids of [[],['f1']]) for (const st of [false,true]) for (const y of [null,1,2,3,4,5]) for (const s of subsets(['A','B'])) {
    const g=validateAudience(role,{inviteFaculty:inv as any,facultyIds:ids,includeStudents:st,academicYear:y,sections:s}); n++;
    const ok=(role==='hod'||role==='faculty')&&(inv==='none'||role==='hod')&&(inv!=='selected'||ids.length>0)&&(inv!=='none'||st)&&!(st&&y===5);
    if(g.ok!==ok) bad++; }
  for (const inv of ['none','all','selected']) for (const st of [false,true]) for (const y of [null,1,2]) for (const s of (y?subsets(['A','B']):[[]])) for (const role of ['faculty','student','hod','admin']) for (const id of ['h','f1','u']) for (const vd of [null,'d1','d2']) for (const vy of [null,1,2]) for (const vs of [null,'A','B']) for (const t of [-3600,-900.001,-900,0,1800,3600,3600.001]) for (const ended of [false,true]) {
    const m:any={id:'m',title:'t',description:'',hostId:'h',hostName:'',hostRole:'hod',departmentId:'d1',startsAt:new Date(T).toISOString(),endsAt:new Date(T+3600e3).toISOString(),endedAt:ended?new Date(T).toISOString():null,createdAt:'',inviteFaculty:inv,facultyIds:['f1'],includeStudents:st,academicYear:y,sections:s};
    const v:any={id,role,departmentId:vd,academicYear:vy,section:vs}; const now=T+t*1000;
    const g=canJoin(m,v,now); n++;
    const host=id==='h';
    const invited=host||(vd==='d1'&&((role==='faculty'&&(inv==='all'||(inv==='selected'&&id==='f1')))||(role==='student'&&st&&(y===null||(vy===y&&(s.length===0||(vs!==null&&(s as string[]).includes(vs))))))));
    const over=ended||t>3600; const early=t<-900;
    const ok=invited&&!over&&(host||!early); if(g.ok!==ok||(g.ok&&g.isHost!==host)) bad++; }
  out.meetings={n,bad}; }
// 4 counsellor selection
{ let n=0,bad=0; const own=[null,'me','other'];
  for (let c=0;c<81;c++){ const roster=[0,1,2,3].map(i=>({id:'s'+i,name:'s'+i,counsellorId:own[Math.floor(c/3**i)%3],counsellorName:null}));
    for (const req of subsets(['s0','s1','s2','s3','zz'])) { const g=planSelection('me',req,roster as any); n++;
      const ok=!req.includes('zz')&&req.every(r=>roster.find(x=>x.id===r)!.counsellorId!=='other');
      if(g.ok!==ok){bad++;continue;} if(g.ok){ const after=new Set(roster.filter(r=>r.counsellorId==='me').map(r=>r.id)); g.add.forEach(a=>after.add(a)); g.remove.forEach(a=>after.delete(a)); if([...after].sort().join()!==[...req].sort().join()) bad++; } } }
  out.counselling={n,bad}; }
// 5 internal marks. Oracle in exact integers (quarter marks)
{ let n=0,bad=0; const ceilDiv=(a:number,b:number)=>Math.floor((a+b-1)/b);
  for(let a=0;a<=40;a++)for(let b=0;b<=40;b++){ // half marks
    const hi=Math.max(a,b),lo=Math.min(a,b); const want=ceilDiv(3*hi+lo,8); n++; if(midMarks(a/2,b/2)!==want) bad++; }
  for(let a=0;a<=20;a++)for(let b=0;b<=20;b++){ n++; if(assignmentMarks(a/2,b/2)!==ceilDiv(a+b,4)) bad++; }
  for(let h=1;h<=200;h++)for(let p=0;p<=h;p++){ const w=p*100>=90*h?5:p*100>=80*h?4:p*100>=75*h?3:p*100>=66*h?2:0; n++; if(attendanceMarks(p/h*100)!==w) bad++; }
  const att=[[0,0],[13,20],[14,20],[15,20],[16,20],[18,20]];
  for(let a=0;a<=20;a++)for(let b=0;b<=20;b++)for(let c=0;c<=10;c++)for(let d=0;d<=10;d++)for(let g=0;g<=5;g++)for(const [p,h] of att){
    const r=computeInternal({mid1:a,mid2:b,assignment1:c,assignment2:d,pedagogy:g},h?{held:h,present:p}:null); n++;
    const A=h?(p>=18?5:p>=16?4:p>=15?3:p>=14?2:0):0; // 13/20 = 65 -> 0, 14/20 = 70 -> 2
    const w=ceilDiv(3*Math.max(a,b)+Math.min(a,b),4)+ceilDiv(c+d,2)+g+A; if(r.total!==w||r.complete!==(h>0)||w>40) bad++; }
  // null handling
  for(let m=0;m<32;m++){ const e:any={mid1:m&1?10:null,mid2:m&2?12:null,assignment1:m&4?6:null,assignment2:m&8?7:null,pedagogy:m&16?4:null}; const r=computeInternal(e,null); n++;
    const w=((m&3)===3?12:0)+((m&12)===12?7:0)+(m&16?4:0); const any=(m&3)===3||(m&12)===12||!!(m&16); if((any?w:null)!==r.total||r.complete) bad++; }
  out.marks={n,bad};
  // policy: compare with plain mean of the mids, and with best-of-two
  let s=0,sr=0,mx=0,k=0,smean=0,sbest=0; for(let a=0;a<=20;a++)for(let b=0;b<=20;b++){const m=midMarks(a,b)!,avg=(a+b)/2; const un=(3*Math.max(a,b)+Math.min(a,b))/4; s+=m-avg; sr+=m-un; mx=Math.max(mx,m-avg); smean+=avg; sbest+=Math.max(a,b)-m; k++;}
  out.policy={pairs:k,meanGainOverMean:s/k,ofWhichRounding:sr/k,maxGain:mx,meanBelowBest:sbest/k};
  // displayed (rounded) percentage vs the exact percentage used for marks
  const f=(lo:number,hi:number)=>{let t=0,risk=0,band=0; const first:any[]=[]; for(let h=lo;h<=hi;h++)for(let p=0;p<=h;p++){t++; const ex=p/h*100, sh=percent(p,h); if(sh>=75&&ex<75){risk++; if(first.length<3)first.push([p,h,ex]);} if(attendanceMarks(ex)!==attendanceMarks(sh)) band++;} return {t,risk,band,first};};
  out.rounding={h1_60:f(1,60),h40_60:f(40,60),h1_100:f(1,100)};
  // restricted to plausible attendance 60-100 %
}
// 6 attendance window
{ let n=0,bad=0,openMin=0; for(let s=0;s<1440;s+=5) for(let t=0;t<1440;t++){ const hh=`${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`; const g=windowState(hh,t); const w=t<s-5?'upcoming':t<=s+15?'open':'closed'; n++; if(g!==w) bad++; if(s===540&&g==='open') openMin++; } out.window={n,bad,openMin}; }
writeFileSync('paper-tests/results/rules.json',JSON.stringify(out,null,1)); console.log(JSON.stringify(out,null,1));
