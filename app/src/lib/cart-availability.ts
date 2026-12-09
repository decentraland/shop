import type { Trade } from '@dcl/schemas'
import {
  resolveLiveTrade,
  fetchUnifiedListingForItem,
  fetchStoreMintState,
  usdWeiToCents,
  TradeNotFoundError,
  type CatalogItem
} from '~/lib/api'
import { centsToCredits, couponForTrade, saleUsdCents } from '~/lib/cart-checkout'
import { manaWeiToUsdCents, type ManaRate } from '~/lib/mana-convert'
import { getMarketplaceForTrade } from '~/lib/marketplace'
import type { ListingCoupon } from '~/lib/trade-encoding'

// A cart line's live sellability, checked when the cart opens.
//   available   → the underlying listing still resolves and is buyable
//   sold-out    → a PRIMARY (mint) line whose supply is exhausted / minting closed (no live listing)
//   unavailable → a SECONDARY (unique token) line whose listing is gone, or any expired / $0 listing
// We never block render on this: a line is assumed 'available' until proven otherwise (see the hook),
// so a non-available state is only ever reported once the line's live trade has actually resolved (or
// definitively failed to resolve).
export type CartLineAvailability = 'available' | 'sold-out' | 'unavailable'

// Can this line still be bought? Anything other than 'available' (and the optimistic "not yet known"
// undefined) is excluded from the total and from checkout. Kept as one predicate so the cart UI and
// the total/CTA logic agree on exactly one definition of "buyable".
export function isLineBuyable(status: CartLineAvailability | undefined): boolean {
  return status === undefined || status === 'available'
}

// Classify a line against its freshly-resolved live trade (or null when no live listing exists).
// Mirrors the availability half of reviewCart so what the cart SHOWS agrees with what checkout DOES:
// no live listing / a past expiration / a zero price all mean "not buyable". A PRIMARY (mint) line
// with no live listing reads as sold-out; a SECONDARY (unique token) line reads as unavailable.
export function classifyTrade(item: Pick<CatalogItem, 'tokenId'>, trade: Trade | null): CartLineAvailability {
  if (!trade) return item.tokenId ? 'unavailable' : 'sold-out'
  // As in resolveLine: a trade naming a marketplace not deployed on its chain cannot settle anywhere.
  if (!getMarketplaceForTrade(trade)) return 'unavailable'
  // checks.expiration is stored in epoch MILLISECONDS (see lib/trade-encoding.ts), so it compares
  // directly against Date.now(). Only treat a real, positive, past timestamp as expired.
  const expiration = (trade.checks as { expiration?: number } | undefined)?.expiration
  if (typeof expiration === 'number' && Number.isFinite(expiration) && expiration > 0 && expiration <= Date.now()) {
    return 'unavailable'
  }
  const usdCents = usdWeiToCents((trade.received?.[0] as { amount?: string } | undefined)?.amount)
  if (!Number.isFinite(usdCents) || usdCents <= 0) return 'unavailable'
  return 'available'
}

/**
 * Classify a CollectionStore (mint) line against its freshly-read live mint state, or null when the item is
 * no longer mintable through the store.
 *
 * Remaining stock is the only availability question a mint has: there is no signature to expire and no trade
 * to disappear, so the two conditions classifyTrade checks do not exist here. A zero price still reads as
 * unavailable for the same reason it does for a trade — nothing legitimately costs nothing, and buying it
 * would build calldata the contract rejects.
 *
 * Quantity-vs-stock is deliberately NOT checked here. The stepper already caps increments at the line's
 * stock, and reviewCart re-checks the requested quantity against live stock before charging, so a line
 * asking for more copies than remain still reads as buyable rather than showing "Out of stock" — which
 * would be the wrong words for it, and would hide a line the buyer can still get by lowering the count.
 */
export function classifyStoreMint(state: { priceWei: string; available: number } | null): CartLineAvailability {
  if (!state || state.available <= 0) return 'sold-out'
  const price = Number(state.priceWei)
  if (!Number.isFinite(price) || price <= 0) return 'unavailable'
  return 'available'
}

/**
 * What a line costs right now, as read during the availability check: the live mint price, or the live trade
 * plus the discount it can still settle with. Kept raw (MANA wei, the trade itself) so the credit price is
 * worked out with the CURRENT rate at render time rather than the rate at fetch time.
 */
export type LiveQuote = { kind: 'store'; priceWei: string } | { kind: 'trade'; trade: Trade; coupon?: ListingCoupon }

/** A line's availability, plus its live quote when the line is buyable. */
export type LineCheck = { status: CartLineAvailability; quote?: LiveQuote }

type CheckableItem = Pick<CatalogItem, 'tradeId' | 'tokenId' | 'itemId' | 'contractAddress' | 'acquisition' | 'coupon'>

/**
 * The credit price a live quote works out to, priced exactly as checkout's `resolveLine` prices it, or null when
 * it cannot be priced honestly (no rate yet for a MANA-priced line, or a zero/malformed amount).
 */
export function liveLineCredits(quote: LiveQuote, rate: ManaRate | undefined): number | null {
  const usdCents =
    quote.kind === 'store'
      ? rate
        ? manaWeiToUsdCents(quote.priceWei, rate)
        : NaN
      : saleUsdCents(quote.trade, rate, quote.coupon)
  return Number.isFinite(usdCents) && usdCents > 0 ? centsToCredits(usdCents) : null
}

// Resolve a single cart line's current availability and live quote. Reuses resolveLiveTrade /
// fetchStoreMintState — the exact resolvers checkout uses — so the cart's judgement matches the basket review.
// A definitively-missing trade (a TradeNotFoundError with no item fallback, i.e. a sold/cancelled secondary
// token) classifies as not-available rather than throwing; any OTHER failure (network, 5xx) propagates so the
// caller can stay optimistic instead of caching a false "unavailable".
export async function checkLine(item: CheckableItem): Promise<LineCheck> {
  // A CollectionStore mint has no trade to resolve, so asking resolveLiveTrade for one always fails —
  // which classified as sold-out and made EVERY store line permanently unbuyable in the cart, excluded
  // from the total and from checkout, even though the store purchase path itself works. Its availability
  // comes from live mint state instead.
  if (item.acquisition === 'store') {
    if (!item.contractAddress || !item.itemId) return { status: 'unavailable' }
    return checkStoreMint(item.contractAddress, item.itemId)
  }
  try {
    const trade = await resolveLiveTrade(item)
    const status = classifyTrade(item, trade)
    if (status === 'sold-out') return mintFallback(item)
    if (status !== 'available' || !trade) return { status }
    // Only a line that claims a discount pays for the lookup, as at checkout: a sale that started after the
    // item was added is a missed discount there, so showing it here would quote a price checkout won't charge.
    if (!item.coupon) return { status, quote: { kind: 'trade', trade } }
    const live = await liveCoupon(item)
    // A failed lookup can't tell an ended sale from a network blip, so the line keeps its price this round
    // rather than showing a rise that isn't real.
    if (live === 'failed') return { status }
    return { status, quote: { kind: 'trade', trade, coupon: couponForTrade(live, trade) } }
  } catch (e) {
    if (e instanceof TradeNotFoundError) return item.tokenId ? { status: 'unavailable' } : mintFallback(item)
    throw e
  }
}

/** A line's availability alone. */
export async function resolveLineAvailability(item: CheckableItem): Promise<CartLineAvailability> {
  return (await checkLine(item)).status
}

async function liveCoupon(
  item: Pick<CatalogItem, 'contractAddress' | 'itemId'>
): Promise<ListingCoupon | undefined | 'failed'> {
  if (!item.itemId) return undefined
  try {
    return (await fetchUnifiedListingForItem(item.contractAddress, item.itemId))?.coupon
  } catch {
    return 'failed'
  }
}

async function checkStoreMint(contractAddress: string, itemId: string): Promise<LineCheck> {
  const state = await fetchStoreMintState(contractAddress, itemId)
  const status = classifyStoreMint(state)
  return status === 'available' && state ? { status, quote: { kind: 'store', priceWei: state.priceWei } } : { status }
}

/**
 * Last word on a PRIMARY line that no trade explains: ask the mint before calling it sold out.
 *
 * The branch above only reaches `fetchStoreMintState` when the line says `acquisition: 'store'`, and not
 * every surface reports that field. `/v3/catalog/unified` does; `/v3/catalog/items` — which feeds the
 * collection page and the browse grid — does not, so a store mint added straight from one of those cards
 * arrived without it, fell through to the trade path, found the trade a mint never has, and rendered
 * "Out of stock" in the drawer while the very same item added from its detail page was buyable. It was
 * also dropped from the item count and the total, so the cart read "(0)" with a line sitting in it.
 *
 * Keyed off the line's SHAPE (primary, and addressable by contract + item) rather than off a field the
 * caller may not carry, so every surface reaches the same verdict. Only runs where the answer would have
 * been 'sold-out' anyway, so a genuinely sold-out mint still reports one — it just costs one more read.
 */
async function mintFallback(item: Pick<CatalogItem, 'contractAddress' | 'itemId'>): Promise<LineCheck> {
  if (!item.contractAddress || !item.itemId) return { status: 'sold-out' }
  // No quote: checkout prices a trade line from its trade only, so a mint price here would be one it never charges.
  return { status: classifyStoreMint(await fetchStoreMintState(item.contractAddress, item.itemId)) }
}
