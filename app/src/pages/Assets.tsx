import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useCreatorSalesEnabled } from '~/hooks/useCreatorSalesEnabled'
import { useUrlFilters } from '~/hooks/useUrlFilters'
import { useScrollTopOnChange } from '~/hooks/useScrollTopOnChange'
import { fetchShopItems, type CatalogItem, type UnifiedListing } from '~/lib/api'
import { useSecondarySales } from '~/hooks/useSecondarySales'
import { fetchCatalogItems } from '~/lib/collections'
import { livePrices } from '~/lib/mana-convert'
import { manaWeiToCredits } from '~/lib/mana-rate'
import { useManaRate } from '~/hooks/useManaRate'
import { AssetCard } from '~/components/AssetCard'
import { Filters, type FilterStatus } from '~/components/Filters'
import { CATEGORIES } from '~/components/CategoryFilter'
import {
  FilterBar,
  DEALS_SORTS,
  type FilterChip,
  RARITIES,
  RELEVANCE_SORT,
  SORTS,
  type ToolbarToggle
} from '~/components/FilterBar'
import { SkeletonCards } from '~/components/SkeletonCards'
import { listingKey } from '~/lib/listingKey'
import { LoadMore } from '~/components/LoadMore'
import { useInfiniteGrid } from '~/hooks/useInfiniteGrid'
import { useSeo, type SeoInput } from '~/hooks/useSeo'
import { SUBCAT_MAP } from '~/lib/categories'
import { rarityLabel } from '~/lib/rarity'
import { track } from '~/lib/analytics'
import { t } from '~/intl/i18n'
import { ErrorNotice } from '~/components/ErrorNotice'
import { EmptyState } from '~/components/EmptyState'
import { NamesPage } from '~/pages/NamesPage'
import { Grid } from '~/styles/grid.styles'
import emptyIllustration from '~/assets/empty/search-empty.svg'
import * as S from './Assets.styles'

// Items fetched per page (infinite scroll pages by cumulative offset — see useInfiniteGrid).
const PAGE_SIZE = 48

const STATUSES: FilterStatus[] = ['all', 'on_sale', 'not_for_sale']

/**
 * A SEARCH LOOKS AT THE WHOLE CATALOGUE; BROWSING LOOKS AT THE SHOP.
 *
 * On Sale is right for a storefront and wrong for a search: it drops every item with no credit-buyable
 * listing, so looking one up by name silently could not find it. Measured on production — "torso" returns
 * 26 items against 8, "hat" 622 against 249, "glow" 345 against 221. The one that prompted this (an
 * Ethereum wearable whose only order expired in 2025) was among the missing 18.
 *
 * A DEFAULT rather than an override, which is what lets an explicit choice still win: `useUrlFilters`
 * writes a value to the URL only when it differs from its default, so with a query running, picking On
 * Sale spells itself out and survives the next keystroke. Overriding the value after the fact could not
 * tell that choice apart from the untouched default, and On Sale would be unpickable while searching.
 */
const defaultStatusFor = (searching: boolean): FilterStatus => (searching ? 'all' : 'on_sale')

/**
 * A search opens ranked by relevance, the Deals grid by discount, everything else by newest — in that
 * order of precedence, a query being the stronger signal of what the reader is after. A DEFAULT, like the
 * status above: a sort picked by hand differs from it and so lands in the URL. `sort=relevance` left in a
 * URL whose query was cleared is not among the options offered, so it falls back to this default rather
 * than reach the server.
 */
const defaultSortFor = (searching: boolean, deals: boolean): string =>
  searching ? 'relevance' : deals ? 'discount' : 'newest'

export type AssetsProps = {
  /**
   * Collections the grid is pinned to. Absent = the whole catalogue.
   *
   * An EMPTY array means the caller asked for a set that resolved to nothing, and the grid then shows its
   * empty state WITHOUT querying — see `selectsNothing` below for why that distinction is load-bearing.
   */
  contracts?: string[]
  /**
   * Individual items the grid is pinned to, as `<contract>-<itemId>`, UNIONED with `contracts`.
   *
   * Only the on-sale grid honours it: the full-catalogue endpoint has no equivalent filter, and the one
   * caller that passes this (the event) pins Status to on-sale for unrelated reasons anyway.
   */
  itemIds?: string[]
  /**
   * Drops the NAMEs destination from the filter panel — and, with it, from the categories the URL may
   * select. A NAME is a separate purchase, not part of a curated set of collections.
   */
  hideNames?: boolean
  /** Overrides the grid's own SEO. Passed rather than set by the caller: see the `useSeo` call below. */
  seo?: SeoInput
  /** Pins Status, so a search cannot swap the buyable grid for the view-only one. */
  lockStatus?: FilterStatus
  /**
   * Pins Category, and leaves the sidebar's Category section out with it. A sub-category in the URL is
   * ignored too: its only control is in that section.
   */
  lockCategory?: string
  /** A page's own on/off filter, drawn beside Sort By. */
  toggle?: ToolbarToggle
  /** The caller's set is still resolving: the grid shows skeletons and asks for nothing. */
  setPending?: boolean
  /** The caller's set could not be resolved: the grid shows its error, not an empty state. */
  setFailed?: boolean
}

export function Assets({
  contracts,
  itemIds,
  hideNames = false,
  seo,
  lockStatus,
  lockCategory,
  toggle,
  setPending = false,
  setFailed = false
}: AssetsProps = {}) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const q = (searchParams.get('q') ?? '').trim().toLowerCase()

  // Collectibles grid SEO. Fold the (case-preserved) search term into the title when present; the
  // description stays generic. Canonical/og:url naturally drop the ?q= (the hook uses the pathname),
  // so search variants collapse onto /items. Indexable.
  const rawQuery = (searchParams.get('q') ?? '').trim()
  // Taken as a PROP rather than left to the caller to set: this hook rewrites every managed tag, and a
  // page that called it and then rendered this grid would be overwritten — the child's effect runs last.
  useSeo(
    seo ?? {
      title: rawQuery ? t('seo.collectibles.searchTitle', { query: rawQuery }) : t('seo.collectibles.title'),
      description: t('seo.collectibles.description')
    }
  )

  const defaultStatus = defaultStatusFor(!!q)
  // Read from the URL rather than from filterState because the sort default depends on it, and that
  // default is an input to the very hook that would report it.
  // Creator sales ship dark: with the flag off the grid must not even offer to filter by them, or a buyer
  // turns on Deals and gets an empty grid for a feature that is not live yet.
  const creatorSalesEnabled = useCreatorSalesEnabled()
  const dealsRequested = creatorSalesEnabled && searchParams.get('deals') === 'true'
  // EVERY filter lives in the URL, through one owner. A refresh, a shared link and the back button used
  // to keep only Category and Status; the rest was local state and vanished.
  const filterDefaults = useMemo(
    () => ({
      category: 'all',
      status: defaultStatus,
      subCategory: null as string | null,
      rarities: [] as string[],
      priceMin: '',
      priceMax: '',
      smart: false,
      deals: false,
      sort: defaultSortFor(!!q, dealsRequested)
    }),
    [defaultStatus, dealsRequested, q]
  )
  const [filterState, setFilters] = useUrlFilters(filterDefaults)
  const { rarities, priceMin, priceMax, smart, sort } = filterState
  const subCategory = lockCategory ? null : filterState.subCategory
  // Read through the flag rather than straight off the URL: `?deals=true` typed by hand must not reach the
  // query either.
  const deals = creatorSalesEnabled && filterState.deals
  // Validated the same way `status` is, and against the categories this instance actually offers. The URL
  // is user-editable: without this, `?category=names` renders the NAMEs page inside a surface whose filter
  // panel never offered it.
  const offered = CATEGORIES.map(c => c.key).filter(key => !(hideNames && key === 'names'))
  const category = lockCategory ?? (offered.includes(filterState.category) ? filterState.category : 'all')
  // Validated on read: the URL is user-editable, and an unknown status must not reach the query.
  // `lockStatus` wins outright. Without it a search flips the default to 'all' (see defaultStatusFor),
  // which swaps the buyable unified grid for the view-only catalogue one — fine while browsing the whole
  // shop, wrong on a surface that exists to sell a specific set.
  const status: FilterStatus =
    lockStatus ?? (STATUSES.includes(filterState.status) ? filterState.status : defaultStatus)
  // A category is a different set of items, not more of the same one — read it from the top.
  useScrollTopOnChange(`${category}:${subCategory ?? ''}`)

  const [filtersOpen, setFiltersOpen] = useState(false) // mobile filters drawer

  // Close the mobile filters drawer on Escape (it already closes on scrim tap / ✕) and lock body
  // scroll while it's open so the page behind the bottom sheet can't scroll (only the sheet does).
  useEffect(() => {
    if (!filtersOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFiltersOpen(false)
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [filtersOpen])

  // Browse is routed by the Status filter:
  //  • 'on_sale' (DEFAULT) → the item-unified feed (/v3/catalog/unified?groupBy=item) — native + legacy
  //    on-sale liquidity collapsed to ONE card per item (primary-preferred price + listingCount), with
  //    Add-to-cart / Buy-now cards.
  //  • 'all' / 'not_for_sale' → the full catalog (/v3/catalog/items, via fetchCatalogItems) — every
  //    item incl. those not for sale, rendered as VIEW-only cards (no inline trade). 'not_for_sale'
  //    passes isOnSale:false; 'all' leaves it unset (both).
  // Told apart from "no filter" deliberately: `undefined` is the whole catalogue, `[]` is a caller whose
  // set resolved to nothing.
  // The selection is empty only when EVERY set the caller named is, so a campaign whose collection lookup
  // came back empty still renders the loose items it named — which is how the server reads it too.
  const selectsNothing = (contracts !== undefined || itemIds !== undefined) && !contracts?.length && !itemIds?.length
  // A deal is a discount on a listing, so every deal is on sale: Deals reads the on-sale feed whatever Status
  // says, which matters while searching, where Status defaults to All. The full catalogue cannot filter by
  // discount, so routing there dropped the filter. Deals with Not for Sale is a set with nothing in it.
  const dealsNotForSale = deals && status === 'not_for_sale'
  const isUnified = status === 'on_sale' || deals
  const min = priceMin && !Number.isNaN(Number(priceMin)) ? Number(priceMin) : undefined
  const max = priceMax && !Number.isNaN(Number(priceMax)) ? Number(priceMax) : undefined
  const secondarySales = useSecondarySales()
  const wearableCategories = subCategory ? SUBCAT_MAP[subCategory] : undefined
  // Relevance is offered only while a query runs; a stale `sort=relevance` without one is not among these
  // and falls back to the first option, which is the default in force.
  const sortOptions = [...(q ? [RELEVANCE_SORT] : []), ...(deals ? DEALS_SORTS : SORTS)]
  // The option in force, which is also what the menu marks as selected: a stale key in the URL must not
  // leave the menu with nothing selected while the grid sorts by the fallback.
  const sortOption = sortOptions.find(s => s.key === sort) ?? sortOptions[0]
  const sortBy = sortOption.server
  // Item-unified (on-sale) grid filter set — /v3/catalog/unified?groupBy=item does the filtering + sort
  // + search, one card per item.
  const filters = {
    category,
    rarities: rarities.length ? rarities : undefined,
    wearableCategories,
    minPriceCredits: min,
    maxPriceCredits: max,
    search: q || undefined,
    sortBy,
    isSmart: smart || undefined,
    onSale: true,
    // `onSale` above means "listed"; this one means "a creator is discounting it right now". Two
    // different halves of the catalogue, which is why the server named them apart.
    discounted: deals || undefined,
    // Resales are hidden unless the flag says otherwise. Filtered server-side: this grid is paginated and
    // shows a result count, so dropping rows here would give short pages and a count that lies. Note this
    // also drops SOLD-OUT items whose only remaining stock is a resale — that is the intended behaviour,
    // they are not purchasable in the Shop.
    listingType: secondarySales ? undefined : ('primary' as const),
    contractAddresses: contracts?.length ? contracts : undefined,
    itemIds: itemIds?.length ? itemIds : undefined
  }
  // Full-catalog (all / not-for-sale) filter set. Same category/rarity/sub-category/search/sort/smart,
  // minus the credit price-range (see fetchCatalogItems — that endpoint's range is MANA-denominated).
  const catalogFilters = {
    category,
    rarities: rarities.length ? rarities : undefined,
    wearableCategories,
    search: q || undefined,
    sortBy,
    isWearableSmart: smart || undefined,
    isOnSale: status === 'not_for_sale' ? false : undefined,
    contractAddresses: contracts?.length ? contracts : undefined
  }

  const grid = useInfiniteGrid<CatalogItem>(
    isUnified ? ['shop-items', filters] : ['catalog-items', catalogFilters],
    skip =>
      isUnified
        ? fetchShopItems({ ...filters, first: PAGE_SIZE, skip })
        : fetchCatalogItems({ ...catalogFilters, first: PAGE_SIZE, skip }),
    // NAMEs isn't a grid category — don't fire a bogus catalog fetch when it's selected. And a set that
    // resolved to nothing must not query at all, for a reason worth spelling out: BOTH feeds read an
    // absent collection filter as "no filter", so a request carrying an empty set would come back as the
    // entire catalogue and be rendered as if it were the event. Fail closed here, and the grid shows its
    // empty state instead.
    { enabled: category !== 'names' && !selectsNothing && !dealsNotForSale && !setPending && !setFailed }
  )
  // Deals with Not for Sale shares the on-sale query's cache key (Status is not part of it), so switching off
  // the query alone would keep the deals already on screen. The result is cut here instead. The same goes for
  // a set that comes to resolve to nothing after a grid has loaded (a page's toggle narrowing it): the
  // disabled query would hold the previous cards as placeholders, skeletons forever.
  const {
    items,
    total,
    isLoading,
    isPlaceholderData,
    error,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage
  } =
    dealsNotForSale || selectsNothing || setPending || setFailed
      ? {
          ...grid,
          items: [],
          total: 0,
          isLoading: setPending,
          isPlaceholderData: false,
          error: setFailed ? new Error('the set could not be resolved') : null,
          hasNextPage: false
        }
      : grid
  const resultCount = total

  // The live market rate powers the legacy cards' fluctuating credit prices. If the oracle is
  // stale/down we still list the items but disable Buy Now with a notice (rather than pricing off a
  // bad rate) — native (fixed-price) cards are unaffected. Mirrors the old Market tab.
  const { data: rate, isError: rateError, isPending: ratePending } = useManaRate()
  const priceOf = (item: UnifiedListing): number | null =>
    rate && item.manaWei ? manaWeiToCredits(item.manaWei, rate) : null

  // A legacy row we cannot price falls into the view-card branch below, and `priceOf` returns null for
  // BOTH reasons it can be unpriceable: the oracle read FAILED, or it is still in flight. Only the first
  // is a real answer. Treating the second as one published a card in a mode the data never justified —
  // a full-width dark VIEW pill that is not part of the on-sale card at all, with no creator line and no
  // chips. It is not a rare race either: on production every unified row is `source: 'legacy'`, and the
  // rate costs three SEQUENTIAL oracle round-trips (see lib/mana-rate) against the item feed's one, so
  // the whole grid renders wrong first and corrects itself. Hold the skeleton for that window instead —
  // an unfinished row is not ready to be a card. An oracle that actually FAILS leaves `isPending` false, so the
  // view-card fallback + banner still take over rather than the grid hanging on a skeleton.
  const ratePendingForLegacy = isUnified && ratePending && items.some(i => (i as UnifiedListing).source === 'legacy')

  // Show skeletons both on the first load (no data yet) and while a NEW filter/search/sort set is
  // in-flight — in that window react-query is still handing us the PREVIOUS results (keepPreviousData),
  // so without this the grid would keep the now-stale cards on screen until the new data lands. On the
  // filter-change case keep the skeleton count equal to the number of cards currently shown so the grid
  // height doesn't jump; on the very first load fall back to a sensible full-ish grid.
  //
  // The count is deliberately NOT capped at PAGE_SIZE. It used to be, which held the height only until the
  // reader paged past the first 48: with 96 cards loaded, one nudge of the price slider swapped them for 48
  // skeletons, the document fell from 10995px to 5939px, and the browser clamped the scroll position 4461px
  // down before the results landed and put it back. The lurch is the bug — a placeholder that stands in for
  // N cards has to be N cards tall.
  const showGridSkeletons = isLoading || isPlaceholderData || ratePendingForLegacy
  const gridSkeletonCount = isLoading ? 15 : Math.max(items.length, 1)

  // Funnel: fire 'Shop Searched'/'Shop Applied Filter' once per change, AFTER results resolve so
  // result_count is accurate (see design/SHOP_TRACKING_SPEC.md §5.2). Refs dedupe + skip the initial load.
  const lastSearched = useRef<string | null>(null)
  useEffect(() => {
    if (isLoading || isPlaceholderData || !q || lastSearched.current === q) return
    lastSearched.current = q
    track('Shop Searched', { query: q, result_count: resultCount })
  }, [q, isLoading, isPlaceholderData, resultCount])

  const lastFilterSig = useRef<string>('__init__')
  useEffect(() => {
    if (isLoading || isPlaceholderData) return
    const sig = JSON.stringify({ category, subCategory, rarities, min, max, sort, status, smart })
    if (lastFilterSig.current === '__init__' || lastFilterSig.current === sig) {
      lastFilterSig.current = sig
      return
    }
    lastFilterSig.current = sig
    track('Shop Applied Filter', {
      filters: {
        category,
        sub_category: subCategory,
        rarities,
        min_price_credits: min ?? null,
        max_price_credits: max ?? null,
        status,
        smart,
        sort
      },
      result_count: resultCount
    })
  }, [category, subCategory, rarities, min, max, sort, status, smart, isLoading, isPlaceholderData, resultCount])

  // Category and the sub-category it invalidates move in ONE write: two separate ones each read the same
  // URL snapshot, and the second silently dropped the first.
  function pickCategory(key: string) {
    setFilters({ category: key, subCategory: null })
  }
  function setStatus(next: FilterStatus) {
    setFilters({ status: next })
  }
  function toggleRarity(r: string) {
    setFilters({ rarities: rarities.includes(r) ? rarities.filter(x => x !== r) : [...rarities, r] })
  }
  // Reset every filter to its default. Filters apply live, so this takes effect immediately.
  function clearFilters() {
    setFilters(filterDefaults)
  }

  // Applied-filter chips (Figma top-bar 1304-310186 / desktop 1256-293193): price, each selected
  // rarity (in canonical order), Smart, and a non-default Status. Each removes just its own filter.
  const chips: FilterChip[] = []
  if (min != null || max != null)
    chips.push({
      key: 'price',
      label: t('filter.price'),
      onRemove: () => {
        setFilters({ priceMin: '', priceMax: '' })
      }
    })
  for (const r of RARITIES)
    if (rarities.includes(r)) chips.push({ key: `rarity-${r}`, label: rarityLabel(r), onRemove: () => toggleRarity(r) })
  if (smart) chips.push({ key: 'smart', label: t('filter.smart'), onRemove: () => setFilters({ smart: false }) })
  // Clearing the filter also drops the discount sort, which would otherwise rank a grid where nothing is
  // discounted — every row tied at zero, in an order the buyer cannot read.
  if (deals)
    chips.push({
      key: 'deals',
      label: t('filter.deals'),
      onRemove: () => setFilters({ deals: false, sort: defaultSortFor(!!q, false) })
    })
  // Against the default in force, not against the literal On Sale: while searching, All IS the default,
  // and offering to "remove" the state the page is already in reads as a filter the reader never applied.
  if (status !== defaultStatus)
    chips.push({
      key: 'status',
      // All three, because the guard above now lets On Sale through: while searching it is no longer the
      // default, so an explicit pick of it is a chip like any other — and a two-branch ternary labelled it
      // "Not for Sale", the one flow this whole change exists to support.
      label:
        status === 'all' ? t('filter.statusAll') : status === 'on_sale' ? t('filter.onSale') : t('filter.notForSale'),
      onRemove: () => setStatus(defaultStatus)
    })

  return (
    <S.Root data-testid="browse">
      {/* NAMEs is a full-width page (Figma 1368-353269) — no filter sidebar; the breadcrumb returns
          to the grid. Every other category shows the collectibles filter sidebar. */}
      {category !== 'names' && (
        <>
          {filtersOpen ? <S.Scrim onClick={() => setFiltersOpen(false)} aria-hidden /> : null}
          <S.Sidebar data-open={filtersOpen || undefined} data-testid="browse-sidebar">
            <S.DrawerHead>
              <S.DrawerTitle>{t('assets.filters')}</S.DrawerTitle>
              <S.CloseBtn onClick={() => setFiltersOpen(false)} aria-label={t('assets.closeFilters')}>
                ✕
              </S.CloseBtn>
            </S.DrawerHead>

            <S.SidebarScroll>
              <Filters
                category={category}
                subCategory={subCategory}
                onCategory={pickCategory}
                onSub={v => setFilters({ subCategory: v })}
                priceMin={priceMin}
                priceMax={priceMax}
                onPriceMin={v => setFilters({ priceMin: v })}
                onPriceMax={v => setFilters({ priceMax: v })}
                rarities={rarities}
                onToggleRarity={toggleRarity}
                status={status}
                onStatus={setStatus}
                hideNames={hideNames}
                hideCategory={!!lockCategory}
                smart={smart}
                onSmart={v => setFilters({ smart: v })}
                deals={deals}
                onDeals={creatorSalesEnabled ? v => setFilters({ deals: v, sort: defaultSortFor(!!q, v) }) : undefined}
              />
            </S.SidebarScroll>

            {/* Bottom action bar (Figma node 1304-308322) — mobile only. Filters apply live, so this
            simply dismisses the sheet. */}
            <S.DrawerFoot>
              <S.ShowItems type="button" onClick={() => setFiltersOpen(false)}>
                {t('assets.showItems')}
              </S.ShowItems>
            </S.DrawerFoot>
          </S.Sidebar>
        </>
      )}

      <S.Main>
        {category === 'names' ? (
          // NAMEs is not a grid: full-width purchase page (no sidebar), back via the breadcrumb.
          <NamesPage onBack={() => pickCategory('all')} />
        ) : (
          <>
            <FilterBar
              sort={sortOption.key}
              sortOptions={sortOptions}
              onSort={v => setFilters({ sort: v })}
              total={total}
              loading={isLoading || isPlaceholderData}
              query={q}
              onOpenFilters={() => setFiltersOpen(true)}
              chips={chips}
              onClearChips={clearFilters}
              toggle={toggle}
            />

            {/* Legacy (market-priced) cards follow the live rate; if the oracle is down, Buy Now is paused.
            Only warn when the current results actually contain a market-priced item, so users browsing
            only fixed-price items aren't shown an irrelevant notice. */}
            {rateError && isUnified && items.some(i => (i as UnifiedListing).source === 'legacy') ? (
              <S.MarketBanner data-variant="warn">{t('assets.marketUnavailable')}</S.MarketBanner>
            ) : null}

            {error ? <ErrorNotice message={t('assets.loadError')} testId="browse-error" /> : null}

            {!showGridSkeletons && items.length === 0 && !error ? (
              <EmptyState
                testId="browse-empty"
                icon={emptyIllustration}
                title={t('assets.empty.title')}
                body={
                  rawQuery ? (
                    <>
                      {t('assets.empty.searchBefore')}
                      <b>{rawQuery}</b>
                      {t('assets.empty.searchAfter')}
                    </>
                  ) : (
                    t('assets.empty.filters')
                  )
                }
                cta={{ label: t('assets.empty.cta'), onClick: () => navigate('/overview') }}
              />
            ) : (
              <>
                <Grid data-testid="grid">
                  {showGridSkeletons ? (
                    <SkeletonCards count={gridSkeletonCount} />
                  ) : (
                    <>
                      {items.map(item => {
                        // View-only grids ('all' / 'not_for_sale'): every card is a VIEW card (no inline trade).
                        if (!isUnified) return <AssetCard key={listingKey(item)} item={item} mode="view" />
                        // On-sale unified grid. Legacy and native rows render IDENTICALLY — same price
                        // treatment, same Add to cart. The split below is only about where the price comes
                        // from, not about offering a different purchase path.
                        const unified = item as UnifiedListing
                        if (unified.source !== 'legacy') return <AssetCard key={listingKey(item)} item={item} />
                        // A legacy row is an ordinary card: same price treatment, same Add to cart. What it
                        // carries is the LIVE-rate price, not the server's snapshot, since that is what
                        // checkout will authorize. With no rate we cannot price it at all — render it as a
                        // view card rather than invite a purchase at a stale number (the banner above
                        // already explains why). By here the oracle has SETTLED: a read still in flight is
                        // held on the skeleton above (see ratePendingForLegacy), so this branch means the
                        // rate genuinely failed and never a row that is merely still loading.
                        const livePrice = priceOf(unified)
                        return livePrice == null ? (
                          <AssetCard key={listingKey(item)} item={item} mode="view" />
                        ) : (
                          <AssetCard key={listingKey(item)} item={{ ...unified, ...livePrices(unified, rate) }} />
                        )
                      })}
                      {isFetchingNextPage ? <SkeletonCards count={6} /> : null}
                    </>
                  )}
                </Grid>

                <LoadMore
                  hasNextPage={hasNextPage}
                  isFetching={isFetchingNextPage}
                  isError={isFetchNextPageError}
                  onLoadMore={() => void fetchNextPage()}
                />
              </>
            )}
          </>
        )}
      </S.Main>
    </S.Root>
  )
}
