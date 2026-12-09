import { useEffect } from 'react'
import { useQueries } from '@tanstack/react-query'
import { useCart, type CartItem } from '~/store/cart'
import { useManaRate } from '~/hooks/useManaRate'
import { checkLine, liveLineCredits, type CartLineAvailability } from '~/lib/cart-availability'

/**
 * Validate every CURRENT cart line's live trade when the cart opens — one bounded query per line, so
 * the work never scans beyond the basket (no unbounded N+1). Each line's result is cached for 30s and
 * revalidated on window refocus, so reopening the cart is cheap.
 *
 * Lines are OPTIMISTIC: a pending or errored query reports 'available' so the cart renders and totals
 * immediately and a transient fetch error never marks a good line unavailable — the map only flips a
 * line to sold-out/unavailable once its trade has actually resolved as such.
 *
 * The same read also moves each buyable line to its live price. A line kept the price it was added at
 * otherwise, and MANA-priced items float with the MANA rate, so a cart left for a few weeks showed a price
 * the item page no longer did.
 *
 * @param enabled gate the network work to when the cart is actually visible (drawer/page open).
 * @param syncing whether a moved price is written to the cart; off while checkout is reviewing or paying, so the
 *   price checkout compares against is the one the buyer was shown.
 * @returns a map of cart-line id → its resolved availability (defaulting to 'available').
 */
export function useCartAvailability(
  items: CartItem[],
  enabled = true,
  syncing = true
): Record<string, CartLineAvailability> {
  const syncPrices = useCart(s => s.syncPrices)
  const { data: rate } = useManaRate(enabled && items.length > 0)
  const results = useQueries({
    queries: items.map(item => ({
      // Key on the identity that determines the trade to resolve: a re-priced/re-signed line (new
      // tradeId) revalidates, while an unchanged line reuses its cached result across reopens.
      queryKey: ['cart-availability', item.id, item.tradeId ?? null, item.itemId ?? null, item.contractAddress],
      queryFn: () => checkLine(item),
      enabled,
      staleTime: 30_000,
      gcTime: 60_000,
      retry: 1,
      refetchOnWindowFocus: true
    }))
  })

  const map: Record<string, CartLineAvailability> = {}
  const moved: Record<string, number> = {}
  items.forEach((item, i) => {
    const check = results[i]?.data
    map[item.id] = check?.status ?? 'available'
    const live = check?.quote ? liveLineCredits(check.quote, rate) : null
    if (live !== null && live !== item.priceCredits) moved[item.id] = live
  })

  // Serialized so the effect runs when a price actually moves, not on every render's fresh object.
  const movedKey = enabled && syncing ? JSON.stringify(moved) : '{}'
  useEffect(() => {
    if (movedKey !== '{}') syncPrices(JSON.parse(movedKey) as Record<string, number>)
  }, [movedKey, syncPrices])

  return map
}
