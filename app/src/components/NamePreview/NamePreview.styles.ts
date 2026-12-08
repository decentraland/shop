import styled from '@emotion/styled'
import { keyframes } from '@emotion/react'
import { theme } from '~/styles/theme'

// Wide, offsets are from the hero's top-left corner. Narrow, they are from the window's centre so the avatar
// stays framed on narrower phones.

const blink = keyframes`
  50% { opacity: 0; }
`

export const Root = styled.div`
  pointer-events: none;
  user-select: none;

  ${theme.media.minWidth('xl')} {
    position: absolute;
    inset: 0;
  }

  ${theme.media.maxWidth('xl')} {
    position: relative;
    flex: none;
    width: 358px;
    max-width: 100%;
    height: 223px;
    margin: 24px auto 0;
    overflow: hidden;
  }
`

export const Glow = styled.img`
  position: absolute;
  display: block;
  max-width: none;

  &[data-variant='wide'] {
    left: -53.39px;
    top: 88.27px;
    width: 576.983px;
    height: 723.817px;
  }
  &[data-variant='narrow'] {
    display: none;
    left: calc(50% - 287.75px);
    top: -107.05px;
    width: 576.983px;
    height: 475.023px;
  }

  ${theme.media.maxWidth('xl')} {
    &[data-variant='wide'] {
      display: none;
    }
    &[data-variant='narrow'] {
      display: block;
    }
  }
`

// Mirrored so the head turns towards the copy and sits under the tag.
export const Avatar = styled.img`
  position: absolute;
  display: block;
  max-width: none;
  transform: scaleX(-1);
  left: 121.98px;
  top: 147.76px;
  width: 226.66px;
  height: 728.17px;

  ${theme.media.maxWidth('xl')} {
    left: calc(50% - 89.8px);
    top: 70.38px;
    width: 159.83px;
    height: 513.45px;
  }
`

// Centred on its anchor so a longer NAME grows both ways over the head, as it does in-world.
export const Tag = styled.div`
  position: absolute;
  left: 255.9px;
  top: 79.5px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 2.933px;
  max-width: calc(100% - 16px);
  height: 43.994px;
  /* Net of the border. */
  padding: 0 12.465px;
  background: ${theme.colors.text};
  border: 2.2px solid ${theme.colors.gray0};
  border-radius: 999px;
  white-space: nowrap;

  ${theme.media.maxWidth('xl')} {
    left: calc(50% + 0.4px);
    top: 12.7px;
  }
`

export const TagText = styled.span`
  font-family: ${theme.font.sans};
  font-size: 24px;
  font-weight: 600;
  line-height: normal;
  color: ${theme.colors.muted2};
  /* Only the widest 15-character NAMEs reach this, on the narrowest phones. */
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;

  &[data-placeholder] {
    font-weight: 300;
  }

  ${theme.media.maxWidth('xl')} {
    font-size: 20px;
  }
`

export const Caret = styled.span`
  font-weight: 300;
  color: ${theme.colors.muted2};
  animation: ${blink} 1s steps(1) infinite;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`

export const Badge = styled.img`
  display: block;
  flex: none;
  width: 20.531px;
  height: 20.531px;
`
