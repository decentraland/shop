import { useEffect, useRef, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { CategoryFlap } from '~/components/CategoryFlap'
import { Icon } from '~/components/Icon'
import { CheckCircleIcon } from '~/components/Icons/CheckCircleIcon'
import { EmptyState } from '~/components/EmptyState'
import cartEmptyIllustration from '~/assets/empty/cart-empty.svg'
import { useCart, priceMove, catalogItemOf, type CartItem } from '~/store/cart'
import { t } from '~/intl/i18n'
import { formatCredits, formatCreditsFull } from '~/lib/currency'
import { rarityTileStyle } from '~/lib/rarity'
import { detailRouteFor } from '~/lib/routes'
import { useCartAvailability } from '~/hooks/useCartAvailability'
import { isLineBuyable, type CartLineAvailability } from '~/lib/cart-availability'
import * as S from './CartPopover.styles'

// A single cart line: thumbnail, name, creator, quantity stepper, price, delete.
// PRIMARY (mint) lines support multiple copies — minus decrements (floored at 1), plus increments up to
// remaining stock, and the price shows the line subtotal. SECONDARY lines are a single unique token, so
// the stepper is hidden (qty is always 1). The trash button removes the whole line.
function CartRow({
  item,
  status,
  onRemove,
  onIncrement,
  onDecrement,
  onOpenItem
}: {
  item: CartItem
  status: CartLineAvailability
  onRemove: (id: string) => void
  onIncrement: (id: string) => void
  onDecrement: (id: string) => void
  onOpenItem: () => void
}) {
  const isPrimary = !item.tokenId
  const qty = item.quantity
  const atStockCap = typeof item.available === 'number' && qty >= item.available
  const subtotal = item.priceCredits * qty
  const unavailable = !isLineBuyable(status)
  const unavailableLabel = status === 'sold-out' ? t('cart.availability.soldOut') : t('cart.availability.unavailable')
  const detailPath = detailRouteFor(item)
  const linkState = { item: catalogItemOf(item), tradeId: item.tradeId }
  const move = unavailable ? null : priceMove(item)
  // A modified or middle click opens the item in a new tab, so the drawer stays open in this one.
  const closeUnlessNewTab = (e: MouseEvent) => {
    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) onOpenItem()
  }
  return (
    <S.Card data-unavailable={unavailable || undefined}>
      <S.Thumb data-thumb style={rarityTileStyle(item.rarity)}>
        <CategoryFlap item={item} size="sm" testId="cart-flap" />
        {detailPath ? (
          <S.ThumbLink
            to={detailPath}
            state={linkState}
            onClick={closeUnlessNewTab}
            tabIndex={-1}
            aria-hidden="true"
            data-testid="cart-drawer-thumb-link"
          >
            {item.thumbnail ? <img src={item.thumbnail} alt={item.name} /> : null}
          </S.ThumbLink>
        ) : item.thumbnail ? (
          <img src={item.thumbnail} alt={item.name} />
        ) : null}
      </S.Thumb>
      <S.Info>
        <div data-desc>
          {detailPath ? (
            <S.NameLink
              to={detailPath}
              state={linkState}
              onClick={closeUnlessNewTab}
              title={item.name}
              data-testid="cart-drawer-name-link"
            >
              {item.name}
            </S.NameLink>
          ) : (
            <S.Name title={item.name}>{item.name}</S.Name>
          )}
          {item.creator ? <S.By address={item.creator} hidePrefix /> : null}
          {move ? (
            <S.PriceMove data-direction={move} data-testid="cart-drawer-price-move">
              {move === 'down' ? t('cart.priceMove.down') : t('cart.priceMove.up')}
            </S.PriceMove>
          ) : null}
        </div>
        <S.RowBottom>
          {unavailable ? (
            /* Warning + reason. The trash button remains the one-tap remove. */
            <S.Unavailable>
              <S.Warn name="warning-fill" size={24} />
              {unavailableLabel}
            </S.Unavailable>
          ) : (
            <>
              {isPrimary ? (
                <S.Stepper>
                  <S.Step
                    onClick={() => onDecrement(item.id)}
                    disabled={qty <= 1}
                    aria-label={t('cartPopover.decreaseQuantity', { name: item.name })}
                  >
                    <Icon name="minus" size={16} />
                  </S.Step>
                  <S.Qty>{qty}</S.Qty>
                  <S.Step
                    onClick={() => onIncrement(item.id)}
                    disabled={atStockCap}
                    aria-label={t('cartPopover.increaseQuantity')}
                  >
                    <Icon name="plus-thin" size={16} />
                  </S.Step>
                </S.Stepper>
              ) : null}
              <S.Price title={formatCreditsFull(subtotal)}>
                <S.Diamond />
                {formatCredits(subtotal)}
                {move && item.addedPriceCredits !== undefined ? (
                  <S.PriceWas data-testid="cart-drawer-price-was">
                    <S.SrOnly>{t('cart.priceWas')}</S.SrOnly>
                    {formatCredits(item.addedPriceCredits * qty)}
                  </S.PriceWas>
                ) : null}
              </S.Price>
            </>
          )}
        </S.RowBottom>
      </S.Info>
      <S.Del
        onClick={() => onRemove(item.id)}
        aria-label={t('cartPopover.removeItem', { name: item.name })}
        title={t('cartPopover.remove')}
      >
        <Icon name="trash" />
      </S.Del>
    </S.Card>
  )
}

// The cart drawer: a right-side slide-in panel that opens (a) when an item is added to the cart, with a
// success banner, and (b) when the cart icon in the nav is clicked (no banner). Its primary CTA goes to /cart.
export function CartPopover() {
  const items = useCart(s => s.items)
  const open = useCart(s => s.open)
  const justAddedCount = useCart(s => s.justAddedCount)
  const setOpen = useCart(s => s.setOpen)
  const remove = useCart(s => s.remove)
  const increment = useCart(s => s.increment)
  const decrement = useCart(s => s.decrement)
  const panelRef = useRef<HTMLDivElement>(null)

  // Validate each line's live trade while the drawer is open (optimistic until resolved). Unavailable
  // lines stay visible with their reason but are excluded from the total and the unit count.
  const availability = useCartAvailability(items, open)

  const buyable = items.filter(i => isLineBuyable(availability[i.id]))
  const total = buyable.reduce((sum, i) => sum + i.priceCredits * i.quantity, 0)
  // Count reflects total buyable units (Σ quantity), not the number of distinct lines.
  const count = buyable.reduce((n, i) => n + i.quantity, 0)

  // Escape closes the drawer (outside-click is handled by the scrim). No auto-dismiss: a full drawer
  // stays until the user dismisses it.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  if (!open) return null

  // An all-unavailable cart still lists its lines (with each reason) rather than reading as empty — the
  // guard is on the raw contents, not the buyable count.
  const isEmpty = items.length === 0

  // Portal to <body> so the drawer escapes the nav's stacking context and overlays the whole viewport
  // (including the fixed global top nav), instead of being trapped under it.
  return createPortal(
    <S.Root role="dialog" aria-modal="true" aria-label={t('cartPopover.dialogLabel')}>
      <S.Scrim onClick={() => setOpen(false)} />
      <S.Panel ref={panelRef}>
        <S.Head>
          <S.Title>{t('cartPopover.title', { count })}</S.Title>
          <S.Close onClick={() => setOpen(false)} aria-label={t('cartPopover.close')}>
            <Icon name="close" size={18} />
          </S.Close>
        </S.Head>

        <S.Body>
          {isEmpty ? (
            <S.Empty>
              <EmptyState
                testId="cart-drawer-empty"
                icon={cartEmptyIllustration}
                title={t('cart.empty.title')}
                body={t('cart.empty.body')}
                cta={{ label: t('cart.empty.cta'), to: '/items', onClick: () => setOpen(false) }}
              />
            </S.Empty>
          ) : null}

          {justAddedCount > 0 ? (
            <S.Banner>
              <S.BannerCheck>
                <CheckCircleIcon />
              </S.BannerCheck>
              <p>
                <strong>{t('cartPopover.bannerCount', { count: justAddedCount })}</strong>{' '}
                {t('cartPopover.bannerAdded')}
              </p>
            </S.Banner>
          ) : null}

          <S.List>
            {items.map(i => (
              <CartRow
                key={i.id}
                item={i}
                status={availability[i.id]}
                onRemove={remove}
                onIncrement={id => increment(id, 'popover')}
                onDecrement={id => decrement(id, 'popover')}
                onOpenItem={() => setOpen(false)}
              />
            ))}
          </S.List>
        </S.Body>

        {/* No total and nothing to check out on an empty cart — the empty state carries its own CTA. */}
        {isEmpty ? null : (
          <S.Foot>
            <S.TotalRow>
              <S.TotalLabel>{t('cartPopover.total', { count })}</S.TotalLabel>
              <S.TotalVal title={formatCreditsFull(total)}>
                <S.TotalDiamond />
                {formatCredits(total)}
              </S.TotalVal>
            </S.TotalRow>
            {/*
              Dismiss on the left, advance on the right — and advancing STOPS AT THE CART. Neither button
              carries `startCheckout`, so nothing here can begin a charge: a popover that appears from a
              hover is not a place to commit someone's money, and the cart has its own CHECKOUT for that,
              where the buyer can see what they are buying first.

              This was removed once (#300) and came back with a styling PR (#304) that overwrote the block.
              The spec beside this file pins it now, so the next sweep cannot delete it in silence.
            */}
            <S.Ctas>
              <S.CtaButton data-variant="glass" type="button" onClick={() => setOpen(false)}>
                {t('cartPopover.continueShopping')}
              </S.CtaButton>
              <S.Cta data-variant="primary" to="/cart" onClick={() => setOpen(false)}>
                {t('cartPopover.goToCart')}
              </S.Cta>
            </S.Ctas>
          </S.Foot>
        )}
      </S.Panel>
    </S.Root>,
    document.body
  )
}
