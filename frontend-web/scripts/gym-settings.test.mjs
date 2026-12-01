import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import React from 'react'
import { act, create } from 'react-test-renderer'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function mockSupabasePlugin() {
  return {
    name: 'mock-gym-settings-supabase',
    enforce: 'pre',
    resolveId(source) {
      if (source === '../../lib/supabase') return '\0mock-gym-settings-supabase'
      return null
    },
    load(id) {
      if (id !== '\0mock-gym-settings-supabase') return null
      return [
        'export const isSupabaseConfigured = true',
        'export const supabase = {',
        '  get auth() { return globalThis.__gymSettingsSupabase.auth },',
        '  from(...args) { return globalThis.__gymSettingsSupabase.from(...args) },',
        '}',
      ].join('\n')
    },
  }
}

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  appType: 'custom',
  plugins: [react(), mockSupabasePlugin()],
})

const { default: GymSettings } = await server.ssrLoadModule(
  '/src/components/admin/GymSettings.jsx',
)

after(async () => {
  await server.close()
  delete globalThis.__gymSettingsSupabase
})

function makeClient({ loadResult, updateResult } = {}) {
  const calls = []

  const client = {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: 'admin-1' } } },
        error: null,
      }),
    },
    from(table) {
      calls.push({ table })
      let mode = null
      let updateSelected = false

      const chain = {
        select(columns) {
          calls.push({ method: 'select', columns })
          if (mode === 'update') updateSelected = true
          return chain
        },
        update(payload) {
          mode = 'update'
          calls.push({ method: 'update', payload })
          return chain
        },
        eq(column, value) {
          calls.push({ method: 'eq', column, value })
          return chain
        },
        maybeSingle: async () => loadResult ?? { data: null, error: null },
        then(resolve, reject) {
          let result
          if (mode === 'update') {
            if (updateResult?.error) {
              result = { data: null, error: updateResult.error }
            } else if (!updateSelected) {
              // Comportamiento real de PostgREST/supabase-js: sin .select(),
              // un UPDATE correcto devuelve data: null.
              result = { data: null, error: null }
            } else {
              result = updateResult ?? { data: [{ id: true }], error: null }
            }
          } else {
            result = loadResult ?? { data: null, error: null }
          }
          return Promise.resolve(result).then(resolve, reject)
        },
      }

      return chain
    },
  }

  return { client, calls }
}

async function mount(client, toasts) {
  globalThis.__gymSettingsSupabase = client
  let root
  await act(async () => {
    root = create(React.createElement(GymSettings, {
      onToast: (message, type) => toasts.push({ message, type }),
    }))
  })
  return root
}

async function submit(root) {
  const form = root.root.findByType('form')
  await act(async () => {
    await form.props.onSubmit({ preventDefault() {} })
  })
}

const LOADED_SETTINGS = {
  data: {
    id: true,
    nombre: 'IronForge Gym',
    telefono: '',
    correo: '',
    direccion: '',
    horario: {},
    terminos_legales: '',
  },
  error: null,
}

test('GymSettings actualiza con select("id") y confirma el guardado', async () => {
  const toasts = []
  const { client, calls } = makeClient({
    loadResult: LOADED_SETTINGS,
    updateResult: { data: [{ id: true }], error: null },
  })

  const root = await mount(client, toasts)
  await submit(root)
  await act(async () => root.unmount())

  const update = calls.find((call) => call.method === 'update')
  assert.ok(update, 'debe ejecutar update')
  assert.equal(update.payload.nombre, 'IronForge Gym')
  assert.equal(typeof update.payload.updated_at, 'string')
  assert.ok(
    calls.some((call) => call.method === 'select' && call.columns === 'id'),
    'debe solicitar la fila actualizada con select("id")',
  )
  assert.deepEqual(toasts.at(-1), {
    message: 'Configuración global guardada.',
    type: undefined,
  })
})

test('GymSettings informa error si el update no devuelve filas', async () => {
  const toasts = []
  const { client, calls } = makeClient({
    loadResult: LOADED_SETTINGS,
    updateResult: { data: [], error: null },
  })

  const root = await mount(client, toasts)
  await submit(root)
  await act(async () => root.unmount())

  assert.ok(calls.some((call) => call.method === 'select' && call.columns === 'id'))
  assert.match(toasts.at(-1).message, /No se encontró la fila/)
  assert.equal(toasts.at(-1).type, 'error')
})

test('GymSettings informa el error de Supabase sin confirmar el guardado', async () => {
  const toasts = []
  const { client, calls } = makeClient({
    loadResult: LOADED_SETTINGS,
    updateResult: { data: null, error: new Error('permiso denegado') },
  })

  const root = await mount(client, toasts)
  await submit(root)
  await act(async () => root.unmount())

  assert.ok(calls.some((call) => call.method === 'select' && call.columns === 'id'))
  assert.match(toasts.at(-1).message, /permiso denegado/)
  assert.equal(toasts.at(-1).type, 'error')
})
