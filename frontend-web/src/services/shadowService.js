import { supabase } from '../lib/supabase.js'
import { calculatePeriodBalance } from '../lib/balanceData.js'
import { makeProjection, shiftDay } from '../lib/projectionData.js'
import { makeShadowRecord, evaluateShadow, summarizeShadow } from '../lib/shadowForecast.js'
async function requireOwner(){if(!supabase)throw new Error('Supabase no está configurado.');const {data,error}=await supabase.auth.getUser();if(error||!data?.user)throw new Error('Inicia sesión.');return data.user.id}



export async function prepareShadowForecast(timezone){
  const userId=await requireOwner()
  const paused=await supabase.from('progress_profiles').select('estimates_paused').eq('user_id',userId).maybeSingle()
  if(paused.error)throw paused.error
  if(paused.data?.estimates_paused)throw new Error('Suspendiste las estimaciones en Mi progreso.')
  const {data,error}=await supabase.rpc('get_projection_data',{p_timezone:timezone})
  if(error)throw error
  const fields=['weights','meals','sessions','annotations','statuses','estimates']
  if(!data||!Array.isArray(data.windows)||data.windows.length!==3||data.windows.some(w=>!w||fields.some(f=>!Array.isArray(w[f]))))throw new Error('La respuesta de proyección está incompleta.')
  const now=Date.now(),asOf=data.asOf
  const weights=[...new Map(data.windows.flatMap(w=>w.weights).map(w=>[w.id,w])).values()]
  const rows=data.windows.flatMap((w,i)=>calculatePeriodBalance(w,shiftDay(asOf,-83+i*28),shiftDay(asOf,-56+i*28),timezone,now).rows)
  const history=Array.isArray(data.history)?data.history:[],restartOn=data.restartOn??null
  const previous=history.find(row=>!restartOn||row.as_of>=restartOn)??null
  const snapshot=makeProjection({weights,balance:{rows},asOf,timezone,goal:data.goal,previous,restartOn,now})
  const w2=data.windows[2]
  return makeShadowRecord({snapshot,balanceRows:rows,weights,profile:w2.profile,birthDate:w2.birthDate,timezone})
}
export async function saveShadowForecast(record,operationId){
  await requireOwner()
  if(!record?.version||!operationId)throw new Error('Falta el registro o el identificador de emisión.')
  const {data,error}=await supabase.rpc('save_shadow_forecast',{p_record:record,p_operation:operationId})
  if(error)throw error
  return data
}

export async function getShadowEvaluation(timezone){
  await requireOwner()
  const {data,error}=await supabase.rpc('get_shadow_forecasts',{p_timezone:timezone})
  if(error)throw error
  if(!Array.isArray(data))throw new Error('La respuesta del modo sombra está incompleta.')
  const proj=await supabase.rpc('get_projection_data',{p_timezone:timezone})
  if(proj.error)throw proj.error
  const weights=[...new Map((proj.data?.windows||[]).flatMap(w=>w.weights||[]).map(w=>[w.id,w])).values()]
  const rows=data.map(r=>({...r,record:r.record}))
  const evaluation=evaluateShadow(rows,weights,timezone,proj.data.asOf)
  return {rows,evaluation,summary:summarizeShadow(evaluation)}
}
