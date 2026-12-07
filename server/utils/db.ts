import type { Redis } from '@upstash/redis'
import { createHash, randomBytes } from 'node:crypto'

export type Order = {
  id: string
  name: string
  email: string
  currency: 'XOF'
  proofHash: string
  amount: number
  status: 'pending' | 'paid'
  paymentId?: string
  token?: string
  createdAt: number
  paidAt?: number
}
export type Access = { token: string, orderId: string, name: string, email: string, createdAt: number, revoked?: boolean }
export type Draft = { state: Record<string, unknown>, at: number }

const db = () => useStorage('db')
export const newId = (bytes = 9) => randomBytes(bytes).toString('base64url')
export const emailKey = (email: string) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32)

export const getOrder = (id: string) => db().getItem<Order>(`orders:${id}`)
export const saveOrder = (o: Order) => db().setItem(`orders:${o.id}`, o)

export const getAccess = async (token?: string | null) => {
  if (!token || !/^[\w-]{20,64}$/.test(token)) return null
  const a = await db().getItem<Access>(`access:${token}`)
  return a && !a.revoked ? a : null
}

export const sandboxPrefix = 'tmk:fedapay:sandbox'
export const checkoutHash = (proof: string) => createHash('sha256').update(proof).digest('hex')
export const checkoutCookie = (id: string) => 'ck_checkout_' + id

// Le webhook et le navigateur peuvent tous deux finir la même commande.
// Redis publie ensemble l'accès, l'index email et la commande, une seule fois.
const publishAccess = `
  local current = cjson.decode(redis.call('GET', KEYS[1]))
  if current.status == 'paid' then return 0 end
  local tokens = cjson.decode(redis.call('GET', KEYS[3]) or '[]')
  table.insert(tokens, ARGV[3])
  redis.call('MSET', KEYS[1], ARGV[1], KEYS[2], ARGV[2], KEYS[3], cjson.encode(tokens))
  return 1
`

// Le stockage local est réservé à une seule instance de développement.
let localWrites = Promise.resolve()
async function grantAccess(order: Order) {
  const token = newId(24)
  const access: Access = { token, orderId: order.id, name: order.name, email: order.email, createdAt: Date.now() }
  const paid: Order = { ...order, status: 'paid', token, paidAt: access.createdAt }
  const byEmail = 'byemail:' + emailKey(order.email)
  const driver = useStorage().getMount('db').driver
  if (driver.name === 'upstash') {
    const redis = driver.getInstance!() as Redis
    const keys = ['orders:' + order.id, 'access:' + token, byEmail].map(key => sandboxPrefix + ':' + key)
    const created = await redis.eval<string[], number>(publishAccess, keys, [JSON.stringify(paid), JSON.stringify(access), token])
    return created === 1
  }

  const write = localWrites.then(async () => {
    const current = await getOrder(order.id)
    if (current?.status !== 'pending') return false
    const tokens = await tokensForEmail(order.email)
    await db().setItem('access:' + token, access)
    await db().setItem(byEmail, [...tokens, token])
    await saveOrder(paid)
    return true
  })
  localWrites = write.then(() => {}, () => {})
  return write
}

export async function settleOrder(order: Order) {
  if (order.status === 'paid' && order.token) return { status: 'paid', token: order.token } as const
  const status = await checkFedaPayPayment(order)
  if (status !== 'paid') return { status } as const
  const created = await grantAccess(order)
  const paid = await getOrder(order.id)
  if (!paid?.token || paid.status !== 'paid') throw createError({ statusCode: 503, message: 'Accès en attente.' })
  if (created) await notifyAccess(paid)
  return { status: 'paid', token: paid.token } as const
}

export const linkPayment = (paymentId: string, orderId: string) => db().setItem(`pay:${paymentId}`, orderId)
export const orderForPayment = (paymentId: string) => db().getItem<string>(`pay:${paymentId}`)

export const tokensForEmail = async (email: string) => (await db().getItem<string[]>(`byemail:${emailKey(email)}`)) || []

export const getDraft = (token: string) => db().getItem<Draft>(`drafts:${token}`)
export const saveDraft = (token: string, d: Draft) => db().setItem(`drafts:${token}`, d)

/** Compteur simple par fenêtre de temps (anti-abus sur les envois d'email). */
export async function hit(key: string, max: number, windowMs: number) {
  const k = `rate:${key}`
  const now = Date.now()
  const cur = (await db().getItem<{ n: number, until: number }>(k)) || { n: 0, until: now + windowMs }
  const next = cur.until < now ? { n: 1, until: now + windowMs } : { n: cur.n + 1, until: cur.until }
  await db().setItem(k, next)
  return next.n <= max
}
