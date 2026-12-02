import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HolidayLights } from './HolidayLights'

function setWidth(px: number) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(px)
}

// Bulbs sit in the DOM by twinkle group, so their order along the wire comes from their position.
function leftToRight(bulbs: HTMLElement[]): HTMLElement[] {
  const x = (b: HTMLElement) => {
    const value = Number(/translate\((-?[\d.]+)/.exec(b.getAttribute('transform') ?? '')?.[1])
    // A format this cannot read would leave the order arbitrary and the neighbour checks checking nothing.
    expect(Number.isFinite(value)).toBe(true)
    return value
  }
  return [...bulbs].sort((a, b) => x(a) - x(b))
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('HolidayLights', () => {
  it('draws nothing until the bar has a width', () => {
    setWidth(0)
    render(<HolidayLights />)
    expect(screen.getByTestId('holiday-lights')).toBeEmptyDOMElement()
  })

  it('hangs three bulbs per span, covering the whole width', () => {
    setWidth(300)
    render(<HolidayLights />)
    // 300px rounds up to three 120px spans, so the string never stops short of the right edge.
    expect(screen.getAllByTestId('holiday-bulb')).toHaveLength(9)
  })

  it('never puts the same colour on two neighbouring bulbs', () => {
    setWidth(480)
    render(<HolidayLights />)
    const colors = leftToRight(screen.getAllByTestId('holiday-bulb')).map(b => b.style.getPropertyValue('--bulb'))
    colors.slice(1).forEach((color, i) => expect(color).not.toBe(colors[i]))
  })

  it('twinkles in three groups, so the compositor holds three layers rather than one per bulb', () => {
    setWidth(480)
    render(<HolidayLights />)
    expect(screen.getAllByTestId('holiday-twinkle')).toHaveLength(3)
  })

  it('never puts two neighbouring bulbs in the same twinkle group', () => {
    setWidth(480)
    render(<HolidayLights />)
    const groups = leftToRight(screen.getAllByTestId('holiday-bulb')).map(b => b.parentElement)
    groups.slice(1).forEach((group, i) => expect(group).not.toBe(groups[i]))
  })

  it('is hidden from assistive technology', () => {
    setWidth(240)
    render(<HolidayLights />)
    expect(screen.getByTestId('holiday-lights')).toHaveAttribute('aria-hidden')
  })
})
