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

/**
 * A CMS button's destination, if it is an https URL or a path on this site. Anything else is dropped: a
 * `javascript:` URL saved in the CMS would run on the click, and React only warns about one.
 */
export function safeCtaHref(url: string | undefined): string | undefined {
  const href = url?.trim()
  if (!href || hasControlCharacter(href)) return undefined
  return /^https:\/\/[^/\\]/i.test(href) || /^\/(?![/\\])/.test(href) ? href : undefined
}

// Browsers delete tabs and line breaks from a URL before reading it, so `/\t/host` would open `//host`.
function hasControlCharacter(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

const pagePath = (path: string) => path.split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase()

/** Whether a Shop-route button leads to the page at `pathname`, compared as paths rather than route patterns. */
export function ctaLeadsTo(cta: CampaignCta, pathname: string): boolean {
  return cta.inApp && pagePath(cta.href) === pagePath(pathname)
}
