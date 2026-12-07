import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useWallet } from '~/store/wallet'
import { Confetti } from '~/components/Confetti'
import { CurrencyIcon } from '~/components/CurrencyIcon'
import { Price } from '~/components/Price'
import { Faq, type FaqEntry } from '~/components/Faq'
import { Icon } from '~/components/Icon'
import { CURRENCY, formatAmount } from '~/lib/currency'
import { detailRouteFor, NAMES_ROUTE } from '~/lib/routes'
import { useSeo } from '~/hooks/useSeo'
import { track, errorCode } from '~/lib/analytics'
import { cardLimitLeavesRoom, cardLimitMessage } from '~/lib/errors'
import { captureError } from '~/lib/monitoring'
import { t } from '~/intl/i18n'
import { cancelCreditOrder } from '~/lib/credits'
import { RESUME_BUY_KEY } from '~/lib/resume-buy'
import { RESUME_NAME_KEY } from '~/lib/resume-name'
import { RESUME_CART_KEY } from '~/lib/cart-checkout'
import type { CartNavState } from '~/pages/Cart'
import type { NamesNavState } from '~/pages/NamesPage'
import type { CatalogItem } from '~/lib/api'
import packCoins from '~/assets/credits/pack-coins.webp'
import packStacks from '~/assets/credits/pack-stacks.webp'
import packChest from '~/assets/credits/pack-chest.webp'
import creditCoin from '~/assets/credits/credit-coin.webp'
import checkCircle from '~/assets/credits/check-circle.svg'
import loaderLogo from '~/assets/credits/loader-logo.svg'
import { createPackCheckout, packBonus, pollCreditGrant, isMockPayments, type CreditPack } from '~/lib/payments'
import { useCreditPacks } from '~/hooks/useCreditPacks'
import * as S from './GetCredits.styles'

// Live Stripe when real payments are configured; otherwise the built-in mock (dev). Single source of
// truth via isMockPayments() (which gates on the publishable key) — don't reimplement the gate here.
const CREDITS_PROVIDER = isMockPayments() ? 'mock' : 'stripe'

// Pack artwork (Figma 1654-374650 / 1654-374651 / 1660-376515 / 1654-374653). The art escalates with
// the pack size, so it's keyed by pack id with a positional fallback for a server catalogue we don't
// know the ids of.
const PACK_ART_ORDER = [packCoins, packCoins, packStacks, packChest]
const PACK_ART: Record<string, string> = {
  pack_5: packCoins,
  pack_10: packCoins,
  pack_25: packStacks,
  pack_50: packChest
}

/** The bundled art for a pack — the fallback, and what renders while/if the catalogue has no URL. */
function bundledArtFor(pack: CreditPack, index: number): string {
  return PACK_ART[pack.id] ?? PACK_ART_ORDER[index % PACK_ART_ORDER.length]
}

/**
 * The artwork to draw: the catalogue's URL when the server publishes one, else the bundled asset.
 *
 * The catalogue is the single source of truth now — the same URLs the in-world explorer draws from, so the
 * two surfaces can't drift when the art changes. The bundled copy stays as the fallback on purpose: this
 * page sits on the purchase path and used to render with no network dependency for art at all. Trading
 * that for a remote image with nothing behind it would mean a CDN hiccup shows four empty cards.
 */
function artFor(pack: CreditPack, index: number): string {
  return pack.artUrl ?? bundledArtFor(pack, index)
}

// No MANA, no wallet, nothing about chains — this is the shopper-facing list, so it stays inside the
// web2-first rule (CONVENTIONS.md). "Marketplace" is the other product's name, not jargon.
const BUYER_FAQ: readonly FaqEntry[] = [
  { question: 'faq.buyers.whatAreQ', answer: 'faq.buyers.whatAreA' },
  { question: 'faq.buyers.whatCanIBuyQ', answer: 'faq.buyers.whatCanIBuyA' },
  { question: 'faq.buyers.whereBuyQ', answer: 'faq.buyers.whereBuyA' },
  { question: 'faq.buyers.whereUseQ', answer: 'faq.buyers.whereUseA' },
  { question: 'faq.buyers.expireQ', answer: 'faq.buyers.expireA' },
  { question: 'faq.buyers.transferQ', answer: 'faq.buyers.transferA' }
]

type Phase = 'select' | 'redirecting' | 'processing' | 'success' | 'error' | 'pending'

function friendlyError(e: unknown): string {
  const err = e as { message?: string; name?: string }
  if (err?.name === 'AbortError') return t('getCredits.errorCanceled')
  const msg = (err?.message ?? '').toLowerCase()
  if (msg.includes('sign in')) return t('getCredits.errorSignIn', { currency: CURRENCY.name })
  if (msg.includes('timed out')) return t('getCredits.errorTimeout', { currency: CURRENCY.name })
  return t('getCredits.errorGeneric')
}

export function GetCredits() {
  useSeo({ title: t('nav.getCredits', { currency: CURRENCY.name }), noindex: true })
  const navigate = useNavigate()
  const { session, signIn, restored } = useWallet()
  const qc = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  // Catalogue from the credits-server (single source of truth); falls back to the bundled packs.
  const { packs, isLoading: packsLoading } = useCreditPacks()

  const [phase, setPhase] = useState<Phase>('select')
  const [selected, setSelected] = useState<CreditPack | null>(null)
  const [granted, setGranted] = useState<number | null>(null)

  // The artwork for the pack that was just bought, from the catalogue (credits-server publishes one image
  // per pack). Resolved by MATCHING THE GRANTED COUNT rather than from `selected`, because on the real
  // hosted-redirect return we come back on a fresh page load and `selected` is null — the count is the only
  // thing we still know. Pack credit amounts are distinct, so the match is unambiguous.
  //
  // Falls back to the bundled coin: a top-up whose amount matches no pack, or a catalogue that failed to
  // load, must still render an image rather than a gap.
  const grantedArt = (granted != null ? packs.find(p => p.credits === granted)?.artUrl : undefined) ?? creditCoin
  const [error, setError] = useState<string | null>(null)
  // Set when the checkout ran into the new-account card limits: 'room' when a smaller pack still fits, 'full' when none
  // does. It is not a failure, so the panel reads as a notice and points back to the packs.
  const [limited, setLimited] = useState<'room' | 'full' | null>(null)
  // Gentle "payment canceled" note shown on the pack grid after a cancelled Stripe redirect.
  const [canceledNote, setCanceledNote] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  /**
   * Stop polling when the buyer really leaves — and ONLY then.
   *
   * StrictMode unmounts and re-mounts every component once, synchronously, in development. A cleanup that
   * aborts immediately therefore kills the grant poll of a buyer who has just been CHARGED: the poll rejects
   * with AbortError, `returnHandled` has already latched so nothing retries it, and the return screen reads
   * "You cancelled the request." over a completed payment.
   *
   * It stayed invisible because the only paths that reach it are the real ones: `mockPollCreditGrant` never
   * receives the signal, so local dev could not surface it until dev.json started carrying a live Stripe test
   * key. Production builds don't double-invoke at all — this is a development-only failure, but development is
   * where the return path is exercised by hand.
   *
   * The microtask is what tells the two apart: React runs the cleanup and the re-mount synchronously in one
   * commit, so a genuine unmount is still unmounted by the time this runs.
   */
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      queueMicrotask(() => {
        if (!mountedRef.current) abortRef.current?.abort()
      })
    }
  }, [])

  // Drop Stripe's return params so a refresh doesn't re-trigger the return handling below.
  const clearReturnParams = useCallback(() => {
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev)
        next.delete('order')
        next.delete('canceled')
        return next
      },
      { replace: true }
    )
  }, [setSearchParams])

  /**
   * Forget every pending "resume this purchase after topping up" hand-off.
   *
   * The three keys are ONE intent — a buyer is finishing a cart, an item or a NAME, never two at once — but
   * they are three independent entries that only their own success path removes. A hand-off left behind by
   * an abandoned top-up therefore sits in the tab until it is claimed by an unrelated one, and the claim
   * order below is fixed (cart, then item, then NAME), so the stale one always wins.
   *
   * That is not a cosmetic mix-up: the cart and item resumes CHARGE without asking again. Credits bought to
   * finish a NAME would be spent on a basket the buyer had already walked away from.
   *
   * So anything that ends a top-up without resuming — a cancel, an order nobody paid, a failure, a grant
   * still in flight — drops all three.
   */
  const clearResumeHandoffs = useCallback(() => {
    try {
      sessionStorage.removeItem(RESUME_CART_KEY)
      sessionStorage.removeItem(RESUME_BUY_KEY)
      sessionStorage.removeItem(RESUME_NAME_KEY)
    } catch {
      /* private mode: nothing was stored to begin with */
    }
  }, [])

  // Wait for the backend to grant the credits for an order (poll until it flips off 'processing').
  // Used by both the mock "went to Stripe → came back credited" path and the Stripe hosted-Checkout
  // return handler.
  const pollForGrant = useCallback(
    async (orderId: string) => {
      setPhase('processing')
      const ac = new AbortController()
      abortRef.current = ac
      try {
        const result = await pollCreditGrant(orderId, {
          signal: ac.signal,
          address: session?.address,
          identity: session?.identity
        })
        if (result.status === 'credited') {
          // On the real hosted-redirect return `selected` is null (we came back on a fresh page load),
          // so if the server omits creditsGranted we have no count to show. Never render "0 credits
          // added" to a buyer who WAS charged — fall back to a generic "your credits are ready" success
          // (granted = null) instead, and don't log credits:0 as if it were a real grant amount.
          const creditsGranted = result.creditsGranted ?? selected?.credits ?? 0
          setGranted(creditsGranted > 0 ? creditsGranted : null)
          setPhase('success')
          track('Shop Completed Buy Credits', {
            order_id: orderId,
            pack_usd: selected?.usd ?? null,
            credits: creditsGranted > 0 ? creditsGranted : null,
            provider: CREDITS_PROVIDER
          })
          void qc.invalidateQueries({ queryKey: ['usd-balance'] })
          /**
           * If this top-up was started to finish a CART checkout (no-funds → Stripe from the cart's buy
           * modal), route back to the cart, which restores the stashed cart and resumes checkout. The cart
           * consumes RESUME_CART_KEY itself (we only detect + route here), so this branch must NOT clear it.
           *
           * The OTHER two are dropped, here and in the branches below: only one hand-off can win a grant,
           * and a loser left behind outlives this top-up to be claimed by an unrelated one later. The
           * writers clear their siblings on the way out, but a buyer who leaves Stripe with the browser's
           * back button never reaches a path that writes anything.
           */
          try {
            if (sessionStorage.getItem(RESUME_CART_KEY)) {
              sessionStorage.removeItem(RESUME_BUY_KEY)
              sessionStorage.removeItem(RESUME_NAME_KEY)
              // Carry the credits that just landed so the cart's resumed checkout can hand them to the
              // /success page for the combined "credits + items" view (Figma 1231-250927).
              const cartState: CartNavState = {
                resumeCheckout: true,
                ...(creditsGranted > 0 ? { creditsAdded: creditsGranted } : {})
              }
              navigate('/cart', { state: cartState })
              return
            }
          } catch {
            /* ignore — the credits still landed */
          }
          // If this top-up was started to finish an item purchase (no-funds → Stripe from the buy
          // modal), resume that buy now that the credits landed: hand off to the item page in resume
          // mode so it completes with the new balance.
          try {
            const pending = sessionStorage.getItem(RESUME_BUY_KEY)
            if (pending) {
              sessionStorage.removeItem(RESUME_BUY_KEY)
              sessionStorage.removeItem(RESUME_NAME_KEY)
              const pendingItem = JSON.parse(pending) as CatalogItem
              const detailPath = detailRouteFor(pendingItem)
              if (detailPath) {
                navigate(detailPath, { state: { item: pendingItem, resumeBuy: true } })
                return
              }
            }
          } catch {
            /* ignore a malformed resume payload — the credits still landed */
          }
          // Same hand-off for a NAME (no-funds → Stripe from the buy-NAME modal): back to the NAMEs page
          // with the NAME pre-filled and the modal re-opened on its confirm step. The re-entry field is
          // deliberately NOT carried across — the buyer has not confirmed the NAME yet, and that gate is
          // the whole point of the step they are being returned to.
          try {
            const pendingName = sessionStorage.getItem(RESUME_NAME_KEY)
            if (pendingName) {
              sessionStorage.removeItem(RESUME_NAME_KEY)
              const nameState: NamesNavState = { resumeName: pendingName }
              navigate(NAMES_ROUTE, { state: nameState })
              return
            }
          } catch {
            /* ignore — the credits still landed */
          }
        } else if (result.status === 'abandoned' || result.status === 'initiated') {
          // NOBODY PAID. 'abandoned' is a checkout retired without a payment (the buyer cancelled, or the
          // Stripe session expired); 'initiated' is one the poll watched to its deadline and no payment was
          // ever reported against. Landing here means a success URL for an order that never took money —
          // a stale link, or a cancel that raced this poll.
          //
          // So this is neither the error screen below (nothing failed) nor the "on the way" one (nothing is
          // coming): send them back to the packs with the same gentle note a cancel gets. Telling an unpaid
          // buyer their credits are on the way is the mistake the server split 'initiated' out to prevent.
          //
          // The balance is refetched anyway. A LATE payment can still credit such an order, and if that is
          // what happened the buyer is reading "payment canceled" while the credits land — at least let the
          // header show the truth.
          track('Shop Buy Credits Cancelled', { order_id: orderId, provider: CREDITS_PROVIDER, step: 'grant' })
          void qc.invalidateQueries({ queryKey: ['usd-balance'] })
          clearResumeHandoffs()
          setCanceledNote(true)
          setPhase('select')
        } else if (result.status === 'failed') {
          track('Shop Buy Credits Failed', {
            step: 'grant',
            error_code: 'grant_failed',
            pack_usd: selected?.usd ?? null
          })
          clearResumeHandoffs()
          setError(result.error ?? t('getCredits.errorGrant', { currency: CURRENCY.name }))
          setPhase('error')
        } else {
          // Everything left is MONEY IN with the credits not landed yet: 'pending' (the poll gave up),
          // 'processing' / 'crediting' (the grant is still moving). Show the "on the way" state and refetch
          // the balance so it updates when it lands.
          //
          // This is the catch-all on purpose, and only 'failed' above earns the error screen. Falling
          // through to that screen instead is what told buyers who had been CHARGED that we could not add
          // their credits, for the two statuses this union had never been told about.
          track('Shop Buy Credits Pending', { step: 'grant', pack_usd: selected?.usd ?? null })
          void qc.invalidateQueries({ queryKey: ['usd-balance'] })
          // The money is in but the grant has not landed, and the resume above only fires from the
          // 'credited' branch — which will not run again. Keeping the hand-off would leave it to be claimed
          // by an unrelated top-up later instead.
          clearResumeHandoffs()
          setPhase('pending')
        }
      } catch (e) {
        captureError(e, { flow: 'get_credits', step: 'grant', order_id: orderId })
        track('Shop Buy Credits Failed', { step: 'grant', error_code: errorCode(e), pack_usd: selected?.usd ?? null })
        clearResumeHandoffs()
        setError(friendlyError(e))
        setPhase('error')
      }
    },
    [selected, session, qc, navigate, clearResumeHandoffs]
  )

  const startCheckout = useCallback(
    async (pack: CreditPack) => {
      // Always-show-packs: signed-out buyers can browse the packs; clicking one starts sign-in (they
      // land back here to pick again) rather than dropping them into an un-authable Stripe checkout.
      if (!session) {
        signIn()
        return
      }
      setError(null)
      setCanceledNote(false)
      setSelected(pack)
      // No intermediate page: REAL goes straight out to Stripe's hosted Checkout (show a minimal
      // "redirecting" spinner for the brief async window before the redirect leaves the page); MOCK
      // (local dev, no real Stripe) skips the embedded card form and lands straight in the crediting
      // state so it behaves like "went to Stripe → came back credited".
      setPhase(CREDITS_PROVIDER === 'mock' ? 'processing' : 'redirecting')
      track('Shop Started Buy Credits', { pack_usd: pack.usd, credits: pack.credits, provider: CREDITS_PROVIDER })
      try {
        const cs = await createPackCheckout(pack.id, { address: session.address, identity: session.identity })
        if (cs.mock) {
          // Mock path: no card form — hand straight to the credit-grant polling, which mints via
          // /dev/mint-usd and advances to success (the grant count comes from the mock/server result,
          // exactly as it does on the real hosted-redirect return where `selected` is null).
          void pollForGrant(cs.orderId)
        } else if (cs.url) {
          // Real path: full redirect out to Stripe's hosted Checkout. We come back to
          // `${STRIPE_RETURN_URL}?order=${orderId}` (handled by the return effect below).
          // Funnel marker: the buyer actually reached Stripe's page (separates "started" from the
          // drop between clicking a pack and landing on the hosted checkout).
          track('Shop Redirected To Stripe', { order_id: cs.orderId, pack_usd: pack.usd, credits: pack.credits })
          window.location.href = cs.url
        } else {
          throw new Error('Checkout did not return a redirect url')
        }
      } catch (e) {
        captureError(e, { flow: 'get_credits', step: 'checkout', provider: CREDITS_PROVIDER })
        track('Shop Buy Credits Failed', { step: 'checkout', error_code: errorCode(e), pack_usd: pack.usd })
        const limitMessage = cardLimitMessage(e, packs)
        setLimited(limitMessage === null ? null : cardLimitLeavesRoom(e, packs) ? 'room' : 'full')
        setError(limitMessage ?? friendlyError(e))
        setPhase('error')
      }
    },
    [session, signIn, pollForGrant, packs]
  )

  // Return handling: Stripe's hosted Checkout redirects back to this page with `?order=<id>` on
  // success or `?canceled=1` on cancel. Handle it once, then clear the params so a refresh is a no-op.
  const returnHandled = useRef(false)
  // The jump target for "Learn More" — see scrollToFaq.
  const faqRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (returnHandled.current) return
    const orderId = searchParams.get('order')
    const wasCanceled = searchParams.get('canceled') != null

    if (wasCanceled) {
      // Returning from Stripe is a COLD BOOT of the app — we navigated away to the hosted page — so
      // the wallet session is restored asynchronously and is null on this first run. Latching
      // `returnHandled` here (as this used to) meant the cancel below was skipped and the re-run,
      // once the identity arrived, bailed at the guard above: the call never fired at all, and the
      // order sat in Activity looking live until Stripe aged the session out a day later.
      //
      // So wait for the restore before committing, exactly as the success branch below does. `restored`
      // rather than `session` is what ends the wait: it is set on every exit path INCLUDING the ones
      // that find no wallet, so a signed-out visitor still gets their cancelled note instead of
      // hanging here forever.
      if (orderId && !restored) return

      returnHandled.current = true
      // Buyer abandoned Stripe's hosted checkout (came back via `?canceled=1`). The single biggest
      // drop in a payments funnel — tracked so we can measure hosted-page abandonment.
      track('Shop Buy Credits Cancelled', { order_id: orderId, provider: CREDITS_PROVIDER })
      // Retire the order now rather than leaving it to look like a pending purchase in Activity until
      // the session ages out. Fire-and-forget on purpose: the server does not take our word for it (it
      // expires the session at Stripe first) and reaches the same end without us via
      // `checkout.session.expired`, so there is nothing here worth making the buyer wait on or see fail.
      if (orderId && session) void cancelCreditOrder(orderId, session.identity)
      // The purchase this top-up was for is over too. This is where hand-offs went stale: the buyer walks
      // away at Stripe, nothing clears their intent, and the next top-up — for something else entirely —
      // gets claimed by it.
      clearResumeHandoffs()
      clearReturnParams()
      setCanceledNote(true)
      setPhase('select')
      return
    }
    if (!orderId) return

    // We're on Stripe's success_url. Show the crediting state right away so the pack grid doesn't
    // flash, but the poll is a signed-fetch that needs the restored wallet identity — wait for it.
    setPhase('processing')
    // Restore finished and there is still no wallet — the identity expired while the buyer was on
    // Stripe, or storage was cleared. This buyer WAS charged, and the 'processing' render is a
    // spinner with no buttons and no timeout, so returning here would leave them on "adding your
    // credits…" forever with no way out. Say what happened instead: the money is fine, the credits
    // are on the order, and signing back in with the same wallet shows them.
    if (!session) {
      if (restored) {
        track('Shop Buy Credits Failed', { step: 'grant', error_code: 'no_identity', pack_usd: selected?.usd ?? null })
        setError(t('getCredits.errorSignInAfterPay', { currency: CURRENCY.name }))
        setPhase('error')
      }
      return
    }

    returnHandled.current = true
    clearReturnParams()
    void pollForGrant(orderId)
    // `restored` is a dependency, not decoration: the cancel branch waits on it, so without it here
    // the effect never re-runs once the silent session restore finishes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, session, restored])

  function reset() {
    abortRef.current?.abort()
    setPhase('select')
    setSelected(null)
    setGranted(null)
    setError(null)
    setLimited(null)
    setCanceledNote(false)
  }

  function scrollToFaq() {
    const el = faqRef.current
    if (!el) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' })
    // Focus follows the scroll, or a keyboard user is left behind: their next Tab would resume from the
    // control they just activated, back at the top of the page, and they would never reach the answers.
    el.focus({ preventScroll: true })
  }

  return (
    <S.Root>
      {/* Kept mounted through 'redirecting' too. That phase hides this content with `visibility: hidden`
      rather than unmounting it, so the panel keeps its exact size: unmounting shortened the document and
      pulled the footer up for the moment before the redirect left the page. `visibility` also takes the
      hidden pack buttons out of the tab order, so the covered grid can't be reached with the keyboard. */}
      {(phase === 'select' || phase === 'redirecting') && (
        <>
          <S.Hero data-testid="credits-hero">
            <S.HeroPanel>
              <S.HeroInner $hidden={phase === 'redirecting'}>
                <S.Head>
                  <S.Title>{t('getCredits.title')}</S.Title>
                  <S.SubRow>
                    <S.Sub>{t('getCredits.subtitle')}</S.Sub>
                    <S.Learn type="button" onClick={scrollToFaq} data-testid="credits-learn-more">
                      {t('getCredits.learnMore')}
                    </S.Learn>
                  </S.SubRow>
                </S.Head>

                {canceledNote && <S.Note role="status">{t('getCredits.canceledNote')}</S.Note>}

                <PackGrid packs={packs} loading={packsLoading} onSelect={pack => void startCheckout(pack)} />
              </S.HeroInner>

              {/* Centred in the panel the grid just filled, over the same backdrop. */}
              {phase === 'redirecting' && (
                <S.RedirectStatus role="status" aria-live="polite">
                  <S.RedirectLogo src={loaderLogo} alt="" width={72} height={72} />
                  <S.RedirectNote>{t('getCredits.redirecting')}</S.RedirectNote>
                </S.RedirectStatus>
              )}
            </S.HeroPanel>
          </S.Hero>

          {/* Outside the band on purpose: the design puts the FAQ on the plain page field, and the band's
              edge is what separates the two sections. */}
          <S.FaqBlock ref={faqRef} tabIndex={-1} data-testid="credits-faq">
            <Faq title="faq.title" entries={BUYER_FAQ} tone="on-dark" />
          </S.FaqBlock>
        </>
      )}

      {phase === 'processing' && (
        <S.Processing role="status" aria-live="polite">
          <S.ProcessingLogo src={loaderLogo} alt="" width={61} height={61} />
          <S.ProcessingBody>
            <S.ProcessingTitle>
              <strong>{t('getCredits.processing')}</strong>…
            </S.ProcessingTitle>
            {/* The bar is indeterminate on purpose — the buyer has already paid and the wait is on the
                grant landing, which we cannot time. It used to sit beside a hardcoded "1/1", which said
                the opposite of the bar next to it and counted nothing: there is no step left for the
                buyer to take here. (The NAME modal's counter is computed and does mean something.) */}
            <S.Progress aria-hidden>
              <S.ProgressTrack>
                <S.ProgressFill />
              </S.ProgressTrack>
            </S.Progress>
          </S.ProcessingBody>
        </S.Processing>
      )}

      {phase === 'success' && (
        <S.Outcome data-outcome="success">
          <S.Success role="status" aria-live="polite">
            {/* Only here, never on the processing screen: the credits are really in the balance by this
              point. Same burst the item purchase fires, so buying credits and buying an item celebrate
              alike instead of one feeling like the lesser event. */}
            <Confetti />
            <S.Banner>
              <S.BannerIcon src={checkCircle} alt="" width={60} height={60} />
              <S.BannerText>
                <strong>{t('getCredits.successTitle')}</strong>{' '}
                {t('getCredits.successBody', { currency: CURRENCY.name })}
              </S.BannerText>
            </S.Banner>

            {granted != null && (
              <S.CreditsPanel>
                <S.CreditsRow>
                  <S.CreditsCoin src={grantedArt} alt="" width={93} height={93} />
                  <S.CreditsText>
                    <CurrencyIcon />
                    <span>
                      <S.CreditsAmount>
                        {t('getCredits.creditsAmount', { credits: granted, currency: CURRENCY.name })}
                      </S.CreditsAmount>{' '}
                      <S.CreditsAdded>{t('getCredits.creditsAdded')}</S.CreditsAdded>
                    </span>
                  </S.CreditsText>
                </S.CreditsRow>
              </S.CreditsPanel>
            )}

            <S.Actions>
              <S.ActionButton data-variant="outline" onClick={reset}>
                {t('getCredits.buyMore', { currency: CURRENCY.name })}
              </S.ActionButton>
              <S.ActionButton onClick={() => navigate('/items')}>{t('getCredits.startShopping')}</S.ActionButton>
            </S.Actions>
          </S.Success>
        </S.Outcome>
      )}

      {/* The webhook has not landed yet. The money IS taken, so this reads as a success that is still
          settling — same check mark as the credited state, never an error tone. */}
      {phase === 'pending' && (
        <S.Outcome>
          <S.PendingCard role="status" aria-live="polite" data-testid="credits-pending">
            <S.PendingHead>
              <S.PendingIcon src={checkCircle} alt="" width={32} height={32} />
              <S.PendingTitle>{t('getCredits.pendingTitle', { currency: CURRENCY.name })}</S.PendingTitle>
            </S.PendingHead>
            <S.PendingBody>{t('getCredits.pendingBody')}</S.PendingBody>
            <S.PendingActions>
              <S.ActionButton data-variant="outline" onClick={() => navigate('/items')}>
                {t('getCredits.goShopping')}
              </S.ActionButton>
              <S.ActionButton data-variant="ruby" onClick={reset}>
                {t('getCredits.gotIt')}
              </S.ActionButton>
            </S.PendingActions>
          </S.PendingCard>
        </S.Outcome>
      )}

      {phase === 'error' && (
        <S.StatusPanel role="alert">
          <S.StatusTitle data-tone={limited ? 'notice' : 'error'} data-testid="credits-status-title">
            {limited ? t('getCredits.limitTitle') : t('getCredits.errorTitle')}
          </S.StatusTitle>
          <S.ErrorText data-tone={limited ? 'notice' : undefined}>{error}</S.ErrorText>
          <S.StatusActions>
            <S.ActionButton onClick={reset} data-testid="credits-status-action">
              {limited === 'room'
                ? t('getCredits.choosePack')
                : limited === 'full'
                  ? t('getCredits.gotIt')
                  : t('getCredits.tryAgain')}
            </S.ActionButton>
          </S.StatusActions>
        </S.StatusPanel>
      )}
    </S.Root>
  )
}

function PackGrid({
  packs,
  loading,
  onSelect
}: {
  packs: CreditPack[]
  loading: boolean
  onSelect: (pack: CreditPack) => void
}) {
  // Content-shaped skeletons (same card shell as a real pack) while the catalogue loads, so the grid keeps
  // its shape instead of flashing a bare spinner. Four matches the usual pack count. Every bar is sized like
  // the element that replaces it (see SkAmount/SkUnit/SkArt), so the hand-off moves nothing.
  if (loading) {
    return (
      <S.Grid aria-busy="true" aria-label={t('getCredits.packsLoading', { currency: CURRENCY.name })}>
        {[0, 1, 2, 3].map(i => (
          <S.PackCard key={i} as="div" data-skeleton="true" data-testid="pack-skeleton" aria-hidden>
            <S.PackTop>
              <S.PackHeading>
                <S.SkAmount />
                <S.SkUnit />
              </S.PackHeading>
              <S.SkArt />
            </S.PackTop>
            <S.SkPrice />
          </S.PackCard>
        ))}
      </S.Grid>
    )
  }
  return (
    <S.Grid>
      {packs.map((pack, i) => {
        // What the same money buys at the entry pack's rate — null on the entry pack itself, which is
        // the baseline. See packBonus() for why that reference is the only honest one.
        const bonus = packBonus(pack, packs)
        return (
          <S.PackCard
            key={pack.id}
            type="button"
            data-testid="pack"
            data-best={pack.bestValue ? 'true' : undefined}
            onClick={() => onSelect(pack)}
            aria-label={
              bonus
                ? t('getCredits.packAriaBonus', {
                    amount: formatAmount(pack.credits),
                    usd: pack.usd,
                    bonus: bonus.bonus,
                    baseline: bonus.baseline
                  })
                : t('getCredits.packAria', { amount: formatAmount(pack.credits), usd: pack.usd })
            }
          >
            {pack.bestValue && (
              <S.PackBadge>
                <Icon name="star-rounded" />
                {t('getCredits.packBadge')}
              </S.PackBadge>
            )}
            <S.PackTop>
              <S.PackHeading>
                <S.PackAmountRow>
                  <CurrencyIcon />
                  <S.PackAmount>
                    <Price credits={pack.credits} />
                  </S.PackAmount>
                </S.PackAmountRow>
                <S.PackUnit>{t('getCredits.packUnit', { currency: CURRENCY.name })}</S.PackUnit>
                {/* The struck-through baseline + "+N bonus" pill that used to sit here is gone: the redesign
                    (1654:372757) has no such row, and the packs it prices are flat — every one buys credits
                    at the same rate, so there was no bonus to state and the row rendered as reserved empty
                    space in all four cards. `bonus` is still computed for the aria-label, which is the one
                    place a rate difference would still need announcing if the catalogue ever grows one. */}
              </S.PackHeading>
              <S.PackArt>
                {/* onError is the second half of the fallback: `artFor` picks the remote URL when the
                  catalogue has one, and if that request fails we swap to the bundled asset rather than
                  leave a broken image in a card the buyer is about to click.

                  Guarded by a one-shot flag, NOT by comparing src: `img.src` reads back the resolved
                  ABSOLUTE url while the bundled import is a root-relative path, so that comparison never
                  matches and a bundled asset that also failed would re-assign forever, hammering the
                  network from inside its own error handler. */}
                <img
                  src={artFor(pack, i)}
                  alt=""
                  loading="lazy"
                  width={507}
                  height={507}
                  onError={e => {
                    const img = e.currentTarget
                    if (img.dataset.artFallback) return
                    img.dataset.artFallback = 'done'
                    img.src = bundledArtFor(pack, i)
                  }}
                />
              </S.PackArt>
            </S.PackTop>
            <S.PackPrice>${pack.usd.toFixed(2)}</S.PackPrice>
          </S.PackCard>
        )
      })}
    </S.Grid>
  )
}

export default GetCredits
