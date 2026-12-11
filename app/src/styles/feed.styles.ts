import styled from '@emotion/styled'
import { theme } from '~/styles/theme'

// The table My Store draws its feeds with, shared so every list of people and sales on the Shop reads alike.

export const FeedWrap = styled.div`
  overflow-x: auto;
`

export const Feed = styled.table`
  width: 100%;
  /* Fixed, so a page of short names and one of long ones lay their columns out identically — the widths
     come from the header row rather than from whatever this page happens to hold. */
  table-layout: fixed;

  thead th:nth-of-type(1) {
    width: 36%;
  }
  thead th:nth-of-type(2) {
    width: 24%;
  }
  thead th:nth-of-type(3) {
    width: 120px;
  }
  thead th:nth-of-type(4) {
    width: 14%;
  }
  thead th:nth-of-type(5) {
    width: 110px;
  }
  tbody td {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  font-family: ${theme.font.sans};
  font-size: 13px;
  min-width: 520px;

  /* The same band and the same separated rows the collections table wears, so the three tables on this
     page read as siblings rather than as one design and two others. The 2px gap is a transparent border
     over a clipped background, which is how a table draws the design's gaps without losing its columns. */
  border-collapse: separate;
  border-spacing: 0;

  thead th {
    text-align: left;
    padding: 12px 18px;
    background: ${theme.colors.overlayStrong};
    font-size: 14px;
    font-weight: 400;
    color: ${theme.colors.softWhite};
    white-space: nowrap;
  }
  thead th:first-of-type {
    border-radius: ${theme.radius.card} 0 0 0;
  }
  thead th:last-of-type {
    border-radius: 0 ${theme.radius.card} 0 0;
  }
  tbody td {
    padding: 12px 18px;
    background: ${theme.colors.overlay};
    border-top: 2px solid transparent;
    background-clip: padding-box;
    vertical-align: middle;
  }
  tbody tr:last-of-type td:first-of-type {
    border-radius: 0 0 0 ${theme.radius.card};
  }
  tbody tr:last-of-type td:last-of-type {
    border-radius: 0 0 ${theme.radius.card} 0;
  }
  tbody tr:hover td {
    background: ${theme.colors.overlayHover};
  }
  td[data-money] {
    text-align: right;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  td[data-dim] {
    color: ${theme.colors.gray4};
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
`

/** A person in a row, as their profile: face and display name, opening their account in its own tab. */
export const Person = styled.a`
  max-width: 100%;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: inherit;
  text-decoration: none;

  &:hover,
  &:focus-visible {
    text-decoration: underline;
  }
`

/** Holds the buyer line's place while the profile resolves, so the name is written once. */
export const FaceSkeleton = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 8px;

  i {
    display: block;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: #ededed;
  }
  b {
    display: block;
    width: 84px;
    height: 10px;
    border-radius: 100px;
    background: #ededed;
  }
`

export const Face = styled.span`
  flex: none;
  display: block;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background-color: ${theme.colors.overlayLight};
  background-size: cover;
  background-position: center top;
`
