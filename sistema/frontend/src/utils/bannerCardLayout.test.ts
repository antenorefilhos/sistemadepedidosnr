import { describe, expect, it } from 'vitest'
import { bannerHasText } from './bannerCardLayout'

describe('bannerHasText', () => {
  it('banner so com imagem nao tem texto', () => {
    expect(bannerHasText({})).toBe(false)
    expect(bannerHasText({ title: '', description: null, tag: undefined, ctaLabel: '  ', sponsorName: '' })).toBe(false)
  })

  it('qualquer campo de texto preenchido conta', () => {
    expect(bannerHasText({ title: 'Ofertas' })).toBe(true)
    expect(bannerHasText({ description: 'x' })).toBe(true)
    expect(bannerHasText({ tag: 'Novo' })).toBe(true)
    expect(bannerHasText({ badge: 'Novo' })).toBe(true)
    expect(bannerHasText({ ctaLabel: 'Ver' })).toBe(true)
    expect(bannerHasText({ sponsorName: 'Marca' })).toBe(true)
    expect(bannerHasText({ validUntil: 'Até 31/12' })).toBe(true)
  })
})
