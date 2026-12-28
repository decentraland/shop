import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import { useCampaign, useCampaignFlag } from '~/hooks/useCampaign'
import { useCampaignContracts } from '~/hooks/useCampaignContracts'
import { useRunningCampaign } from '~/hooks/useRunningCampaign'
import { Assets } from '~/pages/Assets'
import { CampaignBanner } from '~/components/CampaignBanner'
import { t } from '~/intl/i18n'

/**
 * The seasonal event's storefront: the ordinary collectibles grid, pinned to the collections the campaign
 * selected.
 *
 * It is the SAME grid rather than a copy of it — filters, chips, sorting, infinite scroll and the cards
 * themselves all come from `Assets`, which takes the collection set as a prop. Three of that page's
 * defaults have to be overridden for this surface, and each one is a trap rather than a preference:
 *
 * - The SEO, because `Assets` sets its own and a page that set the title and then rendered the grid would
 *   be overwritten by it.
 * - The Status filter, pinned to on-sale. Left alone, typing in the search box flips it to "everything",
 *   which silently swaps the buyable grid for the view-only one.
 * - NAMEs, dropped. A NAME is a separate purchase and can never belong to a collection set — and without
 *   dropping it, `?category=names` would render the NAMEs page inside the event.
 *
 * The page exists exactly when the nav tab does: both read `useRunningCampaign`, so a theme's own event
 * and a CMS campaign reach it the same way. When the event ends, this page's reason to exist goes with it,
 * and anyone standing here (or arriving from a shared link) is sent to the ordinary grid.
 */
// The slot the Marketplace uses above its own campaign grid.
const CAMPAIGN_BANNER_SLOT = 'marketplaceCampaignCollectiblesBanner'
// The URL key that keeps the contest switch on across a refresh or a shared link.
const CONTEST_PARAM = 'contest'
const NO_TAGS: string[] = []
const NO_ITEMS: string[] = []

export function Event() {
  const navigate = useNavigate()
  const running = useRunningCampaign()
  const { isPending: flagPending } = useCampaignFlag()
  const { isPending: campaignPending } = useCampaign()
  const [searchParams, setSearchParams] = useSearchParams()
  const contest = running?.contest ?? null
  // The contest's entries are the collections creators tagged for it, in its one category: the event's own
  // collections and loose items are left out while the switch is on.
  const contestOn = !!contest && searchParams.get(CONTEST_PARAM) === 'true'
  // Read as soon as the event has a contest, not when the switch turns on, so turning it on doesn't wait.
  const entries = useCampaignContracts(contest ? [contest.tag] : NO_TAGS)

  // Only once both answers are in: the flag, which can bring an event of its own, and the CMS. Bouncing on a
  // half answer would send every visitor off the page on a cold load.
  const gone = !running && !flagPending && !campaignPending

  useEffect(() => {
    if (gone) navigate('/items', { replace: true })
  }, [gone, navigate])

  if (!running || running.contractsPending) {
    return (
      <div className="page-loading" aria-busy="true">
        <span className="spinner" aria-hidden />
      </div>
    )
  }

  return (
    <>
      {/* The same slot the Marketplace puts above its own campaign grid, so the two stay in step. */}
      <CampaignBanner slot={CAMPAIGN_BANNER_SLOT} />
      <Assets
        contracts={contestOn ? entries.contracts : running.contracts}
        itemIds={contestOn ? NO_ITEMS : running.items}
        hideNames
        lockStatus="on_sale"
        lockCategory={contestOn ? contest.category : undefined}
        // Inside the grid rather than an early return: the switch stays mounted, and with it focus and any
        // open drawer. A failed lookup is an error, never an empty contest.
        setPending={contestOn && entries.isPending}
        setFailed={contestOn && entries.isError}
        toggle={
          contest
            ? {
                label: t(contest.labelKey),
                on: contestOn,
                onChange: on =>
                  setSearchParams(
                    current => {
                      const next = new URLSearchParams(current)
                      if (on) next.set(CONTEST_PARAM, 'true')
                      else next.delete(CONTEST_PARAM)
                      return next
                    },
                    { replace: true }
                  )
              }
            : undefined
        }
        seo={{
          title: running.label,
          description: t('seo.collectibles.description'),
          // Live for a few weeks a year and gone the rest of it, so it is kept out of the index rather
          // than left to go stale there — and out of public/sitemap.xml, whose header forbids noindex URLs.
          noindex: true
        }}
      />
    </>
  )
}
