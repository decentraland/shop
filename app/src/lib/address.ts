import { config } from '~/config'
import type { ProfileAvatar } from '~/lib/profile'
import { capitalizeFirst } from '~/lib/text'

/**
 * The address that owns nothing and matches nothing.
 *
 * Used as a "select none" sentinel when a collection filter has to be PRESENT but empty: every catalogue
 * feed reads a missing filter as "no filter", so an empty one would answer with the entire catalogue. The
 * marketplace's campaign browser substitutes the same address for the same reason.
 */
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'

export function shortAddress(addr: string): string {
  return /^0x[a-fA-F0-9]{40}$/.test(addr) ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr
}

/**
 * Where a buyer or owner opens: the classic Marketplace account, which lists what the account holds. The
 * profile page shows only what is equipped, and what someone collects is what the reader is looking for.
 */
export function accountHref(address: string): string {
  return `${config.marketplaceUrl}/accounts/${address.toLowerCase()}`
}

/** A person's profile name, or their short address when they have none or it has not been read. */
export function personName(address: string, profiles?: Map<string, ProfileAvatar>): string {
  const name = profiles?.get(address.toLowerCase())?.name
  return name ? capitalizeFirst(name) : shortAddress(address)
}
