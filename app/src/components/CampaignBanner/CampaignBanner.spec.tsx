import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'

const { useCampaignHero } = vi.hoisted(() => ({ useCampaignHero: vi.fn() }))
vi.mock('~/hooks/useCampaignHero', () => ({ useCampaignHero }))

let iap = false
vi.mock('~/lib/iap', () => ({ isIapMode: () => iap }))

const tracked: Array<[string, Record<string, unknown>]> = []
vi.mock('~/lib/analytics', () => ({ track: (e: string, p: Record<string, unknown>) => tracked.push([e, p]) }))

import { CampaignBanner } from './CampaignBanner'

const SLOT = 'marketplaceCampaignCollectiblesBanner'

const renderBanner = () =>
  render(
    <MemoryRouter initialEntries={['/event']}>
      <CampaignBanner slot={SLOT} />
    </MemoryRouter>
  )

const banner = {
  title: 'Halloween is here',
  desktopImage: 'https://cms-images.decentraland.org/wide.png',
  mobileImage: 'https://cms-images.decentraland.org/square.png',
  cta: { label: 'Shop the drop', href: 'https://decentraland.org/shop/event', desktopSide: 'left' },
  bannerId: 'banner-1',
  campaignName: 'Halloween 2026'
}

beforeEach(() => {
  vi.clearAllMocks()
  iap = false
  tracked.length = 0
  useCampaignHero.mockReturnValue(banner)
})

describe('CampaignBanner', () => {
  it('should ask for the slot it was given', () => {
    renderBanner()

    expect(useCampaignHero).toHaveBeenCalledWith(SLOT)
  })

  it('should draw no heading when the campaign ships no title', () => {
    // Its headline lives in the artwork as lettering, so the CMS field is blank on purpose. An empty
    // heading would still hold the space above the CTA.
    useCampaignHero.mockReturnValue({ ...banner, title: '' })

    const { queryByTestId } = renderBanner()

    expect(queryByTestId('campaign-banner-title')).toBeNull()
  })

  it('should keep a headline lettered into the artwork for screen readers without drawing it again', () => {
    useCampaignHero.mockReturnValue({ ...banner, title: 'Jolly Days', titleInArt: true })

    const { getByTestId } = renderBanner()

    expect(getByTestId('campaign-banner-title').textContent).toBe('Jolly Days')
    expect(getByTestId('campaign-banner-title')).toHaveAttribute('data-visually-hidden')
  })

  it('should show the campaign headline and artwork', () => {
    const { getByTestId, container } = renderBanner()

    expect(getByTestId('campaign-banner-title').textContent).toBe('Halloween is here')
    expect(container.querySelector('picture img')).toHaveAttribute('src', banner.desktopImage)
    expect(container.querySelector('picture source')).toHaveAttribute('srcset', banner.mobileImage)
  })

  it('should report a click on its call to action', async () => {
    const { getByTestId } = renderBanner()

    await userEvent.click(getByTestId('campaign-banner-cta'))

    expect(tracked).toEqual([
      ['Shop Clicked Banner', { slot: SLOT, banner_id: 'banner-1', campaign: 'Halloween 2026' }]
    ])
  })

  it('should render nothing when the slot is empty', () => {
    // Unlike the home hero, this surface has no default of its own to fall back to.
    useCampaignHero.mockReturnValue(null)

    const { container } = renderBanner()

    expect(container).toBeEmptyDOMElement()
  })

  it('should keep the artwork but drop the call to action inside the ios web view', () => {
    iap = true

    const { queryByTestId, getByTestId } = renderBanner()

    expect(getByTestId('campaign-banner-title')).toBeInTheDocument()
    expect(queryByTestId('campaign-banner-cta')).not.toBeInTheDocument()
  })

  it('should show no call to action when the campaign ships none', () => {
    useCampaignHero.mockReturnValue({ ...banner, cta: null })

    const { queryByTestId } = renderBanner()

    expect(queryByTestId('campaign-banner-cta')).not.toBeInTheDocument()
  })

  it('should drop a call to action that leads to the page the banner is already on', () => {
    useCampaignHero.mockReturnValue({ ...banner, cta: { ...banner.cta, href: '/event' } })

    const { queryByTestId } = renderBanner()

    expect(queryByTestId('campaign-banner-cta')).not.toBeInTheDocument()
  })

  it('should follow another route inside the Shop through the router', () => {
    useCampaignHero.mockReturnValue({ ...banner, cta: { ...banner.cta, href: '/credits' } })

    const { getByTestId } = renderBanner()

    expect(fireEvent.click(getByTestId('campaign-banner-cta'))).toBe(false)
  })
})
