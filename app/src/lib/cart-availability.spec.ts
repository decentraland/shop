import { describe, it, expect, vi, beforeEach } from 'vitest'
import { TradeAssetType, type Trade } from '@dcl/schemas'
import type { CatalogItem } from '~/lib/api'

// Only resolveLiveTrade is stubbed; usdWeiToCents + TradeNotFoundError stay real so the classifier and
// the not-found branch exercise the production code paths.
vi.mock('~/lib/api', async importActual => {
  const actual = await importActual<typeof import('~/lib/api')>()
  return { ...actual, resolveLiveTrade: vi.fn(), fetchStoreMintState: vi.fn(), fetchUnifiedListingForItem: vi.fn() }
})

import { resolveLiveTrade, fetchStoreMintState, fetchUnifiedListingForItem, TradeNotFoundError } from '~/lib/api'
import {
  checkLine,
  classifyTrade,
  classifyStoreMint,
  isLineBuyable,
  liveLineCredits,
  resolveLineAvailability,
  type LiveQuote
} from '~/lib/cart-availability'
import type { ManaRate } from '~/lib/mana-convert'
import type { ListingCoupon } from '~/lib/trade-encoding'

const resolveMock = vi.mocked(resolveLiveTrade)
const storeMock = vi.mocked(fetchStoreMintState)
const listingMock = vi.mocked(fetchUnifiedListingForItem)

// The Amoy V2 marketplace and the Polygon V3 one: real addresses, because the classifier reads the contract
// registry to check that a trade names a marketplace deployed on its chain.
const MARKETPLACE_V2_AMOY = '0x1b67d0e31eeb6b52d8eeed71d3616c2f5b33b8e7'
const MARKETPLACE_V3_POLYGON = '0xe38ef22abe871513555cba89adfe45ab4f548ada'
const AMOY = 80002

// A USD-pegged trade on the Amoy V2 marketplace: received amount is USD wei (1e18 = $1), so $2 → 2e18 wei.
// Optional expiration is epoch ms (the shape fetchTrade returns).
const trade = (dollars: number, expiration?: number): Trade =>
  ({
    contract: MARKETPLACE_V2_AMOY,
    chainId: AMOY,
    received: [{ amount: (BigInt(Math.round(dollars * 100)) * 10n ** 16n).toString() }],
    ...(expiration != null ? { checks: { expiration } } : {})
  }) as unknown as Trade

const primary = { itemId: 'item-1', contractAddress: '0xc', tradeId: 'trade-1' } as Partial<CatalogItem>
const secondary = { tokenId: '42', contractAddress: '0xc', tradeId: 'trade-2' } as Partial<CatalogItem>
// A CollectionStore mint: no tradeId at all — its availability comes from live stock, not from a trade.
const mint = { itemId: '12', contractAddress: '0xstore', acquisition: 'store' } as Partial<CatalogItem>

describe('cart-availability', () => {
  beforeEach(() => {
    resolveMock.mockReset()
    storeMock.mockReset()
    listingMock.mockReset()
  })

  describe('classifyTrade', () => {
    it('when the trade resolves with a positive price it is available', () => {
      expect(classifyTrade(primary, trade(2))).toBe('available')
    })

    it('when there is no live trade a primary (mint) line is sold-out', () => {
      expect(classifyTrade({ tokenId: undefined }, null)).toBe('sold-out')
    })

    it('when there is no live trade a secondary (token) line is unavailable', () => {
      expect(classifyTrade({ tokenId: '42' }, null)).toBe('unavailable')
    })

    it('when the trade has expired it is unavailable', () => {
      expect(classifyTrade(primary, trade(2, Date.now() - 60_000))).toBe('unavailable')
    })

    it('when the expiration is still in the future it stays available', () => {
      expect(classifyTrade(primary, trade(2, Date.now() + 60_000))).toBe('available')
    })

    it('when the price is zero it is unavailable', () => {
      expect(classifyTrade(primary, trade(0))).toBe('unavailable')
    })

    describe('and the trade names a marketplace not deployed on its chain', () => {
      let result: ReturnType<typeof classifyTrade>

      beforeEach(() => {
        result = classifyTrade(primary, { ...trade(2), contract: MARKETPLACE_V3_POLYGON })
      })

      it('should be unavailable, as checkout would refuse to settle it', () => {
        expect(result).toBe('unavailable')
      })
    })
  })

  describe('classifyStoreMint', () => {
    it('when stock remains at a positive price it is available', () => {
      expect(classifyStoreMint({ priceWei: '1000000000000000000', available: 93 })).toBe('available')
    })

    it('when the item is no longer mintable through the store it is sold-out', () => {
      expect(classifyStoreMint(null)).toBe('sold-out')
    })

    it('when the supply is exhausted it is sold-out', () => {
      expect(classifyStoreMint({ priceWei: '1000000000000000000', available: 0 })).toBe('sold-out')
    })

    it('when the price is zero or unreadable it is unavailable', () => {
      expect(classifyStoreMint({ priceWei: '0', available: 5 })).toBe('unavailable')
      expect(classifyStoreMint({ priceWei: 'nonsense', available: 5 })).toBe('unavailable')
    })

    it('stays available when stock is short of the requested quantity — the stepper caps it and reviewCart re-checks', () => {
      // Regression guard for the words: a line asking for more copies than remain must NOT read
      // "Out of stock", which would hide a line the buyer can still get by lowering the count.
      expect(classifyStoreMint({ priceWei: '1000000000000000000', available: 1 })).toBe('available')
    })
  })

  describe('isLineBuyable', () => {
    it('treats available and the optimistic unknown (undefined) as buyable', () => {
      expect(isLineBuyable('available')).toBe(true)
      expect(isLineBuyable(undefined)).toBe(true)
    })

    it('treats sold-out and unavailable as not buyable', () => {
      expect(isLineBuyable('sold-out')).toBe(false)
      expect(isLineBuyable('unavailable')).toBe(false)
    })
  })

  describe('resolveLineAvailability', () => {
    it('classifies a resolved live trade', async () => {
      resolveMock.mockResolvedValueOnce(trade(3))
      await expect(resolveLineAvailability(primary as CatalogItem)).resolves.toBe('available')
    })

    it('maps a null resolution to sold-out for a primary line that is not a mint either', async () => {
      resolveMock.mockResolvedValueOnce(null)
      storeMock.mockResolvedValueOnce(null)
      await expect(resolveLineAvailability(primary as CatalogItem)).resolves.toBe('sold-out')
    })

    it('maps a TradeNotFoundError to unavailable for a secondary line', async () => {
      resolveMock.mockRejectedValueOnce(new TradeNotFoundError('trade-2'))
      await expect(resolveLineAvailability(secondary as CatalogItem)).resolves.toBe('unavailable')
    })

    it('propagates a non-not-found error so the caller can stay optimistic', async () => {
      resolveMock.mockRejectedValueOnce(new Error('network down'))
      await expect(resolveLineAvailability(primary as CatalogItem)).rejects.toThrow('network down')
    })

    // The bug this branch exists for: a store line has no trade, so resolveLiveTrade could only ever fail
    // on it, and the failure classified as sold-out — every CollectionStore line showed "Out of stock" and
    // was dropped from the total and from checkout.
    it('reads a store line from live mint state instead of asking for a trade', async () => {
      storeMock.mockResolvedValueOnce({ priceWei: '1000000000000000000', available: 93 })
      await expect(resolveLineAvailability(mint as CatalogItem)).resolves.toBe('available')
      expect(storeMock).toHaveBeenCalledWith('0xstore', '12')
      expect(resolveMock).not.toHaveBeenCalled()
    })

    it('maps a store line with no live mint state to sold-out', async () => {
      storeMock.mockResolvedValueOnce(null)
      await expect(resolveLineAvailability(mint as CatalogItem)).resolves.toBe('sold-out')
    })

    it('propagates a store lookup failure so the caller can stay optimistic', async () => {
      storeMock.mockRejectedValueOnce(new Error('network down'))
      await expect(resolveLineAvailability(mint as CatalogItem)).rejects.toThrow('network down')
    })

    /**
     * The store branch above is entered on `acquisition: 'store'`, and only some feeds report it:
     * /v3/catalog/unified does, /v3/catalog/items — which the collection page and the browse grid add
     * from — does not. Reproduced on production data: the same mint added from its detail page was
     * buyable, added from a collection card it read "Out of stock" and left the cart showing "(0)".
     * So the mint is consulted on the SHAPE of the line, not on a field its source may have dropped.
     */
    const mintWithoutAcquisition = { itemId: '0', contractAddress: '0xstore' } as Partial<CatalogItem>

    it('still reaches the mint for a primary line whose source omitted the acquisition field', async () => {
      resolveMock.mockResolvedValueOnce(null)
      storeMock.mockResolvedValueOnce({ priceWei: '1000000000000000000', available: 872 })

      await expect(resolveLineAvailability(mintWithoutAcquisition as CatalogItem)).resolves.toBe('available')
      expect(storeMock).toHaveBeenCalledWith('0xstore', '0')
    })

    it('reaches the mint when the trade lookup throws not-found rather than resolving null', async () => {
      resolveMock.mockRejectedValueOnce(new TradeNotFoundError('none'))
      storeMock.mockResolvedValueOnce({ priceWei: '1000000000000000000', available: 872 })

      await expect(resolveLineAvailability(mintWithoutAcquisition as CatalogItem)).resolves.toBe('available')
    })

    it('reports a genuinely sold-out mint as sold-out, so the fallback cannot mask an empty one', async () => {
      resolveMock.mockResolvedValueOnce(null)
      storeMock.mockResolvedValueOnce({ priceWei: '1000000000000000000', available: 0 })

      await expect(resolveLineAvailability(mintWithoutAcquisition as CatalogItem)).resolves.toBe('sold-out')
    })

    it('does not ask the mint for a line it cannot address, and still reports sold-out', async () => {
      resolveMock.mockResolvedValueOnce(null)

      await expect(resolveLineAvailability({ contractAddress: '0xstore' } as CatalogItem)).resolves.toBe('sold-out')
      expect(storeMock).not.toHaveBeenCalled()
    })

    it('treats a store line missing its contract/item as unavailable without a lookup', async () => {
      await expect(
        resolveLineAvailability({ acquisition: 'store', contractAddress: '0xstore' } as CatalogItem)
      ).resolves.toBe('unavailable')
      expect(storeMock).not.toHaveBeenCalled()
    })

    // A cart persisted before `acquisition` existed carries no value, and every one of those lines is a
    // trade — so an absent field must keep taking the trade path, not the store one.
    it('still takes the trade path when acquisition is absent (a pre-existing persisted cart)', async () => {
      resolveMock.mockResolvedValueOnce(trade(3))
      await expect(resolveLineAvailability(primary as CatalogItem)).resolves.toBe('available')
      expect(storeMock).not.toHaveBeenCalled()
    })
  })

  describe('checkLine', () => {
    describe('when a store line is still mintable', () => {
      beforeEach(() => {
        storeMock.mockResolvedValueOnce({ priceWei: '75000000000000000000', available: 30 })
      })

      it('should return the live mint price as its quote', async () => {
        await expect(checkLine(mint as CatalogItem)).resolves.toEqual({
          status: 'available',
          quote: { kind: 'store', priceWei: '75000000000000000000' }
        })
      })
    })

    describe('when a store line is sold out', () => {
      beforeEach(() => {
        storeMock.mockResolvedValueOnce({ priceWei: '75000000000000000000', available: 0 })
      })

      it('should return no quote', async () => {
        await expect(checkLine(mint as CatalogItem)).resolves.toEqual({ status: 'sold-out' })
      })
    })

    describe('when a trade line resolves to a live listing', () => {
      let live: Trade

      beforeEach(() => {
        live = trade(4)
        resolveMock.mockResolvedValueOnce(live)
      })

      it('should return the trade as its quote, with no coupon for a line that never claimed one', async () => {
        await expect(checkLine(primary as CatalogItem)).resolves.toEqual({
          status: 'available',
          quote: { kind: 'trade', trade: live, coupon: undefined }
        })
      })
    })

    describe('when a trade line has expired', () => {
      beforeEach(() => {
        resolveMock.mockResolvedValueOnce(trade(4, Date.now() - 60_000))
      })

      it('should return no quote', async () => {
        await expect(checkLine(primary as CatalogItem)).resolves.toEqual({ status: 'unavailable' })
      })
    })

    describe('when a line that claimed a discount cannot look the discount up', () => {
      beforeEach(() => {
        resolveMock.mockResolvedValueOnce(trade(4))
        listingMock.mockRejectedValueOnce(new Error('network down'))
      })

      it('should keep the line available but return no quote, so its price does not move', async () => {
        await expect(checkLine({ ...primary, coupon: {} as ListingCoupon } as CatalogItem)).resolves.toEqual({
          status: 'available'
        })
      })
    })

    describe('when a line that claimed a discount finds the sale has ended', () => {
      let live: Trade

      beforeEach(() => {
        live = trade(4)
        resolveMock.mockResolvedValueOnce(live)
        listingMock.mockResolvedValueOnce(null)
      })

      it('should quote the trade at its list price', async () => {
        await expect(checkLine({ ...primary, coupon: {} as ListingCoupon } as CatalogItem)).resolves.toEqual({
          status: 'available',
          quote: { kind: 'trade', trade: live, coupon: undefined }
        })
      })
    })

    describe('when a primary trade line lost its trade but the item can still be minted', () => {
      beforeEach(() => {
        resolveMock.mockRejectedValueOnce(new TradeNotFoundError('trade-1'))
        storeMock.mockResolvedValueOnce({ priceWei: '75000000000000000000', available: 30 })
      })

      it('should report it available with no quote, since checkout never charges a trade line the mint price', async () => {
        await expect(checkLine(primary as CatalogItem)).resolves.toEqual({ status: 'available' })
      })
    })
  })

  describe('liveLineCredits', () => {
    // $0.052 per MANA, the oracle's 18-decimal shape.
    const rate: ManaRate = { rate: 52n * 10n ** 15n, decimals: 18 }

    describe('when the quote is a MANA-priced mint and the rate is known', () => {
      let quote: LiveQuote

      beforeEach(() => {
        quote = { kind: 'store', priceWei: '75000000000000000000' }
      })

      it('should price it at the current rate, rounded up to whole credits', () => {
        expect(liveLineCredits(quote, rate)).toBe(39)
      })
    })

    describe('when the quote is a MANA-priced mint and the rate has not loaded', () => {
      let quote: LiveQuote

      beforeEach(() => {
        quote = { kind: 'store', priceWei: '75000000000000000000' }
      })

      it('should return null rather than guess a price', () => {
        expect(liveLineCredits(quote, undefined)).toBeNull()
      })
    })

    describe('when the quote is a USD-pegged trade', () => {
      let quote: LiveQuote

      beforeEach(() => {
        const listed = trade(4.1)
        quote = {
          kind: 'trade',
          trade: {
            ...listed,
            received: [{ ...listed.received[0], assetType: TradeAssetType.USD_PEGGED_MANA }]
          } as Trade
        }
      })

      it('should price it without needing a rate', () => {
        expect(liveLineCredits(quote, undefined)).toBe(41)
      })
    })

    describe('when the trade carries no price', () => {
      let quote: LiveQuote

      beforeEach(() => {
        quote = { kind: 'trade', trade: trade(0) }
      })

      it('should return null', () => {
        expect(liveLineCredits(quote, rate)).toBeNull()
      })
    })
  })
})
