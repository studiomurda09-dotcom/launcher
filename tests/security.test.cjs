const test=require('node:test'), assert=require('node:assert/strict');
const h=require('./harness.cjs');
const EVIL='"\'><img src=x onerror=alert(1)><script>alert(2)</script>';

/** Портит каждую строку каталога, кроме id: по id утилита находится. */
const poison=(v,key)=>typeof v==='string'?(key==='id'||key==='app'?v:v+EVIL):Array.isArray(v)?v.map((x)=>poison(x)):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,poison(x,k)])):v;

for(const lang of ['ru','en']) test('вредный текст каталога и релиза остаётся текстом: '+lang,()=>{
 const app=h.load({store:{lang}});
 const c=poison(h.catalog());
 for(const a of c.apps) a.release={version:'9.0.0'+EVIL,published:'2030-01-01',size:1,file:'a.exe'+EVIL,sha256:'a'.repeat(64),download:'https://x/'+EVIL};
 c.online=true;
 app.ctx.fixture=c;
 const have={version:'0.0.1'+EVIL,exe:EVIL,dir:EVIL,uninstall:EVIL};
 app.ctx.have=Object.fromEntries(c.apps.map((a)=>[a.id,have]));
 app.run('CATALOG=normalize(fixture); INSTALLED=have; showAllVersions=true; renderGrid(); renderOverview()');
 // Шторка, окна, итог «Обновить всё», обновление лаунчера, сообщения
 for(const a of c.apps){ app.run(`renderApp('${a.id}')`); check(app); app.run(`openSheet('${a.id}')`); check(app); }
 app.ctx.evil=EVIL;
 app.run('bulk={list:[],at:0,done:[evil],failed:[{name:evil,why:evil}],over:true}; renderBulk(); toast(evil,"err")'); check(app);
 app.run('bulk={list:[{id:"clean",name:evil}],at:0,done:[],failed:[],over:false}; renderBulk()'); check(app);
 app.run('selfUpdate={version:evil,current:evil,notes:evil+"\\n## English\\n"+evil}; openModal(notesHtml(selfUpdate.notes)); setTab="about"; renderSettings()'); check(app);
 // Обычные карточки при этом на месте, а описание видно как текст
 assert.ok(app.el('#page-app').innerHTML.includes('&lt;script&gt;'));
});
function check(app){
 const html=app.html();
 assert.ok(!/<script|<img src=x/i.test(html),(html.match(/.{80}(<script|<img src=x).{40}/i)||[''])[0]);
 // Ни в одном теге нет обработчика события: кавычка из каталога не закрыла атрибут
 for(const tag of html.match(/<[a-z][^>]*>/gi)||[]) assert.ok(!/\son\w+\s*=/i.test(tag.replace(/"[^"]*"/g,'""')),tag);
}

test('чужие картинки, цвета и id в разметку не попадают',()=>{
 const {run}=h.load();
 for(const ok of ['icons/clean.svg','shots/ru-home.png','https://raw.githubusercontent.com/studiomurda09-dotcom/launcher/main/ui/shots/a.png']) assert.equal(run(`safeSrc('${ok}')`),ok);
 for(const bad of ['https://evil.io/a.png','javascript:alert(1)','data:image/svg+xml,x','//evil.io/a.png',"shots/a.png'); x:url(",'http://raw.githubusercontent.com/studiomurda09-dotcom/a.png','https://raw.githubusercontent.com/other/a.png']) assert.equal(run(`safeSrc(${JSON.stringify(bad)})`),'',bad);
 assert.equal(run('safeSrc(undefined)'),'');
 assert.equal(run('safeColor("#4fd08f")'),'#4fd08f');
 assert.equal(run('safeColor("red;background:url(x)")'),'var(--accent)');
 assert.equal(run(`normalize({apps:[{id:'ok'},{id:'x" onload="'},{id:5},null]}).apps.length`),1);
});

test('CSP включена и не разрешает чужие и встроенные скрипты',()=>{
 const conf=JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src-tauri','tauri.conf.json'),'utf8'));
 const {csp}=conf.app.security;
 assert.equal(csp['script-src'],"'self'");
 assert.equal(csp['default-src'],"'self'");
 assert.ok(!/<script(?![^>]*\ssrc=)|\son\w+=/i.test(h.read('index.html')),'в index.html нет встроенных скриптов');
});

test('своя картинка фона: принимается только картинка из настроек',()=>{
 assert.equal(h.load({store:{bgImage:'data:image/jpeg;base64,AAA='}}).css['--bg-image'],'url("data:image/jpeg;base64,AAA=")');
 assert.equal(h.load({store:{bgImage:'x"); background:url(https://evil.io/'}}).css['--bg-image'],'none');
 assert.equal(h.load().css['--bg-image'],'none');
});
