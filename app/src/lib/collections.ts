import { config } from '~/config'
import { ZERO_ADDRESS } from '~/lib/address'
import {
  fetchCreatorPeggedPrimaryPrices,
  fetchPeggedPrimaryPrices,
  fetchUnified,
  pickItemListing,
  type CatalogItem,
  type UnifiedListing
} from '~/lib/api'
import { toCatalogItem, type RawCollectionItem } from '~/lib/catalogItem'
import { FeatureFlag, getIsFeatureEnabled } from '~/lib/featureFlags'

// Sibling items of the same collection — the "more from this collection" carousel — and a creator's
// full storefront. Data source: GET /v3/catalog/items (same full-catalog semantics as the classic
// /v1/items — ALL items, keyed by itemId, not the specific secondary tokens — but with a
// server-computed, asset-type-aware `priceCredits` per item, so we never convert on the client).
// When the user picks an item, its buyable trade is re-resolved via fetchTradeForItem (see ItemDetail).

export type CollectionSaleState = {
  isOnSale: boolean
  /**
   * Exact credits for a USD-pegged listing. For a MANA-denominated one this is the SERVER's conversion
   * (see RawCollectionItem.priceCredits) and stands in only until the live rate resolves — price those
   * with `manaWei` through `displayCredits`, as the browse grid and the item page do.
   */
  priceCredits: number
  /** MANA wei when the listing is MANA-denominated, so callers can convert at the live rate. */
  manaWei?: string
  /** Absent for a collection-store mint, which is on sale with no trade behind it. */
  tradeId?: string
  /**
   * The marketplace a MANA-denominated TRADE was signed for. Absent for a collection-store mint, whose price
   * lives on the collection and can never take a coupon; present, it is what says whether a creator's coupon
   * can discount the listing (see saleableCollections).
   */
  manaTradeContract?: string
  /**
   * The sale a creator's coupon is running on this listing, when there is one: the price before the cut and
   * when it ends. Carried so the creator's OWN grids can draw the same strike-through and tag a buyer sees
   * — without them the price simply drops and nothing says why.
   */
  compareAtCredits?: number
  saleEndsAt?: number
}

/** One page of catalogue rows, scoped to a collection or to a creator. */
async function fetchCatalogRowsPage(
  scope: { contractAddress: string } | { creator: string },
  first: number,
  skip: number,
  label: string
): Promise<{ data: RawCollectionItem[]; total: number }> {
  const qs = new URLSearchParams({ first: String(first), skip: String(skip), includeSocialEmotes: 'false' })
  // Set explicitly rather than spread: a spread of the union types as an intersection and would let a
  // future non-string field reach the query string as "[object Object]" without a compile error.
  if ('contractAddress' in scope) qs.set('contractAddress', scope.contractAddress)
  else qs.set('creator', scope.creator)
  const res = await fetch(`${config.marketplaceServerUrl}/v3/catalog/items?${qs.toString()}`)
  if (!res.ok) {
    // Release the stream: nothing reads the body on this path, and leaving it unconsumed leaks it.
    await res.body?.cancel()
    throw new Error(`${label} ${res.status}`)
  }
  const { data, total } = (await res.json()) as { data?: RawCollectionItem[]; total?: number }
  return { data: data ?? [], total: total ?? 0 }
}

const SALE_STATE_PAGE = 200

// Page to the end: the catalogue returns every item, on sale or not, so a scope past one page would
// silently drop listed items out of the map and My Creations would call them not for sale.
async function fetchAllCatalogRows(
  scope: { contractAddress: string } | { creator: string },
  label: string
): Promise<RawCollectionItem[]> {
  const all: RawCollectionItem[] = []
  for (let skip = 0; ; skip += SALE_STATE_PAGE) {
    const { data, total } = await fetchCatalogRowsPage(scope, SALE_STATE_PAGE, skip, label)
    all.push(...data)
    // A short page is the end. Checked BEFORE `total`, which a response may omit — trusting it alone
    // would stop after one page and drop exactly the listings this pagination exists to keep.
    if (data.length < SALE_STATE_PAGE) break
    if (total > 0 && all.length >= total) break
  }
  return all
}

// The two feeds folded into one answer per row: the shop feed prices a USD-pegged listing exactly; a row
// on sale but absent from it is MANA-denominated, so its price is MANA wei for a live conversion.
function toSaleState(
  row: RawCollectionItem,
  peg: { priceCredits: number; tradeId?: string; compareAtCredits?: number; saleEndsAt?: number } | undefined
): CollectionSaleState {
  return peg
    ? {
        isOnSale: true,
        priceCredits: peg.priceCredits,
        ...(peg.tradeId ? { tradeId: peg.tradeId } : {}),
        ...(peg.compareAtCredits != null ? { compareAtCredits: peg.compareAtCredits } : {}),
        ...(peg.saleEndsAt != null ? { saleEndsAt: peg.saleEndsAt } : {})
      }
    : {
        isOnSale: true,
        priceCredits: row.priceCredits ?? 0,
        ...(row.price ? { manaWei: row.price } : {}),
        ...(row.tradeId && row.tradeContractAddress
          ? { manaTradeContract: row.tradeContractAddress.toLowerCase() }
          : {})
      }
}

/**
 * Per-ITEM primary sale state for a collection, keyed by itemId.
 *
 * Composed from BOTH feeds, because neither answers on its own:
 *
 * - `/v3/catalog/shop` carries only USD-pegged rows, but for those its credit price is exact.
 * - `/v3/catalog/items` carries every item whatever its pricing, but cannot say whether a row's `price`
 *   is USD or MANA wei — a MANA trade and a pegged one arrive with the same `tradeContractAddress`.
 *
 * Being on sale and ABSENT from the shop feed is therefore the discriminator: that row is MANA-denominated,
 * so its `price` is MANA wei and its credit price is a live conversion, never a stored number.
 *
 * This is what My Creations got wrong: reading only the shop feed, a creator's un-migrated MANA listing
 * had no row, so the card priced it at 0 and said NOT FOR SALE while its item page showed it on sale.
 *
 * `isOnSale` comes from the catalogue row, not from the presence of a `tradeId` — a collection-store mint
 * has no trade and never will, yet it is on sale. That assumption, made once before, is what
 * `lib/pricing`'s isListingForSale exists to undo.
 */
export async function fetchCollectionSaleState(contractAddress: string): Promise<Record<string, CollectionSaleState>> {
  const [pegged, rows] = await Promise.all([
    fetchPeggedPrimaryPrices(contractAddress),
    fetchAllCatalogRows({ contractAddress }, 'fetchCollectionSaleState')
  ])

  const map: Record<string, CollectionSaleState> = {}
  for (const r of rows) {
    if (r.itemId == null || !r.isOnSale) continue
    const itemId = String(r.itemId)
    map[itemId] = toSaleState(r, pegged[itemId])
  }
  return map
}

/**
 * The same sale state for EVERYTHING a creator has published, keyed by `contract-itemId`.
 *
 * Two paged reads for the whole catalogue instead of two per collection. My Creations used to build this
 * map one collection at a time, and a creator with twenty collections paid forty catalogue queries after
 * the items had already arrived; this is one pair, and it can start before the items are known.
 */
export async function fetchCreatorSaleState(creator: string): Promise<Record<string, CollectionSaleState>> {
  const scopedCreator = creator.toLowerCase()
  const [pegged, rows] = await Promise.all([
    fetchCreatorPeggedPrimaryPrices(scopedCreator),
    fetchAllCatalogRows({ creator: scopedCreator }, 'fetchCreatorSaleState')
  ])

  const map: Record<string, CollectionSaleState> = {}
  for (const r of rows) {
    if (r.itemId == null || !r.isOnSale) continue
    const key = `${r.contractAddress.toLowerCase()}-${r.itemId}`
    map[key] = toSaleState(r, pegged[key])
  }
  return map
}

export type CollectionItemsPage = { items: CatalogItem[]; total: number }

// Optional browse filters for a collection's grid. Same shape/param names the Creator storefront
// derives (SUBCAT_MAP → wearableCategories, credit price range, shared SORTS). These ride along on
// the classic /v1/items endpoint this page already uses — server-side support for each param is
// unverified (follow-up), so they're only appended when set.
export type CollectionItemsFilters = {
  category?: string
  rarities?: string[]
  wearableCategories?: string[]
  minPriceCredits?: number
  maxPriceCredits?: number
  sortBy?: string
}

export async function fetchCollectionItems(
  contractAddress: string,
  {
    first = 20,
    skip = 0,
    category,
    rarities,
    wearableCategories,
    minPriceCredits,
    maxPriceCredits,
    sortBy
  }: { first?: number; skip?: number } & CollectionItemsFilters = {}
): Promise<CollectionItemsPage> {
  const qs = new URLSearchParams({
    contractAddress,
    first: String(first),
    skip: String(skip),
    includeSocialEmotes: 'false'
  })
  if (category && category !== 'all') qs.set('category', category)
  rarities?.forEach(r => qs.append('rarity', r))
  wearableCategories?.forEach(c => qs.append('wearableCategory', c))
  if (minPriceCredits != null) qs.set('minPrice', String(minPriceCredits))
  if (maxPriceCredits != null) qs.set('maxPrice', String(maxPriceCredits))
  if (sortBy) qs.set('sortBy', sortBy)
  const res = await fetch(`${config.marketplaceServerUrl}/v3/catalog/items?${qs.toString()}`)
  if (!res.ok) throw new Error(`fetchCollectionItems ${res.status}`)
  const { data, total } = (await res.json()) as { data: RawCollectionItem[]; total?: number }
  const items = (data ?? []).map(toCatalogItem)
  return { items, total: total ?? skip + items.length }
}

// Browse filters for the full catalog grid (/v3/catalog/items) — the "All" and "Not for Sale" browse
// modes (the "On Sale" mode uses the faster unified MV via fetchUnified). Mirrors the on-sale grid's
// filter set (category, rarity, sub-category, search, sort, smart) plus `isOnSale` to split for-sale
// from not-for-sale items. Signal: an item's server-computed priceCredits === 0 ⟺ not for sale.
export type CatalogItemsFilters = {
  first?: number
  skip?: number
  category?: string
  // One creator's whole body of work (their storefront grid).
  creator?: string
  // One collection's items (the collection storefront grid).
  contractAddress?: string
  /**
   * A SET of collections — what a seasonal event filters by. Sent as REPEATED keys, which is the only
   * encoding this endpoint parses.
   *
   * An empty array must never be sent: the server reads an absent filter as "no filter", so it would come
   * back as the whole catalogue presented as the event.
   */
  contractAddresses?: string[]
  rarities?: string[]
  wearableCategories?: string[]
  search?: string
  sortBy?: string
  // From the Filters "Smart" toggle → the endpoint's isWearableSmart param.
  isWearableSmart?: boolean
  // Listing status: true = on sale only, false = not-for-sale only, undefined = all.
  isOnSale?: boolean
  // Credit-denominated price range. Distinct from the endpoint's MANA-wei minPrice/maxPrice, and it
  // only ever matches items that ARE for sale (a not-for-sale item has no credit price to compare).
  minPriceCredits?: number
  maxPriceCredits?: number
}

type RunningSale = Pick<
  CatalogItem,
  'priceCredits' | 'compareAtCredits' | 'coupon' | 'saleEndsAt' | 'manaWei' | 'listManaWei'
>

/**
 * Lay the running sales over rows this feed cannot carry them on.
 *
 * `/v3/catalog/items` has no coupon join, so a creator's storefront and a collection page showed every item at
 * its list price with nothing marking a discount. The unified feed is asked for the same scope's mint listings
 * and, per item, the listing the item page and checkout would use (`pickItemListing`) lends its sale to the row.
 * Unified rather than the shop feed: that one carries USD-pegged listings only, so a creator's discounted MANA
 * listing never reached these pages. Picking with the same rule matters when an item has both kinds: a card
 * must not advertise a sale on a listing the item page and checkout would not use.
 *
 * A MANA sale also brings its sale and list amounts, which the page re-prices at the live rate; the mapping has
 * already dropped the sale when creator sales are off.
 *
 * A page with no creator or collection scope, such as a search or the whole catalogue, asks for exactly the
 * items on it instead, so a search result shows the same sale its item page does.
 *
 * Silent on failure: an overlay that cannot resolve must leave the page exactly as it was, never take it down
 * with it. One page of up to 1000 listings (the server's cap): items past it keep their list price.
 */
async function withRunningSales(
  items: CatalogItem[],
  scope: { creator?: string; contractAddress?: string }
): Promise<CatalogItem[]> {
  const keyed = items.filter(i => i.itemId != null)
  if (keyed.length === 0) return items
  // With creator sales off the mapping strips every sale, so the lookup would be a wasted round trip.
  if (!(await getIsFeatureEnabled(FeatureFlag.SHOP_CREATOR_SALES))) return items
  const target =
    scope.creator || scope.contractAddress
      ? scope
      : { itemIds: [...new Set(keyed.map(i => `${i.contractAddress.toLowerCase()}-${i.itemId}`))] }
  try {
    const { items: listings } = await fetchUnified({ ...target, first: 1000, listingType: 'primary' })
    const byItem = new Map<string, UnifiedListing[]>()
    for (const l of listings) {
      if (l.itemId == null) continue
      const key = `${l.contractAddress.toLowerCase()}-${l.itemId}`
      byItem.set(key, [...(byItem.get(key) ?? []), l])
    }
    const sales = new Map<string, RunningSale>()
    for (const [key, group] of byItem) {
      const l = pickItemListing(group)
      if (!l || l.compareAtCredits == null) continue
      sales.set(key, {
        priceCredits: l.priceCredits,
        compareAtCredits: l.compareAtCredits,
        // Carried for two readers: the badge takes the creator's own % off it, and the cart settles a line
        // added from these pages through it, so the sale price shown is the one charged.
        coupon: l.coupon,
        saleEndsAt: l.saleEndsAt,
        // Always written, even when absent: the catalogue row may carry a MANA store price, and a USD-pegged
        // sale laid over it must not be re-priced from that amount.
        manaWei: l.manaWei ?? undefined,
        listManaWei: l.listManaWei
      })
    }
    if (sales.size === 0) return items
    return items.map(item => {
      const sale = item.itemId == null ? undefined : sales.get(`${item.contractAddress.toLowerCase()}-${item.itemId}`)
      return sale ? { ...item, ...sale } : item
    })
  } catch {
    return items
  }
}

export async function fetchCatalogItems({
  first = 48,
  skip = 0,
  category,
  creator,
  contractAddress,
  contractAddresses,
  rarities,
  wearableCategories,
  search,
  sortBy,
  isWearableSmart,
  isOnSale,
  minPriceCredits,
  maxPriceCredits
}: CatalogItemsFilters = {}): Promise<CollectionItemsPage> {
  const qs = new URLSearchParams({
    first: String(first),
    skip: String(skip),
    includeSocialEmotes: 'false'
  })
  // Only wearables and emotes are catalog categories. 'all' means no filter, and 'names' is a separate
  // destination (not an item category) — sending either would be dropped server-side and silently
  // return the unfiltered feed, which reads as a broken filter.
  if (category === 'wearable' || category === 'emote') qs.set('category', category)
  if (creator) qs.set('creator', creator)
  // Mutually exclusive, like the unified feed's — see the note there.
  if (contractAddresses) {
    // The REPEATED form here, unlike the unified feed's comma-separated one: this endpoint parses the set
    // with `getAddressList`, which reads only repeated keys. Sending one encoding to both would silently
    // drop the filter on one of them.
    //
    // And an empty set becomes the zero address, because `forEach` over nothing appends nothing — which
    // this endpoint reads as "no collection filter" and answers with the whole catalogue.
    const named = contractAddresses.length ? contractAddresses : [ZERO_ADDRESS]
    named.forEach(address => qs.append('contractAddress', address))
  } else if (contractAddress) {
    qs.set('contractAddress', contractAddress)
  }
  rarities?.forEach(r => qs.append('rarity', r))
  wearableCategories?.forEach(c => qs.append('wearableCategory', c))
  if (search) qs.set('search', search)
  if (sortBy) qs.set('sortBy', sortBy)
  if (isWearableSmart) qs.set('isWearableSmart', 'true')
  if (isOnSale != null) qs.set('isOnSale', String(isOnSale))
  if (minPriceCredits != null) qs.set('minPriceCredits', String(minPriceCredits))
  if (maxPriceCredits != null) qs.set('maxPriceCredits', String(maxPriceCredits))
  const res = await fetch(`${config.marketplaceServerUrl}/v3/catalog/items?${qs.toString()}`)
  if (!res.ok) throw new Error(`fetchCatalogItems ${res.status}`)
  const { data, total } = (await res.json()) as { data: RawCollectionItem[]; total?: number }
  const rows = (data ?? []).map(toCatalogItem)
  // Not-for-sale rows have no listing to carry a sale, so there is nothing to ask for.
  const items = isOnSale === false ? rows : await withRunningSales(rows, { creator, contractAddress })
  return { items, total: total ?? skip + items.length }
}

// Every catalog item made by one creator (their storefront). Same source/shape as the collection
// fetch, filtered by `creator`.
export async function fetchCreatorItems(
  creator: string,
  { first = 60, skip = 0 }: { first?: number; skip?: number } = {}
): Promise<CollectionItemsPage> {
  const qs = new URLSearchParams({ creator, first: String(first), skip: String(skip), includeSocialEmotes: 'false' })
  const res = await fetch(`${config.marketplaceServerUrl}/v3/catalog/items?${qs.toString()}`)
  if (!res.ok) throw new Error(`fetchCreatorItems ${res.status}`)
  const { data, total } = (await res.json()) as { data: RawCollectionItem[]; total?: number }
  const items = await withRunningSales((data ?? []).map(toCatalogItem), { creator })
  return { items, total: total ?? skip + items.length }
}

type RawCollection = { contractAddress: string; name?: string; creator?: string; size?: number }

export type CollectionMeta = { contractAddress: string; name: string; creator: string }

// V1 Ethereum collections store their name as a `dcl://` URI (e.g. `dcl://cybermike_cybersoldier_set`).
// Convert to a human-readable title ("Cybermike Cybersoldier Set") so the shop doesn't display the
// raw protocol identifier in collection badges, breadcrumbs, and hero headers.
export function sanitizeCollectionName(name: string): string {
  if (!name.startsWith('dcl://')) return name
  return name
    .slice('dcl://'.length)
    .split('_')
    .map(word => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
    .join(' ')
}

// A collection summary for grids/cards: meta + its item count. The collections entity carries `size`
// (the number of items), so the count comes back with the list — no per-collection items fetch needed.
export type CollectionSummary = CollectionMeta & { itemCount: number }

export type CreatorCollectionsPage = { collections: CollectionSummary[]; total: number }

// Every collection published by one creator (their storefront's "Collections" view). Mirrors the
// marketplace's collectionAPI.fetch({ creator }); newest first. `/v1/collections` supports the
// `creator` filter and returns `size`, which we surface as the card's item count.
export async function fetchCreatorCollections(
  creator: string,
  { first = 24, skip = 0 }: { first?: number; skip?: number } = {}
): Promise<CreatorCollectionsPage> {
  const qs = new URLSearchParams({
    creator,
    first: String(first),
    skip: String(skip),
    sortBy: 'newest'
  })
  const res = await fetch(`${config.marketplaceServerUrl}/v1/collections?${qs.toString()}`)
  if (!res.ok) throw new Error(`fetchCreatorCollections ${res.status}`)
  const { data, total } = (await res.json()) as { data?: RawCollection[]; total?: number }
  const collections = (data ?? []).map(c => ({
    contractAddress: c.contractAddress,
    name: sanitizeCollectionName(c.name ?? ''),
    creator: c.creator ?? '',
    itemCount: c.size ?? 0
  }))
  return { collections, total: total ?? skip + collections.length }
}

// A single collection's metadata (name + creator) by contract address. Item records don't carry the
// collection name — it lives only on the collections entity — so the Collection page resolves it
// here (mirrors the marketplace's collectionAPI.fetchOne). Null if the collection isn't found.
export async function fetchCollection(contractAddress: string): Promise<CollectionMeta | null> {
  const qs = new URLSearchParams({ contractAddress, first: '1' })
  const res = await fetch(`${config.marketplaceServerUrl}/v1/collections?${qs.toString()}`)
  if (!res.ok) throw new Error(`fetchCollection ${res.status}`)
  const { data } = (await res.json()) as { data?: RawCollection[] }
  const c = data?.[0]
  return c && c.contractAddress
    ? { contractAddress: c.contractAddress, name: sanitizeCollectionName(c.name ?? ''), creator: c.creator ?? '' }
    : null
}
