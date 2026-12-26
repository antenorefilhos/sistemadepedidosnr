import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import { authAPI, type LoginCodeSession } from '../services/api'
import { getApiErrorMessage } from '../utils/apiError'
import { useAuth } from '../hooks/useAuth'
import { destinoSeguro } from '../contexts/AuthContext'
import { LoadingButton } from '../components/LoadingButton'
import { AuthHelp, AuthShell } from '../components/AuthShell'
import { GoogleSignIn } from '../components/GoogleSignIn'
import { CodeLogin } from '../components/CodeLogin'
import { PasswordInput } from '../components/ui/password-input'

// Esqueci a senha (refeito em 26/12/2026): em vez de um link por e-mail para
// inventar outra senha, o cliente entra -- com Google ou com um codigo de 6
// numeros. Senha nova virou opcional, depois de ja estar dentro.

export default function ForgotPassword() {
  const location = useLocation()
  const navigate = useNavigate()
  const { applySession, enterWithSession } = useAuth()
  const from = (location.state as { identifier?: string; redirect?: string } | null) || {}
  const [passwordToken, setPasswordToken] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const entered = (session: LoginCodeSession) => {
    applySession(session.access_token, session.user)
    window.dispatchEvent(new Event('auth:changed'))
    setPasswordToken(session.passwordToken)
  }

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (password.length < 6) return setError('A senha precisa ter pelo menos 6 caracteres.')
    if (!passwordToken) return
    setBusy(true)
    try {
      const { data } = await authAPI.resetPassword(passwordToken, password)
      // Trocar a senha encerra as sessoes antigas: a resposta traz a nova.
      if (data.access_token && data.user) enterWithSession(data.access_token, data.user, from.redirect)
    } catch (err) {
      setError(getApiErrorMessage(err, 'Não foi possível salvar a senha. Você continua dentro da sua conta.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell backTo="/entrar">
      <div className="rounded-3xl bg-white p-5 shadow-[0_1px_3px_rgba(35,31,32,0.06)] ring-1 ring-[#E8D7B0]/70 sm:p-8">
        {passwordToken ? (
          <>
            <h1 className="flex items-center gap-2 text-2xl font-bold leading-tight text-[#231F20]">
              <CheckCircle2 size={26} className="shrink-0 text-emerald-700" aria-hidden="true" /> Pronto, você entrou!
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5d4f33]">
              Quer criar uma senha nova? É opcional: da próxima vez, dá para entrar de novo com o código.
            </p>
            <form className="mt-5 space-y-4" onSubmit={savePassword} noValidate>
              {error && (
                <p className="rounded-xl border border-red-100 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800" role="alert">
                  {error}
                </p>
              )}
              <div>
                <label htmlFor="new-password" className="mb-1.5 block text-sm font-semibold text-[#231F20]">
                  Senha nova (pelo menos 6 caracteres)
                </label>
                <PasswordInput id="new-password" autoComplete="new-password" enterKeyHint="done" className="h-12 rounded-xl bg-white px-4 text-base" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <LoadingButton type="submit" isLoading={busy} loadingText="Salvando..." className="h-12 w-full rounded-xl text-[15px]">
                Salvar senha
              </LoadingButton>
            </form>
            <button type="button" onClick={() => navigate(destinoSeguro(from.redirect), { replace: true })} className="mt-2 h-11 w-full rounded-xl text-sm font-bold text-[#5D082A] hover:bg-[#F8F4EA]">
              Agora não, continuar
            </button>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-bold leading-tight text-[#231F20]">Entrar sem a senha</h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5d4f33]">Esqueceu a senha ou comprou aqui sem criar uma? Entre de um jeito mais fácil.</p>
            <GoogleSignIn onLoggedIn={(token, user) => enterWithSession(token, user, from.redirect)} />
            <div className="mt-5">
              <CodeLogin initialIdentifier={from.identifier} onLoggedIn={entered} />
            </div>
            <Link to={from.redirect ? `/entrar?redirect=${encodeURIComponent(from.redirect)}` : '/entrar'} className="mt-3 flex h-11 items-center justify-center rounded-xl text-sm font-bold text-[#5D082A] hover:bg-[#F8F4EA]">
              Lembrei a senha
            </Link>
          </>
        )}
      </div>
      <div className="mt-6">
        <AuthHelp />
      </div>
    </AuthShell>
  )
}
