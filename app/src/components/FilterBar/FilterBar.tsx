import { RARITIES } from '~/lib/rarity'
import { ReactNode, useState } from 'react'
import type { ShopSort } from '~/lib/api'
import { Chevron } from '~/components/Chevron'
import { Dropdown } from '~/components/Dropdown'
import { Pop, Check } from '~/styles/filterPop.styles'
import { TextSkeleton } from '~/styles/skeleton.styles'
import { t } from '~/intl/i18n'
import * as S from './FilterBar.styles'
import { theme } from '~/styles/theme'

// Main-area toolbar for the unified browse grid: the result count + applied-filter chips on the left
// and the Sort By dropdown (+ a mobile-only Filters pill) on the right (Figma nodes 1256-293193 /
// 1304-310186). Owns the single-open-panel state + the click-away scrim used by the inline filters.
// Assets drives Category/Price/Rarity/Status/Smart from the page sidebar and passes `chips`; Collection
// and Creator instead keep Rarity + Price inline in the bar via the optional filter slots below.

// Rarity order + colors follow the Figma "Rarities/*" tokens (see styles/theme.ts `rarities`).
export { RARITIES }

// Labels match the Figma sort menu. The server supports newest/cheapest/most_expensive/name (plus
// discount and relevance, offered only where they mean something) — there is no dedicated "recently
// listed" sort, so "Newest" covers it.
// `label` holds an i18n key (translated at render — see the Dropdown below) so the menu follows the
// active locale; consumers only read `.key`/`.server`.
export const SORTS: { key: string; label: string; server: ShopSort }[] = [
  { key: 'newest', label: 'filterBar.sortNewest', server: 'newest' },
  { key: 'price-asc', label: 'filterBar.sortCheapest', server: 'cheapest' },
  { key: 'price-desc', label: 'filterBar.sortMostExpensive', server: 'most_expensive' },
  { key: 'name', label: 'filterBar.sortName', server: 'name' }
]

/**
 * The relevance sort, offered only while a query runs and listed first, since it is what a search opens
 * on. Without a query every row would tie, so it is not part of SORTS.
 */
export const RELEVANCE_SORT: { key: string; label: string; server: ShopSort } = {
  key: 'relevance',
  label: 'filterBar.sortRelevance',
  server: 'relevance'
}

/**
 * The sort menu while the Deals filter is on, biggest discount first.
 *
 * A separate list rather than a fifth entry in SORTS: ranking by discount is meaningless on a grid that
 * is not filtered to discounted listings — everything ties at zero — so the option only appears where it
 * means something.
 */
export const DEALS_SORTS: { key: string; label: string; server: ShopSort }[] = [
  { key: 'discount', label: 'filterBar.sortBiggestDiscount', server: 'discount' },
  ...SORTS
]

/** A page's on/off filter, drawn as a labelled switch beside Sort By. */
export type ToolbarToggle = { label: string; on: boolean; onChange: (on: boolean) => void }

/** An applied-filter chip: a label + the handler that removes just that filter. */
export type FilterChip = { key: string; label: string; onRemove: () => void }

/** Controls which popover (if any) is open — only one at a time. */
export type PanelController = {
  open: string | null
  toggle: (key: string) => void
  close: () => void
}

/**
 * A filter trigger + its popover (checkbox/range style), wired to the shared panel controller. Used by
 * the built-in Rarity filter and the page-specific slots so they match styling + single-open behavior.
 * For a single-select dropdown (Sort By), use the standalone <Dropdown> instead.
 */
export function FilterPanel({
  panelKey,
  label,
  active,
  badge,
  panel,
  children
}: {
  panelKey: string
  label: ReactNode
  active?: boolean
  badge?: number
  panel: PanelController
  children: ReactNode
}) {
  const isOpen = panel.open === panelKey
  return (
    <S.Item>
      <S.Trigger
        type="button"
        data-open={isOpen || undefined}
        data-active={active || undefined}
        onClick={() => panel.toggle(panelKey)}
      >
        {label} {badge ? <S.Badge>{badge}</S.Badge> : null} <Chevron up={isOpen} size={24} color={theme.colors.text2} />
      </S.Trigger>
      {isOpen ? children : null}
    </S.Item>
  )
}

export function FilterBar({
  sort,
  onSort,
  sortOptions = SORTS,
  total,
  loading,
  query,
  onOpenFilters,
  chips,
  onClearChips,
  rarities,
  onToggleRarity,
  rarityOptions = RARITIES,
  anyActive,
  onClear,
  renderLeading,
  renderTrailing,
  search,
  toggle
}: {
  sort: string
  onSort: (key: string) => void
  sortOptions?: { key: string; label: string; server: ShopSort }[]
  total: number
  loading: boolean
  query?: string
  /** Opens the mobile filters drawer. The Filters pill only shows on small screens (CSS). */
  onOpenFilters?: () => void
  /** Applied-filter chips (Assets sidebar filters); each removes just its own filter. */
  chips?: FilterChip[]
  /** Clears every applied filter (the "Clear all" link beside the chips). */
  onClearChips?: () => void
  // Inline-filter slots for pages that keep Rarity/Price in the bar itself (Collection, Creator)
  // rather than in the page sidebar (Assets). All optional: a page opts into the inline filter row by
  // passing them; when omitted the bar renders just the count + Sort (+ mobile Filters button).
  rarities?: string[]
  onToggleRarity?: (rarity: string) => void
  rarityOptions?: string[]
  anyActive?: boolean
  onClear?: () => void
  /** Rendered before the Rarity panel (e.g. Market's Section dropdown). */
  renderLeading?: (panel: PanelController) => ReactNode
  /** Rendered after the Rarity panel (e.g. the Price range panel). */
  renderTrailing?: (panel: PanelController) => ReactNode
  /**
   * A page-scoped search field, rendered in the toolbar beside Sort By (Figma: count on the left, search
   * then SORT BY on the right). My Items passes its own-holdings search here.
   *
   * A slot rather than props (value/onChange/placeholder) because the field is the page's: it owns the
   * debounce, the query state and the URL sync, and a bar that only lays it out cannot own any of that.
   * Pages that don't pass it are unchanged — nothing about the toolbar's layout is conditional on it.
   */
  search?: ReactNode
  toggle?: ToolbarToggle
}) {
  const [open, setOpen] = useState<string | null>(null)
  const panel: PanelController = {
    open,
    toggle: key => setOpen(current => (current === key ? null : key)),
    close: () => setOpen(null)
  }
  // Pages using the inline filter row opt in via any of the filter slots; the rest (Assets) drive
  // filters from the sidebar and only pass the mobile drawer trigger + applied chips.
  const hasInlineFilters = !!onToggleRarity || !!renderLeading || !!renderTrailing

  return (
    <>
      {open ? <S.Scrim onClick={panel.close} aria-hidden /> : null}
      <S.Toolbar data-testid="browse-toolbar">
        <S.Count data-testid="browse-count" aria-busy={loading || undefined}>
          {loading ? (
            /* Not read aloud: a shimmer is not information, and the count announces itself once it is
               real. The '…' this replaces was announced as an ellipsis. Width covers "1,234 items". */
            <TextSkeleton className="skeleton" width={72} data-testid="browse-count-skeleton" aria-hidden />
          ) : (
            <>
              {t('filterBar.count', { count: total })}
              {query ? ` ${t('filterBar.forQuery', { query })}` : ''}
            </>
          )}
        </S.Count>

        {chips && chips.length ? (
          <S.Chips data-testid="filter-chips">
            {chips.map(c => (
              <S.Chip
                key={c.key}
                type="button"
                onClick={c.onRemove}
                aria-label={t('filterBar.removeFilter', { filter: c.label })}
              >
                <span>{c.label}</span>
                <S.ChipClose name="close" aria-hidden />
              </S.Chip>
            ))}
            {onClearChips ? (
              <S.ClearAll type="button" onClick={onClearChips}>
                {t('filterBar.clearAll')}
              </S.ClearAll>
            ) : null}
          </S.Chips>
        ) : null}

        {hasInlineFilters ? (
          <S.Filters>
            {renderLeading?.(panel)}

            {onToggleRarity ? (
              <FilterPanel
                panelKey="rarity"
                label={t('filterBar.rarity')}
                active={(rarities?.length ?? 0) > 0}
                badge={rarities?.length || undefined}
                panel={panel}
              >
                <Pop data-variant="rarity">
                  {rarityOptions.map(r => (
                    <Check key={r}>
                      <input
                        type="checkbox"
                        checked={rarities?.includes(r) ?? false}
                        onChange={() => onToggleRarity(r)}
                      />
                      <span>{r}</span>
                    </Check>
                  ))}
                </Pop>
              </FilterPanel>
            ) : null}

            {renderTrailing?.(panel)}

            {anyActive ? (
              <S.ClearAll
                type="button"
                onClick={() => {
                  onClear?.()
                  panel.close()
                }}
              >
                {t('filterBar.clearAll')}
              </S.ClearAll>
            ) : null}
          </S.Filters>
        ) : null}

        <S.Right>
          {search ? <S.Search>{search}</S.Search> : null}
          {toggle ? (
            <S.Toggle
              type="button"
              role="switch"
              aria-checked={toggle.on}
              data-on={toggle.on || undefined}
              data-testid="toolbar-toggle"
              onClick={() => toggle.onChange(!toggle.on)}
            >
              {toggle.label}
              <S.ToggleTrack aria-hidden />
            </S.Toggle>
          ) : null}
          <Dropdown
            label={t('filterBar.sortBy')}
            ariaLabel={t('filterBar.sortBy')}
            value={sort}
            options={sortOptions.map(s => ({ value: s.key, label: t(s.label) }))}
            onChange={onSort}
            align="right"
            open={panel.open === 'sort'}
            onOpenChange={next => (next ? panel.toggle('sort') : panel.close())}
          />
          {onOpenFilters ? (
            <S.FiltersPill type="button" data-testid="open-filters" onClick={onOpenFilters}>
              {t('filterBar.filters')}
              <S.FiltersPillIcon name="filter" aria-hidden />
            </S.FiltersPill>
          ) : null}
        </S.Right>
      </S.Toolbar>
    </>
  )
}
