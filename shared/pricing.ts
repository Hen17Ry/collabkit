/** Un seul tarif en FCFA, partagé par le site et le serveur. */
export type PricingConfig = {
  priceFcfa: number | string, promoPriceFcfa?: number | string, promoUntil?: string
}

export function pricing(c: PricingConfig, now = Date.now()) {
  const normal = Number(c.priceFcfa) || 5000
  const promoPrice = Number(c.promoPriceFcfa)
  const until = c.promoUntil ? new Date(c.promoUntil) : null
  const promo = Number.isSafeInteger(promoPrice) && promoPrice > 0 && promoPrice < normal
    && !!until && now < until.getTime()
  return { amount: promo ? promoPrice : normal, normal, promo, until: promo ? until : null }
}
