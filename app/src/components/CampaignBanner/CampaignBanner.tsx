import { useLocation } from 'react-router-dom'
import { useCampaignHero } from '~/hooks/useCampaignHero'
import { campaignCtaLink, ctaLeadsTo } from '~/lib/campaignCta'
import { track } from '~/lib/analytics'
import { isIapMode } from '~/lib/iap'
import * as S from './CampaignBanner.styles'

/**
 * The running event's banner, from the CMS slot named by `slot`.
 *
 * Renders nothing when that slot is empty, so a campaign that ships no artwork simply has no banner —
 * unlike the home hero, this surface has no default of its own to fall back to.
 */
export function CampaignBanner({ slot }: { slot: string }) {
  const banner = useCampaignHero(slot)
  const { pathname } = useLocation()

  if (!banner) return null
  // A bundled campaign's button leads to the event page, which is where this banner already sits.
  const cta = banner.cta && ctaLeadsTo(banner.cta, pathname) ? null : banner.cta

  return (
    <S.Banner
      data-testid="campaign-banner"
      // The blurred filler behind the artwork reads its URL from here; see the styles for why it exists.
      // Desktop only — the mobile asset is square and fills its box, so nothing needs filling there.
      style={{ ['--banner-art' as string]: `url(${banner.desktopImage})` }}
    >
      <picture>
        <source media="(max-width: 768px)" srcSet={banner.mobileImage} />
        <S.Bg src={banner.desktopImage} alt="" aria-hidden />
      </picture>
      <S.Inner>
        {/* Nothing is drawn when the campaign ships no title: its headline is lettering inside the
            artwork, and an empty heading here would still take up the space above the CTA. */}
        {banner.title ? (
          <S.Title data-testid="campaign-banner-title" data-visually-hidden={banner.titleInArt || undefined}>
            {banner.title}
          </S.Title>
        ) : null}
        {/* Hidden in the iOS web view for the same reason the home hero's is: a seasonal drop most often
            points at buying something. */}
        {!isIapMode() && cta ? (
          <S.Cta
            {...campaignCtaLink(cta)}
            variant="red"
            data-testid="campaign-banner-cta"
            onClick={() =>
              track('Shop Clicked Banner', {
                slot,
                banner_id: banner.bannerId,
                campaign: banner.campaignName,
                target: 'cta'
              })
            }
          >
            {cta.label}
          </S.Cta>
        ) : null}
      </S.Inner>
    </S.Banner>
  )
}
