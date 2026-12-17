const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {validHtml,validCss,validJs}=require('./syntax');
const PORT=process.env.PORT||3000, DB=path.join(__dirname,'data.json');
let db=fs.existsSync(DB)?JSON.parse(fs.readFileSync(DB)):{users:[],tasks:[{id:'t1',title:'My first page',desc:'Make a heading and a button. Link style.css and script.js. Clicking the button should change the heading.',checks:[{file:'html',text:'<h1',points:20},{file:'html',text:'<button',points:20},{file:'html',text:'style.css',points:15},{file:'html',text:'script.js',points:15},{file:'css',text:'color',points:10},{file:'js',text:'addEventListener',points:20}]}],subs:[]};
const save=()=>{fs.writeFileSync(DB+'.tmp',JSON.stringify(db,null,1));fs.renameSync(DB+'.tmp',DB)};
const id=()=>crypto.randomBytes(12).toString('hex');
const hash=(p,s=id())=>s+':'+crypto.scryptSync(p,s,32).toString('hex');
const okPass=(p,h)=>hash(p,h.split(':')[0])===h;
const adminPass=process.env.ADMIN_PASSWORD||crypto.randomBytes(5).toString('hex');
db.users=db.users.filter(u=>u.name!=='admin');db.users.push({id:'admin',name:'admin',admin:true,pass:hash(adminPass)});save();
const sessions=new Map();
const strip=s=>s.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,'').toLowerCase().replace(/\s+/g,'');
function grade(task,code){
  const syntax={html:validHtml(code.html),css:validCss(code.css),js:validJs(code.js)};
  const syntaxErrors=['html','css','js'].filter(f=>!syntax[f].ok).map(f=>`${f}: ${syntax[f].error}`);
  let got=0,max=0;const missed=[];
  for(const c of task.checks){max+=c.points;
    if(syntax[c.file].ok&&strip(code[c.file]).includes(strip(c.text)))got+=c.points;else missed.push(c.file+': '+c.text)}
  return {score:max?Math.round(got/max*100):0,missed,syntaxErrors};
}
const board=()=>db.users.filter(u=>!u.admin).map(u=>{const s=db.subs.filter(x=>x.user===u.id);
  return {id:u.id,name:u.name,total:s.reduce((a,x)=>a+x.score,0),done:s.length,last:Math.max(0,...s.map(x=>x.at))}})
  .sort((a,b)=>b.total-a.total||a.last-b.last).map((r,i)=>({...r,rank:i+1}));

async function api(req,res,url){
  const send=(o,c=200,h={})=>{res.writeHead(c,{'Content-Type':'application/json',...h});res.end(JSON.stringify(o))};
  let raw='';for await(const d of req){raw+=d;if(raw.length>300000)return send({error:'Files are too large'},413)}
  if(req.method==='POST'&&!String(req.headers['content-type']).includes('application/json'))return send({error:'Bad request'},400);
  const b=raw?JSON.parse(raw):{};
  const sid=(req.headers.cookie||'').match(/sid=(\w+)/)?.[1];
  const me=db.users.find(u=>u.id===sessions.get(sid));
  if(url==='/api/login'||url==='/api/register'){
    const name=String(b.name||'').trim().toLowerCase(),pass=String(b.pass||'');
    let u=db.users.find(x=>x.name===name);
    if(url==='/api/register'){
      if(!/^[a-z0-9_.-]{3,20}$/.test(name)||pass.length<6)return send({error:'Name needs 3–20 letters or numbers, password 6 or more characters'},400);
      if(u)return send({error:'That name is taken'},400);
      u={id:id(),name,pass:hash(pass)};db.users.push(u);save();
    }else if(!u||!okPass(pass,u.pass))return send({error:'Wrong name or password'},401);
    const s=id();sessions.set(s,u.id);
    return send({ok:true},200,{'Set-Cookie':`sid=${s}; HttpOnly; SameSite=Strict; Path=/`});
  }
  if(!me)return send({error:'Please log in'},401);
  if(url==='/api/logout'){sessions.delete(sid);return send({ok:true})}
  if(url==='/api/state'){
    const names=Object.fromEntries(db.users.map(u=>[u.id,u.name]));
    return send({me:{id:me.id,name:me.name,admin:!!me.admin},board:board(),
      tasks:db.tasks.map(t=>me.admin?t:{id:t.id,title:t.title,desc:t.desc}),
      subs:db.subs.filter(s=>me.admin||s.user===me.id).map(s=>({...s,name:names[s.user]}))});
  }
  if(url==='/api/submit'&&!me.admin){
    const task=db.tasks.find(t=>t.id===b.task);if(!task)return send({error:'Task not found'},404);
    const code={html:String(b.html||''),css:String(b.css||''),js:String(b.js||'')};
    const r=grade(task,code);let s=db.subs.find(x=>x.user===me.id&&x.task===task.id);
    if(!s){s={user:me.id,task:task.id,score:-1,tries:0};db.subs.push(s)}
    s.tries++;
    if(!s.locked&&r.score>s.score)Object.assign(s,{score:r.score,code,at:Date.now()});
    save();return send({...r,best:s.score});
  }
  if(!me.admin)return send({error:'Teacher only'},403);
  if(url==='/api/task'){
    const checks=(b.checks||[]).filter(c=>['html','css','js'].includes(c.file)&&c.text&&c.points>0);
    if(!b.title||!checks.length)return send({error:'Add a title and at least one valid check'},400);
    db.tasks.push({id:id(),title:String(b.title),desc:String(b.desc||''),checks});
  }else if(url==='/api/delete'){
    db.tasks=db.tasks.filter(t=>t.id!==b.id);db.subs=db.subs.filter(s=>s.task!==b.id);
  }else if(url==='/api/score'){
    const s=db.subs.find(x=>x.user===b.user&&x.task===b.task),n=Number(b.score);
    if(!s||!(n>=0&&n<=100))return send({error:'Score must be 0–100'},400);
    s.score=n;s.locked=true;
  }else return send({error:'Not found'},404);
  save();send({ok:true});
}
const files={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};
http.createServer((req,res)=>{
  const url=req.url.split('?')[0];
  if(url.startsWith('/api/'))return api(req,res,url).catch(e=>{console.error(e);res.writeHead(500);res.end('{"error":"Server error"}')});
  const f=files[url];if(!f){res.writeHead(404);return res.end('Not found')}
  res.writeHead(200,{'Content-Type':f[1]+'; charset=utf-8'});fs.createReadStream(path.join(__dirname,'public',f[0])).pipe(res);
}).listen(PORT,()=>console.log(`Open http://localhost:${PORT}\nTeacher login: admin / ${adminPass}`));
