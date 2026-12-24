// Section 8, first point: the same calls as before, made with no caller identity.
// Changed for Task 1: every action now takes `auth` first, so each call passes an empty
// identity ({ token: '' }) instead of no identity at all. Before the fix these calls succeeded;
// now every one must be refused.
import * as S from '../src/app/hod/students/actions'; import * as F from '../src/app/hod/faculty/actions'; import * as C from '../src/app/hod/courses/actions'; import * as U from '../src/app/admin/users/actions'; import { generateQuizQuestionsAction } from '../src/lib/ai-generator';
const log=console.log; console.log=()=>{};
const NONE:any={token:''};
(async()=>{ const r:any={}; const t=async(n:string,f:()=>Promise<any>)=>{try{const x=await f(); r[n]=x&&('success' in x)?x.success+' '+(x.error||''):Array.isArray(x)?'list of '+x.length:JSON.stringify(x).slice(0,80);}catch(e:any){r[n]='throw '+e.message;}};
 await t('add student, no caller identity',()=>S.addStudentAction(NONE,{name:'X Y',email:'x@y.edu',phone:'9876543210',departmentId:'dept-1',rollNumber:'R1',academicYear:1,section:'A'} as any));
 await t('list students',()=>S.getStudentsAction(NONE)); await t('delete student',()=>S.deleteStudentAction(NONE,'usr-stu-6')); await t('add faculty',()=>F.addFacultyAction(NONE,{name:'F G',email:'f@g.edu',phone:'9876543211',departmentId:'dept-1',designation:'Prof',specialization:'x'} as any)); await t('create course',()=>C.createCourseAction(NONE,{departmentId:'dept-1',name:'N',code:'CS999',credits:3,description:'',semester:1} as any)); await t('create HOD',()=>U.createAdminUserAction(NONE,{name:'H I',email:'h@i.edu',role:'hod',phone:'9876543212',departmentId:'dept-1',password:'abcdefgh1'} as any)); await t('delete user',()=>U.deleteAdminUserAction(NONE,'usr-stu-5'));
 await t('generate quiz',()=>generateQuizQuestionsAction(NONE,{topic:'x',count:1,difficulty:'easy',types:['mcq']}));
 log(r); process.exit(0);})();
