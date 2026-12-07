import { pricing } from '~~/shared/pricing'
import { z } from 'zod'

const Body = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().max(120).toLowerCase().pipe(z.email())
})

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'ip'
  if (!await hit('order:' + ip, 20, 3600_000)) throw createError({ statusCode: 429, message: 'Trop de tentatives, réessaie plus tard.' })
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 422, message: 'Vérifie ton prénom et ton adresse email.' })

  const { amount } = pricing(useRuntimeConfig().public)
  if (!Number.isSafeInteger(amount) || amount <= 0) throw createError({ statusCode: 503, message: 'Tarif indisponible.' })
  const proof = newId(32)
  const order: Order = {
    id: 'ck-' + newId(12), ...parsed.data, amount, currency: 'XOF',
    status: 'pending', createdAt: Date.now(), proofHash: checkoutHash(proof)
  }
  const { paymentId, checkoutUrl } = await createFedaPayCheckout(order)
  await saveOrder({ ...order, paymentId })
  await linkPayment(paymentId, order.id)
  setCookie(event, checkoutCookie(order.id), proof, {
    httpOnly: true, secure: !import.meta.dev, sameSite: 'lax', path: '/api/orders', maxAge: 3600
  })
  setHeader(event, 'cache-control', 'no-store')
  return { orderId: order.id, checkoutUrl }
})
