import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ItemOwner } from '~/lib/owners'
import type { ProfileAvatar } from '~/lib/profile'

vi.mock('~/config', () => ({ config: { marketplaceUrl: 'https://market.test' } }))
vi.mock('~/lib/monitoring', () => ({ captureError: vi.fn() }))
vi.mock('~/lib/owners', () => ({ fetchItemOwners: vi.fn() }))
vi.mock('~/lib/profile', async importOriginal => ({
  ...(await importOriginal<typeof import('~/lib/profile')>()),
  fetchProfiles: vi.fn()
}))

import { ItemOwners } from '~/components/ItemOwners'
import { fetchItemOwners } from '~/lib/owners'
import { fetchProfiles } from '~/lib/profile'

const CONTRACT = '0xc0ffee0000000000000000000000000000000001'
const fetchOwnersMock = vi.mocked(fetchItemOwners)
const fetchProfilesMock = vi.mocked(fetchProfiles)

function owner(n: number): ItemOwner {
  return { issuedId: String(n), ownerId: `0x${String(n).padStart(40, 'a')}`, tokenId: `${1000 + n}` }
}

function renderOwners() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ItemOwners contractAddress={CONTRACT} itemId="7" />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe('when showing who owns an item', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fetchProfilesMock.mockResolvedValue(new Map())
  })

  describe('and the item has owners', () => {
    beforeEach(() => {
      fetchOwnersMock.mockResolvedValue({ data: [owner(1), owner(2)], total: 2 })
      fetchProfilesMock.mockResolvedValue(new Map<string, ProfileAvatar>([[owner(1).ownerId, { name: 'ada' }]]))
      renderOwners()
    })

    it('should ask for the first page in ascending copy order', async () => {
      await screen.findAllByTestId('item-owner')

      expect(fetchOwnersMock).toHaveBeenCalledWith(CONTRACT, '7', { orderDirection: 'asc', first: 5, skip: 0 })
    })

    it('should draw one row per copy', async () => {
      expect(await screen.findAllByTestId('item-owner')).toHaveLength(2)
    })

    it('should name each owner by profile, or by short address when there is none', async () => {
      await waitFor(() =>
        expect(screen.getAllByTestId('item-owner-name').map(a => a.textContent)).toEqual(['Ada', '0xaaaa…aaa2'])
      )
    })

    it('should link each owner to their account', async () => {
      const [first] = await screen.findAllByTestId('item-owner-name')

      expect(first.getAttribute('href')).toBe(`https://market.test/accounts/${owner(1).ownerId}`)
    })

    it('should link each copy number to that copy', async () => {
      const [first] = await screen.findAllByTestId('item-owner-copy')

      expect(first.textContent).toBe('#1')
      expect(first.getAttribute('href')).toBe(`/token/${CONTRACT}/1001`)
    })

    it('should say how many copies there are', async () => {
      expect((await screen.findByTestId('item-owners-count')).textContent).toBe('2 copies')
    })

    it('should not draw a pager for a single page', async () => {
      await screen.findAllByTestId('item-owner')

      expect(screen.queryByTestId('item-owners-next')).toBeNull()
    })
  })

  describe('and the owners have no profile that can be read', () => {
    beforeEach(() => {
      fetchOwnersMock.mockResolvedValue({ data: [owner(1)], total: 1 })
      fetchProfilesMock.mockRejectedValue(new Error('peer down'))
      renderOwners()
    })

    it('should name them by short address instead of holding a placeholder', async () => {
      await waitFor(() => expect(screen.getByTestId('item-owner-name').textContent).toBe('0xaaaa…aaa1'), {
        timeout: 5000
      })
    })
  })

  describe('and the copy number header is clicked', () => {
    beforeEach(async () => {
      fetchOwnersMock.mockResolvedValue({ data: [owner(1)], total: 1 })
      renderOwners()
      await userEvent.click(await screen.findByTestId('item-owners-sort'))
    })

    it('should ask for the copies in descending order', async () => {
      await waitFor(() =>
        expect(fetchOwnersMock).toHaveBeenLastCalledWith(CONTRACT, '7', { orderDirection: 'desc', first: 5, skip: 0 })
      )
    })

    it('should mark the column as sorted descending', async () => {
      await waitFor(() =>
        expect(screen.getByTestId('item-owners-sort').closest('th')?.getAttribute('aria-sort')).toBe('descending')
      )
    })
  })

  describe('and there is more than one page of owners', () => {
    beforeEach(async () => {
      fetchOwnersMock.mockResolvedValue({ data: [1, 2, 3, 4, 5].map(owner), total: 12 })
      renderOwners()
      await userEvent.click(await screen.findByTestId('item-owners-page-2'))
    })

    it('should draw one page number per page', () => {
      expect(screen.getAllByTestId(/^item-owners-page-/)).toHaveLength(3)
    })

    it('should ask for the next five copies', async () => {
      await waitFor(() =>
        expect(fetchOwnersMock).toHaveBeenLastCalledWith(CONTRACT, '7', { orderDirection: 'asc', first: 5, skip: 5 })
      )
    })

    it('should mark the page it moved to', async () => {
      await waitFor(() => expect(screen.getByTestId('item-owners-page-2').getAttribute('aria-current')).toBe('page'))
    })
  })

  describe('and nobody owns the item', () => {
    beforeEach(() => {
      fetchOwnersMock.mockResolvedValue({ data: [], total: 0 })
      renderOwners()
    })

    it('should say so instead of drawing a table', async () => {
      expect((await screen.findByTestId('item-owners-empty')).textContent).toBe('Nobody owns this item yet.')
      expect(screen.queryByRole('table')).toBeNull()
    })
  })

  describe('and the owners cannot be read', () => {
    beforeEach(() => {
      fetchOwnersMock.mockRejectedValueOnce(new Error('boom'))
      renderOwners()
    })

    it('should show the error instead of a table', async () => {
      expect((await screen.findByTestId('item-owners-error')).textContent).toBe("We couldn't load who owns this item.")
      expect(screen.queryByRole('table')).toBeNull()
    })

    describe('and the reader tries again', () => {
      beforeEach(async () => {
        fetchOwnersMock.mockResolvedValueOnce({ data: [owner(1)], total: 1 })
        await userEvent.click(await screen.findByTestId('item-owners-retry'))
      })

      it('should show the owners', async () => {
        expect(await screen.findAllByTestId('item-owner')).toHaveLength(1)
      })
    })
  })

  describe('and the owners are still loading', () => {
    beforeEach(() => {
      fetchOwnersMock.mockReturnValue(new Promise(() => {}))
      renderOwners()
    })

    it('should hold the table place with a loading state', () => {
      expect(screen.getByTestId('item-owners-loading').getAttribute('aria-busy')).toBe('true')
    })

    it('should announce the loading to assistive tech', () => {
      expect(screen.getByRole('status', { name: 'Loading owners' })).toBeTruthy()
    })
  })
})
