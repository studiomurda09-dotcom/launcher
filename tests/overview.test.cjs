
const assert=require('node:assert/strict');
const h=require('./harness.cjs');
const app=h.load(), el=app.el, state=app.ctx;
const run=(code)=>app.run(code);
const catalog=h.catalog();
const records=[
 ['matching update','0.1.2','0.1.1',{},true,'Есть обновление'],
 ['matching installed','0.1.2','0.1.2',{},true,'Установлено'],
 ['matching uninstalled','0.1.2',null,{},true,'Доступно к установке'],
 ['stale notes','0.1.3','0.1.2',{},false,'Описание для этой версии ещё не добавлено.'],
 ['missing hash','0.1.2',null,{hash:false},false,'ПОДРОБНЕЕ'],
 ['unreleased peer','0.1.2',null,{peer:true},false,'ПОДРОБНЕЕ'],
 ['offline','0.1.2',null,{offline:true},false,'ПОДРОБНЕЕ']
];
for(const [name,version,installed,o,campaign,expected] of records) {
 const c=structuredClone(catalog), app=c.apps.find(x=>x.id==='wallpaper');
 app.release={version,published:'2030-01-01',download:'https://example.invalid/a.exe',sha256:o.hash===false?'':'a'.repeat(64)};
 c.online=!o.offline; c.campaign={title:'Релиз <b>тест</b>',apps:[{id:'wallpaper',version:'v0.1.2'},...(o.peer?[{id:'clean',version:'0.5.0'}]:[])]};
 state.fixture=c;state.installed=installed?{wallpaper:{version:installed,exe:'fixture.exe'}}:{};
 run('CATALOG=normalize(fixture); INSTALLED=installed; location.hash="#overview"; route(); renderApp("wallpaper")');
 const html=el('#feature').innerHTML;
 assert.equal(html.includes('campaign-app'),campaign,name);
 assert.ok(html.includes(expected),name);
 assert.ok(html.includes(version),name);
 assert.ok(!html.includes('<b>тест</b>'),name);
 assert.equal(el('#page-app').innerHTML.includes('ch-new'),name!=='stale notes',name);
 console.log('PASS '+name);
}
state.fixture={apps:[],news:[]};run('CATALOG=normalize(fixture); route()');assert.equal(el('#feature').hidden,true);console.log('PASS empty catalogue');
