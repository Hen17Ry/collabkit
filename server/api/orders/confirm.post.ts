import { z } from 'zod'

const Body = z.object({
  orderId: z.string().regex(/^ck-[\w-]{16}$/).optional(),
  paymentId: z.string().regex(/^[1-9]\d{0,19}$/).optional()
})

export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 422, message: 'Lien de retour invalide.' })
  const { orderId, paymentId } = parsed.data
  const id = orderId || (paymentId && await orderForPayment(paymentId))
  const order = id && await getOrder(id)
  const proof = id && getCookie(event, checkoutCookie(id))
  // Un identifiant dans l'URL ne tient jamais lieu de preuve de connexion.
  if (!order || !order.paymentId || (paymentId && paymentId !== order.paymentId)
      || !proof || Date.now() - order.createdAt > 3600_000 || checkoutHash(proof) !== order.proofHash) {
    throw createError({ statusCode: 403, message: 'Reviens sur le navigateur de départ ou utilise ton lien par email.' })
  }

  const result = await settleOrder(order)
  if (result.status === 'paid') {
    setAccessCookie(event, result.token)
    deleteCookie(event, checkoutCookie(order.id), { path: '/api/orders' })
  }
  return { status: result.status }
})
