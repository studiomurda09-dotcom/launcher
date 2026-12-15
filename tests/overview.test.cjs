
const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const root=require('node:path').join(__dirname, '..', 'ui')+require('node:path').sep;
const source=fs.readFileSync(root+'app.js','utf8').replace(/\nstart\(\);\s*$/,'');
const nodes=new Map();
const el=(s)=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',hidden:false,addEventListener(){},getContext(){return {clearRect(){}}},classList:{toggle(){},add(){},remove(){}},querySelector(){return null}});return nodes.get(s)};
const state=vm.createContext({window:{},document:{documentElement:{style:{setProperty(){}}},querySelector:el,querySelectorAll:()=>[],addEventListener(){}},location:{hash:'#overview'},innerWidth:0,innerHeight:0,localStorage:{getItem(){return '0'}},requestAnimationFrame(){},addEventListener(){},renderIcons(){},icon:()=>'',console});
vm.runInContext(source,state);
const catalog=JSON.parse(fs.readFileSync(root+'apps.json','utf8'));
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
 vm.runInContext('CATALOG=fixture; INSTALLED=installed; route(); renderApp("wallpaper")',state);
 const html=el('#feature').innerHTML;
 assert.equal(html.includes('campaign-app'),campaign,name);
 assert.ok(html.includes(expected),name);
 assert.ok(html.includes(version),name);
 assert.ok(!html.includes('<b>тест</b>'),name);
 assert.equal(el('#page-app').innerHTML.includes('ch-new'),name!=='stale notes',name);
 console.log('PASS '+name);
}
state.fixture={apps:[],news:[]};vm.runInContext('CATALOG=fixture; route()',state);assert.equal(el('#feature').hidden,true);console.log('PASS empty catalogue');
