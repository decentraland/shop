import { useState, type ReactNode } from 'react'
import { CATEGORIES, CategoryFilter } from '~/components/CategoryFilter'
import { Chevron } from '~/components/Chevron'
import { Tooltip } from '~/components/Tooltip'
import { RARITIES } from '~/components/FilterBar'
import { CURRENCY } from '~/lib/currency'
import {
  PRICE_SLIDER_MAX,
  PRICE_SLIDER_STEPS,
  priceToSliderPct,
  priceToSliderPos,
  sliderPosToPrice
} from '~/lib/price-slider'
import { rarityLabel } from '~/lib/rarity'
import { t } from '~/intl/i18n'
import { theme } from '~/styles/theme'
import * as S from './Filters.styles'

// Status of a listing: everything, only-listed (on sale), or only not-listed. Wired to a query param;
// 'all' is the default and adds no filter.
export type FilterStatus = 'all' | 'on_sale' | 'not_for_sale'

// Human label for a sub-category key (keys double as labels — "Upper Body" — but fall back to the
// category-map labelKey when one exists).
function subCategoryLabel(key: string): string {
  for (const top of CATEGORIES) {
    const sub = top.subs?.find(s => s.key === key)
    if (sub) return t(sub.labelKey)
  }
  return key
}

// Exported so other sidebars (e.g. My Assets) render IDENTICAL collapsible filter groups.
export function FilterSection({
  title,
  open,
  onToggle,
  summary,
  desktopStatic,
  headerTestId,
  headerAria,
  children
}: {
  title: string
  open: boolean
  onToggle: () => void
  summary?: string
  desktopStatic?: boolean
  headerTestId?: string
  headerAria?: string
  children: ReactNode
}) {
  const chevron = <Chevron up={open} size={24} color={theme.colors.softWhite} />
  return (
    <S.Section>
      <S.Header
        type="button"
        desktopStatic={desktopStatic}
        onClick={onToggle}
        aria-expanded={open}
        aria-label={headerAria}
        data-testid={headerTestId}
      >
        <S.Title>{title}</S.Title>
        {desktopStatic ? <S.HeaderChevronDesktopHidden>{chevron}</S.HeaderChevronDesktopHidden> : chevron}
      </S.Header>
      {!open && summary ? <S.Summary desktopHidden={desktopStatic}>{summary}</S.Summary> : null}
      <S.Content open={open} desktopStatic={desktopStatic}>
        <S.ContentInner>{children}</S.ContentInner>
      </S.Content>
    </S.Section>
  )
}

export function Filters({
  category,
  subCategory,
  onCategory,
  onSub,
  priceMin,
  priceMax,
  onPriceMin,
  onPriceMax,
  rarities,
  onToggleRarity,
  status,
  onStatus,
  smart,
  onSmart,
  deals,
  onDeals,
  hideNames = false,
  hideCategory = false,
  collections = false,
  onCollections
}: {
  category: string
  subCategory: string | null
  onCategory: (key: string) => void
  onSub: (key: string | null) => void
  priceMin: string
  priceMax: string
  onPriceMin: (v: string) => void
  onPriceMax: (v: string) => void
  rarities: string[]
  onToggleRarity: (r: string) => void
  status: FilterStatus
  onStatus: (s: FilterStatus) => void
  smart: boolean
  onSmart: (v: boolean) => void
  /** Only listings a creator currently discounts. Absent on the surfaces that do not offer it. */
  deals?: boolean
  onDeals?: (v: boolean) => void
  // Creator page: no NAMEs entry, plus a "Collections" destination after the categories. Passed
  // through to CategoryFilter so the creator storefront reuses this sidebar rather than growing a
  // second one.
  hideNames?: boolean
  /** Leaves the Category section out, for a surface that fixes the category itself. */
  hideCategory?: boolean
  collections?: boolean
  onCollections?: () => void
}) {
  // Rarity starts collapsed (mirrors the previous sidebar + keeps the browse e2e meaningful); the rest
  // open by default so their content shows straight away.
  const [openCategory, setOpenCategory] = useState(true)
  const [openPrice, setOpenPrice] = useState(true)
  const [openRarity, setOpenRarity] = useState(false)
  const [openStatus, setOpenStatus] = useState(true)
  const [openType, setOpenType] = useState(true)

  const min = priceMin && !Number.isNaN(Number(priceMin)) ? Number(priceMin) : undefined
  const max = priceMax && !Number.isNaN(Number(priceMax)) ? Number(priceMax) : undefined

  /**
   * While a thumb is held its value lives here instead of in the URL.
   *
   * Every tick used to write the URL, so a single drag refetched the grid dozens of times, and each refetch
   * swapped the loaded cards for placeholders — the page collapsed and sprang back under the reader's
   * cursor. Everything the control draws (thumb, fill, the two figures under the track, the Min/Max boxes)
   * reads the dragged value, so the slider still follows the finger; only the RESULTS wait for the release.
   */
  const [drag, setDrag] = useState<{ min?: number; max?: number }>({})

  const committedMin = min != null ? Math.min(min, PRICE_SLIDER_MAX) : 0
  const committedMax = max != null ? Math.min(max, PRICE_SLIDER_MAX) : PRICE_SLIDER_MAX
  const sliderMin = drag.min ?? committedMin
  const sliderMax = drag.max ?? committedMax
  // The thumbs run on the track's own scale, which is not the price scale — see lib/price-slider.
  const minPct = priceToSliderPct(sliderMin)
  const maxPct = priceToSliderPct(sliderMax)
  // An endpoint of the range is "no filter", which the URL spells as absent rather than as a number.
  const minText = (n: number) => (n <= 0 ? '' : String(n))
  const maxText = (n: number) => (n >= PRICE_SLIDER_MAX ? '' : String(n))

  function onSlideMin(pos: number) {
    setDrag(d => {
      const max = d.max ?? committedMax
      return { ...d, min: Math.min(sliderPosToPrice(pos), max) }
    })
  }
  function onSlideMax(pos: number) {
    setDrag(d => {
      const min = d.min ?? committedMin
      return { ...d, max: Math.max(sliderPosToPrice(pos), min) }
    })
  }
  // Release — pointer, key or focus leaving mid-gesture — is what reaches the URL and so the grid.
  function commitSlide() {
    if (drag.min === undefined && drag.max === undefined) return
    if (drag.min !== undefined) onPriceMin(minText(drag.min))
    if (drag.max !== undefined) onPriceMax(maxText(drag.max))
    setDrag({})
  }

  const categoryLabelKey = CATEGORIES.find(c => c.key === category)?.labelKey
  const categorySummary = collections
    ? t('categories.collections')
    : subCategory
      ? subCategoryLabel(subCategory)
      : // 'all' (Shop All) is the default everywhere, so it is not worth summarising — anything else is a
        // filter the visitor chose and has to be readable with the section collapsed.
        categoryLabelKey && category !== 'all'
        ? t(categoryLabelKey)
        : ''
  const priceSummary = min != null || max != null ? `${priceMin || '0'}-${priceMax || '∞'}` : ''
  const raritySummary = RARITIES.filter(r => rarities.includes(r))
    .map(rarityLabel)
    .join(', ')
  const statusSummary =
    status === 'on_sale' ? t('filter.onSale') : status === 'not_for_sale' ? t('filter.notForSale') : ''
  const typeSummary = [onDeals && deals ? t('filter.deals') : '', smart ? t('filter.smart') : '']
    .filter(Boolean)
    .join(', ')

  return (
    <S.Root>
      {hideCategory ? null : (
        <>
          <FilterSection
            title={t('assets.category')}
            open={openCategory}
            onToggle={() => setOpenCategory(o => !o)}
            summary={categorySummary}
            desktopStatic
          >
            <CategoryFilter
              category={category}
              subCategory={subCategory}
              onCategory={onCategory}
              onSub={onSub}
              hideNames={hideNames}
              collections={collections}
              onCollections={onCollections}
            />
          </FilterSection>

          <S.Divider />
        </>
      )}

      <FilterSection
        title={t('filter.price')}
        open={openPrice}
        onToggle={() => setOpenPrice(o => !o)}
        summary={priceSummary}
        desktopStatic
      >
        <S.PriceInputs>
          <S.PriceField>
            <S.PriceFieldLabel>{t('assets.min')}</S.PriceFieldLabel>
            <S.PriceBox>
              <S.PriceInput
                type="number"
                min="0"
                aria-label={t('assets.minPriceAria')}
                placeholder="0"
                value={drag.min !== undefined ? minText(drag.min) : priceMin}
                onChange={e => onPriceMin(e.target.value)}
              />
            </S.PriceBox>
          </S.PriceField>
          <S.PriceTo>{t('assets.priceTo')}</S.PriceTo>
          <S.PriceField>
            <S.PriceFieldLabel>{t('assets.max')}</S.PriceFieldLabel>
            <S.PriceBox>
              <S.PriceInput
                type="number"
                min="0"
                aria-label={t('assets.maxPriceAria')}
                placeholder="0"
                value={drag.max !== undefined ? maxText(drag.max) : priceMax}
                onChange={e => onPriceMax(e.target.value)}
              />
            </S.PriceBox>
          </S.PriceField>
        </S.PriceInputs>

        <S.Slider>
          <S.SliderTrack aria-hidden />
          <S.SliderFill minPct={minPct} maxPct={maxPct} aria-hidden />
          <S.SliderInput
            type="range"
            min={0}
            max={PRICE_SLIDER_STEPS}
            value={priceToSliderPos(sliderMin)}
            aria-label={t('assets.minPriceSliderAria')}
            aria-valuetext={sliderMin.toLocaleString()}
            // Past the middle it is Min that ends up pinned against the ceiling, so it takes the top of
            // the stack there — see SliderInput for what the pair does when the thumbs meet.
            data-on-top={minPct >= 50 ? '' : undefined}
            onChange={e => onSlideMin(Number(e.target.value))}
            onPointerUp={commitSlide}
            onKeyUp={commitSlide}
            onBlur={commitSlide}
          />
          <S.SliderInput
            type="range"
            min={0}
            max={PRICE_SLIDER_STEPS}
            value={priceToSliderPos(sliderMax)}
            aria-label={t('assets.maxPriceSliderAria')}
            aria-valuetext={sliderMax.toLocaleString()}
            onChange={e => onSlideMax(Number(e.target.value))}
            onPointerUp={commitSlide}
            onKeyUp={commitSlide}
            onBlur={commitSlide}
          />
        </S.Slider>

        <S.SliderRange>
          <S.SliderRangeVal>
            <S.RangeCoin name={CURRENCY.iconName} aria-hidden />
            {sliderMin.toLocaleString()}
          </S.SliderRangeVal>
          <S.SliderRangeVal>
            <S.RangeCoin name={CURRENCY.iconName} aria-hidden />
            {sliderMax.toLocaleString()}
          </S.SliderRangeVal>
        </S.SliderRange>
      </FilterSection>

      <S.Divider />

      <FilterSection
        title={t('assets.rarity')}
        open={openRarity}
        onToggle={() => setOpenRarity(o => !o)}
        summary={raritySummary}
        headerTestId="sidebar-section-toggle"
      >
        <S.RarityChips data-testid="rarity-filter">
          {RARITIES.map(r => {
            const selected = rarities.includes(r)
            return (
              <S.RarityChip
                key={r}
                type="button"
                selected={selected}
                aria-pressed={selected}
                onClick={() => onToggleRarity(r)}
                data-testid="rarity-filter-check"
              >
                <S.RaritySwatch color={theme.rarities[r as keyof typeof theme.rarities]}>
                  {selected ? <S.RaritySwatchCheck name="check" aria-hidden /> : null}
                </S.RaritySwatch>
                <S.RarityName selected={selected}>{rarityLabel(r)}</S.RarityName>
              </S.RarityChip>
            )
          })}
        </S.RarityChips>
      </FilterSection>

      <S.Divider />

      <FilterSection
        title={t('filter.status')}
        open={openStatus}
        onToggle={() => setOpenStatus(o => !o)}
        summary={statusSummary}
      >
        {(
          [
            ['all', t('filter.statusAll')],
            ['on_sale', t('filter.onSale')],
            ['not_for_sale', t('filter.notForSale')]
          ] as [FilterStatus, string][]
        ).map(([value, label]) => (
          <S.StatusRow key={value}>
            <S.StatusRadio
              type="radio"
              name="shop-status"
              checked={status === value}
              onChange={() => onStatus(value)}
            />
            <S.StatusLabel>{label}</S.StatusLabel>
          </S.StatusRow>
        ))}
      </FilterSection>

      <S.Divider />

      <FilterSection
        title={t('filter.byType')}
        open={openType}
        onToggle={() => setOpenType(o => !o)}
        summary={typeSummary}
      >
        {onDeals ? (
          <S.TypeRow data-testid="deals-row">
            <S.TypeLabel>
              <S.TypeCheckbox
                type="checkbox"
                checked={!!deals}
                onChange={() => onDeals(!deals)}
                data-testid="deals-toggle"
              />
              <S.TypeName>{t('filter.deals')}</S.TypeName>
            </S.TypeLabel>
          </S.TypeRow>
        ) : null}
        <S.TypeRow>
          <S.TypeLabel>
            <S.TypeCheckbox type="checkbox" checked={smart} onChange={() => onSmart(!smart)} />
            <S.TypeName data-kind="smart">
              <S.SmartFlash name="smart" aria-hidden />
              {t('filter.smart')}
            </S.TypeName>
          </S.TypeLabel>
          {/* Outside the label, or tapping the hint would tick the box as well. */}
          <Tooltip content={t('filter.smartHint')} placement="bottom">
            <S.SmartInfo
              name="info"
              role="img"
              aria-label={t('filter.smartHint')}
              tabIndex={0}
              data-testid="smart-hint"
            />
          </Tooltip>
        </S.TypeRow>
      </FilterSection>
    </S.Root>
  )
}
