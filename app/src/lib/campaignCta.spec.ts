import { describe, it, expect } from 'vitest'
import { Link } from 'react-router-dom'
import { campaignCtaLink, ctaLeadsTo, safeCtaHref, type CampaignCta } from './campaignCta'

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

describe('safeCtaHref', () => {
  it.each(['https://decentraland.org/shop/event', 'HTTPS://decentraland.org/shop', '/shop/event'])(
    'should keep %s',
    url => {
      expect(safeCtaHref(url)).toBe(url)
    }
  )

  it('should keep a link the editor padded with spaces, trimmed', () => {
    expect(safeCtaHref('  https://decentraland.org/shop  ')).toBe('https://decentraland.org/shop')
  })

  it.each([
    ['a script', 'javascript:alert(1)'],
    ['a script in capitals', 'JavaScript:alert(1)'],
    ['a data URL', 'data:text/html,<script>alert(1)</script>'],
    ['a protocol-relative URL to another host', '//evil.example/shop'],
    ['a backslash path browsers read as another host', '/\\evil.example'],
    ['a tab browsers delete to leave another host', '/\t/evil.example'],
    ['a line break browsers delete to leave another host', '/\n/evil.example'],
    ['a line break inside an https URL', 'https://decentraland.org/\r\nshop'],
    ['an https URL with no host', 'https:///evil.example'],
    ['plain http', 'http://decentraland.org/shop'],
    ['an empty field', '  '],
    ['no field at all', undefined]
  ])('should drop %s', (_what, url) => {
    expect(safeCtaHref(url)).toBeUndefined()
  })
})

describe('ctaLeadsTo', () => {
  it('should match the page the button points at, with or without a trailing slash', () => {
    expect(ctaLeadsTo(cta({}), '/event')).toBe(true)
    expect(ctaLeadsTo(cta({}), '/event/')).toBe(true)
  })

  it('should compare paths, not route patterns, so a query on the button still matches its page', () => {
    expect(ctaLeadsTo(cta({ href: '/event?tab=new' }), '/event')).toBe(true)
  })

  it('should ignore case, as the router does', () => {
    expect(ctaLeadsTo(cta({ href: '/Event' }), '/event')).toBe(true)
  })

  it('should not match another page', () => {
    expect(ctaLeadsTo(cta({}), '/events')).toBe(false)
    expect(ctaLeadsTo(cta({ href: '/credits' }), '/event')).toBe(false)
  })

  it('should never match a CMS link, which is a URL outside the router', () => {
    expect(ctaLeadsTo(cta({ inApp: false }), '/event')).toBe(false)
  })
})
