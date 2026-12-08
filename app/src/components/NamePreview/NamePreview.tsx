import { getAvatarBackgroundColor, getDisplayName } from '~/lib/avatarColor'
import avatarUrl from '~/assets/names/hero-avatar.webp'
import glowUrl from '~/assets/names/hero-glow.svg'
import glowNarrowUrl from '~/assets/names/hero-glow-mobile.svg'
import verifiedUrl from '~/assets/names/name-verified.svg'
import * as S from './NamePreview.styles'

type NamePreviewProps = {
  /** What has been typed. Empty shows `placeholder` instead, in the field's placeholder style. */
  name: string
  placeholder: string
  /** The field has focus, so a caret trails the typed NAME as it does in the field. */
  typing: boolean
}

/**
 * An avatar wearing the typed NAME in its in-world nametag, in the colour the explorer gives that name.
 * Decorative: the field already carries the value for assistive tech.
 */
export function NamePreview({ name, placeholder, typing }: NamePreviewProps) {
  const displayName = getDisplayName({ name, hasClaimedName: true, ethAddress: null })
  const empty = !displayName

  return (
    <S.Root aria-hidden data-testid="name-preview">
      <S.Glow src={glowUrl} alt="" data-variant="wide" />
      <S.Glow src={glowNarrowUrl} alt="" data-variant="narrow" />
      <S.Avatar src={avatarUrl} alt="" />
      <S.Tag>
        <S.TagText
          data-testid="name-preview-name"
          data-placeholder={empty || undefined}
          style={empty ? undefined : { color: getAvatarBackgroundColor(displayName) }}
        >
          {empty ? placeholder : displayName}
          {typing && !empty ? <S.Caret data-testid="name-preview-caret">l</S.Caret> : null}
        </S.TagText>
        <S.Badge src={verifiedUrl} alt="" />
      </S.Tag>
    </S.Root>
  )
}
