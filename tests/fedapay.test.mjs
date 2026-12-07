import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { after, before, test } from 'node:test'

const secret = 'wh_sandbox_fixture'
let child, root, cwd
before(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'collabkit-'))
  child = spawn(process.execPath, ['--import', resolve('tests/fixtures/fedapay.mjs'), resolve('.output/server/index.mjs')], {
    cwd, env: {
      NITRO_PORT: '0', NITRO_HOST: '127.0.0.1', NUXT_FEDAPAY_SECRET_KEY: 'sk_sandbox_fixture',
      NUXT_FEDAPAY_WEBHOOK_SECRET: secret, NUXT_PUBLIC_PROMO_UNTIL: '2099-01-01T00:00:00Z'
    }
  })
  const ready = new Promise((ok, fail) => {
    child.on('exit', code => fail(Error('Arrêt de Nitro ' + code)))
    child.stdout.on('data', chunk => {
      const host = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)
      if (host) ok(host[0])
    })
  })
  root = await ready
}, { timeout: 15000 })
after(async () => {
  if (child?.exitCode === null) {
    const exited = once(child, 'exit')
    child.kill()
    await exited
  }
  if (cwd) await rm(cwd, { recursive: true, force: true })
})

async function post(path, body, headers = {}) {
  const r = await fetch(root + '/api/' + path, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body)
  })
  const cookies = r.headers.getSetCookie().map(c => c.split(';')[0])
  return { code: r.status, data: await r.json(), cookies }
}
async function order(scenario) {
  const r = await post('orders', { name: 'Test', email: scenario + '@example.com', amount: 1, currency: 'USD' })
  assert.equal(r.code, 200, JSON.stringify(r.data))
  const { orderId, checkoutUrl } = r.data
  const paymentId = new URL(checkoutUrl).pathname.slice(1)
  assert.equal(new URL(checkoutUrl).hostname, 'sandbox-process.fedapay.com')
  return { orderId, paymentId, cookie: r.cookies[0] }
}
function confirm({ orderId, paymentId, cookie }) {
  return post('orders/confirm', { orderId, paymentId, status: 'approved' }, { cookie: cookie ?? '' })
}
function hook(paymentId, age = 0, key = secret) {
  const body = { name: 'transaction.approved', entity: { id: Number(paymentId) } }
  const t = Math.floor(Date.now() / 1000) - age
  const sig = createHmac('sha256', key).update(t + '.' + JSON.stringify(body)).digest('hex')
  return post('fedapay/webhook', body, { 'x-fedapay-signature': 't=' + t + ',s=' + sig })
}
const accesses = async () => (await readdir(join(cwd, '.data/fedapay-sandbox/access')).catch(e => {
  if (e.code === 'ENOENT') return []
  throw e
})).length

test('checkout, contrôle du navigateur et accès au studio', async () => {
  const o = await order('approved')
  assert.equal((await confirm({ ...o, cookie: '' })).code, 403)
  assert.equal((await confirm({ ...o, paymentId: '999' })).code, 403)
  const result = await confirm(o)
  assert.equal(result.data.status, 'paid')
  assert.equal((await confirm({ ...o, cookie: '' })).code, 403)
  const cookie = result.cookies.find(c => c.startsWith('ck_sandbox_access='))
  assert.ok(cookie)
  assert.equal((await fetch(root + '/studio', { headers: { cookie }, redirect: 'manual' })).status, 200)
})
test('refus, attente et incohérences ne donnent aucun accès', async () => {
  for (const scenario of ['pending', 'canceled', 'declined', 'refunded', 'amount', 'id', 'currency', 'missing', 'reference']) {
    const o = await order(scenario)
    const r = await confirm(o)
    assert.equal(r.cookies.length, 0, scenario)
    if (scenario === 'pending') assert.equal(r.data.status, 'pending')
    else if (['canceled', 'declined', 'refunded'].includes(scenario)) assert.equal(r.data.status, 'failed')
    else assert.equal(r.code, 502, scenario)
  }
  assert.equal((await post('orders', { name: 'Test', email: 'redirect@example.com' })).code, 502)
})
test('transaction transférée et devise résolue par son identifiant', async () => {
  for (const scenario of ['transferred', 'currencyid']) {
    assert.equal((await confirm({ ...await order(scenario), orderId: undefined })).data.status, 'paid')
  }
})
test('webhook seul, signatures et livraison répétée', async () => {
  const o = await order('webhook')
  const before = await accesses()
  assert.equal((await hook(o.paymentId, 0, 'wrong')).code, 401)
  assert.equal((await hook(o.paymentId, 600)).code, 401)
  assert.equal(await accesses(), before)
  assert.equal((await hook(o.paymentId)).code, 200)
  assert.equal(await accesses(), before + 1)
  assert.equal((await hook(o.paymentId)).code, 200)
  assert.equal((await confirm(o)).data.status, 'paid')
  assert.equal(await accesses(), before + 1)
})
test('deux retours concurrents et un webhook ne créent qu’un accès', async () => {
  const o = await order('race')
  const before = await accesses()
  const [a, b, w] = await Promise.all([confirm(o), confirm(o), hook(o.paymentId)])
  assert.equal(w.code, 200)
  assert.equal(a.data.status, 'paid')
  assert.equal(b.data.status, 'paid')
  assert.deepEqual(a.cookies, b.cookies)
  assert.equal(await accesses(), before + 1)
})
test('une notification signée ne remplace pas la vérification de la transaction', async () => {
  const o = await order('pending')
  const before = await accesses()
  assert.equal((await hook(o.paymentId)).code, 503)
  assert.equal(await accesses(), before)
})
