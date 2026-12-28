import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { fetchShopItems, fetchTrendingItems, type CatalogItem } from '~/lib/api'
import type { AddToCartSource } from '~/store/cart'
import { isIapMode } from '~/lib/iap'
import { AssetCard } from '~/components/AssetCard'
import { SkeletonCards, SkeletonSettle } from '~/components/SkeletonCards'
import { FollowedCreatorsRow } from '~/components/FollowedCreatorsRow'
import { OutfitsRow } from '~/components/OutfitsRow'
import { SuggestedForYouRow } from '~/components/SuggestedForYouRow'
import { TopCreators } from '~/components/TopCreators'
import { t } from '~/intl/i18n'
import { useSeo } from '~/hooks/useSeo'
import { LivePromo } from '~/components/LivePromo'
import promoEmotes from '~/assets/overview/promo-best-rated-emotes.webp'
import promoOutfits from '~/assets/overview/promo-week-selected-outfits.webp'
import { useSecondarySales } from '~/hooks/useSecondarySales'
import { useCreatorSalesEnabled } from '~/hooks/useCreatorSalesEnabled'
import { useLivePricedItems } from '~/hooks/useLivePricedItems'
import { railPageCount, railPageFromScroll } from '~/lib/pagedRail'
import carouselArrow from '~/assets/icons/carousel-arrow.svg'
// Figma 5566:4449 "Web 1920x340", exported flat rather than rebuilt: the source is thirteen absolutely
// positioned layers with per-layer blurs, two blend modes and an alpha mask, and it is a static
// illustration — reproducing that in CSS would be a lot of fragile geometry for a pixel-identical result.
// WebP, not PNG: the export is fully opaque, so the alpha channel was dead weight, and the same art is
// 90 KB here against 1.09 MB as a PNG.
import { useCampaignHero } from '~/hooks/useCampaignHero'
import { campaignCtaLink } from '~/lib/campaignCta'
import { useCampaign, useCampaignFlag } from '~/hooks/useCampaign'
import { useRunningCampaign } from '~/hooks/useRunningCampaign'
import { track } from '~/lib/analytics'
import heroBanner from '~/assets/overview/hero-credits-outfits.webp'
import heroBannerMobile from '~/assets/overview/hero-credits-mobile.webp'
import { Icon } from '~/components/Icon'
import { CurrencyIcon } from '~/components/CurrencyIcon'
import * as Row from '~/styles/row.styles'
import * as S from './Overview.styles'

const SKELETON_COUNT = 6
// How long the hero holds its placeholder for a campaign answer. The flag read gives up at 3s on its own, the
// CMS read has no limit, and a stalled CMS must not leave the home page without its headline and CTA.
const HERO_WAIT_MS = 3_000
// Fewer live sales than this and the Best Deals rail stays hidden: two cards do not make a rail.
const MIN_DEALS = 3

// Horizontal card rail (Figma nodes 913:135571 "Featured Products" / 913:135593 "New Creations").
// The track is a CSS grid showing a FIXED whole number of cards per view (5 desktop → 4 → 3 → 2 mobile,
// see Overview.styles.ts `grid-auto-columns`), so an exact integer of cards always fills the viewport with a
// 16px gap — no partial card is ever cut off (matches the Figma). The JS just pages by one viewport
// width and derives the dot count from the scroll extent, so it stays correct at every breakpoint
// without duplicating the per-card width math.
function Carousel({
  title,
  items,
  loading,
  source,
  viewAllTo = '/items',
  testId
}: {
  title: string
  items: CatalogItem[]
  loading: boolean
  // Which rail this is, so the cards' click and add-to-cart events name it. Without it every card in
  // every rail reported 'grid' and the rails could not be compared against the browse grid or each other.
  source: AddToCartSource
  // Where "View all" lands. A rail fed by a filter sends it to the grid with that filter already applied.
  viewAllTo?: string
  testId?: string
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [pageCount, setPageCount] = useState(1)
  const [page, setPage] = useState(0)

  const count = loading ? SKELETON_COUNT : items.length

  // Recompute the page count (from the scroll extent) and center the arrows on the card media band.
  const measure = useCallback(() => {
    const el = trackRef.current
    if (!el) return
    const view = el.clientWidth
    if (view <= 0) return
    setPageCount(railPageCount(el.scrollWidth, view))
    setPage(railPageFromScroll(el.scrollLeft, el.scrollWidth, view))
    const media = el.querySelector<HTMLElement>('[data-testid="card-media"]')
    const viewport = el.parentElement
    // 12px = the track's top padding; center on the media so the chevrons sit over the artwork.
    if (viewport) viewport.style.setProperty('--rail-arrow-top', `${12 + (media ? media.offsetHeight : 150) / 2}px`)
  }, [])

  useEffect(() => {
    measure()
    const el = trackRef.current
    if (!el) return
    const onScroll = () => setPage(railPageFromScroll(el.scrollLeft, el.scrollWidth, el.clientWidth))
    el.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', measure)
    return () => {
      el.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', measure)
    }
  }, [measure, count])

  // Page by exactly one viewport width — because a whole number of cards fills the viewport, this
  // always lands on a card boundary (a snap point), never on a partial card.
  const scrollToPage = useCallback(
    (p: number) => {
      const el = trackRef.current
      if (!el) return
      const target = Math.max(0, Math.min(pageCount - 1, p))
      el.scrollTo({ left: target * el.clientWidth, behavior: 'smooth' })
    },
    [pageCount]
  )

  const showControls = !loading && pageCount > 1

  return (
    <S.Carousel data-testid={testId}>
      <Row.Head>
        <Row.Title>{title}</Row.Title>
        <Row.ViewAll to={viewAllTo}>
          {t('overview.viewAll')} <Icon name="view-all-arrow" size={18} />
        </Row.ViewAll>
      </Row.Head>
      <S.Viewport>
        {showControls ? (
          <S.Arrow
            data-side="left"
            onClick={() => scrollToPage(page - 1)}
            disabled={page <= 0}
            aria-label={t('overview.previous')}
          >
            <img src={carouselArrow} alt="" aria-hidden />
          </S.Arrow>
        ) : null}
        <S.Track ref={trackRef}>
          {loading ? (
            <SkeletonCards count={SKELETON_COUNT} />
          ) : (
            items.map((item, i) => <AssetCard key={item.id} item={item} source={source} position={i} />)
          )}
        </S.Track>
        {/* The skeletons' exit: the same placeholder rail, laid over the cards that replaced it and
            faded out (see SkeletonSettle) rather than swapped away in one frame. Out of flow, so it
            neither reserves nor costs any height — the arrived cards below it hold the row. */}
        <SkeletonSettle loading={loading}>
          <S.Track>
            <SkeletonCards count={SKELETON_COUNT} settling />
          </S.Track>
        </SkeletonSettle>
        {showControls ? (
          <S.Arrow
            data-side="right"
            onClick={() => scrollToPage(page + 1)}
            disabled={page >= pageCount - 1}
            aria-label={t('overview.next')}
          >
            <img src={carouselArrow} alt="" aria-hidden />
          </S.Arrow>
        ) : null}
      </S.Viewport>
      {/* The page-indicator strip is reserved WHETHER OR NOT there is anything to page: it is 24px tall
          (a 12px dot row plus its margin), and letting it appear only once the rail knew its page count
          pushed every section below the carousel down by exactly that much the moment the listings
          landed. Empty it paints nothing, so the reservation is invisible — only the shift was. */}
      {showControls ? (
        <S.Dots aria-label={t('overview.carouselPages', { title })}>
          {Array.from({ length: pageCount }).map((_, i) => (
            <S.Dot
              key={i}
              data-active={i === page || undefined}
              onClick={() => scrollToPage(i)}
              aria-label={t('overview.goToPage', { page: i + 1 })}
              aria-current={i === page ? 'true' : undefined}
            />
          ))}
        </S.Dots>
      ) : (
        <S.Dots aria-hidden data-testid="rail-dots-reserved" />
      )}
    </S.Carousel>
  )
}

// The admin-entry field the home hero reads its campaign takeover from. Shared with the marketplace, which
// renders the same banner on its own homepage.
const CAMPAIGN_HERO_SLOT = 'marketplaceHomepageBanner'

export function Overview() {
  // Home page: the hook's site-wide default title/description is the best fit here (its title tail is
  // "Wearables & Emotes for Your Avatar", which we don't want to override), so pass nothing. Indexable.
  useSeo({})
  // New Creations promotes CREATORS, so it shows PRIMARY (mint) listings only — no resales. A secondary
  // (resale) row is the only kind with a per-token tokenId and it carries no item name, which is why those
  // cards used to render blank.
  // `first` is exactly what the rail shows: listingType is a SERVER filter (see unifiedSearchParams), so
  // nothing is dropped client-side and there is nothing to over-fetch for. It asked for 48 while two rails
  // split the page between them; one rail of twelve makes three quarters of that payload dead weight.
  const { data, isLoading } = useQuery({
    queryKey: ['overview-listings'],
    queryFn: () => fetchShopItems({ first: 12, sortBy: 'newest', listingType: 'primary' })
  })
  // Both rails read the unified feed, which carries MANA-denominated rows (a store mint, a classic
  // order) alongside USD ones — price each in its own currency before the cards show a number.
  const items = useLivePricedItems(data?.items ?? [])

  // The Trending row: ranked by the last day's sales, server-side (marketplace-server /v3/catalog/trending),
  // which is also where every rule the row has to honour is applied — see lib/api fetchTrendingItems for why
  // none of it is done here.
  //
  // Resales are excluded unless the Shop actually offers them. The flag resolves async and reads FALSE while
  // it does, so the first request asks for primaries only and a flag-on environment refetches once it
  // resolves (the flag is part of the query key). That order matters: the wrong way round shows a row of
  // resales for a moment on a Shop that does not sell them.
  const secondarySales = useSecondarySales()
  // While a seasonal event runs, its items lead the page and Trending steps aside. The rail reads the same
  // selection the event tab's grid does (collections unioned with loose items, on sale only), so "View all"
  // lands on exactly what the rail previewed, in the grid's default order.
  const runningCampaign = useRunningCampaign()
  const { isPending: campaignPending } = useCampaign()
  const eventContracts = runningCampaign?.contracts ?? []
  const eventItemIds = runningCampaign?.items ?? []
  // An event whose selection resolved to nothing must not query: an absent collection filter reads as the
  // whole catalogue server-side, which would headline the event over everything in the Shop.
  const eventSelects = eventContracts.length > 0 || eventItemIds.length > 0
  const { data: eventData, isLoading: eventFetching } = useQuery({
    queryKey: ['overview-event', eventContracts, eventItemIds, secondarySales],
    queryFn: () =>
      fetchShopItems({
        first: 12,
        sortBy: 'newest',
        onSale: true,
        contractAddresses: eventContracts.length ? eventContracts : undefined,
        itemIds: eventItemIds.length ? eventItemIds : undefined,
        listingType: secondarySales ? undefined : 'primary'
      }),
    enabled: !!runningCampaign && !runningCampaign.contractsPending && eventSelects
  })
  const eventItems = useLivePricedItems(eventData?.items ?? [])
  const eventLoading = !!runningCampaign?.contractsPending || eventFetching
  // An event with nothing on sale yet (or whose feed failed) leaves the top slot to Trending rather than empty.
  const showEvent = !!runningCampaign && (eventLoading || eventItems.length > 0)

  const { data: trending, isLoading: trendingLoading } = useQuery({
    queryKey: ['overview-trending', secondarySales],
    queryFn: () => fetchTrendingItems({ first: 12, listingType: secondarySales ? undefined : 'primary' }),
    enabled: !showEvent
  })
  const trendingItems = useLivePricedItems(trending ?? [])

  // A running campaign takes the hero over: same markup, same styles, contents from the CMS. Absent —
  // which is the normal state — the Shop's own art, headline and credits CTA below are what render.
  const campaignHero = useCampaignHero(CAMPAIGN_HERO_SLOT)
  // Held on a placeholder until the campaign has answered, or the Shop's own art paints first and is swapped
  // out a beat later. Bundled theme art waits on the flag alone; a CMS banner waits on the CMS too. The flag
  // is read on its own as well because `useCampaign` reports nothing pending where no CMS is configured, and
  // a theme payload brings art there all the same.
  const { isPending: flagPending } = useCampaignFlag()
  const [heroDecided, setHeroDecided] = useState(false)
  const heroWaiting = (flagPending || campaignPending) && !campaignHero
  useEffect(() => {
    // Only the first answer is waited on. A hero already on screen is not taken down again when the flag
    // turns on mid-session; the new art swaps in place, behind the placeholder only while it loads.
    if (!heroWaiting) {
      setHeroDecided(true)
      return
    }
    const timer = setTimeout(() => setHeroDecided(true), HERO_WAIT_MS)
    return () => clearTimeout(timer)
  }, [heroWaiting])
  const heroPending = heroWaiting && !heroDecided
  // The chosen art stays behind the placeholder until it has loaded: the browser would otherwise show an
  // empty box while a seasonal image several times the size of the Shop's own comes down. Tracked per src,
  // so art that changes later (a campaign answering past the cap, a flag refetch) is held back the same way
  // instead of the old image lingering until the new one decodes.
  const heroSrc = campaignHero?.desktopImage ?? heroBanner
  const [loadedHeroSrc, setLoadedHeroSrc] = useState<string | null>(null)
  const heroArtLoaded = loadedHeroSrc === heroSrc
  const markHeroLoaded = (img: HTMLImageElement) => setLoadedHeroSrc(img.getAttribute('src'))
  const heroArtRef = useCallback((img: HTMLImageElement | null) => {
    // Already decoded (back on the home page within the session): shown on the first paint, with no flash.
    if (img?.complete && img.naturalWidth > 0) setLoadedHeroSrc(img.getAttribute('src'))
  }, [])
  // Empty on purpose when a campaign ships artwork that carries its own headline; see the render below.
  const heroTitle = campaignHero ? campaignHero.title : t('overview.heroTitle')

  // Where the campaign's button leads, and so where a click anywhere on its artwork leads too, once that
  // artwork is on screen rather than the placeholder.
  const heroLink = campaignHero?.cta && !isIapMode() ? campaignHero.cta : null
  const heroArtLink = heroArtLoaded ? heroLink : null

  // `target` keeps button presses apart from clicks on the art, which only count since the whole banner links.
  function trackHeroClick(target: 'cta' | 'art') {
    if (!campaignHero) return
    track('Shop Clicked Banner', {
      slot: CAMPAIGN_HERO_SLOT,
      banner_id: campaignHero.bannerId,
      campaign: campaignHero.campaignName,
      target
    })
  }

  function renderHeroCta() {
    // Hidden inside the iOS web view, where the Shop may not sell credits at all. That covers every campaign
    // button too, bundled or from the CMS: a seasonal drop most often points at buying something.
    if (isIapMode()) return null

    // A campaign takes the hero over COMPLETELY, this button included — an editor who switched it off
    // wants no button, not the Shop's standing one sitting under their artwork. Credits keep their own
    // entry point in the nav bar either way.
    if (campaignHero) {
      if (!campaignHero.cta) return null
      return (
        <S.HeroCampaignCta
          {...campaignCtaLink(campaignHero.cta)}
          variant="red"
          data-testid="hero-campaign-cta"
          onClick={() => trackHeroClick('cta')}
        >
          {campaignHero.cta.label}
        </S.HeroCampaignCta>
      )
    }

    return (
      <S.HeroCta as={Link} to="/credits" variant="primary" data-testid="hero-credits-cta">
        <CurrencyIcon size={18} />
        {t('overview.heroCta')}
      </S.HeroCta>
    )
  }

  // The Best Deals rail: creators' live sales, biggest discount first and soonest-ending among equals. Both
  // the filter and the order are the server's (`discounted` + `sortBy=discount` on the same feed the grid
  // reads), so the rail shows exactly what the grid's Deals filter shows. Primaries only: a sale is set by a
  // creator on their own collection, so a resale never carries one.
  // Unlike Trending it reserves NO placeholders: there is nearly always something to rank, but most days
  // there is nothing on sale, and a rail of placeholders that vanishes on most home loads is the very jump
  // the placeholders exist to prevent. It appears once the feed answers with enough deals to fill a rail.
  // Behind the creator-sales flag, exactly as the grid's Deals filter is. With the flag off the feed still
  // answers — `withoutSale` only strips the sale fields from each row — so an ungated rail would headline
  // "Best Deals" over a list of items at their ordinary price, on the Shop's most visible surface.
  const creatorSalesEnabled = useCreatorSalesEnabled()
  const { data: deals } = useQuery({
    // The flag is part of the key, as it is for Trending above. `enabled: false` stops the refetch but keeps
    // whatever is already cached, and nothing downstream re-checks the flag — so without this, turning the
    // flag off would leave the rail standing for everyone with the page already open, which is the one
    // moment it most needs to come down.
    queryKey: ['overview-deals', creatorSalesEnabled],
    queryFn: () => fetchShopItems({ first: 12, discounted: true, sortBy: 'discount', listingType: 'primary' }),
    enabled: creatorSalesEnabled
  })
  /**
   * Through `useLivePricedItems` like the rails above. A discounted MANA row carries its SALE amount, and the
   * hook re-prices it and its struck-through price at the same live rate, so the pair stays a sale; a
   * USD-pegged row has no `manaWei` and passes through untouched.
   */
  const dealItems = useLivePricedItems(deals?.items ?? [])

  return (
    <S.Overview className="overview">
      <S.Hero
        data-testid="hero"
        data-loading={heroPending || !heroArtLoaded || undefined}
        // The blurred filler beside the artwork reads its URL from here; see Overview.styles.ts.
        style={heroPending ? undefined : { ['--banner-art' as string]: `url(${heroSrc})` }}
      >
        {heroPending ? null : (
          <>
            {/* Phones get the design's own square collage (Figma 2004:322520) rather than a crop of the
                wide banner — the mobile frame is a different composition, not a resize. */}
            <picture>
              <source media="(max-width: 768px)" srcSet={campaignHero?.mobileImage ?? heroBannerMobile} />
              {/* This is the page's LCP element, and the build-time preload in vite.config.ts switches on the
                  SAME `(max-width: 768px)` query this <source> does. Change the breakpoint here and change it
                  there, or a phone preloads an image it never shows. */}
              <S.HeroBg
                ref={heroArtRef}
                src={heroSrc}
                alt=""
                aria-hidden
                fetchpriority="high"
                onLoad={e => markHeroLoaded(e.currentTarget)}
                // A broken image ends the wait too, leaving the plain backdrop rather than a shimmer forever.
                onError={e => markHeroLoaded(e.currentTarget)}
              />
            </picture>
            {/* No scrim over this banner: the artwork carries its own left-to-right darkening (a
                multiply-blended gradient in the Figma source), so the separate scrim layer stacked a second
                one on top and took the left half of the image to near-black. */}
            {heroArtLink ? (
              // For pointer and touch only: the button stays the one link a keyboard or a screen reader
              // meets, so the destination is not announced twice.
              <S.HeroArtLink
                {...campaignCtaLink(heroArtLink)}
                aria-hidden
                tabIndex={-1}
                data-testid="hero-campaign-link"
                onClick={() => trackHeroClick('art')}
              />
            ) : null}
            <S.HeroInner data-cta-side={heroLink?.desktopSide} data-over-link={heroArtLink ? '' : undefined}>
              {/* A campaign that ships NO title has its headline in the artwork — seasonal banners carry it as
                  lettering, not as a font we could set — so nothing is drawn over it. The Shop's own default
                  is for when there is no campaign at all, not for one that deliberately left the field blank;
                  falling back to it there stamped "A New Way to Shop" across a campaign's own wordmark. */}
              {heroTitle ? (
                <S.HeroTitle data-testid="hero-title" data-visually-hidden={campaignHero?.titleInArt || undefined}>
                  {heroTitle}
                </S.HeroTitle>
              ) : null}
              {/* Figma 2004:322550. The CTA now goes to /credits, not to the grid: the banner sells credits, so
                  sending the click to browse would leave the buyer one step short of what it advertises.
                  Hidden inside the iOS web view, where the Shop may not sell credits at all — this is the most
                  prominent offer in the app, so it is the one that most has to go. The banner's own title is
                  generic ("A New Way to Shop"), so it still reads as a banner without it. */}
              {renderHeroCta()}
            </S.HeroInner>
          </>
        )}
      </S.Hero>

      {showEvent && runningCampaign ? (
        <Carousel
          title={runningCampaign.label}
          items={eventItems}
          loading={eventLoading}
          source="event"
          viewAllTo="/event"
          testId="event-rail"
        />
      ) : // Trending replaces what used to be "Featured Products" — same slot, same card, a real ranking behind
      // it instead of "the newest twelve". It owns its own query and its own visibility: a day with no sales
      // has nothing to rank, and an empty rail titled Trending is worse than no rail. Its placeholders also
      // hold the slot while the event flag is still answering, so an event rail takes their place in-step.
      campaignPending || trendingLoading || trendingItems.length > 0 ? (
        <Carousel
          title={t('overview.trendingProducts')}
          items={trendingItems}
          loading={campaignPending || trendingLoading}
          source="trending"
          testId="trending-rail"
        />
      ) : null}

      {dealItems.length >= MIN_DEALS ? (
        <Carousel
          title={t('overview.bestDeals')}
          items={dealItems}
          loading={false}
          source="deals"
          viewAllTo="/items?deals=true"
          testId="best-deals-rail"
        />
      ) : null}

      {/* "Buy the Look" sits right under Trending, per the section order design settled on: Trending →
          Buy the Look → Suggested for you → New Creations → the promo tiles → creators. Outside the
          listings branch below on purpose — it self-fetches from the outfit feed, so on an environment
          with no shop-server the section is simply absent rather than gated on a query it does not use. */}
      <OutfitsRow />

      {/* Under the outfits rather than above them, so a tall personal rail does not push the outfits down
          the page. The row owns its own query, its own flag and its own visibility; it renders nothing
          unless the server both personalised the answer and returned enough of it. */}
      <SuggestedForYouRow />

      {isLoading || items.length > 0 ? (
        <>
          {/* New Creations now shows the newest twelve — slice(0, 12), not slice(12, 24).
              It was offset only because Featured consumed the first twelve; with Featured replaced by
              Trending (which has its own query) nothing rendered items 0–11 any more, so the twelve
              newest creations would have been invisible on the home page.
              It renders its skeletons while the query is in flight rather than waiting to know whether
              there is anything to show: a home page whose second rail materialises after the fact shoved
              everything under it (outfits, creators, the footer) down by a full 438px, the single biggest
              jump on this page. The enclosing branch is now the same condition — there is one listings
              rail left, so a second guard on it would always be true. */}
          <Carousel
            title={t('overview.newCreations')}
            items={items.slice(0, 12)}
            loading={isLoading}
            source="new_creations"
          />

          {/* Live promo tiles: real avatars over the fitting room's animated backdrop — the monkey
              playing HOT SAX for emotes, the week's featured skin doing Catwalk & Twirls for outfits. */}
          <S.Promos>
            <LivePromo
              id="shop-promo-emotes"
              to="/items?category=emote"
              urns={[
                'urn:decentraland:matic:collections-v2:0x0c956c74518ed34afb7b137d9ddfdaea7ca13751:0',
                'urn:decentraland:matic:collections-v2:0xe9f388ae27c726c4772c85a194e9791b1a0a913c:0'
              ]}
              title={t('overview.expressWithStyle')}
              cta={t('overview.exploreEmotes')}
              ariaLabel={t('overview.promoEmotesAria')}
              fallback={promoEmotes}
              fallbackAlt={t('overview.promoEmotesAlt')}
            />
            <LivePromo
              id="shop-promo-outfits"
              to="/items?category=wearable"
              urns={[
                'urn:decentraland:matic:collections-v2:0x9620151fe5e1c8fd0638a4840cf5e63d19b09765:0',
                'urn:decentraland:matic:collections-v2:0x6c3ca91dbac390d60d4267fdcf48576f6c051dbe:0'
              ]}
              title={t('overview.findYourLook')}
              cta={t('overview.exploreWearables')}
              ariaLabel={t('overview.promoOutfitsAria')}
              fallback={promoOutfits}
              fallbackAlt={t('overview.promoOutfitsAlt')}
            />
          </S.Promos>
        </>
      ) : (
        <S.Empty>
          <S.EmptyTitle>{t('overview.emptyTitle')}</S.EmptyTitle>
          <S.EmptyBody>{t('overview.emptyBody')}</S.EmptyBody>
          <S.EmptyCta as={Link} to="/items" variant="white">
            {t('notFound.cta')}
          </S.EmptyCta>
        </S.Empty>
      )}

      {/* The creators section is dead last. Recently viewed used to sit above it and is gone: the home
          page now leads with what the Shop is selling, and a row of things you have already looked at
          competes with that. The store still records views — nothing else read that row — so bringing it
          back is re-adding the component, not rebuilding it.
          FollowedCreatorsRow renders nothing until it has data (the follows flag is off), so it costs a
          fetch-free no-op here rather than an empty section. */}
      <FollowedCreatorsRow />
      <TopCreators />
    </S.Overview>
  )
}
