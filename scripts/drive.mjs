// Drive the running app through its own IPC bridge (window.gpt).
import { connectPage } from './cdp-lib.mjs'

const PORT = Number(process.argv[2] ?? 9222)
const action = process.argv[3]
const arg = process.argv[4]

const scripts = {
  catalog: `(async()=>JSON.stringify((await window.gpt.engines.catalog()).slice(0,4)))()`,
  engines: `(async()=>JSON.stringify(await window.gpt.engines.list()))()`,
  download: `(async()=>JSON.stringify(await window.gpt.engines.download('joe','${arg}')))()`,
  createProfile: `(async()=>{
    const p = await window.gpt.profiles.create({name:'Test US',engine:'joe',platform:'windows'});
    return JSON.stringify({id:p.id,ua:p.fingerprint.userAgent,cores:p.fingerprint.hardwareConcurrency,tz:p.fingerprint.timezone});
  })()`,
  listProfiles: `(async()=>JSON.stringify((await window.gpt.profiles.list()).map(x=>({id:x.id,name:x.name,status:x.status}))))()`,
  importProxy: `(async()=>JSON.stringify(await window.gpt.proxies.import('1.2.3.4:8080:user:pass\\nsocks5://a:b@5.6.7.8:1080\\nnot-a-proxy')))()`,
  listProxies: `(async()=>JSON.stringify(await window.gpt.proxies.list()))()`,
  launch: `(async()=>{try{return JSON.stringify(await window.gpt.profiles.launch('${arg}'))}catch(e){return 'ERR '+e.message}})()`,
  stop: `(async()=>{try{return JSON.stringify(await window.gpt.profiles.stop('${arg}'))}catch(e){return 'ERR '+e.message}})()`,
  hist: `(async()=>{const h=await window.gpt.history.query({limit:30});return JSON.stringify({total:h.total,items:h.items.map(i=>({u:i.url,h:i.hidden,t:i.resourceType}))})})()`,
  settings: `(async()=>JSON.stringify(await window.gpt.app.settings()))()`,
  stats: `(async()=>JSON.stringify(await window.gpt.app.stats()))()`,
  ext: `(async()=>{const e=await window.gpt.extensions.list();return JSON.stringify({n:e.length,first:e.slice(0,3).map(x=>x.name)})})()`,
  installExt: `(async()=>{try{const r=await window.gpt.extensions.installLibrary('eimadpbcbfnmbkopoojfekhnkhdbieeh','chrome');return JSON.stringify({ok:true,name:r.name,v:r.version})}catch(e){return 'ERR '+e.message}})()`,
  checkProxy: `(async()=>{const l=await window.gpt.proxies.list();if(!l.length)return 'none';return JSON.stringify(await window.gpt.proxies.check(l[0].id))})()`,
  regen: `(async()=>{const l=await window.gpt.profiles.list();const r=await window.gpt.profiles.regenerate(l[0].id,'macos');return JSON.stringify({ua:r.fingerprint.userAgent,plat:r.fingerprint.platform,touch:r.fingerprint.touchScreen,dpr:r.fingerprint.devicePixelRatio})})()`,
  platforms: `(async()=>JSON.stringify(await window.gpt.fingerprint.platforms()))()`,
  license: `(async()=>JSON.stringify(await window.gpt.app.verifyLicense('garbage.key')))()`
}

const expr = scripts[action]
if (!expr) {
  console.error('unknown action:', action, '| available:', Object.keys(scripts).join(', '))
  process.exit(1)
}

const client = await connectPage(PORT)
await client.send('Runtime.enable')
try {
  console.log(await client.evaluate(expr))
} catch (err) {
  console.error('EXCEPTION', err.message)
}
if (client.logs.length) console.error('LOGS:\n' + client.logs.join('\n'))
client.close()
process.exit(0)
