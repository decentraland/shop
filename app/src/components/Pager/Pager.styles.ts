import styled from '@emotion/styled'
import { theme } from '~/styles/theme'

export const Root = styled.nav`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  font-variant-numeric: tabular-nums;

  /* Nine controls in a phone's width: tighter, but never wrapping, which would move the arrows too. */
  ${theme.media.maxWidth('mobile')} {
    gap: 6px;
  }
`

const pageControl = `
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0.5px solid rgba(255, 255, 255, 0.5);
  border-radius: ${theme.radius.btn};
  background: transparent;
  font-family: ${theme.font.sans};
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.46px;
  color: ${theme.colors.softWhite};
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: ${theme.colors.softWhite};
    background: ${theme.colors.glassFaint};
  }
  &:focus-visible {
    outline: 2px solid ${theme.colors.softWhite};
    outline-offset: 2px;
  }
  &:disabled {
    opacity: 0.35;
    cursor: default;
  }
`

export const PageBtn = styled.button`
  ${pageControl}
`

/** Page numbers are soft filled tiles; only the arrows carry the hairline. */
export const PageNum = styled.button`
  ${pageControl}
  border-color: transparent;
  background: ${theme.colors.glassFaint};

  /* The page you are on is the one solid control in the row, which is how the design marks it. */
  &[aria-current='page'] {
    background: ${theme.colors.softWhite};
    border-color: ${theme.colors.softWhite};
    color: ${theme.colors.text};
    cursor: default;
  }
  &[aria-current='page']:hover {
    background: ${theme.colors.softWhite};
    color: ${theme.colors.text};
  }
`

/** As wide as a page number, so a slot holding the ellipsis takes the same room as one holding a page. */
export const PageGap = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  flex: none;
  font-family: ${theme.font.sans};
  font-size: 12px;
  color: ${theme.colors.gray4};
`
