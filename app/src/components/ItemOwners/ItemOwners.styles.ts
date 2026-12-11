import styled from '@emotion/styled'
import { Link } from 'react-router-dom'
import { theme } from '~/styles/theme'
import { Feed } from '~/styles/feed.styles'

export const Root = styled.section`
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
`

export const Head = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
`

// The heading of the rails below it on the item page, so the page reads as one run of sections.
export const Title = styled.h2`
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  color: ${theme.colors.softWhite};
`

export const Count = styled.span`
  font-size: 14px;
  color: ${theme.colors.gray4};
  font-variant-numeric: tabular-nums;
`

// Two columns fit any width, so the table never needs to scroll sideways.
export const OwnersFeed = styled(Feed)`
  min-width: 0;

  thead th:nth-of-type(1),
  thead th:nth-of-type(2) {
    width: 50%;
  }
  thead th:last-of-type,
  tbody td:last-of-type {
    text-align: right;
  }
  /* The feed's cells inherit their text colour, which is a dark one on the item page. */
  tbody td {
    white-space: nowrap;
    color: ${theme.colors.softWhite};
  }
`

export const CopyLink = styled(Link)`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: inherit;
  text-decoration: none;
  font-weight: 600;
  font-variant-numeric: tabular-nums;

  .go {
    transform: rotate(-90deg);
    opacity: 0.7;
  }
  &:hover,
  &:focus-visible {
    text-decoration: underline;
  }
  &:hover .go,
  &:focus-visible .go {
    opacity: 1;
  }
`

export const Foot = styled.div`
  display: flex;
  justify-content: flex-end;

  &:empty {
    display: none;
  }
`

export const Loading = styled.div`
  display: flex;
  flex-direction: column;
`

// A row of the loading table, on the loaded rows' height and band.
export const LoadingRow = styled.div`
  display: flex;
  align-items: center;
  height: 50px;
  padding: 0 18px;
  background: ${theme.colors.overlay};
  border-top: 2px solid transparent;
  background-clip: padding-box;

  &:first-of-type {
    border-radius: ${theme.radius.card} ${theme.radius.card} 0 0;
  }
  &:last-of-type {
    border-radius: 0 0 ${theme.radius.card} ${theme.radius.card};
  }
`

export const Empty = styled.p`
  margin: 0;
  font-family: ${theme.font.sans};
  font-size: 13px;
  color: ${theme.colors.gray4};
`

export const Failed = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;

  .error-notice {
    margin: 0;
  }
`
