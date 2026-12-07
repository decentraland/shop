import { describe, it, expect } from 'vitest'
import { ChainId } from '@dcl/schemas'
import { cardLimitMessage, friendlyError, isRejection } from '~/lib/errors'
import { WrongNetworkError } from '~/lib/network'
import { CardLimitError } from '~/lib/payments-stripe'

const FALLBACK = "Couldn't complete checkout."

/**
 * The two WALLET-STATE failures are mapped centrally, on purpose.
 *
 * Every on-chain flow can hit them — checkout, cart, cancel, transfer, approve, mint — and for both of them
 * the generic fallback ("please try again") is not merely vague but wrong: retrying changes nothing until the
 * wallet does. Handling them here is what makes all those screens say the same true thing without each one
 * having to know anything about networks.
 */
describe('friendlyError — wallet state', () => {
  it('names both networks when the wallet is on the wrong one', () => {
    const msg = friendlyError(new WrongNetworkError(ChainId.ETHEREUM_MAINNET, ChainId.MATIC_MAINNET), FALLBACK)

    expect(msg).toContain('Ethereum Mainnet')
    expect(msg).toContain('Polygon')
    expect(msg).not.toBe(FALLBACK)
  })

  it('explains a wallet that refused the request instead of blaming the transaction', () => {
    // The production shape: ethers dresses the wallet's -32006 up as a revert.
    const err = {
      code: 'CALL_EXCEPTION',
      message: 'missing revert data; transaction reverted without a reason string',
      error: { code: -32006, message: 'Unauthorized' }
    }
    const msg = friendlyError(err, FALLBACK)

    expect(msg).not.toBe(FALLBACK)
    expect(msg.toLowerCase()).toContain('wallet')
  })

  it('still reads a user rejection as a cancellation, not a network problem', () => {
    const msg = friendlyError({ code: 4001, message: 'User rejected the request' }, FALLBACK)
    expect(msg).toBe(friendlyError({ code: 4001 }, FALLBACK))
    expect(isRejection({ code: 4001 })).toBe(true)
    expect(msg.toLowerCase()).toContain('cancel')
  })

  it('leaves everything else on the caller’s own fallback', () => {
    expect(friendlyError(new Error('boom'), FALLBACK)).toBe(FALLBACK)
    // Our own API's 401 is a sign-in problem, not a wallet one — it must not be captured by either branch.
    expect(friendlyError({ status: 401, message: 'Unauthorized' }, FALLBACK)).toBe(FALLBACK)
  })

  it('keeps mapping sale failures when asked to', () => {
    expect(friendlyError(new Error('no active listing'), FALLBACK, { sale: true })).not.toBe(FALLBACK)
  })
})

describe('cardLimitMessage', () => {
  const limit = (remainingUsdCents: number) =>
    new CardLimitError({ dailyLimitUsdCents: 3000, weeklyLimitUsdCents: 10000, remainingUsdCents })

  it('names both limits and what is left when that still buys the smallest pack', () => {
    expect(cardLimitMessage(limit(1202))).toBe(
      'For security, new accounts can buy up to $30.00 a day, and up to $100.00 in their first week. ' +
        'You can still buy up to $12.02 right now.'
    )
  })

  it('asks to try again later when what is left buys no pack', () => {
    expect(cardLimitMessage(limit(201))).toBe(
      'For security, new accounts can buy up to $30.00 a day, and up to $100.00 in their first week. Try again later.'
    )
  })

  it('measures what is left against the packs the screen offers, not the bundled ones', () => {
    const offered = [{ id: 'pack_10', usd: 9.99, credits: 80 }]
    expect(cardLimitMessage(limit(700), offered)).toBe(
      'For security, new accounts can buy up to $30.00 a day, and up to $100.00 in their first week. Try again later.'
    )
  })

  it('asks to try again later when the screen offers no packs', () => {
    expect(cardLimitMessage(limit(1202), [])).toMatch(/Try again later\.$/)
  })

  it('returns null for any other error, so callers keep their own message', () => {
    expect(cardLimitMessage(new Error('checkout 500: boom'))).toBeNull()
  })
})
