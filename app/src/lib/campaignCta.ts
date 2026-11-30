import { Link } from 'react-router-dom'

export type CampaignCta = {
  label: string
  href: string
  /** A route inside the Shop. A CMS button is a whole URL an editor typed, even one starting with `/`. */
  inApp: boolean
  desktopSide: 'left' | 'right'
}

/** Link props for a campaign button: a Shop route goes through the router, which adds the basename. */
export function campaignCtaLink(cta: CampaignCta) {
  return cta.inApp ? ({ as: Link, to: cta.href } as const) : ({ as: 'a', href: cta.href } as const)
}
