const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const read=(f)=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

test('версия одна и та же везде, где записана, и описана в «что нового»',()=>{
 const {version}=JSON.parse(read('package.json')), lock=JSON.parse(read('package-lock.json'));
 assert.equal(lock.version,version); assert.equal(lock.packages[''].version,version);
 assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).version,version);
 assert.equal(read('src-tauri/Cargo.toml').match(/^version = "(.+)"/m)[1],version);
 assert.equal(read('src-tauri/Cargo.lock').match(/name = "launcher"\r?\nversion = "(.+)"/)[1],version);
 assert.ok(read('docs/whats-new.md').startsWith('### Proryv Launcher '+version));
});
