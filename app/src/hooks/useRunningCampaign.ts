import { useCampaign } from '~/hooks/useCampaign'
import { useCampaignContracts } from '~/hooks/useCampaignContracts'
import { useCampaignTheme } from '~/hooks/useCampaignTheme'
import { campaignThemeEvent, type EventContest } from '~/lib/campaignEvent'
import { localized, toContentfulLocale } from '~/lib/contentful'
import { t } from '~/intl/i18n'
import { useLocale } from '~/store/locale'

export type RunningCampaign = {
  /** What the event is called, in the reader's language: the CMS tab name, or a theme's own translated one. */
  label: string
  /** The collections it selected, lowercased. MAY BE EMPTY while nobody has tagged any yet. */
  contracts: string[]
  /** Loose items it names one by one, as `<contract>-<itemId>`. Unioned with `contracts` server-side. */
  items: string[]
  /** The collection lookup is still in flight, so an empty `contracts` is not an answer yet. */
  contractsPending: boolean
  /** A contest inside the event, which only a theme's own event ships. */
  contest: EventContest | null
}

const NO_TAGS: string[] = []

/**
 * The seasonal event that is actually running, or `null`.
 *
 * A theme that ships its own event in the bundle (see `campaignThemeEvent`) is that event, whatever the CMS
 * says: its name, tags, collections and items replace the campaign entry's outright, so a stale entry cannot
 * widen the selection or rename the tab.
 *
 * Otherwise two conditions: a campaign entry that names a tag, and a name to put on screen.
 *
 * It deliberately does NOT wait for the tag to resolve to a collection. That condition was here, on the
 * reasoning that a tab onto an empty grid is worse than no tab, and it was wrong twice over: it made the
 * Shop disagree with the Marketplace, which shows its tab on the campaign alone, and it made the tab
 * impossible to preview outside production, since no collection on the `.zone` builder carries any tag at
 * all. An event whose collections have not been tagged yet now shows its tab over an empty grid — the same
 * thing the Marketplace does, and visible to whoever is staging the event.
 *
 * The grid is still safe when the set is empty: `contracts: []` reaches it AS an empty set, which it
 * renders as an empty state without querying, never as the unfiltered catalogue.
 *
 * Nothing is fetched while the feature is off, so this costs no requests on an ordinary day.
 */
export function useRunningCampaign(): RunningCampaign | null {
  const locale = useLocale(s => s.locale)
  const themeEvent = campaignThemeEvent(useCampaignTheme())
  const { campaign } = useCampaign()
  const { contracts, isPending: contractsPending } = useCampaignContracts(
    themeEvent ? themeEvent.tags : (campaign?.tags ?? NO_TAGS),
    themeEvent ? themeEvent.collections : campaign?.collections
  )

  if (themeEvent) {
    return {
      label: t(themeEvent.labelKey),
      contracts,
      items: themeEvent.items,
      contractsPending,
      contest: themeEvent.contest ?? null
    }
  }

  if (!campaign?.mainTag) return null

  const label = localized(campaign.tabName, toContentfulLocale(locale))?.trim()
  return label ? { label, contracts, items: campaign.items, contractsPending, contest: null } : null
}
