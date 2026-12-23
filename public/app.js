const $=s=>document.querySelector(s), main=$('#main');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const DUMMY_IMAGES=[
  {file:'campus.svg',label:'College Campus',alt:'College campus building'},
  {file:'lab.svg',label:'Computer Lab',alt:'Computer laboratory workstations'},
  {file:'library.svg',label:'Library',alt:'College central library bookshelves'},
  {file:'student.svg',label:'Student Avatar',alt:'Student profile avatar'},
  {file:'banner.svg',label:'Dept Banner',alt:'Department hero banner'},
  {file:'vignan-university.png',label:"Vignan's University Logo",alt:"Vignan's Foundation for Science, Technology & Research logo",contain:true},
  {file:'vignan-logo.jpg',label:'Vignan Logo',alt:'Vignan Engineering, Pharmacy, Schools logo',contain:true},
  {file:'vignan-banner.png',label:"Vignan's Banner",alt:"Vignan's University horizontal banner logo",contain:true}
];
const MAX_UPLOAD_BYTES=5*1024*1024;
const INLINE_UPLOAD_LIMIT=300*1024;
const ALLOWED_IMG_EXT={
  'image/png':'png',
  'image/jpeg':'jpg',
  'image/webp':'webp',
  'image/gif':'gif',
  'image/svg+xml':'svg'
};
const escRe=s=>String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const userImagesKey=()=>S?.me?.id?`images:${S.me.id}`:'images:anon';
function loadUserImages(){
  try{
    const list=JSON.parse(localStorage.getItem(userImagesKey())||'[]');
    return Array.isArray(list)?list.filter(x=>x&&x.file&&typeof x.dataUrl==='string'&&x.dataUrl.startsWith('data:image/')):[];
  }catch{return []}
}
function saveUserImages(list){
  try{
    localStorage.setItem(userImagesKey(),JSON.stringify(list));
    return true;
  }catch{
    alert('Browser storage is full. Please delete some uploaded images and try again.');
    return false;
  }
}
function sanitizeImageFile(rawName,mime,taken){
  const extFromType=ALLOWED_IMG_EXT[mime]||'';
  const dot=rawName.lastIndexOf('.');
  let base=(dot>0?rawName.slice(0,dot):rawName).toLowerCase().replace(/[^a-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'')||'image';
  if(base.length>36)base=base.slice(0,36).replace(/-+$/g,'')||'image';
  let ext=(dot>0?rawName.slice(dot+1).toLowerCase():extFromType).replace('jpeg','jpg');
  if(!['png','jpg','webp','gif','svg'].includes(ext))ext=extFromType||'png';
  let file=`${base}.${ext}`, n=2;
  while(taken.has(file.toLowerCase())){file=`${base}-${n++}.${ext}`}
  return file;
}
function readFileAsDataUrl(file){
  return new Promise((resolve,reject)=>{
    const fr=new FileReader();
    fr.onload=()=>resolve(String(fr.result||''));
    fr.onerror=()=>reject(Error(`Could not read ${file.name}`));
    fr.readAsDataURL(file);
  });
}
function compressImageDataUrl(dataUrl,mime){
  return new Promise(resolve=>{
    const img=new Image();
    img.onload=()=>{
      const maxDim=1200;
      let {width:w,height:h}=img;
      if(!w||!h){resolve(dataUrl);return}
      const scale=Math.min(1,maxDim/Math.max(w,h));
      w=Math.max(1,Math.round(w*scale));
      h=Math.max(1,Math.round(h*scale));
      const canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d');
      if(!ctx){resolve(dataUrl);return}
      ctx.drawImage(img,0,0,w,h);
      const outType=mime==='image/png'?'image/webp':'image/jpeg';
      const compressed=canvas.toDataURL(outType,0.82);
      resolve(compressed.length<dataUrl.length?compressed:dataUrl);
    };
    img.onerror=()=>resolve(dataUrl);
    img.src=dataUrl;
  });
}
async function processUploadedImage(file,taken){
  if(!file||!ALLOWED_IMG_EXT[file.type]){
    throw Error(`${file?.name||'File'} is not a supported image (use PNG, JPG, WebP, GIF, or SVG).`);
  }
  if(file.size>MAX_UPLOAD_BYTES){
    throw Error(`${file.name} is too large (max 5 MB).`);
  }
  let dataUrl=await readFileAsDataUrl(file);
  if(file.size>INLINE_UPLOAD_LIMIT&&file.type!=='image/svg+xml'&&file.type!=='image/gif'){
    dataUrl=await compressImageDataUrl(dataUrl,file.type);
  }
  const safeFile=sanitizeImageFile(file.name,file.type,taken);
  const label=(file.name.replace(/\.[^.]+$/,'').replace(/[-_]+/g,' ').trim())||safeFile;
  return {file:safeFile,label,alt:label,dataUrl,uploaded:true,at:Date.now()};
}
let S, activeRunId=0, stopProctor=null;
const fsSupported=()=>Boolean(document.documentElement.requestFullscreen||document.documentElement.webkitRequestFullscreen);
const isFullscreen=()=>Boolean(document.fullscreenElement||document.webkitFullscreenElement);
function requestFs(){
  const el=document.documentElement;
  const fn=el.requestFullscreen||el.webkitRequestFullscreen;
  if(!fn)return Promise.resolve(false);
  try{
    const res=fn.call(el);
    return res&&typeof res.then==='function'?res.then(()=>true,()=>false):Promise.resolve(true);
  }catch{return Promise.resolve(false)}
}
function exitFs(){
  const fn=document.exitFullscreen||document.webkitExitFullscreen;
  if(fn&&isFullscreen())try{fn.call(document)}catch{}
}
function leaveEditor(exit=true){
  if(stopProctor){const fn=stopProctor;stopProctor=null;fn(exit)}
}
async function api(url,body){
  const r=await fetch('/api/'+url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  const d=await r.json();if(!r.ok)throw Error(d.error);return d;
}
const guard=fn=>async()=>{try{await fn()}catch(e){alert(e.message)}};
function on(sel,fn){document.querySelectorAll(sel).forEach(el=>el.onclick=guard(()=>fn(el.dataset)))}
function consoleBridge(runId){
  return `<script>(function(){
    var id=${JSON.stringify(runId)};
    function fmt(v){
      if(v instanceof Error)return v.stack||v.message;
      if(typeof v==='object'&&v!==null){try{return JSON.stringify(v)}catch(e){return String(v)}}
      return String(v);
    }
    function send(level,args){
      try{parent.postMessage({type:'cc-log',runId:id,level:level,text:Array.prototype.map.call(args,fmt).join(' ')},'*')}catch(e){}
    }
    ['log','info','warn','error'].forEach(function(k){
      var orig=console[k];
      console[k]=function(){send(k,arguments);if(orig)orig.apply(console,arguments)};
    });
    window.addEventListener('error',function(e){send('error',[e.message+(e.lineno?' (line '+e.lineno+')':'')])});
    window.addEventListener('unhandledrejection',function(e){send('error',['Unhandled rejection: '+fmt(e.reason)])});
    window.addEventListener('keydown',function(e){if(e.key==='Escape')try{parent.postMessage({type:'cc-esc',runId:id},'*')}catch(err){}});
  })();<\/script>`;
}
function resolveDummyImages(text){
  const builtins=new Map(DUMMY_IMAGES.map(x=>[x.file.toLowerCase(),x.file]));
  const uploads=new Map(loadUserImages().map(x=>[x.file.toLowerCase(),x.dataUrl]));
  const names=[...new Set([...builtins.keys(),...uploads.keys()])].sort((a,b)=>b.length-a.length);
  if(!names.length)return text;
  const re=new RegExp(`(["'(])(?:\\.?/)?(?:images/)?(${names.map(escRe).join('|')})(?=["')])`,'gi');
  return String(text||'').replace(re,(_,pre,name)=>{
    const key=name.toLowerCase();
    if(uploads.has(key))return pre+uploads.get(key);
    const file=builtins.get(key);
    if(typeof location!=='undefined'&&location.href)return pre+new URL('images/'+file,location.href).href;
    return pre+'images/'+file;
  });
}
function build(code,runId){
  let cssDone=false, jsDone=false;
  const safeCss=resolveDummyImages(String(code.css||'').replace(/<\/style/gi,'<\\/style'));
  const safeJs=resolveDummyImages(String(code.js||'').replace(/<\/script/gi,'<\\/script'));
  let html=resolveDummyImages(String(code.html||''))
    .replace(/<link[^>]*href=["'](?:\.?\/)?style\.css["'][^>]*>/i,()=>{cssDone=true;return `<style>${safeCss}</style>`})
    .replace(/<script[^>]*src=["'](?:\.?\/)?script\.js["'][^>]*>\s*<\/script>/i,()=>{jsDone=true;return `<script>${safeJs}<\/script>`});
  if(!cssDone&&safeCss.trim()){
    const style=`<style>${safeCss}</style>`;
    html=/<\/head>/i.test(html)?html.replace(/<\/head>/i,()=>style+'</head>'):style+html;
  }
  if(!jsDone&&safeJs.trim()){
    const script=`<script>${safeJs}<\/script>`;
    html=/<\/body>/i.test(html)?html.replace(/<\/body>/i,()=>script+'</body>'):html+script;
  }
  if(runId){
    const bridge=consoleBridge(runId);
    html=/<head[^>]*>/i.test(html)?html.replace(/<head[^>]*>/i,m=>m+bridge):bridge+html;
    html+=`\n<!-- run:${runId} -->`;
  }
  return html;
}
window.addEventListener('message',e=>{
  const frame=$('#out-frame'), out=$('#console-out');
  if(!frame||e.source!==frame.contentWindow||e.data?.runId!==activeRunId)return;
  if(e.data.type==='cc-esc'){
    const box=$('#out-box'), bg=$('#modal-backdrop');
    if(box)box.classList.remove('modal-open');
    if(bg)bg.classList.remove('open');
    return;
  }
  if(!out||e.data.type!=='cc-log')return;
  const empty=out.querySelector('.log-empty');
  if(empty)empty.remove();
  const line=document.createElement('div');
  line.className='log-line '+(e.data.level||'log');
  line.textContent=`[${e.data.level}] ${e.data.text}`;
  out.appendChild(line);
  out.scrollTop=out.scrollHeight;
  if(e.data.level==='error'){
    const st=$('#run-status');
    if(st){st.className='badge err';st.textContent='Runtime error'}
  }
});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    const box=$('#out-box'), bg=$('#modal-backdrop');
    if(box?.classList.contains('modal-open')){
      box.classList.remove('modal-open');
      bg?.classList.remove('open');
    }
  }
});
async function load(view=home){
  leaveEditor(view!==editor);
  try{S=await api('state')}catch{return login()}
  $('#nav').innerHTML=`<span class="user-pill">${esc(S.me.name)}</span><button id="home">${S.me.admin?'Teacher panel':'My tasks'}</button><button id="practice">Practice</button><button id="study">Study materials</button><button id="rank">Leaderboard</button><button id="out">Log out</button>`;
  on('#home',()=>load());on('#practice',()=>load(practice));on('#study',()=>load(materials));on('#rank',()=>load(leaders));
  on('#out',async()=>{leaveEditor(true);await api('logout',{});login()});
  view();
}
function login(){
  leaveEditor(true);
  main.className='';
  $('#nav').innerHTML='';
  main.innerHTML=`<section class="login"><h1>Log in to your class</h1><label>Registration number<input id="n" autocomplete="username" placeholder="e.g. 25CS001"></label><label>Password<input id="p" type="password" minlength="6" autocomplete="current-password" placeholder="Minimum 6 characters"></label><div class="login-actions"><button id="in">Log in</button><button id="reg" class="btn-secondary">Create student account</button></div></section>`;
  const go=u=>async()=>{await api(u,{name:$('#n').value,pass:$('#p').value});await load()};
  on('#in',go('login'));on('#reg',go('register'));
}
function home(){
  if(S.me.admin)return admin();
  main.className='';
  const r=S.board.find(x=>x.id===S.me.id);
  main.innerHTML=`<section><h1>Your progress</h1><p>Rank <span class="score">#${r.rank}</span> of ${S.board.length} · Completed <b>${r.done}</b> of <b>${S.tasks.length}</b> tasks · Total points <span class="score">${r.total}</span></p><progress value="${r.done}" max="${S.tasks.length||1}"></progress></section>
  <section><h2>Tasks</h2><table><thead><tr><th>Task</th><th>Best score</th><th>Action</th></tr></thead><tbody>${S.tasks.map(t=>{const s=S.subs.find(x=>x.task===t.id);return `<tr><td><b>${esc(t.title)}</b></td><td class="score">${s?s.score+'/100':'—'}</td><td><button data-id="${t.id}">${s?'Improve':'Start'}</button></td></tr>`}).join('')||'<tr><td colspan="3">No tasks yet. Check back soon.</td></tr>'}</tbody></table></section>`;
  on('[data-id]',d=>{
    const task=S.tasks.find(t=>t.id===d.id);
    if(!task)return;
    const fsAttempt=requestFs();
    editor(task,fsAttempt);
  });
}
const SCRATCHPAD_TASK={id:'practice-scratchpad',title:'Blank scratchpad',desc:'Write and run HTML, CSS, and JavaScript freely in exam mode. Your code is saved locally and does not affect your score.'};
const practiceKey=()=>`practice:${S.me.id}`;
function loadPracticeTasks(){
  try{
    const list=JSON.parse(localStorage.getItem(practiceKey())||'[]');
    return Array.isArray(list)?list:[];
  }catch{return []}
}
function savePracticeTasks(list){
  localStorage.setItem(practiceKey(),JSON.stringify(list));
}
function practice(){
  leaveEditor(true);
  main.className='';
  const list=loadPracticeTasks();
  main.innerHTML=`<section>
    <div class="section-head">
      <h1>Practice &amp; Sandbox</h1>
      <button type="button" id="open-scratch" class="btn-secondary">Open blank scratchpad</button>
    </div>
    <p class="task-desc" style="margin-bottom:14px">Create your own practice task or open a blank scratchpad. The code editor opens in exam mode (full screen required, copy/paste blocked) and saves locally without affecting your grades.</p>
    <label>Task title<input id="pt" placeholder="e.g. Build a college event card"></label>
    <label>Instructions / notes (optional)<textarea id="pd" placeholder="Describe what you want to build..."></textarea></label>
    <div class="row-actions"><button type="button" id="p-create">Create task &amp; open editor</button></div>
  </section>
  <section>
    <h2>Your practice tasks</h2>
    <table>
      <thead><tr><th>Task</th><th>Updated</th><th>Actions</th></tr></thead>
      <tbody>
        <tr>
          <td><b>${esc(SCRATCHPAD_TASK.title)}</b><div class="muted-sub">Quick blank HTML/CSS/JS editor</div></td>
          <td>—</td>
          <td><div class="row-actions"><button type="button" id="open-scratch-row">Open</button></div></td>
        </tr>
        ${list.map(t=>`<tr>
          <td><b>${esc(t.title)}</b>${t.desc?`<div class="muted-sub">${esc(t.desc.length>90?t.desc.slice(0,90)+'…':t.desc)}</div>`:''}</td>
          <td>${t.at?new Date(t.at).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—'}</td>
          <td><div class="row-actions"><button type="button" data-open-practice="${esc(t.id)}">Open</button><button type="button" data-del-practice="${esc(t.id)}" class="btn-danger btn-sm">Delete</button></div></td>
        </tr>`).join('')}
      </tbody>
    </table>
  </section>`;
  const openPracticeTask=task=>{
    const fsAttempt=requestFs();
    editor(task,fsAttempt,{practice:true});
  };
  on('#open-scratch',()=>openPracticeTask(SCRATCHPAD_TASK));
  on('#open-scratch-row',()=>openPracticeTask(SCRATCHPAD_TASK));
  on('#p-create',()=>{
    const title=$('#pt').value.trim();
    const desc=$('#pd').value.trim();
    if(!title)return alert('Please enter a task title');
    const task={
      id:'p_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8),
      title,
      desc:desc||'Write HTML, CSS, and JavaScript below. Click Run to preview your output.',
      at:Date.now()
    };
    const next=[task,...loadPracticeTasks()];
    savePracticeTasks(next);
    openPracticeTask(task);
  });
  on('[data-open-practice]',d=>{
    const task=loadPracticeTasks().find(x=>x.id===d.openPractice);
    if(task)openPracticeTask(task);
  });
  on('[data-del-practice]',d=>{
    const id=d.delPractice;
    if(!confirm('Delete this practice task and its saved code?'))return;
    savePracticeTasks(loadPracticeTasks().filter(x=>x.id!==id));
    localStorage.removeItem(`draft:${S.me.id}:${id}`);
    practice();
  });
}
function editor(t,fsAttempt=null,opts={}){
  leaveEditor(false);
  const isPractice=Boolean(opts.practice);
  const key=`draft:${S.me.id}:${t.id}`;
  const starter={html:'<!doctype html>\n<html>\n<head>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n\n  <script src="script.js"><\/script>\n</body>\n</html>',css:'',js:''};
  const files=[['html','index.html'],['css','style.css'],['js','script.js']];
  const sub=isPractice?null:S.subs.find(x=>x.task===t.id);
  const code=JSON.parse(localStorage.getItem(key)||'null')||sub?.code||starter;
  main.className='wide';
  main.innerHTML=`<div class="work">
    <div class="pane-left">
      <section class="task-box">
        <div class="task-head">
          <h1>${esc(t.title)}</h1>
          <div class="task-meta">
            ${isPractice?'<span class="badge">Practice</span>':(sub?`<span class="badge ${sub.score===100?'ok':''}">Best ${sub.score}/100</span>`:'')}
            <button type="button" id="back" class="btn-ghost">${isPractice?'← Practice':'← Tasks'}</button>
          </div>
        </div>
        <p class="task-desc">${esc(t.desc)}</p>
      </section>
      <section id="out-box" class="output-box" role="dialog" aria-label="Code output">
        <div class="pane-bar">
          <h2>Output</h2>
          <div class="pane-bar-right">
            <span id="run-status" class="badge">Ready</span>
            <button type="button" id="expand-out" class="btn-secondary btn-sm only-inline">⛶ Full screen</button>
            <button type="button" id="modal-run" class="btn-run btn-sm only-modal">▶ Re-run</button>
            <button type="button" id="close-modal" class="btn-secondary btn-sm only-modal">✕ Cancel</button>
          </div>
        </div>
        <iframe id="out-frame" sandbox="allow-scripts allow-modals"></iframe>
        <div class="console-wrap">
          <div class="console-bar"><span>Console</span><button type="button" id="clear-log">Clear</button></div>
          <div id="console-out" class="console-out"><div class="log-empty">Console output and errors will appear here.</div></div>
        </div>
      </section>
      <div id="modal-backdrop" class="modal-backdrop"></div>
      <div id="fs-guard" class="fs-guard" role="alertdialog" aria-modal="true" aria-labelledby="fs-title">
        <div class="fs-card">
          <div id="fs-sec" class="fs-timer">40</div>
          <h2 id="fs-title">Full Screen Required</h2>
          <p>Please return to full screen within <b><span id="fs-sec-text">40</span> seconds</b>, otherwise your ${isPractice?'practice session will be saved and closed':'task will be automatically submitted'}.</p>
          <button type="button" id="fs-enter">Enter Full Screen</button>
        </div>
      </div>
    </div>
    <section class="editor-box">
      <div class="editor-top">
        <div class="tabs" role="tablist">${files.map(([k,f],i)=>`<button type="button" class="tab${i?'':' active'}" role="tab" aria-selected="${!i}" data-tab="${k}"><span class="dot dot-${k}"></span>${f}</button>`).join('')}<button type="button" class="tab" role="tab" aria-selected="false" data-tab="images"><span class="dot dot-img"></span><span id="img-tab-label">Images (${DUMMY_IMAGES.length+loadUserImages().length})</span></button></div>
        <div class="editor-tools">
          <span class="shortcut-hint">Ctrl/⌘ + Enter to run</span>
          <button type="button" id="reset" class="btn-reset">Reset</button>
        </div>
      </div>
      <div class="editor-body">
        <div id="gutter" class="gutter" aria-hidden="true">1</div>
        <div class="editor-files">${files.map(([k,f],i)=>`<textarea id="${k}" class="code-file${i?'':' active'}" aria-label="${f}" spellcheck="false">${esc(code[k])}</textarea>`).join('')}</div>
        <div id="img-panel" class="img-panel">
          <div class="img-upload-bar">
            <div class="img-upload-info">
              <strong>Upload your own image</strong>
              <span>PNG, JPG, WebP, GIF, or SVG (max 5 MB). Saved locally in this browser.</span>
            </div>
            <label class="btn-upload" for="img-upload">+ Upload image<input id="img-upload" class="sr-only" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" multiple></label>
          </div>
          <p id="img-upload-status" class="img-upload-status"></p>
          <p class="img-panel-note">Use any image path below in HTML, CSS, or JS (e.g. <code>images/vignan-university.png</code>), or click Insert.</p>
          <div id="img-panel-content"></div>
        </div>
      </div>
      <div class="editor-footer">
        <div class="editor-actions">
          <div class="editor-btns">
            <button type="button" id="run" class="btn-run">▶ Run</button>
            ${isPractice?'<button type="button" id="save-practice">Save progress</button>':'<button type="button" id="send">Submit for score</button>'}
          </div>
        </div>
        <p id="res"></p>
      </div>
    </section>
  </div>`;
  const read=()=>({html:$('#html').value,css:$('#css').value,js:$('#js').value});
  const saveDraft=()=>{
    localStorage.setItem(key,JSON.stringify(read()));
  };
  const touchPractice=()=>{
    if(!isPractice||t.id===SCRATCHPAD_TASK.id)return;
    const list=loadPracticeTasks();
    const item=list.find(x=>x.id===t.id);
    if(item){item.at=Date.now();savePracticeTasks(list)}
  };
  const activeTa=()=>$('.code-file.active');
  const syncGutter=()=>{
    const ta=activeTa(), g=$('#gutter');
    if(!ta||!g)return;
    const count=ta.value.split('\n').length;
    g.textContent=Array.from({length:count},(_,i)=>i+1).join('\n');
    g.scrollTop=ta.scrollTop;
  };
  const runCode=()=>{
    const id=++activeRunId;
    $('#console-out').innerHTML='<div class="log-empty">Console output and errors will appear here.</div>';
    const st=$('#run-status');
    st.className='badge ok';
    st.textContent='Ran '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});
    $('#out-frame').srcdoc=build(read(),id);
  };
  const openModal=()=>{
    $('#out-box').classList.add('modal-open');
    $('#modal-backdrop').classList.add('open');
  };
  const closeModal=()=>{
    $('#out-box').classList.remove('modal-open');
    $('#modal-backdrop').classList.remove('open');
  };
  let fsTimer=null, fsDeadline=0, autoSubmitted=false, destroyed=false;
  const hideFsWarning=()=>{
    if(fsTimer){clearInterval(fsTimer);fsTimer=null}
    fsDeadline=0;
    $('#fs-guard')?.classList.remove('open');
  };
  const updateFsDisplay=left=>{
    if($('#fs-sec'))$('#fs-sec').textContent=left;
    if($('#fs-sec-text'))$('#fs-sec-text').textContent=left;
  };
  const autoSubmit=async()=>{
    if(autoSubmitted||destroyed)return;
    autoSubmitted=true;
    leaveEditor(true);
    if(isPractice){
      saveDraft();
      touchPractice();
      alert('Time expired! You did not return to full screen within 40 seconds, so your practice session was closed and your code was saved locally.');
      await load(practice);
      return;
    }
    try{
      const r=await api('submit',{task:t.id,...read()});
      alert(`Time expired! You did not return to full screen within 40 seconds, so your task was automatically submitted.\nScore: ${r.score}/100 (Best: ${r.best}/100)`);
    }catch(err){
      alert('Time expired! Auto-submit failed: '+err.message);
    }
    await load();
  };
  const tickFs=()=>{
    if(!fsDeadline||destroyed||autoSubmitted)return;
    const left=Math.max(0,Math.ceil((fsDeadline-Date.now())/1000));
    updateFsDisplay(left);
    if(left<=0){
      clearInterval(fsTimer);fsTimer=null;
      autoSubmit();
    }
  };
  const showFsWarning=()=>{
    if(destroyed||autoSubmitted)return;
    if(!fsDeadline)fsDeadline=Date.now()+40000;
    tickFs();
    $('#fs-guard')?.classList.add('open');
    if(!fsTimer)fsTimer=setInterval(tickFs,250);
  };
  const checkScreen=()=>{
    if(destroyed||autoSubmitted)return;
    const ok=(!fsSupported()||isFullscreen())&&!document.hidden;
    if(ok)hideFsWarning();
    else showFsWarning();
  };
  const onFsChange=()=>checkScreen();
  const onVisChange=()=>checkScreen();
  document.addEventListener('fullscreenchange',onFsChange);
  document.addEventListener('webkitfullscreenchange',onFsChange);
  document.addEventListener('visibilitychange',onVisChange);
  stopProctor=(shouldExit=true)=>{
    destroyed=true;
    hideFsWarning();
    document.removeEventListener('fullscreenchange',onFsChange);
    document.removeEventListener('webkitfullscreenchange',onFsChange);
    document.removeEventListener('visibilitychange',onVisChange);
    if(shouldExit)exitFs();
  };
  on('#fs-enter',async()=>{await requestFs();checkScreen()});
  Promise.resolve(fsAttempt||requestFs()).then(()=>setTimeout(checkScreen,150));
  syncGutter();
  runCode();
  const denyClipboard=e=>{
    e.preventDefault();
    alert('This action is not allowed');
  };
  const editorFiles=$('.editor-files');
  ['copy','cut','paste','drop','contextmenu'].forEach(ev=>editorFiles.addEventListener(ev,denyClipboard));
  editorFiles.addEventListener('beforeinput',e=>{
    if(e.inputType==='insertFromPaste'||e.inputType==='insertFromDrop')e.preventDefault();
  });
  editorFiles.oninput=()=>{saveDraft();syncGutter()};
  document.querySelectorAll('.code-file').forEach(ta=>{ta.onscroll=()=>{if(ta.classList.contains('active'))$('#gutter').scrollTop=ta.scrollTop}});
  editorFiles.onkeydown=e=>{
    if(e.key==='Tab'&&e.target.classList.contains('code-file')){
      e.preventDefault();
      e.target.setRangeText('  ',e.target.selectionStart,e.target.selectionEnd,'end');
      saveDraft();syncGutter();
    }else if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){
      e.preventDefault();runCode();openModal();
    }
  };
  const switchTab=tab=>{
    const isImg=tab==='images';
    document.querySelectorAll('[data-tab]').forEach(el=>{const active=el.dataset.tab===tab;el.classList.toggle('active',active);el.setAttribute('aria-selected',active)});
    document.querySelectorAll('.code-file').forEach(el=>el.classList.toggle('active',!isImg&&el.id===tab));
    $('#gutter').style.display=isImg?'none':'';
    editorFiles.style.display=isImg?'none':'flex';
    $('#img-panel').classList.toggle('active',isImg);
    if(!isImg){syncGutter();$('#'+tab).focus()}
  };
  const setUploadStatus=(msg,kind='')=>{
    const el=$('#img-upload-status');
    if(!el)return;
    el.className='img-upload-status'+(kind?' '+kind:'');
    el.textContent=msg;
  };
  const imgCardHtml=img=>{
    const src=img.uploaded?img.dataUrl:`images/${img.file}`;
    const containCls=(img.contain||img.uploaded)?' img-contain':'';
    const badge=img.uploaded?'<span class="img-badge">Uploaded</span>':'';
    const delBtn=img.uploaded?`<button type="button" class="btn-danger img-del-btn" data-del-img="${esc(img.file)}" title="Delete image">Delete</button>`:'';
    return `<div class="img-card${containCls}"><div class="img-thumb">${badge}<img src="${esc(src)}" alt="${esc(img.alt)}"></div><div class="img-meta"><strong>${esc(img.label)}</strong><code class="img-path">images/${esc(img.file)}</code><div class="img-actions"><button type="button" data-ins-html="${esc(img.file)}">+ HTML &lt;img&gt;</button><button type="button" class="btn-secondary" data-ins-css="${esc(img.file)}">+ CSS url()</button>${delBtn}</div></div></div>`;
  };
  const renderImages=()=>{
    const uploaded=loadUserImages();
    const tabLabel=$('#img-tab-label');
    if(tabLabel)tabLabel.textContent=`Images (${DUMMY_IMAGES.length+uploaded.length})`;
    const box=$('#img-panel-content');
    if(!box)return;
    const uploadedSection=uploaded.length?`<div class="img-section-title">Your uploaded images (${uploaded.length})</div><div class="img-grid">${uploaded.map(imgCardHtml).join('')}</div>`:'';
    box.innerHTML=`${uploadedSection}<div class="img-section-title">Built-in images &amp; logos (${DUMMY_IMAGES.length})</div><div class="img-grid">${DUMMY_IMAGES.map(imgCardHtml).join('')}</div>`;
    on('#img-panel [data-ins-html]',d=>{
      const img=[...loadUserImages(),...DUMMY_IMAGES].find(x=>x.file===d.insHtml);
      if(!img)return;
      const alt=String(img.alt||img.label||img.file).replace(/"/g,'&quot;');
      const tag=`<img src="images/${img.file}" alt="${alt}">`;
      const ta=$('#html');
      if(/<body>\s*<script/i.test(ta.value)){
        ta.value=ta.value.replace(/(<body>\s*)/i,`$1  ${tag}\n`);
      }else if(/<\/body>/i.test(ta.value)){
        ta.value=ta.value.replace(/(\s*<\/body>)/i,`\n  ${tag}$1`);
      }else{
        ta.value+=(ta.value&&!ta.value.endsWith('\n')?'\n':'')+tag;
      }
      saveDraft();switchTab('html');runCode();
    });
    on('#img-panel [data-ins-css]',d=>{
      const ta=$('#css');
      const rule=`background-image: url("images/${d.insCss}");`;
      const pos=ta.selectionStart??ta.value.length;
      const before=ta.value.slice(0,pos);
      const inBlock=before.lastIndexOf('{')>before.lastIndexOf('}');
      const snippet=inBlock?rule:`body {\n  ${rule}\n  background-size: cover;\n}`;
      ta.setRangeText((before&&!before.endsWith('\n')?'\n':'')+snippet+'\n',pos,ta.selectionEnd??pos,'end');
      saveDraft();switchTab('css');runCode();
    });
    on('#img-panel [data-del-img]',d=>{
      const file=d.delImg;
      if(!confirm(`Delete uploaded image "${file}"?`))return;
      const next=loadUserImages().filter(x=>x.file!==file);
      if(saveUserImages(next)){
        setUploadStatus(`Deleted images/${file}.`,'ok');
        renderImages();
        runCode();
      }
    });
  };
  renderImages();
  $('#img-upload').onchange=async e=>{
    const picked=[...(e.target.files||[])];
    e.target.value='';
    if(!picked.length)return;
    const existing=loadUserImages();
    const taken=new Set([...DUMMY_IMAGES,...existing].map(x=>x.file.toLowerCase()));
    const added=[];
    const errors=[];
    for(const f of picked){
      try{
        const item=await processUploadedImage(f,taken);
        taken.add(item.file.toLowerCase());
        added.push(item);
      }catch(err){
        errors.push(err.message);
      }
    }
    if(added.length){
      const next=[...added.reverse(),...existing];
      if(saveUserImages(next)){
        renderImages();
        runCode();
        setUploadStatus(`Added ${added.map(x=>'images/'+x.file).join(', ')}${errors.length?' · '+errors.join(' '):''}`,errors.length?'err':'ok');
      }
    }else if(errors.length){
      setUploadStatus(errors.join(' '),'err');
    }
  };
  on('#back',()=>{leaveEditor(true);load(isPractice?practice:home)});
  on('[data-tab]',d=>switchTab(d.tab));
  on('#clear-log',()=>{$('#console-out').innerHTML='<div class="log-empty">Cleared.</div>'});
  on('#reset',()=>{
    if(!confirm('Reset all 3 files to starter code?'))return;
    $('#html').value=starter.html;$('#css').value=starter.css;$('#js').value=starter.js;
    localStorage.removeItem(key);syncGutter();runCode();
  });
  on('#expand-out',openModal);
  on('#close-modal',closeModal);
  on('#modal-backdrop',closeModal);
  on('#modal-run',runCode);
  on('#run',()=>{runCode();openModal()});
  if(isPractice){
    on('#save-practice',()=>{
      saveDraft();
      touchPractice();
      const res=$('#res');
      res.className='pass';
      res.innerHTML=`Saved locally at <b>${new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</b>. Practice code is not graded.`;
    });
  }else{
    on('#send',async()=>{
      const r=await api('submit',{task:t.id,...read()});
      const res=$('#res');
      const hasSyn=Boolean(r.syntaxErrors&&r.syntaxErrors.length);
      res.className=hasSyn?'fail':(r.missed.length?'':'pass');
      const syn=hasSyn?` Syntax errors: ${esc(r.syntaxErrors.join(' | '))}.`:'';
      const miss=r.missed.length?` Still missing: ${esc(r.missed.join(', '))}.`:'';
      res.innerHTML=`Score <span class="badge ${r.score===100?'ok':(hasSyn?'err':'')}">${r.score}/100</span> · Best <b>${r.best}/100</b>.${syn}${miss||(!hasSyn?' Every check passed.':'')}`;
    });
  }
}
function materials(topic='All',query=''){
  main.className='';
  const list=S.materials||[];
  const topics=['All',...new Set(list.map(m=>m.topic||'General'))];
  const q=query.trim().toLowerCase();
  const filtered=list.filter(m=>(topic==='All'||(m.topic||'General')===topic)&&(!q||`${m.title} ${m.topic} ${m.notes}`.toLowerCase().includes(q)));
  main.innerHTML=`<section>
    <div class="section-head"><h1>Study materials</h1></div>
    <div class="mat-controls">
      <div class="mat-pills">${topics.map(tp=>`<button type="button" class="pill-btn${tp===topic?' active':''}" data-topic="${esc(tp)}">${esc(tp)}</button>`).join('')}</div>
      <input id="mat-q" type="search" placeholder="Search materials..." value="${esc(query)}">
    </div>
    ${filtered.length?`<div class="mat-grid">${filtered.map(m=>`<section class="mat-card"><div class="mat-card-head"><h2>${esc(m.title)}</h2><span class="badge">${esc(m.topic||'General')}</span></div>${m.notes?`<p class="mat-notes">${esc(m.notes)}</p>`:''}${m.url?`<a class="mat-link" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Open resource ↗</a>`:''}</section>`).join('')}</div>`:`<p>No study materials match your filter yet.</p>`}
  </section>`;
  on('[data-topic]',d=>materials(d.topic,$('#mat-q').value));
  $('#mat-q').oninput=e=>{
    const pos=e.target.selectionStart;
    materials(topic,e.target.value);
    const inp=$('#mat-q');
    if(inp){inp.focus();inp.setSelectionRange(pos,pos)}
  };
}
function leaders(){
  main.className='';
  main.innerHTML=`<section><h1>All-time leaderboard</h1><table><thead><tr><th>Rank</th><th>Registration No.</th><th>Tasks done</th><th>Points</th></tr></thead><tbody>${S.board.map(r=>`<tr class="${r.id===S.me.id?'me':''}"><td>#${r.rank}</td><td>${esc(r.name)}</td><td>${r.done}/${S.tasks.length}</td><td class="score">${r.total}</td></tr>`).join('')}</tbody></table></section>`;
}
function csvCell(v){
  const s=String(v??'').replace(/\r?\n/g,' ');
  return /[",]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;
}
function exportTaskMarks(taskId){
  const tasks=taskId?S.tasks.map((t,i)=>[t,i+1]).filter(([t])=>t.id===taskId):S.tasks.map((t,i)=>[t,i+1]);
  if(!tasks.length)return alert('No task selected');
  const rows=[['Task No.','Task Title','Registration No.','Marks','Tries','Status']];
  for(const [t,num] of tasks){
    const byUser=new Map(S.subs.filter(s=>s.task===t.id).map(s=>[s.user,s]));
    const students=[...S.board].sort((a,b)=>a.name.localeCompare(b.name));
    for(const stu of students){
      const s=byUser.get(stu.id);
      byUser.delete(stu.id);
      rows.push([num,t.title,stu.name,s?s.score:0,s?s.tries:0,s?'Submitted':'Not submitted']);
    }
    for(const s of byUser.values()){
      rows.push([num,t.title,s.name||s.user,s.score,s.tries,'Submitted']);
    }
  }
  const csv='\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));
  a.download=taskId?`task-${tasks[0][1]}-marks.csv`:'all-tasks-marks.csv';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function admin(filterTask='',editMatId='',editTaskId=''){
  main.className='';
  const taskNo=Object.fromEntries(S.tasks.map((t,i)=>[t.id,i+1]));
  const visibleSubs=S.subs.map((s,i)=>({...s,_idx:i})).filter(s=>!filterTask||s.task===filterTask);
  const mats=S.materials||[];
  const editingMat=editMatId?mats.find(m=>m.id===editMatId):null;
  const editingTask=editTaskId?S.tasks.find(t=>t.id===editTaskId):null;
  const taskChecksText=editingTask?(editingTask.checks||[]).map(c=>`${c.file} | ${c.text} | ${c.points}`).join('\n'):'html | <h1 | 50\ncss | color | 50';
  main.innerHTML=`<section><h1>${editingTask?'Edit task':'Upload a task'}</h1><label>Title<input id="t" value="${esc(editingTask?.title||'')}"></label><label>Instructions<textarea id="d">${esc(editingTask?.desc||'')}</textarea></label><label>Checks, one per line: file | text the code must contain | points<textarea id="c">${esc(taskChecksText)}</textarea></label><div class="row-actions"><button type="button" id="add">${editingTask?'Save task changes':'Publish task'}</button>${editingTask?'<button type="button" id="t-cancel" class="btn-secondary">Cancel edit</button>':''}</div></section>
  <section><h2>Tasks</h2><table><thead><tr><th>#</th><th>Title</th><th>Actions</th></tr></thead><tbody>${S.tasks.map((t,i)=>`<tr><td>${i+1}</td><td>${esc(t.title)}</td><td><div class="row-actions"><button type="button" data-edit-task="${t.id}" class="btn-secondary btn-sm">Edit</button><button type="button" data-export="${t.id}" class="btn-secondary btn-sm">Export Excel</button><button type="button" data-del="${t.id}" class="btn-danger btn-sm">Delete</button></div></td></tr>`).join('')||'<tr><td colspan="3">No tasks yet.</td></tr>'}</tbody></table></section>
  <section><h2>${editingMat?'Edit study material':'Study materials'}</h2>
    <div class="form-row">
      <label>Title<input id="mt" value="${esc(editingMat?.title||'')}" placeholder="e.g. HTML5 Semantic Tags Guide"></label>
      <label>Topic<input id="mp" value="${esc(editingMat?.topic||'HTML')}" placeholder="HTML, CSS, JavaScript..."></label>
    </div>
    <label>Resource link (optional URL)<input id="mu" value="${esc(editingMat?.url||'')}" placeholder="https://..."></label>
    <label>Notes / Examples<textarea id="mn" placeholder="Write key concepts, syntax notes, or examples for students...">${esc(editingMat?.notes||'')}</textarea></label>
    <div class="row-actions"><button type="button" id="m-save">${editingMat?'Save changes':'Add study material'}</button>${editingMat?'<button type="button" id="m-cancel" class="btn-secondary">Cancel edit</button>':''}</div>
    <table style="margin-top:16px"><thead><tr><th>Topic</th><th>Title</th><th>Link</th><th>Actions</th></tr></thead><tbody>${mats.map(m=>`<tr><td><span class="badge">${esc(m.topic||'General')}</span></td><td><b>${esc(m.title)}</b></td><td>${m.url?`<a class="mat-link" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Open ↗</a>`:'Notes only'}</td><td><div class="row-actions"><button type="button" data-edit-mat="${m.id}" class="btn-secondary btn-sm">Edit</button><button type="button" data-del-mat="${m.id}" class="btn-danger btn-sm">Delete</button></div></td></tr>`).join('')||'<tr><td colspan="4">No study materials added yet.</td></tr>'}</tbody></table>
  </section>
  <section><div class="section-head"><h2>Submissions</h2><div class="toolbar"><select id="task-filter" aria-label="Filter by task"><option value="">All tasks</option>${S.tasks.map((t,i)=>`<option value="${t.id}"${filterTask===t.id?' selected':''}>Task ${i+1}: ${esc(t.title)}</option>`).join('')}</select><button type="button" id="export-btn" class="btn-secondary btn-sm">Export Excel</button></div></div><table><thead><tr><th>Task #</th><th>Registration No.</th><th>Task</th><th>Score</th><th>Tries</th><th>Actions</th></tr></thead><tbody>${visibleSubs.map(s=>`<tr><td>${taskNo[s.task]||'—'}</td><td>${esc(s.name)}</td><td>${esc(S.tasks.find(t=>t.id===s.task)?.title)}</td><td class="score">${s.score}</td><td>${s.tries} tries</td><td><div class="row-actions"><button type="button" data-view="${s._idx}" class="btn-secondary btn-sm">View and re-mark</button><button type="button" data-del-sub="${s._idx}" class="btn-danger btn-sm">Delete</button></div></td></tr>`).join('')||'<tr><td colspan="6">No submissions yet.</td></tr>'}</tbody></table><div id="view"></div></section>`;
  on('#add',async()=>{const checks=$('#c').value.split('\n').map(l=>{const p=l.split('|');return {file:p[0].trim().toLowerCase(),points:Number(p.pop()),text:p.slice(1).join('|').trim()}});
    const payload={title:$('#t').value,desc:$('#d').value,checks};
    if(editingTask)await api('edit-task',{id:editingTask.id,...payload});
    else await api('task',payload);
    await load(()=>admin(filterTask,editMatId))});
  on('#t-cancel',()=>admin(filterTask,editMatId));
  on('[data-edit-task]',d=>{admin(filterTask,editMatId,d.editTask);window.scrollTo({top:0,behavior:'smooth'})});
  on('#m-save',async()=>{
    const body={title:$('#mt').value,topic:$('#mp').value,url:$('#mu').value,notes:$('#mn').value};
    if(editingMat)await api('edit-material',{id:editingMat.id,...body});
    else await api('material',body);
    await load(()=>admin(filterTask,'',editTaskId));
  });
  on('#m-cancel',()=>admin(filterTask,'',editTaskId));
  on('[data-edit-mat]',d=>admin(filterTask,d.editMat,editTaskId));
  on('[data-del-mat]',async d=>{if(confirm('Delete this study material?')){await api('delete-material',{id:d.delMat});await load(()=>admin(filterTask,editMatId===d.delMat?'':editMatId,editTaskId))}});
  on('[data-export]',d=>exportTaskMarks(d.export));
  on('#export-btn',()=>exportTaskMarks($('#task-filter').value));
  $('#task-filter').onchange=e=>admin(e.target.value,editMatId,editTaskId);
  on('[data-del]',async d=>{if(confirm('Delete this task and its scores?')){await api('delete',{id:d.del});await load(()=>admin(filterTask===d.del?'':filterTask,editMatId,editTaskId===d.del?'':editTaskId))}});
  on('[data-del-sub]',async d=>{const s=S.subs[d.delSub];
    if(s&&confirm(`Delete submission by ${s.name}?`)){await api('delete-sub',{user:s.user,task:s.task});await load(()=>admin(filterTask,editMatId,editTaskId))}});
  on('[data-view]',d=>{const s=S.subs[d.view];
    $('#view').innerHTML=`<iframe sandbox="allow-scripts allow-modals"></iframe><pre>${esc(Object.values(s.code).join('\n\n'))}</pre><button id="mark">Change score</button>`;
    $('#view iframe').srcdoc=build(s.code);
    on('#mark',async()=>{const n=prompt('New score (0–100)',s.score);if(n!==null&&n!==''){await api('score',{user:s.user,task:s.task,score:n});await load(()=>admin(filterTask,editMatId,editTaskId))}});
  });
}
load();
