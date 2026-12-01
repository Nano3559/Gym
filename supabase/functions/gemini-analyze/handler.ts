









export function corsHeadersFor(request: Request, env: { get(name: string): string | undefined }) {
  const allowed = (env.get('APP_ORIGINS') || '').split(',').map((o) => o.trim()).filter(Boolean)
  const origin = request.headers.get('Origin') || ''
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
  if (origin && allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models'
export const DEFAULT_MODEL = 'gemini-2.5-flash'
export const MODEL_TIMEOUT_MS = 45_000
export const RETRY_DELAY_MS = 1_200
export const MAX_OUTPUT_TOKENS = 1_200

export const MAX_BASE64_CHARS = 4_000_000
export const MAX_BODY_BYTES = 4_500_000
export const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp']


export const DEFAULT_LIMIT_PER_MINUTE = 5
export const DEFAULT_LIMIT_PER_DAY = 20
export const DEFAULT_LIMIT_GLOBAL_PER_DAY = 2_000



export const TASKS = {
  nutrition: `Analiza esta imagen de comida como nutricionista. Devuelve únicamente JSON válido, sin markdown, con esta forma exacta:
{
  "alimento": "nombre breve del plato o alimento",
  "descripcion": "descripción corta del plato y sus ingredientes principales",
  "calorias": 0,
  "proteinas_g": 0,
  "carbohidratos_g": 0,
  "grasas_g": 0,
  "es_comida": true
}
Estima los valores nutricionales de toda la porción visible. Usa números enteros aproximados. Si la imagen no muestra comida, establece "es_comida" en false y deja los valores en 0.`,
  'food-detail': `Analiza esta imagen de comida como nutricionista. Devuelve únicamente JSON válido, sin markdown, con esta forma exacta:
{
  "dishName": "nombre breve del plato",
  "calories": 0,
  "confidence": "alta|media|baja",
  "serving": "porción estimada",
  "items": [{ "name": "alimento", "portion": "cantidad estimada", "calories": 0 }],
  "notes": "suposiciones importantes y cómo mejorar la precisión"
}
Estima las calorías de toda la porción visible. No inventes precisión: usa números enteros aproximados y explica en notes los ingredientes o cantidades que no puedan verse.`,
} as const

export type TaskName = keyof typeof TASKS

export interface AuthenticatedUser {
  id: string
  gymRole?: string | null
  
  emailConfirmed?: boolean
}

export interface QuotaResult {
  allowed: boolean
  retryAfterSeconds: number
}

export interface Deps {
  env: { get(name: string): string | undefined }
  fetch: typeof fetch
  
  getUser(authorization: string): Promise<AuthenticatedUser | null>
  
  
  consumeQuota(
    userId: string,
    limits: { perMinute: number; perDay: number; globalPerDay: number },
  ): Promise<QuotaResult>
  sleep?(ms: number): Promise<void>
  log?(message: string): void
}

function json(status: number, body: Record<string, unknown>, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  })
}

function positiveInt(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}



export function modelChain(configured: string | undefined): string[] {
  const candidates = [configured?.trim(), DEFAULT_MODEL]
  const valid = candidates.filter((name): name is string => Boolean(name) && /^[a-z0-9][a-z0-9.-]{1,60}$/i.test(name as string))
  return [...new Set(valid)]
}



export function parseJsonResponse(text: string) {
  const cleanText = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    return JSON.parse(cleanText)
  } catch {
    const start = cleanText.indexOf('{')
    const end = cleanText.lastIndexOf('}')
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleanText.slice(start, end + 1))
      } catch {
        
      }
    }
    throw new Error('invalid_json')
  }
}

function isRetryable(status: number, message: string) {
  return (
    status === 429 ||
    status === 500 ||
    status === 503 ||
    /high demand|overloaded|rate limit|resource exhausted|unavailable/i.test(message)
  )
}

interface ModelResult {
  ok: boolean
  data?: unknown
  retryable?: boolean
  detail?: string
}

async function requestModel(
  deps: Deps,
  apiKey: string,
  model: string,
  task: TaskName,
  image: string,
  mimeType: string,
  clientSignal: AbortSignal,
): Promise<ModelResult> {
  const timeout = AbortSignal.timeout(MODEL_TIMEOUT_MS)
  const signal = AbortSignal.any([clientSignal, timeout])
  try {
    const response = await deps.fetch(`${GEMINI_ENDPOINT}/${model}:generateContent`, {
      method: 'POST',
      
      
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: TASKS[task] }, { inlineData: { mimeType, data: image } }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          
          
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    })

    if (!response.ok) {
      let message = `HTTP ${response.status}`
      try {
        const body = await response.json()
        message = body?.error?.message || message
      } catch {
        
      }
      return { ok: false, retryable: isRetryable(response.status, message), detail: `${model}: ${message}` }
    }

    const body = await response.json()
    const text = body?.candidates?.[0]?.content?.parts?.[0]?.text
    if (!text) return { ok: false, retryable: false, detail: `${model}: respuesta vacía` }
    try {
      return { ok: true, data: parseJsonResponse(text) }
    } catch {
      return { ok: false, retryable: true, detail: `${model}: JSON no interpretable` }
    }
  } catch (error) {
    if (clientSignal.aborted) throw error
    const reason = timeout.aborted ? `tardó más de ${MODEL_TIMEOUT_MS / 1000} s` : (error as Error).message
    return { ok: false, retryable: true, detail: `${model}: ${reason}` }
  }
}

export async function handleRequest(request: Request, deps: Deps): Promise<Response> {
  const log = deps.log ?? ((message: string) => console.error(message))
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const cors = corsHeadersFor(request, deps.env)
  const reply = (status: number, body: Record<string, unknown>, extraHeaders: Record<string, string> = {}) =>
    json(status, body, { ...cors, ...extraHeaders })

  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (request.method !== 'POST') return reply(405, { code: 'method_not_allowed', error: 'Método no permitido.' })

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return reply(401, { code: 'unauthorized', error: 'Inicia sesión para usar el análisis de comidas.' })
  }

  const apiKey = deps.env.get('GEMINI_API_KEY')
  if (!apiKey) {
    log('gemini-analyze: falta el secreto GEMINI_API_KEY')
    return reply(503, { code: 'not_configured', error: 'El análisis no está disponible en este momento.' })
  }

  let user: AuthenticatedUser | null
  try {
    user = await deps.getUser(authorization)
  } catch (error) {
    log(`gemini-analyze: no se pudo validar la sesión: ${(error as Error).message}`)
    return reply(500, { code: 'internal', error: 'No se pudo validar la sesión.' })
  }
  if (!user?.id) return reply(401, { code: 'unauthorized', error: 'Tu sesión no es válida. Vuelve a iniciar sesión.' })
  if (user.gymRole === 'disabled') {
    return reply(403, { code: 'forbidden', error: 'Esta cuenta está desactivada.' })
  }
  if (user.emailConfirmed === false) {
    return reply(403, { code: 'email_unconfirmed', error: 'Confirma tu correo electrónico para usar el análisis de comidas.' })
  }

  const declaredLength = Number(request.headers.get('Content-Length') || 0)
  if (declaredLength > MAX_BODY_BYTES) return reply(413, { code: 'too_large', error: 'La imagen es demasiado grande.' })
  let raw: string
  try {
    raw = await request.text()
  } catch {
    return reply(400, { code: 'bad_request', error: 'Solicitud no válida.' })
  }
  if (raw.length > MAX_BODY_BYTES) return reply(413, { code: 'too_large', error: 'La imagen es demasiado grande.' })

  let body: { task?: unknown; image?: unknown; mimeType?: unknown }
  try {
    body = JSON.parse(raw)
  } catch {
    return reply(400, { code: 'bad_request', error: 'Solicitud no válida.' })
  }
  const task = body.task
  const image = body.image
  const mimeType = body.mimeType
  if (typeof task !== 'string' || !Object.hasOwn(TASKS, task)) {
    return reply(400, { code: 'bad_request', error: 'Tipo de análisis no válido.' })
  }
  if (typeof mimeType !== 'string' || !ALLOWED_MIME_TYPES.includes(mimeType)) {
    return reply(400, { code: 'bad_request', error: 'Formato de imagen no admitido.' })
  }
  if (typeof image !== 'string' || image.length < 100 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
    return reply(400, { code: 'bad_request', error: 'La imagen no es válida.' })
  }
  if (image.length > MAX_BASE64_CHARS) return reply(413, { code: 'too_large', error: 'La imagen es demasiado grande.' })

  let quota: QuotaResult
  try {
    quota = await deps.consumeQuota(user.id, {
      perMinute: positiveInt(deps.env.get('GEMINI_LIMIT_PER_MINUTE'), DEFAULT_LIMIT_PER_MINUTE),
      perDay: positiveInt(deps.env.get('GEMINI_LIMIT_PER_DAY'), DEFAULT_LIMIT_PER_DAY),
      globalPerDay: positiveInt(deps.env.get('GEMINI_LIMIT_GLOBAL_PER_DAY'), DEFAULT_LIMIT_GLOBAL_PER_DAY),
    })
  } catch (error) {
    
    log(`gemini-analyze: error de cuota: ${(error as Error).message}`)
    return reply(500, { code: 'internal', error: 'No se pudo verificar tu límite de uso. Intenta de nuevo.' })
  }
  if (!quota.allowed) {
    const wait = Math.max(1, Math.ceil(quota.retryAfterSeconds))
    return reply(
      429,
      { code: 'rate_limited', retryAfterSeconds: wait, error: `Alcanzaste el límite de análisis. Intenta de nuevo en ${wait} s.` },
      { 'Retry-After': String(wait) },
    )
  }

  const models = modelChain(deps.env.get('GEMINI_MODEL'))
  let sawRetryable = false
  for (const model of models) {
    let result: ModelResult
    try {
      result = await requestModel(deps, apiKey, model, task as TaskName, image, mimeType, request.signal)
    } catch {
      
      return reply(499, { code: 'cancelled', error: 'Análisis cancelado.' })
    }
    if (result.ok) return reply(200, { data: result.data })
    log(`gemini-analyze: ${result.detail}`)
    if (result.retryable) sawRetryable = true
    if (!result.retryable) break
    if (model !== models.at(-1)) await sleep(RETRY_DELAY_MS)
  }

  
  if (sawRetryable) {
    return reply(503, { code: 'busy', error: 'El servicio de análisis está saturado. Intenta de nuevo en unos segundos.' })
  }
  return reply(502, { code: 'upstream', error: 'No se pudo analizar la imagen.' })
}
