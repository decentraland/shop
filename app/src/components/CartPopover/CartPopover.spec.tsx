import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('~/hooks/useCartAvailability', () => ({ useCartAvailability: () => ({}) }))
vi.mock('~/lib/cart-availability', () => ({ isLineBuyable: () => true }))

const cart = {
  items: [
    {
      id: 'item-1',
      name: 'Cool Hat',
      creator: '0xc',
      image: '',
      priceCredits: 54,
      quantity: 1,
      contractAddress: '0xcontract',
      itemId: '1'
    } as { addedPriceCredits?: number } & Record<string, unknown>
  ],
  open: true,
  justAddedCount: 1,
  setOpen: vi.fn(),
  remove: vi.fn(),
  increment: vi.fn(),
  decrement: vi.fn()
}
vi.mock('~/store/cart', async importActual => {
  const actual = await importActual<typeof import('~/store/cart')>()
  return {
    priceMove: actual.priceMove,
    catalogItemOf: actual.catalogItemOf,
    useCart: (sel: (s: typeof cart) => unknown) => sel(cart)
  }
})

import { CartPopover } from '~/components/CartPopover'

function renderPopover() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CartPopover />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

/**
 * The popover opens from adding to the cart — often over a hover — and it is NOT a place to commit
 * someone's money. Its primary button used to carry `startCheckout`, which landed on /cart and started
 * the charge on arrival: a buyer who wanted to look at their basket had already bought it.
 *
 * That was removed once (#300) and a styling PR (#304) overwrote the block and brought it back, with
 * nobody noticing until a screenshot. Hence this file: the guarantee is now a test, not a comment.
 */
describe('the cart popover CTAs', () => {
  it('should send the buyer to the cart without starting a checkout', () => {
    renderPopover()

    const goToCart = screen.getByRole('link', { name: /go to cart/i })
    expect(goToCart).toHaveAttribute('href', '/cart')
    // react-router serialises link state onto the anchor; carrying any is what started the charge.
    expect(goToCart.getAttribute('href')).not.toMatch(/startCheckout/i)
  })

  // Nothing in here may buy. Two links to /cart would be one too many ways to leave, and a button that
  // charges has no business in a panel that appeared on its own.
  it('should offer no way to buy from the popover at all', () => {
    renderPopover()

    expect(screen.queryByRole('link', { name: /^checkout$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^checkout$/i })).toBeNull()
  })

  // The dismiss half: a button, because it navigates nowhere.
  it('should close rather than navigate when the buyer keeps shopping', () => {
    renderPopover()

    expect(screen.getByRole('button', { name: /continue shopping/i })).toBeInTheDocument()
  })
})

describe('the cart popover quantity stepper', () => {
  it('should tell the cart the taps came from the popover', () => {
    cart.items[0].quantity = 2
    try {
      renderPopover()

      fireEvent.click(screen.getByRole('button', { name: /increase quantity/i }))
      fireEvent.click(screen.getByRole('button', { name: /decrease quantity/i }))

      expect(cart.increment).toHaveBeenCalledWith('item-1', 'popover')
      expect(cart.decrement).toHaveBeenCalledWith('item-1', 'popover')
    } finally {
      cart.items[0].quantity = 1
    }
  })
})

describe('the cart popover lines', () => {
  describe('when the buyer opens a line from its name', () => {
    beforeEach(() => {
      renderPopover()
      fireEvent.click(screen.getByTestId('cart-drawer-name-link'))
    })

    it('should link to the item page', () => {
      expect(screen.getByTestId('cart-drawer-name-link')).toHaveAttribute('href', '/item/0xcontract/1')
    })

    it('should close the drawer', () => {
      expect(cart.setOpen).toHaveBeenCalledWith(false)
    })
  })

  describe('when the buyer opens a line in a new tab', () => {
    beforeEach(() => {
      renderPopover()
      fireEvent.click(screen.getByTestId('cart-drawer-name-link'), { metaKey: true })
    })

    it('should leave the drawer open', () => {
      expect(cart.setOpen).not.toHaveBeenCalled()
    })
  })

  describe('when the buyer opens a line from its picture', () => {
    beforeEach(() => {
      renderPopover()
    })

    it('should link to the item page', () => {
      expect(screen.getByTestId('cart-drawer-thumb-link')).toHaveAttribute('href', '/item/0xcontract/1')
    })
  })

  describe('and the price dropped since the line was added', () => {
    beforeEach(() => {
      cart.items[0].addedPriceCredits = 66
      renderPopover()
    })

    afterEach(() => {
      delete cart.items[0].addedPriceCredits
    })

    it('should say the price dropped', () => {
      expect(screen.getByTestId('cart-drawer-price-move')).toHaveAttribute('data-direction', 'down')
    })

    it('should strike through the price it was added at', () => {
      expect(screen.getByTestId('cart-drawer-price-was')).toHaveTextContent('66')
    })
  })

  describe('and the price went up since the line was added', () => {
    beforeEach(() => {
      cart.items[0].addedPriceCredits = 40
      renderPopover()
    })

    afterEach(() => {
      delete cart.items[0].addedPriceCredits
    })

    it('should say the price went up', () => {
      expect(screen.getByTestId('cart-drawer-price-move')).toHaveAttribute('data-direction', 'up')
    })
  })

  describe('and the price has not moved', () => {
    beforeEach(() => {
      renderPopover()
    })

    it('should show no price notice', () => {
      expect(screen.queryByTestId('cart-drawer-price-move')).toBeNull()
    })
  })
})
