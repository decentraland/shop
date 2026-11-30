import { describe, it, expect } from 'vitest'
import { LOCALES, setActiveLocale, t } from '~/intl/i18n'
import { campaignHeroArt } from './campaignArt'

describe('campaignHeroArt', () => {
  describe('when the theme ships its own artwork', () => {
    it('should hand back a different wide and square image for every language', () => {
      const art = LOCALES.map(locale => campaignHeroArt('holidays', locale))

      art.forEach(pair => {
        expect(pair?.desktop).toBeTruthy()
        expect(pair?.mobile).toBeTruthy()
        expect(pair?.desktop).not.toBe(pair?.mobile)
      })
      expect(new Set(art.map(pair => pair?.desktop)).size).toBe(LOCALES.length)
      expect(new Set(art.map(pair => pair?.mobile)).size).toBe(LOCALES.length)
    })

    it('should name a headline that is translated in every language', () => {
      const key = campaignHeroArt('holidays', 'en')!.headlineKey
      const headlines = LOCALES.map(locale => {
        setActiveLocale(locale)
        return t(key)
      })
      setActiveLocale('en')

      headlines.forEach(headline => expect(headline).not.toBe(key))
      expect(new Set(headlines).size).toBe(LOCALES.length)
    })
  })

  describe('when the theme ships a button with its artwork', () => {
    it('should send it to the event page, on the side the artwork leaves free', () => {
      expect(campaignHeroArt('holidays', 'en')?.cta).toMatchObject({ to: '/event', desktopSide: 'right' })
    })

    it('should label it in every language', () => {
      const key = campaignHeroArt('holidays', 'en')!.cta!.labelKey
      const labels = LOCALES.map(locale => {
        setActiveLocale(locale)
        return t(key)
      })
      setActiveLocale('en')

      labels.forEach(label => expect(label).not.toBe(key))
      expect(labels[0]).toBe('Explore collection')
    })
  })

  describe('when the theme ships no artwork', () => {
    it('should hand back nothing, so the hero falls back to the CMS banner', () => {
      expect(campaignHeroArt('halloween', 'en')).toBeNull()
    })
  })

  describe('when no theme is worn', () => {
    it('should hand back nothing', () => {
      expect(campaignHeroArt(null, 'es')).toBeNull()
    })
  })
})
