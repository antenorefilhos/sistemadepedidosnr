import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import type { PickerPerson } from '../services/api'
import { Modal } from './PickingShared'

/** "Quem vai separar?" (30/12/2026). Os nomes sao cadastrados no admin, em Separacao. */
export function IdentifyModal({ people, currentId, started, busy, onPick, onClose }: {
  people: PickerPerson[]
  currentId?: string | null
  started: boolean
  busy: boolean
  onPick: (person: PickerPerson) => void
  onClose: () => void
}) {
  const [picked, setPicked] = useState<string | null>(null)
  return (
    <Modal onClose={onClose}>
      <h2 className="text-lg font-semibold text-gray-900">{started ? 'Quem está separando?' : 'Quem vai separar?'}</h2>
      <p className="mb-4 mt-0.5 text-sm text-gray-600">{started ? 'O pedido fica no nome de quem você tocar.' : 'Toque no seu nome para começar.'}</p>
      <div className="grid max-h-[55vh] grid-cols-2 gap-2 overflow-y-auto">
        {people.map((person) => (
          <button
            key={person.id}
            onClick={() => { setPicked(person.id); onPick(person) }}
            disabled={busy}
            className={`flex min-h-[56px] items-center justify-center rounded-xl border px-3 text-center text-base font-semibold active:bg-gray-100 disabled:opacity-60 ${person.id === currentId ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-gray-200 bg-white text-gray-900'}`}
          >
            {busy && picked === person.id ? <Loader2 size={18} className="animate-spin" /> : person.name}
          </button>
        ))}
      </div>
      <button onClick={onClose} disabled={busy} className="mt-3 h-12 w-full rounded-xl font-medium text-gray-600 active:bg-gray-100">
        Voltar
      </button>
    </Modal>
  )
}
