const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const h=require('./harness.cjs');
const RU=/[а-яё]/i;

test('у каждой надписи есть английский перевод',()=>{
 const {run}=h.load();
 const has=(s)=>run(`${JSON.stringify(s)} in EN`);
 const app=h.read('app.js').replace(/^\s*(\/\/|\/\*\*).*$|\s\/\/ .*$/gm,'');
 const strings=[...app.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map((m)=>m[1]).filter((s)=>RU.test(s));
 assert.ok(strings.length>80);
 // Вне кавычек русского текста в коде нет — значит, мимо t() ничего не прошло
 assert.ok(!RU.test(app.replace(/'((?:[^'\\\n]|\\.)*)'/g,'')),app.replace(/'((?:[^'\\\n]|\\.)*)'/g,'').match(/.*[а-яё].*/i)?.[0]);
 const html=h.read('index.html').replace(/<!--[\s\S]*?-->|<title>.*<\/title>/g,'');
 for(const m of html.matchAll(/>([^<]+)<|(?:placeholder|title)="([^"]+)"/g)) if(RU.test(m[1]||m[2])) strings.push((m[1]||m[2]).trim());
 // Ошибки lib.rs: целиком или до «: {подробность}»
 const rs=fs.readFileSync(path.join(__dirname,'..','src-tauri','src','lib.rs'),'utf8').split('#[cfg(test)]')[0];
 for(const m of rs.matchAll(/(?:Err|format!|ok_or_else\(\|\| |map_err\(\|_\| )\(?"([^"]*[а-яё][^"]*)"/gi)) strings.push(m[1].split(': {')[0]);
 assert.deepEqual([...new Set(strings)].filter((s)=>!has(s)),[]);
});

test('каталог переведён целиком, места для значений сохранены',()=>{
 const c=h.catalog(), {run}=h.load();
 const need=(o,...keys)=>keys.forEach((k)=>{ if(RU.test(JSON.stringify(o[k]))) assert.ok(o[k+'_en']?.length&&!RU.test(JSON.stringify(o[k+'_en']).replace('.рф','')),`${k}: ${JSON.stringify(o[k])}`); });
 for(const a of c.apps){ need(a,'short','description'); for(const e of a.changelog){ need(e,'title','items'); assert.equal(e.items_en.length,e.items.length); } }
 c.news.forEach((n)=>need(n,'title','text')); need(c.campaign,'title','text');
 for(const [ru,en] of Object.entries(run('EN'))) assert.deepEqual((en.match(/\{\d\}/g)||[]).sort(),(ru.match(/\{\d\}/g)||[]).sort(),ru);
});

test('язык: как в системе, выбранный, смена на ходу',()=>{
 const lang=(store,system)=>h.load({store,lang:system}).run('LANG');
 assert.equal(lang({},'ru-RU'),'ru'); assert.equal(lang({},'uk'),'ru'); assert.equal(lang({},'de-DE'),'en');
 assert.equal(lang({lang:'en'},'ru-RU'),'en'); assert.equal(lang({lang:'ru'},'en-US'),'ru'); assert.equal(lang({lang:'мусор'},'en-US'),'en');
 const app=h.load({store:{lang:'en'}});
 app.ctx.fixture=h.catalog(); app.run('CATALOG=normalize(fixture); renderGrid(); renderOverview(); renderApp("clean")');
 for(const s of ['#grid','#news','#page-app']) assert.ok(!RU.test(app.el(s).innerHTML.replace('.рф','')),s+': '+app.el(s).innerHTML.match(/.{30}[а-яё].{30}/i)?.[0]);
 assert.ok(app.el('#news').innerHTML.includes('December 15'));
 app.run('setLang("ru")');
 assert.ok(app.el('#grid').innerHTML.includes('Безопасная')||app.el('#grid').innerHTML.includes('СКОРО'));
 assert.equal(app.store.lang,'ru');
 assert.equal(app.run('LANG="en"; errText("Обрыв загрузки: timed out")'),'Download interrupted: timed out');
});

test('старый каталог без английских полей и с дырами открывается',()=>{
 const app=h.load({store:{lang:'en'}});
 app.ctx.fixture={schema:1,apps:[{id:'proryv',name:'Proryv',short:'Обход',description:'Текст',changelog:[{v:'0.4.7',title:'Правки'},null]},{id:'bare'}],news:[{title:'Новость',text:'Текст',date:'1 мая'},null,{app:'nope'}]};
 app.run('CATALOG=normalize(fixture); renderGrid(); renderOverview(); renderApp("proryv"); renderApp("bare")');
 assert.ok(app.el('#news').innerHTML.includes('Новость'));
 for(const bad of [null,{},{apps:5,news:'x'}]){ app.ctx.fixture=bad; app.run('CATALOG=normalize(fixture); renderGrid(); renderOverview()'); }
});

test('описание обновления лаунчера: своя часть для каждого языка',()=>{
 const notes='### Proryv Launcher 0.2.0\n\n- Русский\n\n### English\n\n- English text';
 const get=(lang,n)=>{const a=h.load({store:{lang}});a.ctx.n=n;return a.run('notesHtml(n)')};
 assert.equal(get('ru',notes),'<br>- Русский'); assert.equal(get('en',notes),'<br>- English text');
 assert.equal(get('en','- Только русский'),'<br>- Только русский'); assert.equal(get('en',null),'');
});
