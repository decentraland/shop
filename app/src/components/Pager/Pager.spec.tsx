import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Pager } from '~/components/Pager'

describe('when paging a table', () => {
  let onChange: ReturnType<typeof vi.fn>

  beforeEach(() => {
    onChange = vi.fn()
  })

  describe('and everything fits on one page', () => {
    beforeEach(() => {
      render(<Pager page={0} pages={1} onChange={onChange} label="Owner pages" testId="t" />)
    })

    it('should draw nothing', () => {
      expect(screen.queryByRole('navigation')).toBeNull()
    })
  })

  describe('and there are a few pages', () => {
    beforeEach(() => {
      render(<Pager page={1} pages={3} onChange={onChange} label="Owner pages" testId="t" />)
    })

    it('should be labelled with what it pages', () => {
      expect(screen.getByRole('navigation', { name: 'Owner pages' })).toBeTruthy()
    })

    it('should mark the current page', () => {
      expect(screen.getByTestId('t-page-2').getAttribute('aria-current')).toBe('page')
    })

    it('should go to the page that is clicked', async () => {
      await userEvent.click(screen.getByTestId('t-page-3'))

      expect(onChange).toHaveBeenCalledWith(2)
    })

    it('should step back with the previous arrow', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Previous' }))

      expect(onChange).toHaveBeenCalledWith(0)
    })

    it('should step forward with the next arrow', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Next' }))

      expect(onChange).toHaveBeenCalledWith(2)
    })
  })

  describe('and it is on the first page', () => {
    beforeEach(() => {
      render(<Pager page={0} pages={3} onChange={onChange} label="Owner pages" testId="t" />)
    })

    it('should disable the previous arrow', () => {
      expect(screen.getByTestId<HTMLButtonElement>('t-prev').disabled).toBe(true)
    })
  })

  describe('and it is on the last page', () => {
    beforeEach(() => {
      render(<Pager page={2} pages={3} onChange={onChange} label="Owner pages" testId="t" />)
    })

    it('should disable the next arrow', () => {
      expect(screen.getByTestId<HTMLButtonElement>('t-next').disabled).toBe(true)
    })
  })
})
