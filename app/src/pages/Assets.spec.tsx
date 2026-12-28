import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { UnifiedListing } from '~/lib/api'
import type { AssetsProps } from '~/pages/Assets'

// Assets pulls a lot of heavy ESM transitively (checkout + names libs → decentraland-transactions
// cross-chain), which doesn't resolve under vitest — mock those seams. We only care that selecting
// the NAMEs category swaps the grid for the NAMEs page.
vi.mock('~/lib/api', () => ({
  fetchShopItems: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  fetchTrade: vi.fn()
}))
vi.mock('~/lib/collections', () => ({ fetchCatalogItems: vi.fn().mockResolvedValue({ items: [], total: 0 }) }))
vi.mock('~/lib/mana-rate', () => ({ manaWeiToCredits: () => 10, manaWeiToUsdCents: () => 100 }))
// The oracle read is a query with THREE states the grid has to tell apart (pending / errored / resolved),
// so it's a controllable stub rather than a fixed value. Default: settled with no rate (the errored case).
const { useManaRate } = vi.hoisted(() => ({
  useManaRate: vi.fn((): { data?: { rate: bigint; decimals: number }; isError: boolean; isPending: boolean } => ({
    data: undefined,
    isError: false,
    isPending: false
  }))
}))
vi.mock('~/hooks/useManaRate', () => ({ useManaRate }))
// Creator sales are flagged off until the release turns them on, so the grid's default in these tests is
// the shipped one and each Deals case opts in explicitly.
const { useCreatorSalesEnabled } = vi.hoisted(() => ({ useCreatorSalesEnabled: vi.fn(() => false) }))
vi.mock('~/hooks/useCreatorSalesEnabled', () => ({ useCreatorSalesEnabled }))
vi.mock('~/lib/buy', () => ({ buyWithCredits: vi.fn() }))
vi.mock('~/lib/gasless-config', () => ({ gaslessEnabled: () => false }))
vi.mock('~/lib/buy-gasless', () => ({
  buyGasless: vi.fn(),
  waitForSettlement: vi.fn(),
  GaslessUnavailableError: class extends Error {},
  SettlementPendingError: class extends Error {}
}))
vi.mock('~/lib/analytics', () => ({
  track: vi.fn(),
  errorCode: () => 'x',
  isUserRejection: () => false,
  // Reached through lib/ownership when a real AssetCard renders in the grid (own-listing check).
  isPrimaryItem: (item: { itemId?: string | null; tokenId?: string }) => !item.tokenId && !!item.itemId
}))

// The names lib (heavy) — stand-ins are enough for the NAMEs page to mount.
vi.mock('~/lib/names', () => ({
  NAME_MIN_LENGTH: 2,
  NAME_MAX_LENGTH: 15,
  NAME_PRICE_IN_WEI: '100000000000000000000',
  validateName: (raw: string) => (raw.trim().length >= 2 ? { ok: true } : { ok: false, reason: 'too-short' }),
  sanitizeNameInput: (raw: string) => raw.replace(/[^a-zA-Z0-9]/g, '').slice(0, 15),
  checkNameAvailability: vi.fn().mockResolvedValue('available'),
  registerNameWithUsdCredits: vi.fn()
}))

const state = {
  session: {
    address: '0xabc0000000000000000000000000000000000abc',
    identity: {},
    signer: {},
    providerType: 'injected'
  },
  signIn: vi.fn(),
  connecting: false,
  error: null,
  restore: vi.fn(),
  disconnect: vi.fn()
}
vi.mock('~/store/wallet', () => ({
  useWallet: (sel?: (s: unknown) => unknown) => (typeof sel === 'function' ? sel(state) : state)
}))

import { Assets } from '~/pages/Assets'
import { fetchShopItems } from '~/lib/api'
import { fetchCatalogItems } from '~/lib/collections'

function LocationProbe() {
  return <span data-testid="location-search">{useLocation().search}</span>
}

function renderAssets(entry = '/items', props: AssetsProps = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <Assets {...props} />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

// The filter set the grid last asked the FULL-CATALOGUE endpoint for (status all / not for sale, and
// every search — see `defaultStatusFor`).
async function lastCatalogItemsCall() {
  await waitFor(() => expect(fetchCatalogItems).toHaveBeenCalled())
  return vi.mocked(fetchCatalogItems).mock.calls.at(-1)![0]
}

// The filter set the grid last asked the server for.
async function lastShopItemsCall() {
  await waitFor(() => expect(fetchShopItems).toHaveBeenCalled())
  return vi.mocked(fetchShopItems).mock.calls.at(-1)![0]
}

beforeEach(() => {
  vi.clearAllMocks()
  useCreatorSalesEnabled.mockReturnValue(false)
  useManaRate.mockReturnValue({ data: undefined, isError: false, isPending: false })
  vi.mocked(fetchShopItems).mockResolvedValue({ items: [], total: 0 })
})

/**
 * The on-sale grid renders a legacy row at the LIVE oracle rate, and a legacy row it cannot price is
 * rendered as a view-only card instead (no purchase at a stale number). "Cannot price" has to mean the
 * oracle read FAILED, never that it is still running — the two were indistinguishable, so for the whole
 * window between the item feed landing (one request) and the oracle answering (three sequential on-chain
 * round-trips, see lib/mana-rate) the grid published every row as a VIEW card: a full-width dark CTA that
 * is not part of the on-sale card at all, with no creator line and no chips. Production makes it the rule
 * rather than a rare race — every row of /v3/catalog/unified is `source: 'legacy'`.
 */
describe('Assets — on-sale grid while the MANA oracle read is in flight', () => {
  const legacyRow = {
    id: 'l1',
    name: 'Legacy Hat',
    creator: '0xc'.padEnd(42, '0'),
    contractAddress: '0xabc',
    itemId: '3',
    category: 'wearable',
    rarity: 'rare',
    network: 'MATIC',
    chainId: 80002,
    thumbnail: '',
    priceCredits: 5,
    gender: null,
    isSmart: false,
    source: 'legacy',
    acquisition: 'trade',
    manaWei: '15000000000000000000'
  } as UnifiedListing

  it('should keep the skeleton up rather than render the row as a VIEW card', async () => {
    vi.mocked(fetchShopItems).mockResolvedValue({ items: [legacyRow], total: 1 })
    useManaRate.mockReturnValue({ data: undefined, isError: false, isPending: true })

    renderAssets()
    // The row HAS arrived (the count is rendered from the same response) — what must not have happened is
    // committing it to a card while the price it would show is still unknown.
    await waitFor(() => expect(screen.getByTestId('browse-count').textContent).toContain('1'))

    expect(screen.queryByTestId('card-view')).toBeNull()
    expect(screen.queryByTestId('card')).toBeNull()
  })

  it('should render the row as an ordinary add-to-cart card once the rate resolves', async () => {
    vi.mocked(fetchShopItems).mockResolvedValue({ items: [legacyRow], total: 1 })
    useManaRate.mockReturnValue({ data: { rate: 1n, decimals: 8 }, isError: false, isPending: false })

    renderAssets()

    expect(await screen.findByTestId('card')).toBeInTheDocument()
    expect(screen.getByTestId('card-cart')).toBeInTheDocument()
    expect(screen.queryByTestId('card-view')).toBeNull()
  })

  it('should still fall back to a VIEW card when the oracle read has settled with no rate', async () => {
    vi.mocked(fetchShopItems).mockResolvedValue({ items: [legacyRow], total: 1 })
    useManaRate.mockReturnValue({ data: undefined, isError: true, isPending: false })

    renderAssets()

    // A failed read is a real answer: the row is unpriceable, so it must not offer a purchase.
    expect(await screen.findByTestId('card-view')).toBeInTheDocument()
    expect(screen.queryByTestId('card-cart')).toBeNull()
  })
})

describe('Assets — NAMEs category', () => {
  it('should render the collectibles grid by default (not the NAMEs page)', () => {
    renderAssets()
    expect(screen.getByTestId('browse')).toBeInTheDocument()
    expect(screen.queryByTestId('names-page')).not.toBeInTheDocument()
  })

  it('should render the NAMEs page when the NAMEs category is selected', async () => {
    renderAssets()
    await userEvent.click(screen.getByRole('button', { name: 'NAMEs' }))
    expect(await screen.findByTestId('names-page')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Get your unique NAME!' })).toBeInTheDocument()
  })
})

/**
 * Picking a category two screens down the grid left the reader mid-way through a set they had never seen —
 * and past the end of a shorter one, which just looks like an empty page.
 */
describe('Assets — the viewport on a category change', () => {
  const scrollTo = vi.fn()
  beforeEach(() => {
    scrollTo.mockClear()
    vi.stubGlobal('scrollTo', scrollTo)
  })

  it('should put the grid back at the top when the category changes', async () => {
    renderAssets()
    await userEvent.click(screen.getByRole('button', { name: 'Emotes' }))

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' })
  })

  it('should put the grid back at the top when a sub-category changes', async () => {
    renderAssets()
    await userEvent.click(screen.getByRole('button', { name: 'Wearables' }))
    scrollTo.mockClear()
    await userEvent.click(screen.getByRole('button', { name: 'Head' }))

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' })
  })

  it('should leave the viewport alone for a filter that only narrows the same set', async () => {
    // Status/rarity/price keep the reader in the same shelf; only a category swaps it.
    renderAssets()
    await waitFor(() => expect(fetchShopItems).toHaveBeenCalled())
    scrollTo.mockClear()
    await userEvent.click(screen.getByRole('radio', { name: 'Not for Sale' }))

    expect(scrollTo).not.toHaveBeenCalled()
  })
})

// What a refresh replays: the address is the state, so every filter in it has to reach the query. These
// used to live in useState, so a reload sent the default query and the grid silently ignored the sidebar.
describe('Assets — the item counter while it loads', () => {
  // It used to render a bare '…', which is also what a screen reader announced. A shimmer sized to the
  // number keeps the toolbar's height so the grid below cannot shift when the count lands.
  it('should shimmer instead of showing an ellipsis, and say nothing to a screen reader', () => {
    renderAssets()

    const count = screen.getByTestId('browse-count')
    expect(screen.getByTestId('browse-count-skeleton')).toBeInTheDocument()
    expect(count.textContent).not.toContain('…')
    expect(count).toHaveAttribute('aria-busy', 'true')
  })

  it('should replace it with the real count once it lands', async () => {
    renderAssets()

    await waitFor(() => expect(screen.getByTestId('browse-count').textContent).toMatch(/\d/))
    expect(screen.queryByTestId('browse-count-skeleton')).not.toBeInTheDocument()
    expect(screen.getByTestId('browse-count')).not.toHaveAttribute('aria-busy')
  })
})

describe('Assets — filters survive a reload', () => {
  it('should send every filter the address carries to the query', async () => {
    renderAssets('/items?category=emote&rarities=epic,rare&priceMin=5&priceMax=40&smart=true')

    expect(await lastShopItemsCall()).toMatchObject({
      category: 'emote',
      rarities: ['epic', 'rare'],
      minPriceCredits: 5,
      maxPriceCredits: 40,
      isSmart: true
    })
  })

  it('should show them as applied, not just apply them', async () => {
    renderAssets('/items?rarities=epic&smart=true')

    const chips = await screen.findByTestId('filter-chips')
    expect(chips.textContent).toContain('Epic')
    expect(chips.textContent).toContain('Smart')
  })

  it('should keep the address clean when nothing is chosen', async () => {
    renderAssets('/items')

    const call = (await lastShopItemsCall())!
    expect(call).toMatchObject({ category: 'all' })
    expect(call.rarities).toBeUndefined()
    expect(call.isSmart).toBeUndefined()
  })
})

describe('Assets — category scope', () => {
  it('should search every category so emote matches are not silently dropped', async () => {
    renderAssets('/items?q=chapeau')
    expect(await lastCatalogItemsCall()).toMatchObject({ category: 'all', search: 'chapeau' })
  })

  // Shop All, not Wearables: the grid used to open on a category the visitor never picked, hiding every
  // emote behind a filter they had to discover to undo.
  it('should open on Shop All when browsing without a query', async () => {
    renderAssets('/items')
    expect(await lastShopItemsCall()).toMatchObject({ category: 'all', search: undefined })
  })

  it('should honour an explicit category from the URL', async () => {
    renderAssets('/items?q=chapeau&category=emote')
    expect(await lastCatalogItemsCall()).toMatchObject({ category: 'emote', search: 'chapeau' })
  })
})

describe('Assets — status filter in the URL', () => {
  // Radio order in the Status section: All, On Sale, Not for Sale.
  const statusRadios = () => screen.getAllByRole('radio')

  it('should default to the on-sale grid when nothing is being searched for', async () => {
    renderAssets('/items')
    await lastShopItemsCall()
    expect(fetchCatalogItems).not.toHaveBeenCalled()
  })

  it('should restore a shared not-for-sale search from the URL', async () => {
    renderAssets('/items?q=chapeau&status=not_for_sale')
    await waitFor(() => expect(fetchCatalogItems).toHaveBeenCalled())
    expect(vi.mocked(fetchCatalogItems).mock.calls.at(-1)![0]).toMatchObject({ search: 'chapeau', isOnSale: false })
    expect(fetchShopItems).not.toHaveBeenCalled()
  })

  it('should query the whole catalog, on sale or not, for the "all" status', async () => {
    renderAssets('/items?q=chapeau&status=all')
    await waitFor(() => expect(fetchCatalogItems).toHaveBeenCalled())
    expect(vi.mocked(fetchCatalogItems).mock.calls.at(-1)![0]).toMatchObject({ search: 'chapeau', isOnSale: undefined })
  })

  it('should fall back to the default in force when the URL carries a status it does not recognise', async () => {
    // A query is running, so the default it falls back to is All — the same one an absent param gets.
    renderAssets('/items?q=chapeau&status=bogus')
    await lastCatalogItemsCall()
    expect(fetchShopItems).not.toHaveBeenCalled()
  })

  it('should write the chosen status to the URL so the view can be shared', async () => {
    renderAssets('/items?q=chapeau')
    await userEvent.click(statusRadios()[2])
    await waitFor(() => expect(screen.getByTestId('location-search')).toHaveTextContent('status=not_for_sale'))
    expect(screen.getByTestId('location-search')).toHaveTextContent('q=chapeau')
  })

  it('should drop the status param again when the default is reselected', async () => {
    // Under a query the default is All, so it is All — radio 0 — that leaves the URL clean again.
    renderAssets('/items?q=chapeau&status=not_for_sale')
    await userEvent.click(statusRadios()[0])
    await waitFor(() => expect(screen.getByTestId('location-search')).not.toHaveTextContent('status='))
  })
})

/**
 * SEARCHING IS NOT BROWSING.
 *
 * The Status filter defaults to On Sale, which is right for a storefront and wrong for a search: the grid
 * reads the credit-buyable feed there, so an item with no live listing could not be found by name at all.
 * Reported against an Ethereum wearable whose only order expired in 2025; on production "torso" returned
 * 8 of its 26 items. So a query moves the DEFAULT to All — and because `useUrlFilters` only writes a value
 * that differs from its default, an explicit pick still spells itself out in the URL and still wins.
 */
describe('Assets — the status a search runs under', () => {
  it('should read the whole catalogue when a query is running, not just what is on sale', async () => {
    renderAssets('/items?q=torso')

    await waitFor(() => expect(fetchCatalogItems).toHaveBeenCalled())
    expect(vi.mocked(fetchCatalogItems).mock.calls.at(-1)![0]).toMatchObject({ search: 'torso' })
    // The on-sale feed is the one that was dropping the item, so it must not be what a search reads.
    expect(fetchShopItems).not.toHaveBeenCalled()
  })

  it('should name the On Sale chip correctly, since a search is what lets that status become one', async () => {
    renderAssets('/items?q=torso&status=on_sale')

    await waitFor(() => expect(fetchShopItems).toHaveBeenCalled())
    // Scoped to the chip row: "On Sale" also names a sidebar radio. The chip only exists because On Sale
    // stopped being the default here, and labelling it off a two-branch ternary called it "Not for Sale" —
    // the wrong filter, on the one flow this change exists to support.
    const chips = await screen.findByTestId('filter-chips')
    expect(within(chips).getByText('On Sale')).toBeInTheDocument()
    expect(within(chips).queryByText('Not for Sale')).not.toBeInTheDocument()
  })

  it('should let an explicit On Sale survive a query, which is the pick the default would otherwise swallow', async () => {
    renderAssets('/items?q=torso&status=on_sale')

    await waitFor(() => expect(fetchShopItems).toHaveBeenCalled())
    expect(vi.mocked(fetchShopItems).mock.calls.at(-1)![0]).toMatchObject({ search: 'torso' })
    expect(fetchCatalogItems).not.toHaveBeenCalled()
  })
})

/**
 * The grid, pinned to a set of collections — what the seasonal event renders.
 *
 * Reusing this page rather than copying it is what keeps the event's filters, chips, sorting and cards
 * identical to the ordinary grid. The properties below are the ones that reuse depends on, and each was a
 * trap before it was a prop.
 */
describe('Assets — a page that fixes the category and adds its own toggle', () => {
  it('asks for that category, leaves the Category section out and draws the toggle', async () => {
    const onChange = vi.fn()
    renderAssets('/items?category=wearable', {
      lockCategory: 'emote',
      toggle: { label: 'fireworks2026', on: true, onChange }
    })

    expect((await lastShopItemsCall())!.category).toBe('emote')
    expect(screen.queryByRole('button', { name: /^Category/ })).toBeNull()
    await userEvent.click(screen.getByRole('switch', { name: 'fireworks2026' }))
    expect(onChange).toHaveBeenCalledWith(false)
  })

  it('ignores a sub-category left in the url, whose only control it hides', async () => {
    renderAssets('/items?category=wearable&subCategory=Hat', { lockCategory: 'emote' })

    const call = (await lastShopItemsCall())!
    expect(call.category).toBe('emote')
    expect(call.wearableCategories).toBeUndefined()
  })

  it('shows skeletons and asks for nothing while the set is still resolving', async () => {
    renderAssets('/items', { contracts: [], itemIds: [], setPending: true })

    expect(screen.getAllByTestId('browse-count-skeleton').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('browse-empty')).toBeNull()
    expect(fetchShopItems).not.toHaveBeenCalled()
  })

  it('shows the error, not an empty state, when the set could not be resolved', async () => {
    renderAssets('/items', { contracts: [], itemIds: [], setFailed: true })

    await screen.findByTestId('browse-error')
    expect(screen.queryByTestId('browse-empty')).toBeNull()
    expect(fetchShopItems).not.toHaveBeenCalled()
  })
})

describe('Assets — pinned to a set of collections', () => {
  const A = '0xabc0000000000000000000000000000000000001'
  const B = '0xdef0000000000000000000000000000000000002'

  it('asks both feeds for only those collections', async () => {
    renderAssets('/items', { contracts: [A, B] })

    expect((await lastShopItemsCall())!.contractAddresses).toEqual([A, B])
  })

  it('asks for nothing at all when the set resolved to none', async () => {
    // THE safety property. Both feeds read an absent collection filter as "no filter", so a request
    // carrying an empty set comes back as the whole catalogue — rendered as if it were the event. The
    // query must not go out.
    renderAssets('/items', { contracts: [] })

    await screen.findByTestId('browse-empty')
    expect(fetchShopItems).not.toHaveBeenCalled()
    expect(fetchCatalogItems).not.toHaveBeenCalled()
  })

  it('leaves the whole catalogue alone when no set is given', async () => {
    renderAssets('/items')

    expect((await lastShopItemsCall())!.contractAddresses).toBeUndefined()
  })

  it('asks the on-sale feed for the individual items too', async () => {
    renderAssets('/items', { itemIds: [`${A}-3`, `${B}-7`] })

    expect((await lastShopItemsCall())!.itemIds).toEqual([`${A}-3`, `${B}-7`])
  })

  it('still queries when the collections resolved to none but items were named', async () => {
    // The half of the rule that is easy to get wrong. `contracts: []` alone must not query, but alongside
    // named items it means only that the collection lookup found nothing — and the items still stand.
    renderAssets('/items', { contracts: [], itemIds: [`${A}-3`] })

    const call = (await lastShopItemsCall())!
    expect(call.itemIds).toEqual([`${A}-3`])
    expect(call.contractAddresses).toBeUndefined()
  })

  it('asks for nothing at all when every set resolved to none', async () => {
    renderAssets('/items', { contracts: [], itemIds: [] })

    await screen.findByTestId('browse-empty')
    expect(fetchShopItems).not.toHaveBeenCalled()
    expect(fetchCatalogItems).not.toHaveBeenCalled()
  })

  it('shows the empty state, not skeletons, when a loaded set narrows to none', async () => {
    // A page's toggle can swap a loaded set for one nobody has entered yet. The disabled query keeps the
    // previous answer as placeholder data, which used to hold the skeletons on screen for good.
    vi.mocked(fetchShopItems).mockResolvedValue({ items: [], total: 5 })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const tree = (props: AssetsProps) => (
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/items']}>
          <Assets {...props} />
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender } = render(tree({ contracts: [A] }))
    await waitFor(() => expect(screen.getByTestId('browse-count').textContent).toBe('5 Items'))

    rerender(tree({ contracts: [], itemIds: [] }))

    await screen.findByTestId('browse-empty')
    expect(screen.getByTestId('browse-count').textContent).toBe('0 Items')
    expect(fetchShopItems).toHaveBeenCalledTimes(1)
  })

  it('keeps the buyable grid when the reader searches', async () => {
    // Unpinned, a search flips Status to "everything", which swaps the unified feed for the full
    // catalogue one and its view-only cards.
    renderAssets('/items?q=hat', { lockStatus: 'on_sale' })

    await waitFor(() => expect(fetchShopItems).toHaveBeenCalled())
    expect(fetchCatalogItems).not.toHaveBeenCalled()
  })

  it('refuses a NAMEs category it never offered', async () => {
    // The URL is user-editable: `?category=names` would otherwise render the NAMEs page inside a surface
    // whose filter panel never listed it.
    renderAssets('/items?category=names', { hideNames: true })

    expect(screen.queryByTestId('names-page')).not.toBeInTheDocument()
    await waitFor(() => expect(fetchShopItems).toHaveBeenCalled())
  })

  it('still offers NAMEs on the ordinary grid', async () => {
    renderAssets('/items?category=names')

    expect(await screen.findByTestId('names-page')).toBeInTheDocument()
  })
})

/**
 * A search opens ranked by relevance — the server's default for a query, spelled out by the client so an
 * explicit choice can still differ from it. Search wins over Deals, and a stale `sort=relevance` without a
 * query falls back rather than reach the server.
 */
describe('Assets — the sort a search opens on', () => {
  it('should rank a search by relevance, on the full-catalogue feed the search reads', async () => {
    renderAssets('/items?q=hat')
    const call = (await lastCatalogItemsCall())!

    expect(call.search).toBe('hat')
    expect(call.sortBy).toBe('relevance')
    expect(fetchShopItems).not.toHaveBeenCalled()
  })

  it('should let an explicitly chosen sort win over relevance', async () => {
    renderAssets('/items?q=hat&sort=price-asc')
    const call = (await lastCatalogItemsCall())!

    expect(call.sortBy).toBe('cheapest')
  })

  it('should keep relevance when the Deals filter is on too: the query is the stronger signal', async () => {
    useCreatorSalesEnabled.mockReturnValue(true)
    renderAssets('/items?q=hat&deals=true')
    const call = (await lastShopItemsCall())!

    expect(call.sortBy).toBe('relevance')
  })

  it('should fall back to newest when the URL carries relevance but no query', async () => {
    renderAssets('/items?sort=relevance')
    const call = (await lastShopItemsCall())!

    expect(call.sortBy).toBe('newest')
    expect(call.search).toBeUndefined()
  })

  it('should offer Relevance in the sort menu, selected, while a query runs', async () => {
    renderAssets('/items?q=hat')
    await lastCatalogItemsCall()
    await userEvent.click(screen.getByLabelText('Sort by'))

    expect(screen.getByRole('option', { name: 'Relevance' })).toHaveAttribute('aria-selected', 'true')
  })

  it('should not offer Relevance without a query, and select Newest when the URL still carries it', async () => {
    renderAssets('/items?sort=relevance')
    await lastShopItemsCall()
    await userEvent.click(screen.getByLabelText('Sort by'))

    expect(screen.queryByRole('option', { name: 'Relevance' })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Newest' })).toHaveAttribute('aria-selected', 'true')
  })
})

/**
 * The Deals filter asks the server for the half of the catalogue a creator is discounting right now.
 *
 * It is NOT `onSale`, which this grid already sends to mean "listed at all" — the two read alike and
 * select opposite halves, so a test pins which one goes out.
 */
describe('Assets — the Deals filter', () => {
  beforeEach(() => useCreatorSalesEnabled.mockReturnValue(true))

  describe('and it is off, which is the default', () => {
    it('should not narrow the grid to discounted listings', async () => {
      renderAssets()
      const call = (await lastShopItemsCall())!

      expect(call.discounted).toBeUndefined()
      expect(call.onSale).toBe(true)
      expect(call.sortBy).toBe('newest')
    })
  })

  describe('and the URL asks for it', () => {
    it('should ask the server for discounted listings only', async () => {
      renderAssets('/items?deals=true')
      const call = (await lastShopItemsCall())!

      expect(call.discounted).toBe(true)
      // Still "listed": a discount narrows the listed set, it does not replace the condition.
      expect(call.onSale).toBe(true)
    })

    it('should rank by the size of the discount, which is the only useful default here', async () => {
      renderAssets('/items?deals=true')
      const call = (await lastShopItemsCall())!

      expect(call.sortBy).toBe('discount')
    })

    it('should let an explicitly chosen sort win over that default', async () => {
      renderAssets('/items?deals=true&sort=price-asc')
      const call = (await lastShopItemsCall())!

      expect(call.discounted).toBe(true)
      expect(call.sortBy).toBe('cheapest')
    })
  })

  // While searching, Status defaults to All, which reads the full catalogue: that endpoint cannot filter by
  // discount, so the filter was silently dropped and the grid kept every match.
  describe('and a search is running', () => {
    let call: Awaited<ReturnType<typeof lastShopItemsCall>>

    beforeEach(async () => {
      renderAssets('/items?q=burnout&deals=true')
      call = await lastShopItemsCall()
    })

    it('should ask the on-sale feed for discounted matches only', () => {
      expect(call).toMatchObject({ search: 'burnout', discounted: true })
    })

    it('should not ask the full catalogue, which cannot filter by discount', () => {
      expect(fetchCatalogItems).not.toHaveBeenCalled()
    })
  })

  describe('and Status is All', () => {
    let call: Awaited<ReturnType<typeof lastShopItemsCall>>

    beforeEach(async () => {
      renderAssets('/items?status=all&deals=true')
      call = await lastShopItemsCall()
    })

    it('should still narrow the grid to discounted listings, since every deal is on sale', () => {
      expect(call?.discounted).toBe(true)
    })
  })

  // The on-sale query's key does not carry Status, so switching to Not for Sale with Deals on only turns the
  // query off over data it already cached: the deals stayed on screen under a Not for Sale chip.
  describe('and the buyer switches Status to Not for Sale with deals already on screen', () => {
    beforeEach(async () => {
      const deal = {
        id: 'd1',
        name: 'Discounted Hat',
        creator: '0xc'.padEnd(42, '0'),
        contractAddress: '0xabc',
        itemId: '3',
        category: 'wearable',
        rarity: 'rare',
        network: 'MATIC',
        chainId: 80002,
        thumbnail: '',
        priceCredits: 36,
        compareAtCredits: 120,
        gender: null,
        isSmart: false,
        source: 'native',
        acquisition: 'trade'
      } as UnifiedListing
      vi.mocked(fetchShopItems).mockResolvedValue({ items: [deal], total: 1 })
      renderAssets('/items?deals=true')
      await screen.findByText('Discounted Hat')
      await userEvent.click(screen.getByRole('radio', { name: 'Not for Sale' }))
    })

    it('should drop the deals and show the empty grid', async () => {
      await screen.findByTestId('browse-empty')
      expect(screen.queryByText('Discounted Hat')).not.toBeInTheDocument()
    })
  })

  describe('and Status is Not for Sale', () => {
    beforeEach(async () => {
      renderAssets('/items?status=not_for_sale&deals=true')
      await screen.findByTestId('browse-empty')
    })

    it('should ask for nothing and show the empty grid, since a deal is always on sale', () => {
      expect([vi.mocked(fetchShopItems).mock.calls.length, vi.mocked(fetchCatalogItems).mock.calls.length]).toEqual([
        0, 0
      ])
    })
  })

  describe('and the buyer turns it on', () => {
    it('should spell the filter out in the URL, so the grid survives a refresh or a shared link', async () => {
      renderAssets()
      await userEvent.click(await screen.findByTestId('deals-toggle'))

      await waitFor(() => expect(screen.getByTestId('location-search').textContent).toContain('deals=true'))
    })
  })

  describe('and the buyer clears the applied filter', () => {
    it('should drop the discount sort with it, rather than rank a grid where nothing is discounted', async () => {
      renderAssets('/items?deals=true')
      await waitFor(() => expect(screen.getByTestId('location-search').textContent).toContain('deals=true'))

      await userEvent.click(await screen.findByTestId('deals-toggle'))

      await waitFor(() => expect(screen.getByTestId('location-search').textContent).not.toContain('deals=true'))
      const call = (await lastShopItemsCall())!
      expect(call.discounted).toBeUndefined()
      expect(call.sortBy).toBe('newest')
    })
  })
})

describe('Assets — the Deals filter before the release turns it on', () => {
  beforeEach(() => useCreatorSalesEnabled.mockReturnValue(false))

  it('should not offer the switch at all', async () => {
    renderAssets()
    await waitFor(() => expect(fetchShopItems).toHaveBeenCalled())

    expect(screen.queryByTestId('deals-toggle')).toBeNull()
  })

  it('should ignore a hand-typed ?deals=true, so the URL cannot reach the feature either', async () => {
    renderAssets('/items?deals=true')
    const call = (await lastShopItemsCall())!

    expect(call.discounted).toBeUndefined()
    // And the discount ranking does not leak in through the sort default.
    expect(call.sortBy).toBe('newest')
  })
})
