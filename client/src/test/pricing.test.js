import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  DEFAULT_SHIPPING_RULE,
  invalidateShippingRuleCache,
  loadShippingRule,
} from '../utils/pricing'
import orderService from '../services/orderService'

describe('Client Unit: pricing utils', () => {
  beforeEach(() => {
    invalidateShippingRuleCache()
    vi.restoreAllMocks()
  })

  it('TC-FE-UNIT-01: loadShippingRule tra ve gia tri tu API va cache lai', async () => {
    const spy = vi
      .spyOn(orderService, 'getShippingRule')
      .mockResolvedValue({ data: { freeThreshold: 300000, standardFee: 20000 } })

    const first = await loadShippingRule()
    const second = await loadShippingRule()

    expect(first).toEqual({ freeThreshold: 300000, standardFee: 20000 })
    expect(second).toEqual({ freeThreshold: 300000, standardFee: 20000 })
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('uses the server-provided effective unit price in cart and checkout summaries', async () => {
    const { calculateSelectedItemsTotals } = await import('../utils/pricing')
    const result = calculateSelectedItemsTotals([
      { price: 86000, discount: 0, effectiveDiscount: 22, unitPrice: 67080, quantity: 1 },
      { price: 68000, discount: 10, effectiveDiscount: 10, unitPrice: 61200, quantity: 2 },
    ])
    expect(result).toEqual({ selectedCount: 3, subtotal: 189480 })
  })

  it('TC-FE-UNIT-02: loadShippingRule fallback ve DEFAULT_SHIPPING_RULE khi API loi hoac du lieu am', async () => {
    vi.spyOn(orderService, 'getShippingRule').mockRejectedValue(new Error('Network error'))
    const ruleOnError = await loadShippingRule()
    expect(ruleOnError).toEqual(DEFAULT_SHIPPING_RULE)

    const invalidRule = invalidateShippingRuleCache({ freeThreshold: -10, standardFee: 10000 })
    expect(invalidRule).toEqual(DEFAULT_SHIPPING_RULE)
  })
})
