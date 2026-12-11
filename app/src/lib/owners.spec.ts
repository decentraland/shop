import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('~/config', () => ({ config: { marketplaceServerUrl: 'http://mps.test' } }))

import {
  fetchItemOwners,
  fetchTopOwners,
  ItemOwnersReadError,
  TopOwnersReadError,
  TopOwnersUnavailableError
} from '~/lib/owners'

const CREATOR = '0x1111111111111111111111111111111111111111'
const CONTRACT = '0x2222222222222222222222222222222222222222'

describe('when fetching the owners of an item', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('and the server answers', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ issuedId: 3, ownerId: '0xa', tokenId: '30' }], total: 12 }), {
          status: 200
        })
      )
    })

    it('should ask for the page ordered by copy number', async () => {
      await fetchItemOwners(CONTRACT, '4', { orderDirection: 'desc', first: 5, skip: 10 })

      expect(fetchMock).toHaveBeenCalledWith(
        `http://mps.test/v1/owners?contractAddress=${CONTRACT}&itemId=4&sortBy=issuedId&orderDirection=desc&first=5&skip=10`
      )
    })

    it('should return the owners with the copy number as a string, and the total', async () => {
      const result = await fetchItemOwners(CONTRACT, '4', { orderDirection: 'asc', first: 5, skip: 0 })

      expect(result).toEqual({ data: [{ issuedId: '3', ownerId: '0xa', tokenId: '30' }], total: 12 })
    })
  })

  describe('and the contract address arrives checksummed', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [], total: 0 }), { status: 200 }))
    })

    it('should ask for it in lowercase, as the server stores it', async () => {
      await fetchItemOwners('0xAbCdEf0000000000000000000000000000000001', '4', {
        orderDirection: 'asc',
        first: 5,
        skip: 0
      })

      expect(fetchMock.mock.calls[0][0]).toContain('contractAddress=0xabcdef0000000000000000000000000000000001&')
    })
  })

  describe('and a copy comes back without its holder', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              { issuedId: '1', ownerId: null, tokenId: '10' },
              { issuedId: '2', ownerId: '0xb', tokenId: '20' }
            ],
            total: 2
          }),
          { status: 200 }
        )
      )
    })

    it('should leave that copy out', async () => {
      const result = await fetchItemOwners(CONTRACT, '4', { orderDirection: 'asc', first: 5, skip: 0 })

      expect(result.data).toEqual([{ issuedId: '2', ownerId: '0xb', tokenId: '20' }])
    })
  })

  describe('and the server answers without a list', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }))
    })

    it('should return no owners', async () => {
      await expect(fetchItemOwners(CONTRACT, '4', { orderDirection: 'asc', first: 5, skip: 0 })).resolves.toEqual({
        data: [],
        total: 0
      })
    })
  })

  describe('and the server fails', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValueOnce(new Response('bad', { status: 400 }))
    })

    it('should throw a read error carrying the status', async () => {
      await expect(fetchItemOwners(CONTRACT, '4', { orderDirection: 'asc', first: 5, skip: 0 })).rejects.toMatchObject(
        Object.assign(new ItemOwnersReadError(400), { status: 400 })
      )
    })
  })
})

describe('when fetching the top owners of a creator', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('and the server answers', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ address: '0xa' }], total: 7 }), { status: 200 })
      )
    })

    it('should ask for the page and sort, and return the owners and the total', async () => {
      const result = await fetchTopOwners(CREATOR, { sortBy: 'spent', orderDirection: 'asc', first: 5, skip: 10 })

      expect(result).toEqual({ data: [{ address: '0xa' }], total: 7 })
      expect(fetchMock).toHaveBeenCalledWith(
        `http://mps.test/v1/owners/top?creator=${CREATOR}&first=5&skip=10&sortBy=spent&orderDirection=asc`
      )
    })
  })

  describe('and the creator is too large to rank in time', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValueOnce(new Response('busy', { status: 503 }))
    })

    it('should throw the unavailable error', async () => {
      await expect(fetchTopOwners(CREATOR, { first: 5, skip: 0 })).rejects.toBeInstanceOf(TopOwnersUnavailableError)
    })
  })

  describe('and the server fails otherwise', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValueOnce(new Response('missing', { status: 404 }))
    })

    it('should throw a read error carrying the status', async () => {
      await expect(fetchTopOwners(CREATOR, { first: 5, skip: 0 })).rejects.toMatchObject(
        Object.assign(new TopOwnersReadError(404), { status: 404 })
      )
    })
  })
})
