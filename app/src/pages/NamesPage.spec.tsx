import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// The real names lib pulls decentraland-transactions' cross-chain ESM (via buy-gasless/mana-rate),
// which doesn't resolve under vitest — so we mock it with faithful stand-ins for the pure helpers
// (validateName/sanitizeNameInput are unit-tested for real in names.spec.ts) plus a controllable
// availability probe.
const checkNameAvailability = vi.fn()
vi.mock('~/lib/names', () => ({
  NAME_MIN_LENGTH: 2,
  NAME_MAX_LENGTH: 15,
  NAME_PRICE_IN_WEI: '100000000000000000000',
  validateName: (raw: string) => {
    const n = raw.trim()
    if (n.length === 0) return { ok: false, reason: 'empty' }
    if (!/^[a-zA-Z0-9]+$/.test(n)) return { ok: false, reason: 'invalid-chars' }
    if (n.length < 2) return { ok: false, reason: 'too-short' }
    if (n.length > 15) return { ok: false, reason: 'too-long' }
    return { ok: true }
  },
  sanitizeNameInput: (raw: string) => raw.replace(/[^a-zA-Z0-9]/g, '').slice(0, 15),
  checkNameAvailability: (...args: unknown[]) => checkNameAvailability(...args),
  registerNameWithUsdCredits: vi.fn()
}))

// mana-rate (heavy ESM) → just a stub credit price.
vi.mock('~/lib/mana-rate', () => ({ manaWeiToCredits: () => 10 }))
vi.mock('~/hooks/useManaRate', () => ({ useManaRate: () => ({ data: { rate: 40000000n, decimals: 8 } }) }))
vi.mock('~/lib/analytics', () => ({ track: vi.fn(), errorCode: () => 'x', isUserRejection: () => false }))

const signIn = vi.fn()
let session: unknown = {
  address: '0xabc0000000000000000000000000000000000abc',
  identity: {},
  signer: {},
  providerType: 'injected'
}
vi.mock('~/store/wallet', () => ({
  useWallet: (sel?: (s: unknown) => unknown) => {
    const state = { session, signIn }
    return typeof sel === 'function' ? sel(state) : state
  }
}))

// Defaults ON so the cases below keep exercising the purchase path. The flag's own fail-closed behaviour
// is covered in useNamesEnabled.spec.tsx; what matters here is what the page does with the answer.
let namesEnabled = true
vi.mock('~/hooks/useNamesEnabled', () => ({ useNamesEnabled: () => namesEnabled }))

import { NamesPage, type NamesNavState } from '~/pages/NamesPage'

function renderPage(onBack = vi.fn(), state?: NamesNavState) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      {/* The page's real address: it is the `names` category of the browse route, not a route of its own
          — which is what the resume below has to navigate back to. */}
      <MemoryRouter initialEntries={[{ pathname: '/items', search: '?category=names', state }]}>
        <NamesPage onBack={onBack} />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  namesEnabled = true
  session = {
    address: '0xabc0000000000000000000000000000000000abc',
    identity: {},
    signer: {},
    providerType: 'injected'
  }
})

describe('NamesPage', () => {
  it('should render the idle hero with a disabled claim button', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: 'Get your unique NAME!' })).toBeInTheDocument()
    expect(screen.getByTestId('names-claim')).toBeDisabled()
    expect(checkNameAvailability).not.toHaveBeenCalled()
  })

  it('should show the "why buy a NAME?" info section', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: 'Why buy a NAME?' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Own your identity' })).toBeInTheDocument()
    expect(screen.getByText('Stand out with a unique NAME that is unmistakably yours.')).toBeInTheDocument()
  })

  it('should hint the minimum length while the name is too short', async () => {
    renderPage()
    await userEvent.type(screen.getByLabelText('Search for a NAME'), 'a')
    expect(await screen.findByText(/at least 2 characters/i)).toBeInTheDocument()
    expect(screen.getByTestId('names-claim')).toBeDisabled()
    expect(checkNameAvailability).not.toHaveBeenCalled()
  })

  /**
   * jsdom lays nothing out, so these assert the structural precondition instead of the pixels: the message
   * renders inside the wrapper that owns the positioning context, without which absolute resolves against
   * the wrong ancestor.
   */
  it('should float the status message out of the input rather than growing the hero', async () => {
    checkNameAvailability.mockReturnValue(new Promise(() => {})) // stays checking
    renderPage()

    await userEvent.type(screen.getByLabelText('Search for a NAME'), 'Checking')

    const status = await screen.findByTestId('names-checking')
    expect(screen.getByTestId('names-input-wrap')).toContainElement(status)
  })

  it('should float the too-short hint from the same wrapper', async () => {
    renderPage()

    await userEvent.type(screen.getByLabelText('Search for a NAME'), 'a')

    const hint = await screen.findByText(/at least 2 characters/i)
    expect(screen.getByTestId('names-input-wrap')).toContainElement(hint)
  })

  describe('when a NAME is typed', () => {
    beforeEach(async () => {
      checkNameAvailability.mockReturnValue(new Promise(() => {}))
      renderPage()
      await userEvent.type(screen.getByLabelText('Search for a NAME'), 'Testi')
    })

    it('should write it into the nametag over the avatar', () => {
      expect(screen.getByTestId('name-preview-name')).toHaveTextContent('Testi')
    })

    it('should trail it with a caret while the field has focus', () => {
      expect(screen.getByTestId('name-preview-caret')).toBeInTheDocument()
    })

    describe('and the field loses focus', () => {
      beforeEach(async () => {
        await userEvent.tab()
      })

      it('should drop the caret from the nametag', () => {
        expect(screen.queryByTestId('name-preview-caret')).not.toBeInTheDocument()
      })
    })
  })

  it('should enable claim when the name is available', async () => {
    checkNameAvailability.mockResolvedValue('available')
    renderPage()
    await userEvent.type(screen.getByLabelText('Search for a NAME'), 'AvailableOne')
    // Debounced probe resolves → button enabled.
    await waitFor(() => expect(screen.getByTestId('names-claim')).toBeEnabled())
    expect(checkNameAvailability).toHaveBeenCalledWith('AvailableOne', expect.anything())
  })

  it('should show the taken message and keep claim disabled when the name is taken', async () => {
    checkNameAvailability.mockResolvedValue('taken')
    renderPage()
    await userEvent.type(screen.getByLabelText('Search for a NAME'), 'TakenName')
    expect(await screen.findByTestId('names-taken')).toHaveTextContent(/taken/i)
    expect(screen.getByTestId('names-claim')).toBeDisabled()
  })

  /**
   * With registration closed, the page still has a job: availability is a free public read that does not
   * touch credits or the bridge, so the search keeps working and the user is handed the classic marketplace,
   * which can sell them a NAME today. Disabling the whole page would throw that away.
   */
  describe('when NAME registration is disabled', () => {
    beforeEach(() => {
      namesEnabled = false
    })

    it('should keep claim disabled for an otherwise available name', async () => {
      checkNameAvailability.mockResolvedValue('available')
      renderPage()

      await userEvent.type(screen.getByLabelText('Search for a NAME'), 'AvailableOne')

      expect(await screen.findByTestId('names-disabled')).toBeInTheDocument()
      expect(screen.getByTestId('names-claim')).toBeDisabled()
    })

    it('should still run the availability probe', async () => {
      checkNameAvailability.mockResolvedValue('available')
      renderPage()

      await userEvent.type(screen.getByLabelText('Search for a NAME'), 'AvailableOne')

      await waitFor(() => expect(checkNameAvailability).toHaveBeenCalledWith('AvailableOne', expect.anything()))
    })

    it('should point at the classic marketplace for the searched name', async () => {
      checkNameAvailability.mockResolvedValue('available')
      renderPage()

      await userEvent.type(screen.getByLabelText('Search for a NAME'), 'AvailableOne')

      const link = await screen.findByRole('link', { name: /buy in marketplace/i })
      expect(link).toHaveAttribute('href', expect.stringContaining('search=AvailableOne'))
      expect(link).toHaveAttribute('href', expect.stringContaining('/marketplace/names/browse'))
    })

    // The two share one absolutely-positioned slot, so rendering both stacks them on top of each other.
    it('should show the notice instead of the probe error when the probe fails', async () => {
      checkNameAvailability.mockRejectedValue(new Error('rpc down'))
      renderPage()

      await userEvent.type(screen.getByLabelText('Search for a NAME'), 'AvailableOne')

      expect(await screen.findByTestId('names-disabled')).toBeInTheDocument()
      expect(screen.queryByText(/couldn’t check that NAME/i)).not.toBeInTheDocument()
    })

    // A taken name is still taken, and that banner carries its own offer link — the notice must not
    // displace the more specific message.
    it('should keep showing the taken banner for a taken name', async () => {
      checkNameAvailability.mockResolvedValue('taken')
      renderPage()

      await userEvent.type(screen.getByLabelText('Search for a NAME'), 'TakenName')

      expect(await screen.findByTestId('names-taken')).toBeInTheDocument()
      expect(screen.queryByTestId('names-disabled')).not.toBeInTheDocument()
    })

    it('should not open the buy modal when the claim button is activated', async () => {
      checkNameAvailability.mockResolvedValue('available')
      renderPage()

      await userEvent.type(screen.getByLabelText('Search for a NAME'), 'AvailableOne')
      await screen.findByTestId('names-disabled')
      await userEvent.click(screen.getByTestId('names-claim'))

      expect(screen.queryByTestId('name-buy-modal')).not.toBeInTheDocument()
      expect(signIn).not.toHaveBeenCalled()
    })
  })

  it('should prompt sign-in (not open the modal) when claiming while signed out', async () => {
    session = null
    checkNameAvailability.mockResolvedValue('available')
    renderPage()
    await userEvent.type(screen.getByLabelText('Search for a NAME'), 'GoodName')
    await waitFor(() => expect(screen.getByTestId('names-claim')).toBeEnabled())
    await userEvent.click(screen.getByTestId('names-claim'))
    expect(signIn).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('should open the buy modal when claiming while signed in', async () => {
    checkNameAvailability.mockResolvedValue('available')
    renderPage()
    await userEvent.type(screen.getByLabelText('Search for a NAME'), 'GoodName')
    await waitFor(() => expect(screen.getByTestId('names-claim')).toBeEnabled())
    await userEvent.click(screen.getByTestId('names-claim'))
    expect(await screen.findByRole('dialog', { name: 'Buy NAME' })).toBeInTheDocument()
  })

  it('should call onBack from the breadcrumb', async () => {
    const onBack = vi.fn()
    renderPage(onBack)
    await userEvent.click(screen.getByRole('button', { name: 'Collectibles' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  /**
   * Coming back from a Stripe top-up that was started inside the buy modal. /credits routes here with the
   * NAME, and the buyer should land where they left off rather than on an empty search field with credits
   * they no longer know what to do with.
   */
  describe('and a top-up routed back here with a NAME to resume', () => {
    it('should re-open the buy modal on that NAME', async () => {
      checkNameAvailability.mockResolvedValue('available')
      renderPage(vi.fn(), { resumeName: 'GoodName' })

      expect(await screen.findByRole('dialog', { name: 'Buy NAME' })).toBeInTheDocument()
      expect(screen.getByLabelText('Search for a NAME')).toHaveValue('GoodName')
    })

    /**
     * The buyer was away on Stripe's page for minutes, which is long enough for somebody else to claim the
     * NAME. Re-opening a purchase modal for a NAME that is gone would walk them into a failure they cannot
     * avoid; the page's own "taken" notice is the honest answer, and their credits are safely banked.
     */
    it('should not re-open it for a NAME that was claimed while they were away', async () => {
      checkNameAvailability.mockResolvedValue('taken')
      renderPage(vi.fn(), { resumeName: 'GoodName' })

      expect(await screen.findByText(/this NAME is taken/i)).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })
})
