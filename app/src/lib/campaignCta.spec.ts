import { describe, it, expect } from 'vitest'
import { Link } from 'react-router-dom'
import { campaignCtaLink, type CampaignCta } from './campaignCta'

const cta = (over: Partial<CampaignCta>): CampaignCta => ({
  label: 'Explore collection',
  href: '/event',
  inApp: true,
  desktopSide: 'right',
  ...over
})

describe('campaignCtaLink', () => {
  it('should send a Shop route through the router, which adds the basename', () => {
    expect(campaignCtaLink(cta({}))).toEqual({ as: Link, to: '/event' })
  })

  it('should leave a CMS link exactly as the editor typed it, even one starting with a slash', () => {
    // Routed, `/shop/event` would become `/shop/shop/event` under the Shop's basename.
    expect(campaignCtaLink(cta({ href: '/shop/event', inApp: false }))).toEqual({ as: 'a', href: '/shop/event' })
  })
})
