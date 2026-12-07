import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { Order } from './db'

// L'hôte est fixe. Aucun réglage du client ou du déploiement ne peut activer le mode live.
const API = 'https://sandbox-api.fedapay.com/v1'
const id = z.union([z.number().int().positive(), z.string().regex(/^[1-9]\d*$/)]).transform(String)
const transaction = z.object({
  id, status: z.string(), amount: id,
  merchant_reference: z.string().nullish(),
  custom_metadata: z.object({ order_id: z.string().optional() }).nullish(),
  currency: z.union([z.object({ iso: z.string() }), z.string()]).nullish(),
  currency_id: id.nullish()
})

async function request(path: string, body?: Record<string, unknown>) {
  const key = useRuntimeConfig().fedapaySecretKey.trim()
  if (!/^sk_(sandbox|test)_[^\s]+$/.test(key)) {
    throw createError({ statusCode: 503, message: 'Clé secrète FedaPay sandbox absente ou invalide.' })
  }
  try {
    return await $fetch<Record<string, unknown>>(API + path, {
      method: body ? 'POST' : 'GET', body, redirect: 'error',
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
      retry: 0, timeout: 12000
    })
  } catch (e: any) {
    // Les erreurs brutes peuvent contenir les en-têtes, un jeton ou les données client.
    console.error('[fedapay] appel sandbox impossible', e?.response?.status || 'réseau')
    throw createError({ statusCode: 502, message: 'Impossible de joindre FedaPay sandbox. Réessaie dans un instant.' })
  }
}

function invalidResponse(): never {
  throw createError({ statusCode: 502, message: 'Réponse de paiement FedaPay non conforme.' })
}

export async function createFedaPayCheckout(order: Order) {
  const site = useRuntimeConfig().public.siteUrl.replace(/\/$/, '')
  if (!URL.canParse(site) || !/^https?:\/\//.test(site)) {
    throw createError({ statusCode: 503, message: 'URL de retour du site invalide.' })
  }
  const result = await request('/transactions', {
    description: 'Ton Media Kit · accès complet',
    amount: order.amount,
    currency: { iso: 'XOF' },
    merchant_reference: order.id,
    custom_metadata: { order_id: order.id },
    callback_url: site + '/paiement?commande=' + order.id,
    customer: { firstname: order.name, email: order.email }
  })
  const parsed = z.object({ id }).safeParse(result?.['v1/transaction'] ?? result)
  if (!parsed.success) invalidResponse()
  const paymentId = parsed.data.id
  const link = await request('/transactions/' + paymentId + '/token', {})
  const url = typeof link?.url === 'string' && URL.canParse(link.url) ? new URL(link.url) : null
  if (!url || url.protocol !== 'https:' || !url.hostname.endsWith('.fedapay.com') || url.username || url.password || url.port) {
    invalidResponse()
  }
  return { paymentId, checkoutUrl: url.href }
}

async function isXof(t: z.infer<typeof transaction>) {
  if (t.currency) return (typeof t.currency === 'string' ? t.currency : t.currency.iso) === 'XOF'
  if (!t.currency_id) return false
  // Certaines réponses de l'API ne donnent que l'identifiant de devise.
  const result = await request('/currencies/' + t.currency_id)
  const currency = z.object({ id, iso: z.string() }).safeParse(result?.['v1/currency'] ?? result)
  return currency.success && currency.data.id === t.currency_id && currency.data.iso === 'XOF'
}

export async function checkFedaPayPayment(order: Order) {
  const result = await request('/transactions/' + order.paymentId)
  const parsed = transaction.safeParse(result?.['v1/transaction'] ?? result)
  if (!parsed.success) invalidResponse()
  const t = parsed.data
  if (t.id !== order.paymentId) invalidResponse()
  if (['canceled', 'cancelled', 'declined', 'expired', 'failed', 'refunded'].includes(t.status)) return 'failed'
  if (!['approved', 'transferred'].includes(t.status)) return 'pending'
  const ref = t.merchant_reference
  const meta = t.custom_metadata?.order_id
  if ((ref ?? meta) !== order.id || (meta != null && meta !== order.id)
    || Number(t.amount) !== order.amount || !await isXof(t)) invalidResponse()
  return 'paid'
}

// Même format que WebhookSignature du SDK FedaPay Node, sur le corps brut, avant JSON.parse.
export function validFedaPaySignature(raw: string, header?: string) {
  const secret = useRuntimeConfig().fedapayWebhookSecret.trim()
  if (!secret || !header) return false
  const parts = header.split(',').map(part => part.trim())
  const times = parts.filter(p => /^t=\d+$/.test(p))
  if (times.length !== 1) return false
  const timestamp = times[0]!.slice(2)
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) return false
  const expected = createHmac('sha256', secret).update(timestamp + '.' + raw).digest()
  return parts.some(p => /^s=[a-f0-9]{64}$/i.test(p) && timingSafeEqual(expected, Buffer.from(p.slice(2), 'hex')))
}
