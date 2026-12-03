// Flash-sale helpers — pure, so they're trivially testable and safe to call in a render loop.
//
// A flash sale is a time-boxed, discounted listing: the catalog carries the current `priceCredits`
// plus, when the item is on sale, a `compareAtCredits` (the pre-sale price to strike through) and a
// `saleEndsAt` (epoch MILLISECONDS — the mapper converts the trade's expiration seconds to ms once,
// so everything downstream compares against Date.now() without re-scaling).

export type SaleInfo = {
  priceCredits: number
  compareAtCredits?: number
  saleEndsAt?: number // epoch ms
}

// On sale = there's a real discount (compare-at strictly above the current price) AND, if a window is
// set, it hasn't closed yet. A missing saleEndsAt means "no hard end" (still a valid sale) — but a
// discount that's already expired must not render as live, so an explicit past end kills it.
export function isSaleActive(sale: SaleInfo, now: number = Date.now()): boolean {
  const { priceCredits, compareAtCredits, saleEndsAt } = sale
  if (compareAtCredits == null || !(compareAtCredits > priceCredits)) return false
  if (saleEndsAt != null && saleEndsAt <= now) return false
  return true
}

// Whole-percent discount for the "SALE -X%" badge. Clamped to 1..99 so we never render "-0%" (a
// rounding artifact of a sub-1% cut) or a nonsensical "-100%". Returns 0 when there's no valid sale.
export function saleDiscountPct(compareAtCredits: number, priceCredits: number): number {
  if (!(compareAtCredits > 0) || !(priceCredits >= 0) || priceCredits >= compareAtCredits) return 0
  const pct = Math.round((1 - priceCredits / compareAtCredits) * 100)
  return Math.min(99, Math.max(1, pct))
}

/**
 * The badge's percentage: the creator's own discount when a rate coupon priced the sale, else the one the two
 * prices imply. Prices round up to whole Credits, so on a cheap item "5 → 3" reads as 40% off a sale the
 * creator set, and the buyer is charged, at 50%.
 */
export function saleBadgePct(
  compareAtCredits: number,
  priceCredits: number,
  coupon?: { discountType: number; discount: number } | null
): number {
  if (coupon && coupon.discountType === 1 && coupon.discount > 0 && coupon.discount < 1_000_000) {
    return Math.min(99, Math.max(1, Math.round(coupon.discount / 10_000)))
  }
  return saleDiscountPct(compareAtCredits, priceCredits)
}

// Milliseconds left until the sale ends, floored at 0. Infinity for an open-ended sale (no window).
export function saleTimeLeft(saleEndsAt: number | undefined, now: number = Date.now()): number {
  if (saleEndsAt == null) return Infinity
  return Math.max(0, saleEndsAt - now)
}

/** The remaining window split into whole days, hours, minutes and seconds. */
export function countdownParts(
  msLeft: number
): { days: number; hours: number; minutes: number; seconds: number } | null {
  if (!isFinite(msLeft) || msLeft <= 0) return null
  const totalSec = Math.floor(msLeft / 1000)
  return {
    days: Math.floor(totalSec / 86400),
    hours: Math.floor((totalSec % 86400) / 3600),
    minutes: Math.floor((totalSec % 3600) / 60),
    seconds: totalSec % 60
  }
}

// Compact, urgency-forward countdown: "2d 4h" → "4h 12m" → "12m 30s" → "45s". Seconds only surface
// under an hour, where they actually create pressure. Returns '' at/after zero so callers hide it.
export function formatCountdown(msLeft: number): string {
  if (!isFinite(msLeft) || msLeft <= 0) return ''
  const totalSec = Math.floor(msLeft / 1000)
  const d = Math.floor(totalSec / 86400)
  const h = Math.floor((totalSec % 86400) / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

// How often a countdown needs to repaint to stay accurate without burning renders: every second in
// the final hour (where seconds show), every minute otherwise. Used by <SaleCountdown>.
export function countdownTickMs(msLeft: number): number {
  if (!isFinite(msLeft) || msLeft <= 0) return 0
  return msLeft < 3600_000 ? 1000 : 60_000
}

/**
 * How many units are worth telling the buyer about — the "only N left at this price" hint, or null.
 *
 * Only a small number is urgency; "only 847 left" is noise dressed as pressure, so anything above the
 * threshold says nothing at all. Zero and below say nothing either: a sale with nothing left is over, and
 * the listing itself is what should disappear, not shrink to "0 left".
 *
 * The server sends the count already resolved (the sale's remaining uses capped by the listing's stock),
 * so this is only the display rule.
 */
export const SALE_UNITS_HINT_MAX = 10

export function saleUnitsHint(saleUnitsLeft: number | undefined): number | null {
  if (saleUnitsLeft == null || !Number.isFinite(saleUnitsLeft)) return null
  if (saleUnitsLeft <= 0 || saleUnitsLeft > SALE_UNITS_HINT_MAX) return null
  return Math.floor(saleUnitsLeft)
}

/** What a listed item will ring up at, rounded the way the checkout rounds the discounted amount. */
export function salePriceOf(price: number, pct: number): number {
  return Math.max(1, Math.ceil((price * (100 - (Number.isFinite(pct) ? pct : 0))) / 100))
}

/**
 * The `uses` a creator sale is signed with when the creator sets no unit limit. The contract needs a number and a
 * million discounted purchases is not a cap anyone reaches; `isSaleCapped` reads anything below it as a limit.
 */
export const UNCAPPED_USES = 1_000_000

/** Whether the creator limited how many purchases the sale allows. */
export function isSaleCapped(sale: { checks: { uses: number } }): boolean {
  return sale.checks.uses < UNCAPPED_USES
}
