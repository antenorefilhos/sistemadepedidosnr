import { useEffect, useRef, useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { authAPI, type LoginCodeSession } from '../services/api'
import { useBrand } from '../hooks/useBrand'
import { getApiErrorMessage } from '../utils/apiError'
import { LoadingButton } from './LoadingButton'
import { Input } from './ui/input'

const RESEND_SECONDS = 45

const WHATSAPP_TEXT = 'Olá! Não estou conseguindo entrar na minha conta do site. Podem me mandar um link para entrar?'

const PROBLEMS = {
  NOT_FOUND: {
    title: 'Não achamos uma conta com esse dado',
    text: 'Confira se digitou certo ou tente com outro: o CPF ou o celular costumam funcionar.',
  },
  NO_EMAIL: {
    title: 'Sua conta não tem e-mail cadastrado',
    text: 'Fale com a loja pelo WhatsApp: mandamos um link e você entra na hora.',
  },
  EMAIL_DOWN: {
    title: 'Não conseguimos enviar o e-mail agora',
    text: 'Fale com a loja pelo WhatsApp: mandamos um link e você entra na hora.',
  },
}

/** Como o cliente ve a pasta de spam no e-mail dele: o Outlook a chama de Lixo Eletronico. */
const junkFolder = (email: string) => (/@(hotmail|live|outlook|msn)\./i.test(email) ? 'Lixo Eletrônico' : 'Spam')

/**
 * Entrar com codigo de 6 numeros por e-mail (26/12/2026). Serve a tela
 * "Esqueci a senha" e o login dentro do checkout, para o cliente nao sair da
 * compra. Diz para qual e-mail mandou e, quando nao da para mandar, diz por que
 * e oferece o WhatsApp -- antes a tela prometia um e-mail que podia nunca vir.
 */
export function CodeLogin({ initialIdentifier = '', onLoggedIn }: { initialIdentifier?: string; onLoggedIn: (session: LoginCodeSession) => void }) {
  const digits = (useBrand().contactWhatsapp || '').replace(/\D/g, '')
  const [identifier, setIdentifier] = useState(initialIdentifier)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState<keyof typeof PROBLEMS | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [wait, setWait] = useState(0)
  const codeRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (wait <= 0) return
    const timer = window.setTimeout(() => setWait((w) => w - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [wait])

  useEffect(() => {
    if (sentTo) codeRef.current?.focus()
  }, [sentTo])

  const requestCode = async () => {
    setError('')
    setProblem(null)
    setBusy(true)
    try {
      const { data } = await authAPI.requestLoginCode(identifier.trim())
      if (data.status === 'SENT') {
        setCode('')
        setSentTo(data.email)
        setWait(RESEND_SECONDS)
      } else {
        setSentTo(null)
        setProblem(data.status)
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Não foi possível enviar o código agora. Tente de novo.'))
    } finally {
      setBusy(false)
    }
  }

  const enter = async (value: string) => {
    if (busy) return
    setError('')
    if (value.length !== 6) return setError('Digite os 6 números do código.')
    setBusy(true)
    try {
      const { data } = await authAPI.verifyLoginCode(identifier.trim(), value)
      onLoggedIn(data)
    } catch (err) {
      setError(getApiErrorMessage(err, 'Não foi possível entrar agora. Tente de novo.'))
      setCode('')
      codeRef.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  const whatsapp = digits && (
    <a
      href={`https://wa.me/${digits}?text=${encodeURIComponent(WHATSAPP_TEXT)}`}
      target="_blank"
      rel="noreferrer"
      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0d5c36] text-[15px] font-bold text-white"
    >
      <MessageCircle size={18} aria-hidden="true" /> Pedir pelo WhatsApp
    </a>
  )

  const errorBox = error && (
    <p className="rounded-xl border border-red-100 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800" role="alert">
      {error}
    </p>
  )

  if (sentTo) {
    return (
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void enter(code)
        }}
      >
        <div className="space-y-3" role="status">
          <p className="text-sm leading-relaxed text-[#5d4f33]">
            Enviamos 6 números para <strong className="text-[#231F20]">{sentTo}</strong>. Chega em até um minuto.
          </p>
          <p className="rounded-xl bg-[#F8F4EA] px-3 py-2.5 text-sm leading-relaxed text-[#231F20]">
            Não achou? Olhe na pasta <strong>{junkFolder(sentTo)}</strong> do seu e-mail.
          </p>
        </div>
        {errorBox}
        <div>
          <label htmlFor="login-code" className="mb-1.5 block text-sm font-semibold text-[#231F20]">
            Código
          </label>
          <Input
            ref={codeRef}
            id="login-code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            enterKeyHint="go"
            className="h-14 rounded-xl bg-white px-4 text-center text-2xl font-bold tracking-[0.35em]"
            value={code}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, '').slice(0, 6)
              setCode(next)
              if (next.length === 6 && next !== code) void enter(next)
            }}
          />
        </div>
        <LoadingButton type="submit" isLoading={busy} loadingText="Aguarde..." className="h-12 w-full rounded-xl text-[15px]">
          Entrar
        </LoadingButton>
        <div className="flex flex-wrap justify-between gap-x-4">
          <button type="button" disabled={busy || wait > 0} onClick={() => void requestCode()} className="min-h-11 text-sm font-semibold text-[#5D082A] disabled:text-[#5d4f33]">
            {wait > 0 ? `Enviar de novo em ${wait} s` : 'Não chegou? Enviar de novo'}
          </button>
          <button
            type="button"
            onClick={() => {
              setSentTo(null)
              setError('')
            }}
            className="min-h-11 text-sm font-semibold text-[#5D082A]"
          >
            Não uso mais esse e-mail
          </button>
        </div>
      </form>
    )
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void requestCode()
      }}
    >
      {errorBox}
      {problem && (
        <div className="space-y-3 rounded-2xl bg-[#F8F4EA] p-4" role="alert">
          <div>
            <p className="text-sm font-bold text-[#231F20]">{PROBLEMS[problem].title}</p>
            <p className="mt-1 text-sm text-[#5d4f33]">{PROBLEMS[problem].text}</p>
          </div>
          {whatsapp}
        </div>
      )}
      <div>
        <label htmlFor="code-identifier" className="mb-1.5 block text-sm font-semibold text-[#231F20]">
          E-mail, CPF ou celular
        </label>
        <Input
          id="code-identifier"
          name="identifier"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          required
          className="h-12 rounded-xl bg-white px-4 text-base"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
        />
      </div>
      <LoadingButton type="submit" isLoading={busy} loadingText="Enviando..." className="h-12 w-full rounded-xl text-[15px]">
        Receber código por e-mail
      </LoadingButton>
    </form>
  )
}
