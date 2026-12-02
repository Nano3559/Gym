// Levanta Grafana en Windows sin Docker.
//
// Uso: node grafana/start-local.mjs
//
// El binario se descarga una sola vez a %TEMP%/opencode y se ejecuta en segundo
// plano. Las credenciales se leen de grafana/.env (ignorado por Git) y nunca se
// imprimen en pantalla.

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const envPath = path.join(scriptDir, '.env')
const tempRoot = path.join(os.tmpdir(), 'opencode')
const runtimeDir = process.env.GRAFANA_RUNTIME || path.join(tempRoot, 'grafana-runtime')
const zipPath = path.join(tempRoot, 'grafana-11.6.0.windows-amd64.zip')
const zipUrl = 'https://dl.grafana.com/oss/release/grafana-11.6.0.windows-amd64.zip'
const pidPath = path.join(runtimeDir, 'grafana.pid')
const logPath = path.join(runtimeDir, 'grafana.log')
const healthUrl = 'http://127.0.0.1:3000/api/health'

function readDotEnv(file) {
  if (!existsSync(file)) {
    throw new Error(`Falta ${file}. Copia los valores de grafana/.env.example a grafana/.env.`)
  }
  const values = {}
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const index = trimmed.indexOf('=')
    if (index === -1) continue
    values[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim()
  }
  return values
}

function findExecutable(root) {
  if (!existsSync(root)) return null
  const stack = [root]
  while (stack.length) {
    const current = stack.pop()
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.name.toLowerCase() === 'grafana-server.exe') return full
    }
  }
  return null
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: false })
  if (result.status !== 0) throw new Error(`Falló: ${command} ${args.join(' ')}`)
}

async function waitForGrafana(timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(healthUrl)
      if (response.ok) return await response.json()
    } catch {
      // Todavía está arrancando.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error(`Grafana no respondió en ${healthUrl} tras ${timeoutMs / 1000} s. Revisa ${logPath}`)
}

const dotenv = readDotEnv(envPath)
mkdirSync(tempRoot, { recursive: true })
mkdirSync(runtimeDir, { recursive: true })
mkdirSync(path.join(runtimeDir, 'data'), { recursive: true })

let executable = findExecutable(runtimeDir)
if (!executable) {
  if (!existsSync(zipPath)) {
    console.log('Descargando Grafana 11.6.0 (una sola vez)...')
    run('curl.exe', ['-L', '--fail', '--silent', '--show-error', '-o', zipPath, zipUrl])
  }
  console.log('Extrayendo Grafana...')
  run('tar.exe', ['-xf', zipPath, '-C', runtimeDir])
  executable = findExecutable(runtimeDir)
}
if (!executable) throw new Error('No se encontró grafana-server.exe tras la extracción.')

const childEnv = {
  ...process.env,
  ...dotenv,
  GF_PATHS_DATA: path.join(runtimeDir, 'data'),
  GF_PATHS_PROVISIONING: path.join(scriptDir, 'provisioning'),
  GRAFANA_DASHBOARDS_PATH: path.join(scriptDir, 'dashboards'),
  GF_SERVER_HTTP_PORT: '3000',
  GF_SECURITY_ALLOW_EMBEDDING: 'true',
  GF_AUTH_ANONYMOUS_ENABLED: 'true',
  GF_AUTH_ANONYMOUS_ORG_ROLE: 'Viewer',
  GF_USERS_ALLOW_SIGN_UP: 'false',
  GF_ANALYTICS_REPORTING_ENABLED: 'false',
  GF_ANALYTICS_CHECK_FOR_UPDATES: 'false',
}

// --foreground mantiene el proceso unido a la terminal. Útil en sesiones
// donde el proceso en segundo plano podría terminarse al cerrar el shell.
const foreground = process.argv.includes('--foreground')
const log = openSync(logPath, 'a')
const child = spawn(executable, [], {
  cwd: path.dirname(path.dirname(executable)),
  env: childEnv,
  detached: !foreground,
  stdio: foreground ? 'inherit' : ['ignore', log, log],
})
writeFileSync(pidPath, String(child.pid))

if (foreground) {
  console.log(`Grafana en primer plano en http://127.0.0.1:3000 (PID ${child.pid})`)
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
} else {
  child.unref()
  const health = await waitForGrafana()
  console.log(`Grafana listo en http://127.0.0.1:3000 (PID ${child.pid}, estado: ${health.database ?? 'ok'})`)
  console.log(`Logs: ${logPath}`)
}
