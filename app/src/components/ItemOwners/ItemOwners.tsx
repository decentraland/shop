import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Icon } from '~/components/Icon'
import { Pager } from '~/components/Pager'
import { SortHeader } from '~/components/SortHeader'
import { ErrorNotice } from '~/components/ErrorNotice'
import { t } from '~/intl/i18n'
import { accountHref, personName } from '~/lib/address'
import { captureError } from '~/lib/monitoring'
import { fetchItemOwners } from '~/lib/owners'
import { faceStyle, fetchProfiles } from '~/lib/profile'
import type { SortDir } from '~/lib/tableSort'
import { Face, FaceSkeleton, FeedWrap, Person } from '~/styles/feed.styles'
import * as S from './ItemOwners.styles'

export const OWNERS_PER_PAGE = 5

/** Who holds each copy of an item, one row per copy, ordered by copy number and paged. */
export function ItemOwners({
  contractAddress,
  itemId,
  className
}: {
  contractAddress: string
  itemId: string
  className?: string
}) {
  const [dir, setDir] = useState<SortDir>('asc')
  const [page, setPage] = useState(0)

  const owners = useQuery({
    queryKey: ['item-owners', contractAddress, itemId, dir, page],
    // Keeps the previous page on screen while the next one loads, so the table does not blink empty.
    placeholderData: previous => previous,
    staleTime: 60_000,
    queryFn: () =>
      fetchItemOwners(contractAddress, itemId, {
        orderDirection: dir,
        first: OWNERS_PER_PAGE,
        skip: page * OWNERS_PER_PAGE
      })
  })

  useEffect(() => {
    if (owners.error) captureError(owners.error, { flow: 'item_owners', contractAddress, itemId })
  }, [owners.error, contractAddress, itemId])

  const rows = useMemo(() => owners.data?.data ?? [], [owners.data])
  const total = owners.data?.total ?? 0
  const pages = Math.ceil(total / OWNERS_PER_PAGE)

  // Sorted, so flipping the order of the same page reuses its profiles instead of reading them again.
  const addresses = useMemo(() => [...new Set(rows.map(row => row.ownerId.toLowerCase()))].sort(), [rows])
  // One batched profile read for the rows on screen, not one per row. The previous page's profiles stay
  // while the next ones load, so the owners already known keep their names.
  const profiles = useQuery({
    queryKey: ['item-owner-profiles', addresses],
    enabled: addresses.length > 0,
    placeholderData: previous => previous,
    staleTime: 5 * 60_000,
    queryFn: () => fetchProfiles(addresses)
  })

  useEffect(() => {
    if (profiles.error) captureError(profiles.error, { flow: 'item_owners_profiles', contractAddress, itemId })
  }, [profiles.error, contractAddress, itemId])

  // A short address is the answer for an owner with no profile name, not a loading state, so an owner the
  // read has not answered for yet holds their place instead. Once the read fails, the address is all there is.
  const nameLoading = (address: string) =>
    profiles.isFetching && !profiles.isError && !profiles.data?.has(address.toLowerCase())

  function sortByNumber() {
    setDir(current => (current === 'asc' ? 'desc' : 'asc'))
    setPage(0)
  }

  let body
  if (owners.isError) {
    body = (
      <S.Failed>
        <ErrorNotice message={t('itemOwners.error')} testId="item-owners-error" />
        <button type="button" className="link" onClick={() => void owners.refetch()} data-testid="item-owners-retry">
          {t('itemOwners.retry')}
        </button>
      </S.Failed>
    )
  } else if (owners.isPending) {
    body = (
      <S.Loading role="status" aria-busy="true" aria-label={t('itemOwners.loading')} data-testid="item-owners-loading">
        {Array.from({ length: OWNERS_PER_PAGE }, (_, i) => (
          <S.LoadingRow key={i}>
            <FaceSkeleton aria-hidden>
              <i />
              <b />
            </FaceSkeleton>
          </S.LoadingRow>
        ))}
      </S.Loading>
    )
  } else if (total === 0) {
    body = <S.Empty data-testid="item-owners-empty">{t('itemOwners.empty')}</S.Empty>
  } else {
    body = (
      <>
        <FeedWrap>
          <S.OwnersFeed>
            <thead>
              <tr>
                <th scope="col">{t('itemOwners.colOwner')}</th>
                <th scope="col" aria-sort={dir === 'asc' ? 'ascending' : 'descending'}>
                  <SortHeader
                    label={t('itemOwners.colNumber')}
                    dir={dir}
                    onSort={sortByNumber}
                    align="right"
                    testId="item-owners-sort"
                  />
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const face = profiles.data?.get(row.ownerId.toLowerCase())?.avatar?.snapshots?.face256
                return (
                  <tr key={row.tokenId} data-testid="item-owner">
                    <td>
                      {nameLoading(row.ownerId) ? (
                        <FaceSkeleton aria-hidden>
                          <i />
                          <b />
                        </FaceSkeleton>
                      ) : (
                        <Person
                          href={accountHref(row.ownerId)}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="item-owner-name"
                        >
                          <Face style={faceStyle(face)} aria-hidden />
                          {personName(row.ownerId, profiles.data)}
                        </Person>
                      )}
                    </td>
                    <td>
                      <S.CopyLink
                        to={`/token/${contractAddress}/${row.tokenId}`}
                        aria-label={t('itemOwners.viewCopy', { number: row.issuedId })}
                        data-testid="item-owner-copy"
                      >
                        #{row.issuedId}
                        <Icon name="chevron-down" size={14} aria-hidden className="go" />
                      </S.CopyLink>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </S.OwnersFeed>
        </FeedWrap>
        <S.Foot>
          <Pager page={page} pages={pages} onChange={setPage} label={t('itemOwners.pages')} testId="item-owners" />
        </S.Foot>
      </>
    )
  }

  return (
    <S.Root className={className} data-testid="item-owners" aria-labelledby="item-owners-title">
      <S.Head>
        <S.Title id="item-owners-title">{t('itemOwners.title')}</S.Title>
        {total > 0 ? (
          <S.Count data-testid="item-owners-count">{t('itemOwners.count', { count: total })}</S.Count>
        ) : null}
      </S.Head>
      {body}
    </S.Root>
  )
}
