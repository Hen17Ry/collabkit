import { z } from 'zod'

const EventBody = z.object({
  name: z.string(),
  entity: z.object({ id: z.union([z.string(), z.number()]).optional() }).nullish(),
  object_id: z.union([z.string(), z.number()]).nullish()
})

export default defineEventHandler(async (event) => {
  const raw = await readRawBody(event, 'utf8') || ''
  if (!validFedaPaySignature(raw, getHeader(event, 'x-fedapay-signature'))) {
    throw createError({ statusCode: 401, message: 'Signature FedaPay invalide.' })
  }
  let body
  try { body = EventBody.parse(JSON.parse(raw)) } catch {
    throw createError({ statusCode: 400, message: 'Événement invalide.' })
  }
  if (!['transaction.approved', 'transaction.transferred'].includes(body.name)) return { ok: true }
  const paymentId = String(body.entity?.id ?? body.object_id ?? '')
  if (!/^[1-9]\d{0,19}$/.test(paymentId)) throw createError({ statusCode: 400, message: 'Transaction manquante.' })
  const id = await orderForPayment(paymentId)
  const order = id && await getOrder(id)
  // Le compte marchand peut aussi recevoir des paiements pour d'autres produits.
  if (!order || order.paymentId !== paymentId) return { ok: true }
  const result = await settleOrder(order)
  if (result.status === 'pending') throw createError({ statusCode: 503, message: 'Confirmation en attente.' })
  return { ok: true }
})
