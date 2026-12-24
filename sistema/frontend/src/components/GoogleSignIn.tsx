import { useCallback, useEffect, useRef, useState } from 'react'
import { authAPI, type GoogleLoginPayload } from '../services/api'
import type { User } from '../contexts/AuthContext'
import { getApiErrorMessage } from '../utils/apiError'
import { isInAppBrowser } from '../utils/inAppBrowser'
import { BrazilianValidators } from '../utils/validators'
import { LoadingButton } from './LoadingButton'
import { Input } from './ui/input'
import { PasswordInput } from './ui/password-input'

const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || ''
const SCRIPT_URL = 'https://accounts.google.com/gsi/client?hl=pt-BR'

type GoogleId = {
  initialize: (config: { client_id: string; callback: (response: { credential?: string }) => void }) => void
  renderButton: (parent: HTMLElement, options: Record<string, string | number>) => void
}
const googleId = () => (window as unknown as { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id

let scriptPromise: Promise<void> | null = null
function loadGoogle(): Promise<void> {
  if (googleId()) return Promise.resolve()
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      scriptPromise = null
      script.remove()
      reject(new Error('Google indisponível'))
    }
    document.head.appendChild(script)
  })
  return scriptPromise
}

/**
 * Entrar com Google (24/12/2026). Some sozinho sem client id, em navegador
 * embutido (o Google recusa) ou se o script não carregar: o login comum
 * continua logo abaixo. No primeiro acesso pede CPF e WhatsApp, que o Google
 * não informa.
 */
export function GoogleSignIn({ onLoggedIn }: { onLoggedIn: (accessToken: string, user: User) => void }) {
  const buttonRef = useRef<HTMLDivElement>(null)
  const credentialRef = useRef('')
  const [available, setAvailable] = useState(() => Boolean(CLIENT_ID) && !isInAppBrowser())
  const [step, setStep] = useState<'button' | 'profile' | 'password'>('button')
  const [form, setForm] = useState({ name: '', cpf: '', whatsapp: '', password: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const send = useCallback(
    async (extra: Omit<GoogleLoginPayload, 'credential'> = {}) => {
      setError(null)
      setBusy(true)
      try {
        const { data } = await authAPI.google({ credential: credentialRef.current, ...extra })
        if (data.status === 'OK') return onLoggedIn(data.access_token, data.user)
        if (data.status === 'NEEDS_PROFILE') {
          setForm((f) => ({ ...f, name: f.name || data.name }))
          setStep('profile')
        } else setStep('password')
      } catch (err) {
        // Token do Google vencido (1 h): volta ao botão para pegar outro.
        if ((err as { response?: { status?: number } })?.response?.status === 401) setStep('button')
        setError(getApiErrorMessage(err, 'Não foi possível entrar com o Google. Tente de novo.'))
      } finally {
        setBusy(false)
      }
    },
    [onLoggedIn],
  )
  // O Google guarda o callback da inicialização; o ref mantém o atual.
  const sendRef = useRef(send)
  sendRef.current = send

  useEffect(() => {
    if (!available || step !== 'button') return
    let cancelled = false
    loadGoogle()
      .then(() => {
        const id = googleId()
        const parent = buttonRef.current
        if (cancelled || !id || !parent) return
        id.initialize({
          client_id: CLIENT_ID,
          callback: ({ credential }) => {
            if (!credential) return
            credentialRef.current = credential
            void sendRef.current()
          },
        })
        parent.replaceChildren()
        id.renderButton(parent, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: 'pt-BR', width: Math.min(400, Math.max(200, parent.clientWidth)) })
      })
      .catch(() => !cancelled && setAvailable(false))
    return () => {
      cancelled = true
    }
  }, [available, step])

  if (!available) return null

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const cpf = form.cpf.replace(/\D/g, '')
    const whatsapp = form.whatsapp.replace(/\D/g, '')
    const profile = cpf || whatsapp ? { name: form.name.trim(), cpf, whatsapp } : {}
    if (step === 'profile') {
      if (form.name.trim().length < 3) return setError('Informe seu nome completo.')
      if (!BrazilianValidators.validateCPF(cpf)) return setError('Confira o CPF: os números não batem.')
      if (whatsapp.length < 10 || whatsapp.length > 11) return setError('Informe o WhatsApp com DDD.')
    }
    void send(step === 'password' ? { ...profile, password: form.password } : profile)
  }

  const field = (key: 'name' | 'cpf' | 'whatsapp', label: string, props: React.ComponentProps<typeof Input>) => (
    <div>
      <label htmlFor={`google-${key}`} className="mb-1.5 block text-sm font-semibold text-[#231F20]">
        {label}
      </label>
      <Input id={`google-${key}`} required className="h-12 rounded-xl bg-white px-4 text-base" value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} {...props} />
    </div>
  )

  return (
    <div className="mt-5">
      {error && (
        <p className="mb-3 rounded-xl border border-red-100 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800" role="alert">
          {error}
        </p>
      )}
      {step === 'button' ? (
        <div ref={buttonRef} className="flex min-h-[44px] w-full justify-center" aria-busy={busy} />
      ) : (
        <form onSubmit={submit} className="space-y-3 rounded-2xl bg-[#F8F4EA] p-4" noValidate>
          <p className="text-sm text-[#5d4f33]">
            {step === 'profile'
              ? 'Falta pouco! Precisamos só destes dados para entregar seus pedidos. É só na primeira vez.'
              : 'Você já tem conta com a gente. Digite sua senha uma vez para ligar ao Google; depois é só tocar no botão.'}
          </p>
          {step === 'profile' ? (
            <>
              {field('name', 'Nome completo', { autoComplete: 'name' })}
              {field('cpf', 'CPF', { inputMode: 'numeric', autoComplete: 'off', maxLength: 14, placeholder: 'Só números' })}
              {field('whatsapp', 'WhatsApp', { type: 'tel', inputMode: 'numeric', autoComplete: 'tel', maxLength: 15, placeholder: 'DDD + número' })}
            </>
          ) : (
            <div>
              <label htmlFor="google-password" className="mb-1.5 block text-sm font-semibold text-[#231F20]">
                Senha
              </label>
              <PasswordInput id="google-password" autoComplete="current-password" required className="h-12 rounded-xl bg-white px-4 text-base" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
            </div>
          )}
          <LoadingButton type="submit" isLoading={busy} loadingText="Entrando..." className="h-12 w-full rounded-xl text-[15px]">
            Continuar
          </LoadingButton>
          <button
            type="button"
            onClick={() => {
              setError(null)
              setStep('button')
            }}
            className="h-11 w-full rounded-xl text-sm font-semibold text-[#5D082A]"
          >
            Voltar
          </button>
        </form>
      )}
      <div className="mt-5 flex items-center gap-3 text-xs font-medium text-[#5d4f33]" aria-hidden="true">
        <span className="h-px flex-1 bg-[#E8D7B0]/60" /> ou <span className="h-px flex-1 bg-[#E8D7B0]/60" />
      </div>
    </div>
  )
}
