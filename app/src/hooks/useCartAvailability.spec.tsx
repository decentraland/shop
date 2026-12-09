import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useCartAvailability } from '~/hooks/useCartAvailability'
import { useCart, type CartItem } from '~/store/cart'

// $0.28 per MANA: a 75 MANA mint is $21, which is 210 credits.
const { readManaUsdRate, checkLine } = vi.hoisted(() => ({ readManaUsdRate: vi.fn(), checkLine: vi.fn() }))
vi.mock('~/lib/mana-rate', () => ({
  readManaUsdRate,
  manaRateQueryOptions: () => ({ queryKey: ['mana-rate'], queryFn: () => readManaUsdRate() })
}))
vi.mock('~/lib/cart-availability', async importActual => {
  const actual = await importActual<typeof import('~/lib/cart-availability')>()
  return { ...actual, checkLine }
})

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

const line = {
  id: 'flamingo',
  name: 'Flamingo',
  contractAddress: '0xstore',
  itemId: '0',
  acquisition: 'store',
  priceCredits: 66,
  quantity: 1
} as CartItem

describe('when the cart checks its lines', () => {
  beforeEach(() => {
    readManaUsdRate.mockReset()
    readManaUsdRate.mockResolvedValue({ rate: 28_000_000n, decimals: 8 })
    checkLine.mockReset()
    checkLine.mockResolvedValue({ status: 'available', quote: { kind: 'store', priceWei: '75000000000000000000' } })
    useCart.setState({ items: [line] })
  })

  describe('and a line is priced differently now', () => {
    beforeEach(() => {
      renderHook(() => useCartAvailability(useCart.getState().items), { wrapper })
    })

    it('should move the line to its live price and remember the one it was added at', async () => {
      await waitFor(() =>
        expect(useCart.getState().items[0]).toMatchObject({ priceCredits: 210, addedPriceCredits: 66 })
      )
    })
  })

  describe('and checkout is reviewing or paying', () => {
    beforeEach(async () => {
      renderHook(() => useCartAvailability(useCart.getState().items, true, false), { wrapper })
      await waitFor(() => expect(checkLine).toHaveBeenCalled())
      await waitFor(() => expect(readManaUsdRate).toHaveBeenCalled())
    })

    it('should leave the price the buyer was shown in the cart', () => {
      expect(useCart.getState().items[0].priceCredits).toBe(66)
    })
  })

  describe('and the cart is not visible', () => {
    beforeEach(() => {
      renderHook(() => useCartAvailability(useCart.getState().items, false), { wrapper })
    })

    it('should not check anything', () => {
      expect(checkLine).not.toHaveBeenCalled()
    })
  })
})
