const test=require('node:test'), assert=require('node:assert/strict');
const h=require('./harness.cjs');

/** Четыре утилиты, у всех вышла версия 9.0.0. install(id) решает, чем кончится установка. */
function setup(install,store){
 const c=h.catalog(), have={}, log=[];
 for(const a of c.apps){ a.release={version:'9.0.0',download:'https://x/a.exe',sha256:'a'.repeat(64)}; have[a.id]={version:'0.1.0',exe:'a.exe'}; }
 c.online=true;
 let active=0;
 const app=h.load({store,invoke:async(cmd,args)=>{
  if(cmd==='catalog'||cmd==='catalog_saved') return structuredClone(c);
  if(cmd==='installed') return structuredClone(have);
  if(cmd==='check_self_update') return null;
  assert.equal(cmd,'install');
  assert.equal(++active,1,'два установщика одновременно');
  log.push([args.id,args.quiet]);
  try {
   const ok=await install(args.id,app);
   if(ok) have[args.id].version='9.0.0';
   return ok;
  } finally { active--; }
 }});
 return {app,log,have};
}

test('«Обновить всё»: сбой и отмена одной утилиты не останавливают остальные',async()=>{
 const {app,log}=setup(async(id)=>{ if(id==='clean') throw 'Обрыв загрузки: connection reset'; return id!=='soundpad'; });
 await app.run('start()');
 assert.ok(app.el('#bulk').innerHTML.includes('Доступно обновлений: 4'));
 await app.run('updateAll()');
 assert.deepEqual(log,[['proryv',true],['clean',true],['soundpad',true],['wallpaper',true]]);
 const html=app.el('#bulk').innerHTML;
 assert.ok(html.includes('Обновлено не всё'));
 assert.ok(html.includes('Обновлено: Proryv 9.0.0, Proryv Wallpaper 9.0.0'),html);
 assert.ok(html.includes('Не обновлено: Proryv Clean 9.0.0 — Обрыв загрузки: connection reset'));
 assert.ok(html.includes('Не обновлено: Proryv Soundpad 9.0.0 — Установщик закрыт раньше времени'));
 assert.equal(app.run('Object.keys(busy).length'),0);
 // «Повторить» берёт только то, что осталось
 log.length=0;
 await app.run('updateAll()');
 assert.deepEqual(log.map((x)=>x[0]),['clean','soundpad']);
});

test('«Обновить всё»: виден ход, повторный клик ничего не запускает, в конце — всё обновлено',async()=>{
 const seen=[];
 const {app,log}=setup(async(id,app)=>{
  app.events['install-progress']({payload:{id,pct:50,stage:'download'}});
  seen.push(app.el('#bulk').innerHTML);
  assert.ok(id==='wallpaper'||app.el('#grid').innerHTML.includes('В ОЧЕРЕДИ'));
  await app.run('updateAll()');
  return true;
 });
 await app.run('start()');
 await app.run('updateAll()');
 assert.equal(log.length,4);
 assert.ok(seen[0].includes('Обновляем 1 из 4: Proryv 9.0.0')&&seen[0].includes('ЗАГРУЗКА 50%'));
 const pct=seen.map((x)=>+x.match(/aria-valuenow="(\d+)"/)[1]);
 assert.deepEqual(pct,[...pct].sort((a,b)=>a-b),'общий ход только растёт');
 assert.ok(app.el('#bulk').innerHTML.includes('Всё обновлено'));
 app.run('bulk=null; renderBulk()');
 assert.equal(app.el('#bulk').hidden,true,'нечего обновлять — плашки нет');
 // Запоздавшее событие не оживляет законченную установку
 app.events['install-progress']({payload:{id:'clean',pct:1,stage:'download'}});
 assert.equal(app.run('Object.keys(busy).length'),0);
});

test('одиночная установка: отмена сразу снимает «Идёт установка»',async()=>{
 const {app,log}=setup(async()=>false);
 await app.run('start()');
 await app.run('install("clean")');
 assert.deepEqual(log,[['clean',false]]);
 assert.equal(app.run('Object.keys(busy).length'),0);
 assert.ok(app.toasts.at(-1).includes('Установщик закрыт раньше времени'));
});

test('сохранённые данные видны до ответа сети, сбой проверки их не портит',async()=>{
 const c=h.catalog();
 c.apps[0].release={version:'0.4.7'};
 let fail;
 const app=h.load({invoke:(cmd)=>cmd==='catalog_saved'?c:cmd==='installed'?{}:cmd==='catalog'?new Promise((_,r)=>{fail=r}):null});
 const done=app.run('start()');
 await new Promise((r)=>setImmediate(r));
 assert.ok(app.el('#scr-loading').classList.contains('hidden'));
 assert.ok(app.el('#grid').innerHTML.includes('0.4.7'));
 assert.equal(app.el('#sync').hidden,false);
 fail('нет сети'); await done;
 assert.equal(app.el('#sync').hidden,true);
 assert.ok(app.el('#grid').innerHTML.includes('0.4.7'));
});

test('дождь: кадры идут, только когда он включён и окно видно',()=>{
 const app=h.load({store:{rain:'1'},invoke:()=>null});
 assert.equal(app.frames(),1);
 app.document.hidden=true; app.fire('visibilitychange'); assert.equal(app.frames(),0,'окно скрыто');
 app.document.hidden=false; app.fire('visibilitychange'); assert.equal(app.frames(),1);
 app.fire('visibilitychange'); assert.equal(app.frames(),1,'второй цикл не запускается');
 app.events.minimized({payload:true}); assert.equal(app.frames(),0,'свёрнуто');
 app.events.minimized({payload:false}); assert.equal(app.frames(),1);
 app.run('rainOn=false; syncRain()'); assert.equal(app.frames(),0,'выключен');
 assert.equal(h.load({store:{rain:'0'}}).frames(),0,'старая настройка «дождь выключен» действует с запуска');
});
