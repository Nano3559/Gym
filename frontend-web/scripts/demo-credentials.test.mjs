import assert from 'node:assert/strict'
import { test } from 'node:test'
import { demoCredentialsEnabled, getDemoCredentials } from '../src/lib/demoCredentials.js'

const withPasswords = { VITE_DEMO_ADMIN_PASSWORD: 'pw-admin', VITE_DEMO_RECEPTION_PASSWORD: 'pw-recep' }

test('apagado por defecto y con cualquier valor distinto de true', () => {
  for (const flag of [undefined, '', 'false', '0', 'yes']) {
    const env = { ...withPasswords, VITE_SHOW_DEMO_CREDENTIALS: flag }
    assert.equal(demoCredentialsEnabled(env), false)
    assert.deepEqual(getDemoCredentials(env), [])
  }
})

test('encendido muestra admin y recepción con sus correos', () => {
  const accounts = getDemoCredentials({ ...withPasswords, VITE_SHOW_DEMO_CREDENTIALS: ' TRUE ' })
  assert.deepEqual(accounts.map((a) => [a.correo, a.password]), [
    ['admin@ironforge.com', 'pw-admin'],
    ['recepcion@ironforge.com', 'pw-recep'],
  ])
})

test('una cuenta sin contraseña configurada no se muestra', () => {
  const accounts = getDemoCredentials({ VITE_SHOW_DEMO_CREDENTIALS: 'true', VITE_DEMO_ADMIN_PASSWORD: 'pw-admin' })
  assert.deepEqual(accounts.map((a) => a.id), ['admin'])
})

test('nunca se muestran en un build de producción', () => {
  const env = { PROD: true, VITE_SHOW_DEMO_CREDENTIALS: 'true', ...withPasswords }
  assert.equal(demoCredentialsEnabled(env), false)
  assert.deepEqual(getDemoCredentials(env), [])
})
