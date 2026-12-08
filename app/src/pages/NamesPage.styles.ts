import styled from '@emotion/styled'
import heroBackgroundUrl from '~/assets/names/hero-background.webp'
import identityThumbUrl from '~/assets/names/why-identity-thumb.webp'
import { crumbGutter } from '~/styles/crumbs.styles'
import { noForward } from '~/styles/emotion'
import { theme } from '~/styles/theme'

export const Root = styled.div`
  width: 100%;
  min-width: 0;
`

export const Breadcrumb = styled.nav`
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 4px 0 16px;
  font-family: ${theme.font.sans};
  font-size: 12px;
  line-height: 1;
  color: ${theme.colors.gray4};
  ${crumbGutter};
`

export const CrumbLink = styled.button`
  border: 0;
  background: none;
  padding: 0;
  cursor: pointer;
  font: inherit;
  color: ${theme.colors.gray4};

  &:hover {
    color: ${theme.colors.white};
    text-decoration: underline;
  }
  &:focus-visible {
    outline: 2px solid ${theme.colors.white};
    outline-offset: 2px;
  }
`

export const CrumbCurrent = styled.span`
  font-weight: 700;
  color: ${theme.colors.softWhite};
`

export const Panel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 48px;
  padding-bottom: 48px;

  ${theme.media.maxWidth('mobile')} {
    gap: 32px;
    padding-bottom: 32px;
  }
`

// The left padding is the avatar's column, so the copy centres in the space beside it at any width.
export const Hero = styled.div`
  position: relative;
  min-height: 533px;
  padding-left: 313px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid ${theme.colors.magenta};
  border-radius: 24px;
  overflow: hidden;
  text-align: center;
  background: url(${heroBackgroundUrl}) center / cover no-repeat;

  ${theme.media.maxWidth('xl')} {
    min-height: 0;
    /* Room under the field for the status line, which floats out of it. */
    padding: 48px 48px 72px;
  }

  ${theme.media.maxWidth('mobile')} {
    width: 100vw;
    margin-left: calc(-50vw + 50%);
    border: 0;
    border-radius: 0;
    padding: 49.33px 16px 51.67px;
  }
`

// Kept at least 400px from the hero's left edge so the copy never runs under the avatar.
export const HeroContent = styled.div`
  width: min(1096px, calc(100% - 172px));
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 48px;

  ${theme.media.maxWidth('xl')} {
    width: 100%;
    gap: 0;
  }
`

export const HeroCopy = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
`

export const HeroTitle = styled.h1`
  margin: 0;
  font-family: ${theme.font.sans};
  font-weight: 600;
  font-size: 40px;
  line-height: 1.167;
  color: ${theme.colors.white};

  ${theme.media.maxWidth('mobile')} {
    font-size: 24px;
  }
`

export const HeroSubtitle = styled.p`
  margin: 0;
  font-family: ${theme.font.sans};
  font-weight: 500;
  font-size: 24px;
  line-height: 1.334;
  color: ${theme.colors.gray5};

  ${theme.media.maxWidth('mobile')} {
    font-weight: 400;
    font-size: 16px;
    line-height: 1.5;
  }
`

export const SearchBlock = styled.div`
  width: min(785px, 100%);
  display: flex;
  flex-direction: column;
  gap: 12px;
`

// Positioning context so the "taken" banner can drop below the input without growing the hero.
export const InputWrap = styled.div`
  position: relative;
`

// The padding is net of the border so the row stays 68px tall.
export const InputRow = styled('div', noForward('invalid'))<{ invalid?: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 5px 5px 13px;
  background: ${theme.colors.softWhite};
  border: 3px solid ${({ invalid }) => (invalid ? theme.colors.dclRed : theme.colors.orange)};
  border-radius: 20px;

  /* The border keeps its colour while typing, so focus needs its own cue for keyboard users. */
  &:focus-within {
    outline: 2px solid ${theme.colors.white};
    outline-offset: 2px;
  }

  ${theme.media.maxWidth('mobile')} {
    height: 48px;
    padding: 0 6.5px;
    background: ${theme.colors.white};
    /* Red at rest on a phone too, so a taken NAME is told apart by the banner under the field. */
    border: 1.5px solid ${theme.colors.dclRed};
    border-radius: 16px;
  }
`

// Hidden mirror of the NAME input's text — its measured width sizes the input so the value sits flush
// against ".dcl.eth". MUST keep the exact same font metrics as NameInput.
export const Sizer = styled.span`
  position: absolute;
  left: -9999px;
  top: 0;
  visibility: hidden;
  pointer-events: none;
  white-space: pre;
  font-family: ${theme.font.sans};
  font-size: 20px;
  font-weight: 600;
  line-height: 1.6;

  /* An empty field paints the PLACEHOLDER, which is lighter than a typed value — so the mirror has to
     be lighter too. Measuring the placeholder at the value's weight made the box a few pixels wider
     than the text in it, and ".dcl.eth" sat that far off the end of the word. */
  &[data-placeholder] {
    font-weight: 400;
  }

  ${theme.media.maxWidth('mobile')} {
    font-size: 16px;
  }
`

// Absolute so it can drop below the input without growing the hero.
export const TakenBanner = styled.div`
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  right: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 8px;
  background: #ffcdd4;
  color: #ec303a;
  font-family: ${theme.font.sans};
  font-size: 14px;
  font-weight: 500;
  line-height: 1.2;
  text-align: left;

  ${theme.media.maxWidth('mobile')} {
    position: static;
    margin-top: 8px;
    align-items: flex-start;
    flex-wrap: wrap;
  }
`

// Geometry for the action link that trails a banner message. The two callers below differ only in colour,
// so it lives here once and they cannot drift apart.
const BannerActionLink = styled.a`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  font-weight: 600;
  text-decoration: underline;
  text-transform: uppercase;
  white-space: nowrap;

  ${theme.media.maxWidth('mobile')} {
    margin-left: 0;
  }
`

export const TakenOfferLink = styled(BannerActionLink)`
  color: #ec303a;
`

export const InputField = styled.label`
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 0;
  cursor: text;
  overflow: hidden;
`

// The at mark sits inside its icon box with the icon set's own inset, which is why it is not centred.
export const At = styled.span`
  position: relative;
  flex: none;
  width: 32px;
  height: 32px;
  margin-right: 12px;

  img {
    position: absolute;
    display: block;
    top: 8.33%;
    left: 8.33%;
    width: 26.7297px;
    height: 29.0856px;
  }

  ${theme.media.maxWidth('mobile')} {
    width: 20px;
    height: 20px;
    margin-right: 4px;

    img {
      width: 16.7061px;
      height: 18.1784px;
    }
  }
`

// Sized to its content so the ".dcl.eth" suffix reads as part of one address.
export const NameInput = styled.input`
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  border: 0;
  outline: none;
  background: transparent;
  font-family: ${theme.font.sans};
  font-size: 20px;
  font-weight: 600;
  line-height: 1.6;
  color: ${theme.colors.text};
  padding: 0;

  &::placeholder {
    color: ${theme.colors.muted1};
    font-weight: 400;
  }

  ${theme.media.maxWidth('mobile')} {
    font-size: 16px;
  }
`

export const Suffix = styled.span`
  flex: none;
  /* Flush against the name: "yourname.dcl.eth" has to read as one address, and at 20px even a couple of
     pixels here look like a space someone typed by mistake. */
  margin-left: 0;
  /* Not selectable: it is the fixed part of the address, not something the reader typed. */
  user-select: none;
  -webkit-user-select: none;
  font-family: ${theme.font.sans};
  font-size: 20px;
  font-weight: 500;
  line-height: 1.6;
  color: ${theme.colors.muted2};

  ${theme.media.maxWidth('mobile')} {
    font-size: 16px;
  }
`

// 16px from the button: the row's 8px gap plus this margin.
export const Counter = styled.span`
  flex: none;
  margin-right: 8px;
  font-family: ${theme.font.sans};
  font-size: 14px;
  line-height: 1.43;
  color: ${theme.colors.muted2};
  white-space: nowrap;

  ${theme.media.maxWidth('mobile')} {
    margin-right: 0;
    font-size: 12px;
    line-height: 1;
  }
`

export const ClaimButton = styled.button`
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 52px;
  padding: 0 24px;
  border: 0;
  border-radius: 12px;
  cursor: pointer;
  background: ${theme.gradients.buyBtn};
  color: ${theme.colors.softWhite};
  font-family: ${theme.font.sans};
  font-weight: 600;
  font-size: 15px;
  letter-spacing: 0.46px;
  line-height: 24px;
  text-transform: uppercase;
  transition: background-image 0.15s ease;

  /* Both ends stay on background-IMAGE: a gradient cannot interpolate to a plain colour, so swapping
     the background shorthand instead blanks the button for the length of the transition. */
  &:hover:not(:disabled),
  &:active:not(:disabled) {
    background-image: linear-gradient(${theme.colors.dclRed}, ${theme.colors.dclRed});
  }
  &:focus-visible {
    outline: 2px solid ${theme.colors.white};
    outline-offset: 2px;
  }
  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  ${theme.media.maxWidth('mobile')} {
    display: none;
  }
`

export const ClaimButtonMobile = styled(ClaimButton)`
  display: none;

  ${theme.media.maxWidth('mobile')} {
    display: inline-flex;
    width: 100%;
    height: 44px;
    gap: 4px;
    padding: 0 8px 0 12px;
    border-radius: 12px;
    font-size: 13px;
  }
`

export const Price = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 18px;
  font-weight: 600;

  .ico {
    width: 13.26px;
    height: 14px;
  }

  ${theme.media.maxWidth('mobile')} {
    gap: 2.909px;
    font-size: 13.091px;

    .ico {
      width: 9.643px;
      height: 10.182px;
    }
  }
`

// Status line under the input (checking / taken / invalid / available).
export const Status = styled.div<{ tone: 'error' | 'ok' | 'muted' }>`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 8px;
  font-family: ${theme.font.sans};
  font-size: 13px;
  font-weight: 500;
  text-align: left;

  background: ${({ tone }) =>
    tone === 'error'
      ? 'rgba(255, 45, 85, 0.12)'
      : tone === 'ok'
        ? 'rgba(30, 166, 114, 0.14)'
        : 'rgba(255,255,255,0.14)'};
  color: ${({ tone }) => (tone === 'error' ? theme.colors.dclRed : tone === 'ok' ? '#0f7a4f' : '#ecebed')};

  .ico {
    width: 16px;
    height: 16px;
    flex: none;
  }
`

/**
 * The status text floated under the input rather than sitting in the flow, where it resized the hero
 * on almost every keystroke. Renders inside InputWrap, which owns the positioning context.
 */
export const StatusFloating = styled(Status)`
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  right: 0;
  z-index: 2;

  /* Static on mobile, as TakenBanner is: the claim button sits below InputWrap there, so anything
     floating out of the input lands on top of it. */
  ${theme.media.maxWidth('mobile')} {
    position: static;
    margin-top: 8px;
  }
`

// Sits inside a muted StatusFloating, so it inherits that tone rather than the red TakenOfferLink uses:
// registration being closed is not the user's mistake, and this link is the way forward, not a warning.
export const NoticeLink = styled(BannerActionLink)`
  color: inherit;
`

// "Why buy a NAME?": a centered title + intro over four cards, each a gradient strip with a 3D illustration
// rising out of its top, then the copy.
export const Why = styled.section`
  display: flex;
  flex-direction: column;
  gap: 80px;
  padding: 0 48px;

  ${theme.media.maxWidth('mobile')} {
    gap: 64px;
    padding: 0;
  }
`

export const WhyHead = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 24px;
`

export const WhyTitle = styled.h2`
  margin: 0;
  text-align: center;
  font-family: ${theme.font.sans};
  font-weight: 600;
  font-size: 32px;
  line-height: 1.167;
  color: ${theme.colors.white};

  ${theme.media.maxWidth('mobile')} {
    font-size: 20px;
  }
`

export const WhyIntro = styled.p`
  margin: 0;
  max-width: 907px;
  text-align: center;
  font-family: ${theme.font.sans};
  font-weight: 400;
  font-size: 20px;
  line-height: 1.57;
  color: ${theme.colors.gray4};

  ${theme.media.maxWidth('mobile')} {
    font-size: 16px;
  }
`

// Four across only from xl: below that a card is narrower than its 223px illustration. Wrapped rows get
// 64px because each illustration rises 56px above its card.
export const Cards = styled.div`
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 24px;
  align-items: stretch;

  ${theme.media.maxWidth('xl')} {
    grid-template-columns: repeat(2, 1fr);
    row-gap: 64px;
  }
  ${theme.media.maxWidth('mobile')} {
    grid-template-columns: 1fr;
  }
`

export const Card = styled.article`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 32px;
  padding-bottom: 24px;
  background: ${theme.colors.overlay};
  border-radius: 24px;

  @media (forced-colors: active) {
    outline: 1px solid CanvasText;
  }
`

export const CardThumb = styled.div`
  position: relative;
  flex: none;
  height: 100px;
  border-radius: 24px 24px 0 0;

  &[data-art='identity'] {
    background: url(${identityThumbUrl}) center / cover no-repeat;
  }
  &[data-art='world'] {
    background: ${theme.gradients.amethyst};
  }
  &[data-art='invite'] {
    background: linear-gradient(
      152.51deg,
      ${theme.colors.flareAmber} 0%,
      ${theme.colors.dclRed} 50.52%,
      ${theme.colors.magenta} 100%
    );
  }
  &[data-art='vote'] {
    background: ${theme.gradients.rainbow};
  }
`

// Centred 16px above the strip's middle so the illustration's top 56px rise out of the card.
export const CardArt = styled.div`
  position: absolute;
  left: calc(50% - 0.63px);
  top: calc(50% - 16px);
  width: 223px;
  height: 180px;
  transform: translate(-50%, -50%);
  overflow: hidden;
  pointer-events: none;
`

// The invite and vote renders carry a margin of their own, which the img offsets crop off.
export const CardArtFrame = styled.div`
  position: absolute;
  overflow: hidden;

  img {
    position: absolute;
    display: block;
    max-width: none;
  }

  &[data-art='identity'] {
    left: -8px;
    top: 0.51px;
    width: 236px;
    height: 190.49px;
  }
  &[data-art='world'] {
    left: -24px;
    top: -6.26px;
    width: 265px;
    height: 213.9px;
  }
  &[data-art='identity'] img,
  &[data-art='world'] img {
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  &[data-art='invite'] {
    left: 6px;
    top: 14.53px;
    width: 205px;
    height: 165.47px;
  }
  &[data-art='vote'] {
    left: 5.75px;
    top: 20px;
    width: 194.51px;
    height: 157px;
  }
  &[data-art='invite'] img,
  &[data-art='vote'] img {
    left: -2%;
    top: -0.23%;
    width: 100.86%;
    height: 100%;
  }
`

export const CardInfo = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0 24px;
`

export const CardTitle = styled.h3`
  margin: 0;
  font-family: ${theme.font.sans};
  font-weight: 700;
  font-size: 20px;
  line-height: 1.57;
  text-transform: uppercase;
  color: ${theme.colors.white};
`

export const CardText = styled.p`
  margin: 0;
  font-family: ${theme.font.sans};
  font-weight: 400;
  font-size: 14px;
  line-height: 1.57;
  color: ${theme.colors.media};
`

export const CardHighlight = styled.span`
  font-weight: 700;
  color: ${theme.colors.white};
`

export const CardLink = styled.a`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-top: auto;
  font-family: ${theme.font.sans};
  font-weight: 500;
  font-size: 14px;
  line-height: 30px;
  color: ${theme.colors.softWhite};
  text-decoration: underline;

  &:focus-visible {
    outline: 2px solid ${theme.colors.softWhite};
    outline-offset: 2px;
  }

  .ico {
    width: 13px;
    height: 13px;
  }
`

// Accessible-only live region for announcing availability to screen readers.
export const SrOnly = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
`
