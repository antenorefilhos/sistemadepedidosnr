import { describe, expect, it } from 'vitest'
import { notificationTarget } from './notificationTarget'

const ORIGIN = 'https://mercado.antenorefilhos.com.br'

describe('notificationTarget', () => {
  it('caminho da loja abre sem recarregar', () => {
    expect(notificationTarget('/p/espumante-chandon-3582', ORIGIN)).toEqual({ href: '/p/espumante-chandon-3582', external: false })
    expect(notificationTarget('/encarte/12?x=1', ORIGIN)).toEqual({ href: '/encarte/12?x=1', external: false })
  })

  it('URL completa da propria loja vira caminho', () => {
    expect(notificationTarget(`${ORIGIN}/promocoes?a=b#topo`, ORIGIN)).toEqual({ href: '/promocoes?a=b#topo', external: false })
  })

  it('URL de outro site abre por navegacao normal', () => {
    expect(notificationTarget('https://wa.me/5524999999999', ORIGIN)).toEqual({ href: 'https://wa.me/5524999999999', external: true })
  })

  it('sem destino ou destino perigoso: nao navega', () => {
    expect(notificationTarget(null, ORIGIN)).toBeNull()
    expect(notificationTarget('  ', ORIGIN)).toBeNull()
    expect(notificationTarget('javascript:alert(1)', ORIGIN)).toBeNull()
    expect(notificationTarget('//evil.example/x', ORIGIN)).toBeNull()
  })
})
