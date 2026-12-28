import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestLoginCode = vi.fn()
const verifyLoginCode = vi.fn()
vi.mock('../services/api', () => ({
  authAPI: { requestLoginCode: (...a: unknown[]) => requestLoginCode(...a), verifyLoginCode: (...a: unknown[]) => verifyLoginCode(...a) },
}))
vi.mock('../hooks/useBrand', () => ({ useBrand: () => ({ contactWhatsapp: '(24) 99999-0000' }) }))

import { CodeLogin } from './CodeLogin'

const pedir = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /receber código/i }))
  })
}

describe('CodeLogin', () => {
  beforeEach(() => {
    requestLoginCode.mockReset()
    verifyLoginCode.mockReset()
  })

  it('mostra para onde mandou e entra sozinho no sexto numero', async () => {
    requestLoginCode.mockResolvedValue({ data: { status: 'SENT', email: 'fa•••@gmail.com' } })
    const session = { access_token: 't', user: { id: 'c1', name: 'Ana' }, passwordToken: 'p' }
    verifyLoginCode.mockResolvedValue({ data: session })
    const onLoggedIn = vi.fn()
    render(<CodeLogin initialIdentifier="24999990000" onLoggedIn={onLoggedIn} />)
    await pedir()
    expect(screen.getByText('fa•••@gmail.com')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Código'), { target: { value: '123 456' } })
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalledWith(session))
    expect(verifyLoginCode).toHaveBeenCalledTimes(1)
    expect(verifyLoginCode).toHaveBeenCalledWith('24999990000', '123456')
  })

  it.each(['NOT_FOUND', 'NO_EMAIL', 'EMAIL_DOWN'])('%s: explica e oferece o WhatsApp', async (status) => {
    requestLoginCode.mockResolvedValue({ data: { status } })
    render(<CodeLogin initialIdentifier="24999990000" onLoggedIn={vi.fn()} />)
    await pedir()
    expect(screen.queryByLabelText('Código')).toBeNull()
    expect(screen.getByRole('link', { name: /whatsapp/i }).getAttribute('href')).toContain('wa.me/24999990000?text=')
  })

  it.each([
    ['eo•••@live.com', 'Lixo Eletrônico'],
    ['an•••@hotmail.com', 'Lixo Eletrônico'],
    ['fa•••@gmail.com', 'Spam'],
  ])('%s: aponta a pasta %s', async (email, folder) => {
    requestLoginCode.mockResolvedValue({ data: { status: 'SENT', email } })
    render(<CodeLogin initialIdentifier="24999990000" onLoggedIn={vi.fn()} />)
    await pedir()
    expect(screen.getByText(folder)).toBeTruthy()
  })

  it('codigo errado limpa o campo e deixa tentar de novo', async () => {
    requestLoginCode.mockResolvedValue({ data: { status: 'SENT', email: 'fa•••@gmail.com' } })
    verifyLoginCode.mockRejectedValue({ response: { status: 400, data: { message: 'Código errado ou vencido.' } } })
    render(<CodeLogin initialIdentifier="24999990000" onLoggedIn={vi.fn()} />)
    await pedir()
    fireEvent.change(screen.getByLabelText('Código'), { target: { value: '111111' } })
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect((screen.getByLabelText('Código') as HTMLInputElement).value).toBe('')
  })
})
