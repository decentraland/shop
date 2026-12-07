import { StrictMode } from 'react'
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// These specs exercise the REAL hosted-redirect wiring of GetCredits (isMockPayments() === false):
// the ?order= return handler (poll → success / pending / failed), the checkout-create redirect and
// its failure, and the "0 credits added" guard. The unit env forces the mock path globally
// (VITE_STRIPE_PK=''), so the only way to drive the real path is to mock ~/lib/payments wholesale and
// control isMockPayments/createPackCheckout/pollCreditGrant per test. (The mock-path integration
// happy paths live in GetCredits.spec.tsx, which uses the real payments module.)

// The success screen fires the confetti, which lazy-loads lottie-web — and lottie-web drives a real
// canvas, which jsdom does not provide (it throws on `fillStyle` of a null context). These specs are
// about the redirect wiring, so stub the player out; GetCredits.spec.tsx covers the burst itself.
vi.mock('lottie-react', () => ({ default: () => <span data-testid="lottie" /> }))

const session = {
  address: '0xabc0000000000000000000000000000000000abc',
  chainId: 80002,
  signer: {} as never,
  web3Provider: {} as never,
  identity: {} as never,
  providerType: 'injected' as never
}

const signIn = vi.fn()
let currentSession: typeof session | null = session
let currentRestored = true
vi.mock('~/store/wallet', () => ({
  useWallet: () => ({
    session: currentSession,
    connecting: false,
    error: null,
    // The return handlers wait on this before committing, and it is what separates "the restore is
    // still running" from "the restore finished and there is no wallet" — two states with different
    // correct answers on the success URL. Mutable so a test can pick.
    restored: currentRestored,
    signIn,
    restore: vi.fn(),
    disconnect: vi.fn()
  })
}))

vi.mock('decentraland-ui2', () => ({
  CircularProgress: ({ size }: { size?: number }) => <span role="progressbar" data-size={size} />
}))

// Real mode + controllable payment seam. isMockPayments returns false so CREDITS_PROVIDER = 'stripe'
// and the pack click takes the hosted-redirect branch.
const { isMockPayments, createPackCheckout, pollCreditGrant, fetchCreditPacks, CREDIT_PACKS } = vi.hoisted(() => ({
  isMockPayments: vi.fn(() => false),
  createPackCheckout: vi.fn(),
  pollCreditGrant: vi.fn(),
  // The pack catalogue is seeded into the query cache in renderPage, so this isn't actually called;
  // it just has to exist on the mock for the useCreditPacks import to resolve.
  fetchCreditPacks: vi.fn(),
  // MIRRORS the real catalogue in ~/lib/payments. The mock fully overrides that module, so these tests
  // stay self-consistent whatever is here — which is exactly why it has to be kept in step: a stale
  // catalogue means the pack UI is asserted against prices, amounts and a bestValue badge that no
  // longer exist, and it passes.
  CREDIT_PACKS: [
    { id: 'pack_5', usd: 5.99, credits: 40, artUrl: 'https://cdn.example/pack-chips.webp' },
    { id: 'pack_10', usd: 11.99, credits: 100, bestValue: true, artUrl: 'https://cdn.example/pack-coins.webp' },
    { id: 'pack_25', usd: 29.99, credits: 260, artUrl: 'https://cdn.example/pack-stacks.webp' },
    { id: 'pack_50', usd: 59.99, credits: 540, artUrl: 'https://cdn.example/pack-chest.webp' }
  ]
}))
// packBonus comes from the REAL module rather than being restubbed: it derives the struck-out baseline from
// whatever catalogue it is handed, so a hand-written copy here could disagree with what ships and the pack
// cards would be asserted against a bonus the app never renders.
vi.mock('~/lib/payments', async importOriginal => ({
  isMockPayments,
  createPackCheckout,
  pollCreditGrant,
  fetchCreditPacks,
  CREDIT_PACKS,
  packBonus: (await importOriginal<typeof import('~/lib/payments')>()).packBonus,
  offerablePacks: (await importOriginal<typeof import('~/lib/payments')>()).offerablePacks
}))

const { track, errorCode } = vi.hoisted(() => ({ track: vi.fn(), errorCode: vi.fn(() => 'ERR_CODE') }))
vi.mock('~/lib/analytics', () => ({ track, errorCode }))

const { captureError } = vi.hoisted(() => ({ captureError: vi.fn() }))
vi.mock('~/lib/monitoring', () => ({ captureError }))

import { GetCredits } from '~/pages/GetCredits'
import { CardLimitError } from '~/lib/payments-stripe'
import { RESUME_NAME_KEY } from '~/lib/resume-name'
import { RESUME_BUY_KEY } from '~/lib/resume-buy'
import { RESUME_CART_KEY } from '~/lib/cart-checkout'

// Surfaces the current router search string so idempotency tests can assert `?order=` was stripped.
function LocationProbe() {
  const { pathname, search } = useLocation()
  return (
    <>
      <div data-testid="search">{search}</div>
      <div data-testid="path">{pathname}</div>
    </>
  )
}

function renderPage(initialEntry = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Seed the pack catalogue (useCreditPacks / GET /credits/packs) so the grid renders synchronously
  // without a network fetch — these tests focus on the checkout + return flow, not the catalogue.
  qc.setQueryData(['credit-packs'], CREDIT_PACKS)
  const invalidate = vi.spyOn(qc, 'invalidateQueries')
  const utils = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <GetCredits />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>
  )
  return { ...utils, qc, invalidate }
}

// Stub window.location so the hosted-redirect assignment (window.location.href = url) is observable and
// doesn't trigger jsdom's "Not implemented: navigation". MemoryRouter never touches window.location.
const realLocation = window.location
beforeEach(() => {
  vi.clearAllMocks()
  isMockPayments.mockReturnValue(false)
  currentSession = session
  currentRestored = true
  Object.defineProperty(window, 'location', { configurable: true, writable: true, value: { href: '' } })
})
afterAll(() => {
  Object.defineProperty(window, 'location', { configurable: true, writable: true, value: realLocation })
})

describe('when returning from Stripe hosted Checkout on the real path', () => {
  it('should poll ?order=, show the crediting → success screen with the granted count, and refetch the balance', async () => {
    pollCreditGrant.mockResolvedValue({ status: 'credited', creditsGranted: 250, newBalance: 750 })

    const { invalidate } = renderPage('/?order=ord_x')

    // The grant resolves to the success screen with the server-reported count (the crediting spinner is
    // exercised by GetCredits.spec.tsx, whose real mock lingers; here the poll resolves instantly).
    expect(await screen.findByText(/purchase was successful/i)).toBeInTheDocument()
    expect(screen.getByText(/250/)).toBeInTheDocument()
    expect(screen.getByText(/added to your account/i)).toBeInTheDocument()

    // The order id polled came from the return param, and the balance query was invalidated.
    expect(pollCreditGrant).toHaveBeenCalledWith('ord_x', expect.objectContaining({ address: session.address }))
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['usd-balance'] })
  })

  // The artwork comes from the catalogue, matched by the granted COUNT — on the real return `selected` is
  // null (fresh page load), so the count is the only handle left on which pack was bought.
  it('should show the artwork of the pack that was actually bought', async () => {
    pollCreditGrant.mockResolvedValue({ status: 'credited', creditsGranted: 260, newBalance: 900 })

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/added to your account/i)).toBeInTheDocument()
    expect(document.querySelector('img[src="https://cdn.example/pack-stacks.webp"]')).not.toBeNull()
  })

  it('should fall back to the bundled coin when the grant matches no pack', async () => {
    // A mid-checkout top-up can grant an amount no pack sells. The row must still render an image rather
    // than a gap — the buyer just paid, and an empty slot reads as something having gone wrong.
    pollCreditGrant.mockResolvedValue({ status: 'credited', creditsGranted: 137, newBalance: 900 })

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/added to your account/i)).toBeInTheDocument()
    expect(document.querySelector('img[src^="https://cdn.example/"]')).toBeNull()
  })

  it('should show a generic success (not "0 credits added") when the server omits creditsGranted on a credited order', async () => {
    // Bug 1: on the real return `selected` is null, so a missing creditsGranted used to render "0
    // credits added" (and log credits:0) to a buyer who WAS charged.
    pollCreditGrant.mockResolvedValue({ status: 'credited', newBalance: 750 })

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/purchase was successful/i)).toBeInTheDocument()
    expect(screen.getByText(/you can find your credits in your balance/i)).toBeInTheDocument()
    // No misleading "0" count anywhere on the success screen.
    expect(screen.queryByText('0')).not.toBeInTheDocument()
    expect(screen.queryByText(/added to your account/i)).not.toBeInTheDocument()

    // …and analytics must not claim a real grant of 0 credits.
    const completed = track.mock.calls.find(c => c[0] === 'Shop Completed Buy Credits')
    expect(completed).toBeTruthy()
    expect(completed?.[1]).toMatchObject({ credits: null })
  })

  it('should treat creditsGranted: 0 the same as missing (generic success, no "0 credits")', async () => {
    pollCreditGrant.mockResolvedValue({ status: 'credited', creditsGranted: 0, newBalance: 750 })

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/purchase was successful/i)).toBeInTheDocument()
    expect(screen.getByText(/you can find your credits in your balance/i)).toBeInTheDocument()
    const completed = track.mock.calls.find(c => c[0] === 'Shop Completed Buy Credits')
    expect(completed?.[1]).toMatchObject({ credits: null })
  })

  it('should show the "on the way" pending state (not an error) when the poll returns pending', async () => {
    pollCreditGrant.mockResolvedValue({ status: 'pending' })

    const { invalidate } = renderPage('/?order=ord_x')

    expect(await screen.findByText(/on the way/i)).toBeInTheDocument()
    expect(screen.getByText(/no need to pay again/i)).toBeInTheDocument()
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()
    // Balance still refetched (the webhook can land the credits later) and a pending event fired.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['usd-balance'] })
    expect(track.mock.calls.some(c => c[0] === 'Shop Buy Credits Pending')).toBe(true)
  })

  /**
   * THE CHARGED BUYER TOLD IT FAILED.
   *
   * 'crediting' means the money is in and the ledger write is under way. It was missing from the status
   * union, so it fell through every branch into the hard-error screen: "couldn't add your credits", plus a
   * Shop Buy Credits Failed event, in front of somebody whose card had already been charged.
   */
  it('should show the "on the way" state, never the error screen, when the grant is still in flight', async () => {
    pollCreditGrant.mockResolvedValue({ status: 'crediting' })

    const { invalidate } = renderPage('/?order=ord_crediting')

    expect(await screen.findByTestId('credits-pending')).toBeInTheDocument()
    expect(screen.getByText(/on the way/i)).toBeInTheDocument()
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()
    // The event matters as much as the screen: this buyer paid, so nothing about it is a failure.
    expect(track.mock.calls.some(c => c[0] === 'Shop Buy Credits Failed')).toBe(false)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['usd-balance'] })
  })

  /**
   * …AND ITS MIRROR IMAGE. 'initiated' is the one status where nobody has paid, so routing it to the screen
   * above would promise credits to a buyer who was never charged — which is exactly what the server split
   * it out of 'processing' to stop us doing. It gets the packs back with the cancel note instead.
   */
  it('should not promise credits to a buyer who never paid', async () => {
    pollCreditGrant.mockResolvedValue({ status: 'initiated' })

    renderPage('/?order=ord_unpaid')

    expect(await screen.findByText(/payment canceled/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /260 credits for \$29\.99/i })).toBeInTheDocument()
    // Neither of the two wrong answers: not "your credits are on the way", not a hard error.
    expect(screen.queryByTestId('credits-pending')).not.toBeInTheDocument()
    expect(screen.queryByText(/on the way/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()
    expect(track.mock.calls.some(c => c[0] === 'Shop Buy Credits Failed')).toBe(false)
  })

  it('should show the error state with a Try-again reset when the poll returns failed', async () => {
    const user = userEvent.setup()
    pollCreditGrant.mockResolvedValue({ status: 'failed', error: 'Your card was declined.' })

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument()
    expect(screen.getByText(/your card was declined/i)).toBeInTheDocument()
    expect(track.mock.calls.some(c => c[0] === 'Shop Buy Credits Failed' && c[1]?.step === 'grant')).toBe(true)

    // Try again returns to the pack grid.
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(screen.getByRole('button', { name: /260 credits for \$29\.99/i })).toBeInTheDocument()
  })

  it('should only poll once even though clearing the return params re-runs the effect (no double-poll)', async () => {
    pollCreditGrant.mockResolvedValue({ status: 'credited', creditsGranted: 250, newBalance: 750 })

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/purchase was successful/i)).toBeInTheDocument()
    // The return handler clears ?order= (changing searchParams → effect re-runs), but the returnHandled
    // ref must keep it to a single poll.
    expect(pollCreditGrant).toHaveBeenCalledTimes(1)
  })

  it('should strip ?order= after handling so a refresh does not re-poll', async () => {
    pollCreditGrant.mockResolvedValue({ status: 'credited', creditsGranted: 250, newBalance: 750 })

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/purchase was successful/i)).toBeInTheDocument()
    expect(screen.getByTestId('search').textContent).not.toContain('order')
  })

  it('should map an AbortError from the poll to the "cancelled" friendly message', async () => {
    pollCreditGrant.mockRejectedValue(new DOMException('Aborted', 'AbortError'))

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument()
    expect(screen.getByText(/you cancelled the request/i)).toBeInTheDocument()
    expect(captureError).toHaveBeenCalled()
  })

  it('should map a "sign in" poll error to the sign-in friendly message', async () => {
    pollCreditGrant.mockRejectedValue(new Error('Sign in to get credits.'))

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument()
    expect(screen.getByText(/sign in to get credits/i)).toBeInTheDocument()
  })

  it('should not poll until the wallet identity is restored (signed-fetch needs it)', async () => {
    // On the success_url the poll is a signed-fetch; until the wallet restores (session null) we must
    // NOT poll. With always-show-packs there's no sign-in gate — the buyer (who WAS charged) sees the
    // "completing purchase" crediting state while the wallet silently restores, then the poll runs.
    currentSession = null
    currentRestored = false
    pollCreditGrant.mockResolvedValue({ status: 'credited', creditsGranted: 250 })

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/completing purchase/i)).toBeInTheDocument()
    expect(pollCreditGrant).not.toHaveBeenCalled()
  })

  it('should tell a charged buyer whose identity is gone to sign in, not spin forever', async () => {
    // The restore FINISHED and found no wallet — the identity expired while they were on Stripe, or
    // storage was cleared. The crediting screen has no buttons and no timeout, so waiting on a wallet
    // that is not coming strands a buyer who was already charged.
    currentSession = null
    currentRestored = true

    renderPage('/?order=ord_y')

    expect(await screen.findByText(/sign in with the same wallet/i)).toBeInTheDocument()
    expect(pollCreditGrant).not.toHaveBeenCalled()
  })
})

describe('when starting a real hosted checkout from a pack click', () => {
  it('should redirect the browser to the Stripe hosted URL and fire the redirect funnel event', async () => {
    const user = userEvent.setup()
    createPackCheckout.mockResolvedValue({
      orderId: 'ord_new',
      url: 'https://checkout.stripe.com/c/pay/cs_test_123',
      mock: false
    })

    renderPage('/')

    await user.click(screen.getByRole('button', { name: /260 credits for \$29\.99/i }))

    // No intermediate embedded card form / "choose a different pack" back-link — the pack click goes
    // straight to Stripe (a centred scrim covers the async window).
    expect(await screen.findByText(/redirecting to secure checkout/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /pay \$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /choose a different pack/i })).not.toBeInTheDocument()

    // The status is centred INSIDE the hero panel, which stays mounted (its content merely hidden) so the
    // panel keeps its size — unmounting it shortened the document and pulled the footer up for the moment
    // before the redirect left the page.
    expect(screen.getByTestId('credits-hero')).toBeInTheDocument()

    // Redirect happens once the hosted session resolves; the funnel marker fires with the order id.
    await vi.waitFor(() => expect(window.location.href).toBe('https://checkout.stripe.com/c/pay/cs_test_123'))
    const redirected = track.mock.calls.find(c => c[0] === 'Shop Redirected To Stripe')
    expect(redirected?.[1]).toMatchObject({ order_id: 'ord_new', pack_usd: 29.99 })
    // A card-click never enters an error state on the happy redirect.
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()
  })

  it('should show the error phase and fire the checkout-failed event when creating the hosted session rejects', async () => {
    const user = userEvent.setup()
    createPackCheckout.mockRejectedValue(new Error('network down'))

    renderPage('/')

    await user.click(screen.getByRole('button', { name: /100 credits for \$11\.99/i }))

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument()
    const failed = track.mock.calls.find(c => c[0] === 'Shop Buy Credits Failed')
    expect(failed?.[1]).toMatchObject({ step: 'checkout', pack_usd: 11.99 })
    expect(captureError).toHaveBeenCalled()
  })

  describe('and the checkout runs into the new-account card limits', () => {
    const refuse = (remainingUsdCents: number) =>
      createPackCheckout.mockRejectedValue(
        new CardLimitError({ dailyLimitUsdCents: 3000, weeklyLimitUsdCents: 10000, remainingUsdCents })
      )

    describe('and a smaller pack still fits', () => {
      beforeEach(() => {
        refuse(1202)
      })

      it('should explain the limits as a notice and offer another pack', async () => {
        const user = userEvent.setup()
        renderPage('/')

        await user.click(screen.getByRole('button', { name: /260 credits for \$29\.99/i }))

        expect(await screen.findByTestId('credits-status-title')).toHaveTextContent('Purchase limit reached')
        expect(screen.getByText(/new accounts can buy up to \$30\.00 a day/i)).toHaveTextContent(
          'You can still buy up to $12.02 right now.'
        )
        expect(screen.getByTestId('credits-status-action')).toHaveTextContent('Choose another pack')
      })

      it('should go back to the packs from the notice', async () => {
        const user = userEvent.setup()
        renderPage('/')

        await user.click(screen.getByRole('button', { name: /260 credits for \$29\.99/i }))
        await user.click(await screen.findByTestId('credits-status-action'))

        expect(await screen.findByRole('button', { name: /40 credits for \$5\.99/i })).toBeInTheDocument()
      })
    })

    describe('and no pack fits any more', () => {
      beforeEach(() => {
        refuse(201)
      })

      it('should ask to try again later and close with got it', async () => {
        const user = userEvent.setup()
        renderPage('/')

        await user.click(screen.getByRole('button', { name: /100 credits for \$11\.99/i }))

        expect(await screen.findByText(/try again later/i)).toBeInTheDocument()
        expect(screen.getByTestId('credits-status-action')).toHaveTextContent('Got it')
      })
    })
  })

  /**
   * A top-up started from inside the buy-NAME modal. The buyer is mid-purchase, so the credits landing is
   * not the end of anything — they go back to the NAME they could not afford, not to a success screen that
   * leaves them to find it again.
   */
  it('should route back to the NAMEs page when the top-up was started for a NAME', async () => {
    sessionStorage.setItem(RESUME_NAME_KEY, 'hodor')
    pollCreditGrant.mockResolvedValue({ status: 'credited', creditsGranted: 100, newBalance: 100 })

    renderPage('/?order=ord_x')

    await waitFor(() => expect(screen.getByTestId('path').textContent).toBe('/items'))
    expect(screen.getByTestId('search').textContent).toBe('?category=names')
    // Consumed on the way through, so a later unrelated top-up doesn't get bounced to this NAME.
    expect(sessionStorage.getItem(RESUME_NAME_KEY)).toBeNull()
  })

  /**
   * A CHARGED buyer must never be told they cancelled.
   *
   * StrictMode unmounts and re-mounts once, synchronously, in development. The page's cleanup used to abort
   * the grant poll on that simulated unmount; `returnHandled` had already latched, so nothing retried it and
   * the AbortError surfaced as "You cancelled the request." over a payment that had gone through.
   *
   * Both halves of the setup are load-bearing: StrictMode, and a poll that HONOURS the signal the way
   * pollCreditGrantReal does. The default mock here resolves without looking at it, which is exactly why the
   * other cases in this file never caught it.
   */
  it('should still credit a StrictMode remount, rather than report a cancellation', async () => {
    pollCreditGrant.mockImplementation(async (_id: string, opts: { signal?: AbortSignal }) => {
      await new Promise(resolve => setTimeout(resolve, 20))
      if (opts?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      return { status: 'credited', creditsGranted: 250, newBalance: 750 }
    })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(['credit-packs'], CREDIT_PACKS)
    render(
      <StrictMode>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/?order=ord_strict']}>
            <GetCredits />
          </MemoryRouter>
        </QueryClientProvider>
      </StrictMode>
    )

    expect(await screen.findByText(/purchase was successful/i, {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.queryByText(/cancelled the request/i)).not.toBeInTheDocument()
  })

  /**
   * An abandoned top-up must not leave its intent behind for the next one to claim.
   *
   * The three hand-offs are claimed cart-first, and the cart and item resumes CHARGE without asking again.
   * A cart hand-off left over from a cancelled checkout would therefore spend the credits a later top-up
   * bought for something else entirely — a NAME, say — on a basket the buyer had walked away from.
   */
  it('should drop every pending resume hand-off when the buyer cancels at Stripe', async () => {
    sessionStorage.setItem(RESUME_CART_KEY, JSON.stringify([{ id: 'abandoned' }]))
    sessionStorage.setItem(RESUME_BUY_KEY, JSON.stringify({ id: 'abandoned' }))
    sessionStorage.setItem(RESUME_NAME_KEY, 'hodor')

    renderPage('/?canceled=1')

    expect(await screen.findByText(/payment canceled/i)).toBeInTheDocument()
    expect(sessionStorage.getItem(RESUME_CART_KEY)).toBeNull()
    expect(sessionStorage.getItem(RESUME_BUY_KEY)).toBeNull()
    expect(sessionStorage.getItem(RESUME_NAME_KEY)).toBeNull()
  })

  // Money in, credits not landed: the resume only ever fires from the 'credited' branch, which will not run
  // again — so carrying the hand-off forward only leaves it to hijack an unrelated top-up later.
  it('should drop the hand-offs when the grant is still on its way', async () => {
    sessionStorage.setItem(RESUME_NAME_KEY, 'hodor')
    pollCreditGrant.mockResolvedValue({ status: 'processing' })

    renderPage('/?order=ord_x')

    expect(await screen.findByText(/on (its|the) way|being added/i)).toBeInTheDocument()
    expect(sessionStorage.getItem(RESUME_NAME_KEY)).toBeNull()
  })

  /**
   * Only one hand-off can win a grant, and the losers must not outlive it.
   *
   * The writers clear their siblings on the way out, but a buyer who leaves Stripe with the browser's BACK
   * button never reaches a path that writes anything — so a NAME intent could sit through a later cart
   * top-up and then hijack an unrelated one, redirecting to a NAME they had abandoned.
   */
  it('should drop the losing hand-offs when another one claims the grant', async () => {
    sessionStorage.setItem(RESUME_CART_KEY, JSON.stringify([{ id: 'in-cart' }]))
    sessionStorage.setItem(RESUME_NAME_KEY, 'abandoned')
    pollCreditGrant.mockResolvedValue({ status: 'credited', creditsGranted: 260, newBalance: 900 })

    renderPage('/?order=ord_x')

    // The cart wins and consumes its own key later (Cart.tsx does that), so this one survives on purpose.
    await waitFor(() => expect(screen.getByTestId('path').textContent).toBe('/cart'))
    expect(sessionStorage.getItem(RESUME_CART_KEY)).not.toBeNull()
    // The NAME lost, and must not be left to claim a later top-up.
    expect(sessionStorage.getItem(RESUME_NAME_KEY)).toBeNull()
  })

  it('should show the "payment canceled" note (not an error) when returning with ?canceled=1', async () => {
    renderPage('/?canceled=1')

    expect(await screen.findByText(/payment canceled/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /260 credits for \$29\.99/i })).toBeInTheDocument()
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()
    expect(track.mock.calls.some(c => c[0] === 'Shop Buy Credits Cancelled')).toBe(true)
  })
})
