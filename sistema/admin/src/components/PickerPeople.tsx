import { useState, type FormEvent } from 'react'
import { Check, Eye, EyeOff, Pencil, Plus, Trash2, X } from 'lucide-react'
import { getApiErrorMessage, pickerPeopleAPI, type PickerPerson } from '../services/api'

/** Cadastro de quem separa: incluir, renomear, ocultar do app e apagar (30/12/2026). */
export function PickerPeople({ people, onChanged }: { people: PickerPerson[]; onChanged: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string; code: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const run = async (action: () => Promise<{ data?: { notice?: string | null } }>) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await action()
      setNotice(res.data?.notice || '')
      await onChanged()
      return true
    } catch (e) {
      setError(getApiErrorMessage(e, 'Não foi possível salvar.'))
      return false
    } finally {
      setBusy(false)
    }
  }
  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (name.trim() && (await run(() => pickerPeopleAPI.create(name)))) setName('')
  }
  const rename = async (e: FormEvent) => {
    e.preventDefault()
    if (editing?.name.trim() && (await run(() => pickerPeopleAPI.update(editing.id, { name: editing.name, erpCode: Number(editing.code) || null })))) setEditing(null)
  }

  const icon = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40'
  const field = 'h-10 min-w-0 rounded-xl border border-black/[0.08] bg-white px-3 text-sm text-gray-900 outline-none focus:border-gray-400'
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">Ao iniciar um pedido, o app pergunta quem vai separar e mostra estes nomes. {people.some((p) => p.active) ? '' : 'Sem nenhum nome, o app não pergunta nada.'} Quem é incluído aqui também vira vendedor no Solidcon, e o nome vai no pedido.</p>
      <form onSubmit={add} className="mb-3 flex max-w-md gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Nome do separador" placeholder="Nome do separador" className={`${field} flex-1`} />
        <button type="submit" disabled={busy || !name.trim()} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gray-900 px-4 text-sm text-white disabled:opacity-40">
          <Plus size={15} /> Incluir
        </button>
      </form>
      {error && <p role="alert" className="mb-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{notice}</p>}
      <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
        {people.map((p) => (
          <li key={p.id} className="flex min-h-[52px] items-center border-b border-black/[0.05]">
            {editing?.id === p.id ? (
              <form onSubmit={rename} className="flex min-w-0 flex-1 items-center gap-1">
                <input autoFocus value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} maxLength={40} aria-label="Nome" className={`${field} flex-1`} />
                <input value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value.replace(/\D/g, '') })} onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} inputMode="numeric" maxLength={6} placeholder="Código" title="Código de vendedor no Solidcon" aria-label="Código de vendedor no Solidcon" className={`${field} w-20 shrink-0`} />
                <button type="submit" disabled={busy || !editing.name.trim()} aria-label="Salvar" className={icon}><Check size={16} /></button>
                <button type="button" onClick={() => setEditing(null)} aria-label="Desistir" className={icon}><X size={16} /></button>
              </form>
            ) : (
              <>
                <span className={`min-w-0 flex-1 truncate text-sm ${p.active ? 'text-gray-900' : 'text-gray-500'}`}>
                  {p.name}{p.erpCode && <span className="ml-2 text-xs tabular-nums text-gray-500">vendedor {p.erpCode}</span>}
                  {!p.erpCode && p.active && (
                    <button type="button" disabled={busy} onClick={() => run(() => pickerPeopleAPI.createSeller(p.id))} className="ml-1 rounded-lg px-1.5 py-2 text-xs text-gray-700 underline underline-offset-2 hover:text-gray-900 disabled:opacity-40">Criar no Solidcon</button>
                  )}
                  {!p.active && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-600">oculto</span>}
                </span>
                <button type="button" disabled={busy} onClick={() => setEditing({ id: p.id, name: p.name, code: p.erpCode ? String(p.erpCode) : '' })} aria-label={`Editar ${p.name}`} title="Editar" className={icon}><Pencil size={15} /></button>
                <button type="button" disabled={busy} onClick={() => run(() => pickerPeopleAPI.update(p.id, { active: !p.active }))} aria-label={p.active ? `Ocultar ${p.name} do app` : `Mostrar ${p.name} no app`} title={p.active ? 'Ocultar do app' : 'Mostrar no app'} className={icon}>
                  {p.active ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => window.confirm(`Apagar "${p.name}"? Os pedidos que já separou continuam com o nome.`) && run(() => pickerPeopleAPI.remove(p.id))}
                  aria-label={`Apagar ${p.name}`}
                  title="Apagar"
                  className={`${icon} hover:text-rose-700`}
                >
                  <Trash2 size={15} />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
