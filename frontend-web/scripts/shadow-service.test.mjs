import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
let logged=true,paused=false,calls=[]
globalThis.__shadowTest={auth:{getUser:async()=>({data:{user:logged?{id:'owner'}:null}})},
  from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{estimates_paused:paused},error:null})})})}),
  rpc:async(name,args)=>{calls.push({name,args});if(name==='save_shadow_forecast')return{data:'id',error:null};if(name==='get_shadow_forecasts')return{data:[],error:null}
    return{data:{asOf:'2020-03-24',windows:[{weights:[],meals:[],sessions:[],annotations:[],statuses:[],estimates:[]},{weights:[],meals:[],sessions:[],annotations:[],statuses:[],estimates:[]},{weights:[],meals:[],sessions:[],annotations:[],statuses:[],estimates:[]}],history:[]},error:null}}}
let source=await readFile(new URL('../src/services/shadowService.js',import.meta.url),'utf8')
source=source.replace("import { supabase } from '../lib/supabase.js'",'const supabase=globalThis.__shadowTest')
for(const m of ['balanceData','projectionData','shadowForecast'])source=source.replace(`'../lib/${m}.js'`,JSON.stringify(new URL(`../src/lib/${m}.js`,import.meta.url).href))
const s=await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
const r=await s.prepareShadowForecast('UTC');assert.equal(r.ready,false,'Sin datos no emite')
paused=true;const n=calls.length;await assert.rejects(s.prepareShadowForecast('UTC'),/Suspendiste/);assert.equal(calls.length,n,'La pausa no consulta datos');paused=false
await assert.rejects(s.saveShadowForecast({},'op'),/Falta/)
assert.equal(await s.saveShadowForecast({version:'shadow-v1'},'op'),'id')
assert.deepEqual(calls.at(-1),{name:'save_shadow_forecast',args:{p_record:{version:'shadow-v1'},p_operation:'op'}})
const ev=await s.getShadowEvaluation('UTC');assert.equal(ev.summary.count,0)
logged=false;await assert.rejects(s.getShadowEvaluation('UTC'),/Inicia sesión/)
console.log('OK: servicio de sombra: pausa, sesión, guardado por RPC y evaluación vacía.')
