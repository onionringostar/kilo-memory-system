// Free shipping for everyone starts at 50 euros, members get it earlier.
export function shippingFor(order, s) {
  const limit = order.member ? s.freeShippingFrom * s.memberFactor : s.freeShippingFrom
  return order.total >= limit ? 0 : s.shippingCost
}
