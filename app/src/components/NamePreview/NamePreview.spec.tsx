import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { getAvatarBackgroundColor } from '~/lib/avatarColor'
import { NamePreview } from './NamePreview'

describe('NamePreview', () => {
  describe('when a NAME has been typed', () => {
    describe('and the field has focus', () => {
      beforeEach(() => {
        render(<NamePreview name="Testi" placeholder="YourName" typing />)
      })

      it('should write the NAME into the nametag', () => {
        expect(screen.getByTestId('name-preview-name')).toHaveTextContent('Testi')
      })

      it('should paint the NAME in the colour the explorer gives that name', () => {
        expect(screen.getByTestId('name-preview-name')).toHaveStyle({ color: getAvatarBackgroundColor('Testi') })
      })

      it('should trail the NAME with a caret', () => {
        expect(screen.getByTestId('name-preview-caret')).toBeInTheDocument()
      })

      it('should not read it as a placeholder', () => {
        expect(screen.getByTestId('name-preview-name')).not.toHaveAttribute('data-placeholder')
      })
    })

    describe('and the field does not have focus', () => {
      beforeEach(() => {
        render(<NamePreview name="Testi" placeholder="YourName" typing={false} />)
      })

      it('should leave the caret out', () => {
        expect(screen.queryByTestId('name-preview-caret')).not.toBeInTheDocument()
      })
    })
  })

  describe('when nothing has been typed', () => {
    beforeEach(() => {
      render(<NamePreview name="" placeholder="YourName" typing />)
    })

    it('should show the placeholder in the nametag', () => {
      expect(screen.getByTestId('name-preview-name')).toHaveTextContent('YourName')
    })

    it('should mark the text as a placeholder', () => {
      expect(screen.getByTestId('name-preview-name')).toHaveAttribute('data-placeholder')
    })

    it('should not show a caret after the placeholder even while the field has focus', () => {
      expect(screen.queryByTestId('name-preview-caret')).not.toBeInTheDocument()
    })
  })

  describe('when it is rendered', () => {
    beforeEach(() => {
      render(<NamePreview name="Testi" placeholder="YourName" typing={false} />)
    })

    it('should hide the preview from assistive tech, since the field already carries the value', () => {
      expect(screen.getByTestId('name-preview')).toHaveAttribute('aria-hidden', 'true')
    })
  })
})
