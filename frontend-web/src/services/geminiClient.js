import { optimizeImageSource } from '../lib/imageOptimize.js'
import { supabase, isSupabaseConfigured } from '../lib/supabase.js'








export const GEMINI_FUNCTION = 'gemini-analyze'

export const REQUEST_TIMEOUT_MS = 100_000
export const MAX_IMAGE_SIZE = 10 * 1024 * 1024



export function isGeminiConfigured() {
  return isSupabaseConfigured
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'))
    reader.readAsDataURL(blob)
  })
}

export function friendlyMessage(message, serviceName = 'El servicio') {
  if (/tardó más de|timeout/i.test(message)) {
    return `${serviceName} no respondió a tiempo. Intenta de nuevo en unos segundos.`
  }
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return 'No se pudo conectar con el servicio de análisis. Revisa tu conexión a internet.'
  }
  return message
}

async function readFunctionError(response, serviceName) {
  let body = null
  try {
    body = await response.json()
  } catch {
    
  }
  switch (body?.code) {
    case 'rate_limited':
      return body.error || 'Alcanzaste el límite de análisis. Intenta de nuevo en unos minutos.'
    case 'busy':
      return `${serviceName} está saturado en este momento. Intenta de nuevo en unos segundos.`
    case 'unauthorized':
      return 'Inicia sesión para usar el análisis de comidas.'
    case 'not_configured':
      return 'El análisis no está disponible en este momento.'
    default:
      return body?.error || 'No se pudo analizar la imagen.'
  }
}




export async function analyzeImageWithGemini(file, { task, serviceName = 'El servicio', signal, maxEdge = 1024, quality = 0.72 } = {}) {
  if (!file?.type.startsWith('image/')) {
    throw new Error('Selecciona una imagen válida.')
  }
  if (file.size > MAX_IMAGE_SIZE) {
    throw new Error('La imagen debe pesar menos de 10 MB.')
  }
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('El análisis no está disponible: Supabase no está configurado.')
  }

  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData?.session?.access_token
  if (!accessToken) throw new Error('Inicia sesión para usar el análisis de comidas.')

  
  
  const optimizedBlob = await optimizeImageSource(file, { maxEdge, quality })
  if (!optimizedBlob) throw new Error('No se pudo optimizar la imagen.')
  const base64Image = await blobToBase64(optimizedBlob)
  const mimeType = optimizedBlob.type || 'image/jpeg'

  const controller = new AbortController()
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, REQUEST_TIMEOUT_MS)

  try {
    const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${GEMINI_FUNCTION}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      },
      body: JSON.stringify({ task, image: base64Image, mimeType }),
    })
    if (!response.ok) throw new Error(await readFunctionError(response, serviceName))
    const payload = await response.json()
    if (!payload?.data) throw new Error('El servicio devolvió una respuesta que no se pudo interpretar.')
    return payload.data
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Análisis cancelado', 'AbortError')
    if (timedOut) throw new Error(friendlyMessage('tardó más de', serviceName))
    throw new Error(friendlyMessage(error.message, serviceName))
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}
