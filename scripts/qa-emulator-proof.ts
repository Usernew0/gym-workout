// Run only with a fresh loopback Firestore emulator; see docs/qa-coverage.md.
import assert from 'node:assert/strict';
import seeds from '../server/testCaseSeeds.json';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
const suffix=randomBytes(4).toString('hex');
const source=`demo-qa-a-${suffix}`, target=`demo-qa-b-${suffix}`;
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8090');
for(const k of Object.keys(process.env)) if(/SUPABASE|FIREBASE|TELEGRAM|DB_COPY|VERCEL_|GOOGLE_APPLICATION_CREDENTIALS/.test(k)) delete process.env[k];
const key=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey;
process.env.FIREBASE_PROJECT_ID=source;
process.env.FIREBASE_SERVICE_ACCOUNT_JSON=JSON.stringify({project_id:source,client_email:'fixture@example.invalid',private_key:key});
process.env.SESSION_SECRET=randomBytes(48).toString('hex');
const realFetch=globalThis.fetch;
globalThis.fetch=(input:any,init:any)=>{
 const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url);
 if(url.hostname!=='127.0.0.1') throw new Error('Fixture prevents external network calls');
 return realFetch(input,init);
};
const {getAdminDb}=await import('../server/firestoreAdmin.ts');
const {signToken}=await import('../server/security.ts');
const {default: handler}=await import('../api/seo.ts');
const {default: authHandler}=await import('../api/auth-actions.ts');
const {default: supabaseHandler}=await import('../api/supabase.ts');
const db=await getAdminDb(); assert(db);
await db.collection('adminSettings').doc('adminAccounts').set({id:'adminAccounts',adminAccounts:[{id:'qa-admin',username:'qa-admin', tokenVersion:0}]});
await db.collection('userAccounts').doc('qa-member').set({id:'qa-member',username:'qa-member',role:'user',tokenVersion:0});
const token=(role:'admin'|'user')=>signToken({typ:'session',role,sub:role==='admin'?'qa-admin':'qa-member',u:role==='admin'?'qa-admin':'qa-member',src:role==='admin'?'adminAccount':'userAccount',tv:0},300);
const call=async(action:string,o:{role?:'admin'|'user'; method?:string; body?:any; fn?:any}={})=>{
 let status=0, payload:any;
 const req:any={method:o.method||(o.body?'POST':'GET'),query:{action},headers:o.role?{authorization:`Bearer ${token(o.role)}`}:{},body:o.body,url:`/api/seo?action=${action}`};
 const res:any={setHeader(){},status(s:number){status=s;return this;},json(data:any){status ||= 200;payload=data;return this;},send(data:any){status ||= 200;payload=data;return this;}};
 await (o.fn||handler)(req,res); return {status,payload};
};
const admin=(action:string,body?:any)=>call(action,{role:'admin',body});
const seoInitial=await admin('get');
assert.equal(seoInitial.payload.stored,false);
const title='Local QA SEO fixture';
assert.equal((await admin('save',{title})).payload.settings.title,title);
assert.equal((await admin('get')).payload.settings.title,title);
const html=await call('html');
assert.equal(html.status,200);
assert(html.payload.includes(`<title>${title}</title>`));
assert.equal((await admin('reset',{})).status,200);
assert.equal((await admin('get')).payload.stored,false);
console.log('SEO defaults, saved document, public HTML title and reset pass');

const fixture={area:'member',title:'Emulator fixture',titleAr:'حالة تجريبية',steps:'Check fixture',expected:'Test fixture matches',status:'untested'};
for(const [action,method] of [['test-case-list','GET'],['test-case-suggestions','GET'],['test-case-save','POST'],['test-case-delete','POST'],['test-case-approve-suggestion','POST'],['test-case-quick-check','POST']]){
 assert.equal((await call(action,{method})).status,401);
 assert.equal((await call(action,{method,role:'user'})).status,403);
}
const initially=await admin('test-case-list');
assert.equal(initially.status,200);assert.equal(initially.payload.summary.total,seeds.length);
const created=(await admin('test-case-save',{case:fixture})).payload.item;
assert(created.id);
assert.equal((await admin('test-case-save',{case:{...fixture,id:created.id,status:'pass'}})).payload.item.status,'pass');
assert.equal((await admin('test-case-delete',{id:created.id})).status,200);
assert.equal((await admin('test-case-list')).payload.summary.total,seeds.length);
console.log('QA list/seed/CRUD and normal role scopes pass');
await db.collection('activityLogs').doc('qa-source-event').set({action:'profile_updated',username:'qa-member',timestamp:new Date().toISOString(),details:'PRIVATE_FIXTURE_OMITTED'});
const suggested=await admin('test-case-suggestions');
assert.deepEqual(suggested.payload.suggestions.map((x:any)=>x.action),['profile_updated']);
assert(!JSON.stringify(suggested.payload).includes('PRIVATE_FIXTURE'));
assert.equal((await admin('test-case-approve-suggestion',{actionKey:'profile_updated',case:fixture})).status,400);
const approved=await admin('test-case-approve-suggestion',{actionKey:'profile_updated',case:fixture,confirmed:true});
assert.equal(approved.status,200);assert.equal(approved.payload.item.status,'untested');
assert.equal((await admin('test-case-approve-suggestion',{actionKey:'profile_updated',case:fixture,confirmed:true})).status,409);
assert.equal((await admin('test-case-suggestions')).payload.suggestions.length,0);
console.log('QA suggestion consent, validation, persistence and metadata minimization pass');
const checks=await admin('test-case-quick-check',{});
assert.equal(checks.status,200);
const outcomes=Object.fromEntries(checks.payload.checks.map((x:any)=>[x.name,x.status]));
assert.deepEqual(outcomes,{database_write_read:'passed',supabase_schema:'warning',activity_log:'passed',auth_session:'passed',telegram_config:'warning',live_bundle:'warning'});
assert.equal((await db.collection('qaScratch').get()).size,0);
assert.equal((await db.collection('activityLogs').where('action','==','quick_check').get()).size,0);
console.log('Quick check: scratch, activity and token fixture pass; service-dependent checks explicitly unavailable');
const stored=(await admin('dbcopy-target-save',{label:'Fixture destination',kind:'firebase',credentials:{projectId:target,clientEmail:'fixture@example.invalid',privateKey:key}})).payload.target;
assert(stored.id);assert(!JSON.stringify(stored).includes('PRIVATE KEY'));
const dry=await admin('dbcopy-dry-run',{targetId:stored.id});
assert.equal(dry.status,200);assert(dry.payload.tables.some((x:any)=>x.table==='test_cases' && x.sourceCount===seeds.length+2));
let next:any;
for(let i=0;i<12;i++){
 next=await admin('dbcopy-run',{targetId:stored.id,direction:'to_target',mode:'overwrite',batchSize:50,...(next?.payload?.run?.id?{runId:next.payload.run.id}:{})});
 if(next.payload.finished || next.payload.run?.tables?.find((x:any)=>x.table==='test_cases')?.done)break;
}
assert.equal(next.payload.run.tables.find((x:any)=>x.table==='test_cases').written,seeds.length+2);
const {initializeApp,cert,deleteApp}=await import('firebase-admin/app'); const {getFirestore}=await import('firebase-admin/firestore');
const destApp=initializeApp({credential:cert({projectId:target,clientEmail:'fixture@example.invalid',privateKey:key})},'qa-read-back');
const dest=getFirestore(destApp);assert.equal((await dest.collection('testCases').get()).size,seeds.length+2);
assert.equal((await dest.collection('testCases').doc(approved.payload.item.id).get()).data()?.titleAr,fixture.titleAr);
await deleteApp(destApp);
console.log('Firebase emulator two-project copy: test_cases documents, Arabic and approved case round-trip pass; Supabase source unavailable');
const taken=await admin('dbcopy-snapshot-create',{confirm:'take-snapshot'});
assert.equal(taken.status,200);
assert.equal(taken.payload.ttlDays,30);
assert(taken.payload.documents>=seeds.length);
const expired='snap_111111', active='snap_222222';
for(const [snap,exp] of [[expired,'2000-01-01T00:00:00.000Z'],[active,'2099-01-01T00:00:00.000Z']]){
 for(const id of ['qa_restore-a','qa_restore-b']) await db.collection('dbCopySnapshots').doc(`${snap}__${id}`).set({snapshotId:snap,collection:'testCases',docId:id,data:{id,title:'snapshot label'},expiresAt:exp,createdAt:new Date().toISOString()});
}
const restore=(snapshotId:string,cursor?:string)=>admin('dbcopy-restore',{snapshotId,confirm:'restore-snapshot',batchSize:1,cursor});
assert.equal((await restore(expired)).status,410);
assert(!(await db.collection('testCases').doc('qa_restore-a').get()).exists);
const days=24*60*60*1000;
for(const [id,st,age] of [['qa-old-done','done',8],['qa-old-failed','failed',8],['qa-old-running','running',8],['qa-new-done','done',1]] as const) {
 await db.collection('dbCopyRuns').doc(id).set({status:st,updatedAt:new Date(Date.now()-age*days).toISOString()});
}
const clean=await admin('dbcopy-cleanup',{});
assert.equal(clean.payload.snapshotsDeleted,2);
assert.equal(clean.payload.runsDeleted,2);
assert.equal((await db.collection('dbCopyRuns').doc('qa-old-running').get()).exists,true);
assert.equal((await db.collection('dbCopyRuns').doc('qa-new-done').get()).exists,true);
const first=await restore(active);assert.equal(first.payload.finished,false);assert.equal(first.payload.written,1);
assert.equal((await restore(active)).payload.written,1);
assert(!(await db.collection('testCases').doc('qa_restore-b').get()).exists);
const last=await restore(active,first.payload.cursor);assert.equal(last.payload.finished,true);assert.equal(last.payload.written,1);
assert.equal((await db.collection('testCases').doc('qa_restore-b').get()).data()?.title,'snapshot label');
assert((await db.collection('testCases').doc(approved.payload.item.id).get()).exists);
assert(last.payload.notInSnapshot.testCases.includes(approved.payload.item.id));
console.log('Snapshot expiry, cleanup, partial cursor resume, replay and post-snapshot preservation pass');
const status=await call('status',{fn:supabaseHandler});assert.deepEqual(status.payload,{configured:false});
const anon=await call('session',{fn:authHandler});assert.equal(anon.status,401);
console.log('Public Supabase configured flag and anonymous session requirements checked locally');
process.exit(0);
