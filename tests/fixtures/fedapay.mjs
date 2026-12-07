// Chargé uniquement via --import dans le processus de test. Aucun appel externe.
import assert from 'node:assert/strict'

const transactions = new Map()
const api = 'https://sandbox-api.fedapay.com/v1'
globalThis.fetch = async (input, opts = {}) => {
  const url = String(input)
  assert.ok(url.startsWith(api + '/'), 'Appel hors sandbox')
  assert.equal(new Headers(opts.headers).get('authorization'), 'Bearer sk_sandbox_fixture')
  const path = url.slice(api.length)
  if (path === '/transactions' && opts.method === 'POST') {
    const data = JSON.parse(opts.body)
    assert.equal(data.amount, 3500)
    assert.equal(data.currency.iso, 'XOF')
    assert.equal(data.custom_metadata.order_id, data.merchant_reference)
    assert.equal(new URL(data.callback_url).searchParams.get('commande'), data.merchant_reference)
    const id = transactions.size + 1
    transactions.set(id, { ...data, id, status: 'approved' })
    return Response.json({ 'v1/transaction': { id } })
  }
  if (path === '/currencies/9') return Response.json({ 'v1/currency': { id: 9, iso: 'XOF' } })
  const match = path.match(/^\/transactions\/(\d+)(\/token)?$/)
  const tx = match && transactions.get(Number(match[1]))
  assert.ok(tx)
  const scenario = tx.customer.email.split('@')[0]
  if (match[2]) {
    assert.equal(opts.method, 'POST')
    const host = scenario === 'redirect' ? 'fedapay.com.invalid' : 'sandbox-process.fedapay.com'
    return Response.json({ token: 'test', url: 'https://' + host + '/' + tx.id })
  }
  assert.equal(opts.method, 'GET')
  const result = { ...tx }
  if (['canceled', 'declined', 'pending', 'refunded', 'transferred'].includes(scenario)) result.status = scenario
  if (scenario === 'amount') result.amount++
  if (scenario === 'currency') result.currency = { iso: 'USD' }
  if (scenario === 'currencyid') { delete result.currency; result.currency_id = 9 }
  if (scenario === 'reference') result.merchant_reference = 'other'
  if (scenario === 'id') result.id++
  if (scenario === 'missing') { delete result.merchant_reference; delete result.custom_metadata }
  return Response.json({ 'v1/transaction': result })
}
