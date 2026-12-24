// Запускает настоящие ui/i18n.js и ui/app.js без браузера: вместо страницы — заглушки, вместо lib.rs — tauri.
const vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const root=path.join(__dirname,'..','ui');
const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
exports.read=read;
exports.catalog=()=>JSON.parse(read('apps.json'));

/** store — localStorage; invoke — ответы lib.rs; lang — язык системы. */
exports.load=({store={},invoke=null,lang='ru-RU'}={})=>{
 const nodes=new Map(), listeners={}, events={}, frames=[], css={};
 const node=()=>({innerHTML:'',textContent:'',hidden:false,dataset:{},childNodes:[],addEventListener(){},getContext:()=>new Proxy({},{get:()=>()=>{}}),
  classList:{list:new Set(),toggle(){},add(c){this.list.add(c)},remove(c){this.list.delete(c)},contains(c){return this.list.has(c)}},querySelector:()=>null,remove(){}});
 const el=(s)=>{if(s==='.toast')return null;if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)};
 const toasts=[];
 const document={hidden:false,documentElement:{lang:'',style:{setProperty:(k,v)=>{css[k]=v}}},body:{childNodes:[],insertAdjacentHTML:(_,h)=>toasts.push(h)},
  querySelector:el,querySelectorAll:()=>[],addEventListener:(n,f)=>{(listeners[n]??=[]).push(f)},createElement:node};
 const tauri=invoke&&{core:{invoke:async(c,a)=>invoke(c,a)},app:{getVersion:async()=>'9.9.9'},event:{listen:(n,f)=>{events[n]=f}},window:{getCurrentWindow:()=>({close(){},minimize(){}})}};
 const ctx=vm.createContext({window:{__TAURI__:tauri||undefined},document,navigator:{language:lang},location:{hash:'#apps'},innerWidth:90,innerHeight:90,
  localStorage:{getItem:(k)=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)},removeItem:(k)=>{delete store[k]}},
  requestAnimationFrame:(f)=>frames.push(f),cancelAnimationFrame:(id)=>{frames[id-1]=null},addEventListener(){},renderIcons(){},icon:()=>'',
  SFX:{play(){},on:true,vol:60},setTimeout:()=>0,setInterval:()=>0,clearInterval(){},console});
 const run=(code)=>vm.runInContext(code,ctx);
 run(read('i18n.js'));
 run(read('app.js').replace(/\r?\nstart\(\);\s*$/,''));
 return {ctx,run,el,store,toasts,events,css,document,fire:(n)=>listeners[n].forEach((f)=>f({})),
  /** Сколько кадров ждут отрисовки. */ frames:()=>frames.filter(Boolean).length,
  /** Весь HTML, который интерфейс вставил в страницу. */ html:()=>[...nodes.values()].map((n)=>n.innerHTML).join('\n')+toasts.join('\n')};
};
