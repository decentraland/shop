import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('~/config', () => ({ config: { marketplaceUrl: 'https://market.test' } }))

import { accountHref, personName, shortAddress } from '~/lib/address'
import type { ProfileAvatar } from '~/lib/profile'

const ADDRESS = '0xAbCdEf0000000000000000000000000000001234'

describe('when shortening an address', () => {
  describe('and it is a full address', () => {
    it('should keep its first six and last four characters', () => {
      expect(shortAddress(ADDRESS)).toBe('0xAbCd…1234')
    })
  })

  describe('and it is not an address', () => {
    it('should return it unchanged', () => {
      expect(shortAddress('someone')).toBe('someone')
    })
  })
})

describe('when linking to an account', () => {
  it('should open its Marketplace account page, in lowercase', () => {
    expect(accountHref(ADDRESS)).toBe('https://market.test/accounts/0xabcdef0000000000000000000000000000001234')
  })
})

describe('when naming a person', () => {
  describe('and their profile has a name', () => {
    let profiles: Map<string, ProfileAvatar>

    beforeEach(() => {
      profiles = new Map([[ADDRESS.toLowerCase(), { name: 'ada' }]])
    })

    it('should use the name, capitalised', () => {
      expect(personName(ADDRESS, profiles)).toBe('Ada')
    })
  })

  describe('and there is no profile for them', () => {
    it('should use their short address', () => {
      expect(personName(ADDRESS, new Map())).toBe('0xAbCd…1234')
    })
  })
})
