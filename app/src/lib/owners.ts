import { config } from '~/config'

/** One account holding a creator's items today, aggregated across all of that creator's collections. */
export type TopOwner = {
  address: string
  nfts: number
  items: number
  collections: number
  /** Milliseconds. */
  lastAcquiredAt: number
  /** MANA wei paid across every sale of the creator's items this account bought, first sales and resales. */
  spentWei: string
}

export type TopOwnersSort = 'nfts' | 'items' | 'collections' | 'recent' | 'spent'

/** The creator's catalogue is too large for the server to rank in time; the rest of the page is unaffected. */
export class TopOwnersUnavailableError extends Error {
  constructor() {
    super('fetchTopOwners 503')
    this.name = 'TopOwnersUnavailableError'
  }
}

/** The server answered, but with a failure worth knowing about: not the 404 of a server that has not shipped the endpoint. */
export class TopOwnersReadError extends Error {
  constructor(public status: number) {
    super(`fetchTopOwners ${status}`)
    this.name = 'TopOwnersReadError'
  }
}

/** One copy of an item and the account holding it today. */
export type ItemOwner = {
  /** The copy's number in the item's run. */
  issuedId: string
  ownerId: string
  tokenId: string
}

/** The server answered the owners of an item with a failure. */
export class ItemOwnersReadError extends Error {
  constructor(public status: number) {
    super(`fetchItemOwners ${status}`)
    this.name = 'ItemOwnersReadError'
  }
}

/** A page of who holds each copy of one item, from marketplace-server's /v1/owners, ordered by copy number. */
export async function fetchItemOwners(
  contractAddress: string,
  itemId: string,
  { orderDirection, first, skip }: { orderDirection: 'asc' | 'desc'; first: number; skip: number }
): Promise<{ data: ItemOwner[]; total: number }> {
  const qs = new URLSearchParams({
    // The server compares the address as stored, which is lowercase, and a route may carry it checksummed.
    contractAddress: contractAddress.toLowerCase(),
    itemId,
    sortBy: 'issuedId',
    orderDirection,
    first: String(first),
    skip: String(skip)
  })
  const res = await fetch(`${config.marketplaceServerUrl}/v1/owners?${qs.toString()}`)
  if (!res.ok) {
    await res.body?.cancel()
    throw new ItemOwnersReadError(res.status)
  }
  const json = (await res.json()) as { data?: Partial<ItemOwner>[]; total?: number }
  // A copy whose holder the server could not resolve has no row to draw. The number is a string either way,
  // so one the server sends as a number renders and compares the same.
  const data = (json.data ?? [])
    .filter((owner): owner is ItemOwner => typeof owner.ownerId === 'string' && owner.tokenId != null)
    .map(owner => ({ ...owner, issuedId: String(owner.issuedId) }))
  return { data, total: json.total ?? 0 }
}

/**
 * A page of who holds a creator's items, from marketplace-server's /v1/owners/top.
 *
 * Not the same list as the buyers: this is who holds the items now, however they got them, and it does not
 * move with the page's period.
 */
export async function fetchTopOwners(
  creator: string,
  {
    sortBy,
    orderDirection,
    first,
    skip
  }: { sortBy?: TopOwnersSort; orderDirection?: 'asc' | 'desc'; first: number; skip: number }
): Promise<{ data: TopOwner[]; total: number }> {
  const qs = new URLSearchParams({ creator, first: String(first), skip: String(skip) })
  if (sortBy) qs.set('sortBy', sortBy)
  if (orderDirection) qs.set('orderDirection', orderDirection)
  const res = await fetch(`${config.marketplaceServerUrl}/v1/owners/top?${qs.toString()}`)
  if (!res.ok) {
    await res.body?.cancel()
    if (res.status === 503) throw new TopOwnersUnavailableError()
    throw new TopOwnersReadError(res.status)
  }
  const json = (await res.json()) as { data?: TopOwner[]; total?: number }
  return { data: json.data ?? [], total: json.total ?? 0 }
}
