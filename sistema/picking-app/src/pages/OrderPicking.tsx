import { useState, useEffect, useCallback, useRef } from 'react'
import { ArrowLeft, Check, ClipboardList, Loader2, MapPin, MessageCircle, Package, Plus, User } from 'lucide-react'
import { pickerApi, PickerPerson, PickingTask, PickingTaskItem, Order } from '../services/api'
import { previewTask } from '../utils/previewTask'
import { scheduleInfo } from '../utils/schedule'
import { getOrderPdvCode, hasPdvCode } from '../utils/orderCode'
import { addressLines, deliveryLabel, paymentLabel } from '../utils/orderInfo'
import { qtd, qtdInput } from '../utils/quantity'
import { brl, orderAdjustment, signedBrl } from '../utils/orderAdjustment'
import { AdjustmentSummary } from '../components/AdjustmentSummary'
import { SubstitutionPanel, minutesLeft, suggestionsOf, useMinuteTicker } from '../components/SubstitutionPanel'
import toast from 'react-hot-toast'
import BarcodeScanner from '../components/BarcodeScanner'
import { Modal, ItemCard, DoneItemCard, isWeighed } from '../components/PickingShared'
import { WeightConfirmModal } from '../components/WeightConfirmModal'
import { weightShort } from '../utils/weight'
import { ManualConfirmModal } from '../components/ManualConfirmModal'
import { AddItemScreen } from '../components/AddItemScreen'
import { ReviewScreen } from '../components/ReviewScreen'
import { IdentifyModal } from '../components/IdentifyModal'

// Motivo de nao ter tarefa de separacao quando o pedido nao e elegivel (ver
// ensureTaskForOrder no backend). Sem isso, um pedido cancelado ou ja
// finalizado cai no mesmo "Nenhum item para separar" de um pedido com
// carrinho vazio de verdade -- o separador nao sabe se e um erro ou se o
// pedido so nao chegou a essa etapa.
const ORDER_NOT_PICKABLE_LABEL: Record<string, string> = {
  CANCELLED: 'Este pedido foi cancelado.',
  COMPLETED: 'Este pedido já foi concluído.',
  REFUNDED: 'Este pedido foi estornado.',
}

// Depois do caixa a separacao fica travada (29/09/2026): antes so
// READY_FOR_CHECKOUT contava como "enviado", e o pedido faturado ou ja entregue
// voltava a mostrar "Revisar e enviar".
const PAST_CASHIER_LABEL: Record<string, string> = {
  READY_FOR_CHECKOUT: 'Enviado ao caixa',
  READY_FOR_DELIVERY: 'Faturado · pronto para entrega',
  READY_FOR_PICKUP: 'Faturado · pronto para retirada',
  OUT_FOR_DELIVERY: 'Saiu para entrega',
  DELIVERED: 'Entregue',
  COMPLETED: 'Concluído',
  PARTIALLY_CANCELLED: 'Concluído com cortes',
  CANCELLED: 'Cancelado',
  REFUNDED: 'Estornado',
}

// Ultimo passo depois do caixa, o mesmo botao principal do admin.
const FINISH_NEXT: Record<string, { label: string; confirm: string; done: string }> = {
  READY_FOR_DELIVERY: { label: 'Marcar como entregue', confirm: 'Confirma que o pedido foi entregue ao cliente?', done: 'Pedido entregue' },
  OUT_FOR_DELIVERY: { label: 'Marcar como entregue', confirm: 'Confirma que o pedido foi entregue ao cliente?', done: 'Pedido entregue' },
  READY_FOR_PICKUP: { label: 'Concluir pedido', confirm: 'Confirma que o cliente retirou o pedido?', done: 'Pedido concluído' },
  DELIVERED: { label: 'Concluir pedido', confirm: 'Concluir o pedido? Ele sai da lista de pedidos em andamento.', done: 'Pedido concluído' },
}

type ConfirmMode = null | 'scan' | 'ean' | 'manual'

interface ConfirmState {
  mode: ConfirmMode
  itemId: string | null
  taskItemId: string | null
  ean: string
}

export default function OrderPicking({ orderId, onBack }: { orderId: string; onBack: () => void }) {
  const [task, setTask] = useState<PickingTask | null>(null)
  const [order, setOrder] = useState<Order | null>(null)
  // Quem esta separando (30/12/2026): a conta do app e uma so para a equipe.
  // `then` continua o que o separador tinha tocado antes de dizer o nome.
  const [people, setPeople] = useState<PickerPerson[]>([])
  const [identify, setIdentify] = useState<{ then?: (task: PickingTask) => void } | null>(null)
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmState>({ mode: null, itemId: null, taskItemId: null, ean: '' })
  const [adjustQty, setAdjustQty] = useState<number>(0)
  // Texto exibido no input, separado do numero validado (adjustQty). Sem
  // isso, apagar o campo pra digitar um peso novo forcava de volta pro
  // minimo (0,01) a cada tecla apagada -- Number('') || minValue cai no
  // minValue no instante em que o campo fica vazio, antes do usuario
  // conseguir digitar o valor certo.
  const [adjustQtyText, setAdjustQtyText] = useState<string>('0')
  // Peso do item de balanca (08/10/2026): pedido, leitura da etiqueta e confirmacao.
  const [weightFor, setWeightFor] = useState<{ taskItemId: string; prefillKg?: number | null; barcode?: string; method: 'CAMERA' | 'TYPED' | 'MANUAL' } | null>(null)
  const [addItemModal, setAddItemModal] = useState(false)
  const [addItemScanner, setAddItemScanner] = useState(false)
  const [productSearch, setProductSearch] = useState('')
  const [productResults, setProductResults] = useState<Array<{ id: string; name: string; ean: string | null; price: number; promotionalPrice: number | null; unit: string | null }>>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [addQty, setAddQty] = useState(1)
  const [expandedItem, setExpandedItem] = useState<string | null>(null)
  const [reviewMode, setReviewMode] = useState(false)
  const [deliveryInstructions, setDeliveryInstructions] = useState('')
  const [sendConfirm, setSendConfirm] = useState(false)
  const [takeoverConfirm, setTakeoverConfirm] = useState(false)
  // Troca sugerida: item em falta para o qual o separador esta escolhendo o produto.
  const [suggestFor, setSuggestFor] = useState<string | null>(null)
  const [lastScan, setLastScan] = useState<string | null>(null)
  const now = useMinuteTicker()
  const eanInputRef = useRef<HTMLInputElement>(null)
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const searchRequestSeq = useRef(0)

  const fetchData = useCallback(async () => {
    try {
      const { data } = await pickerApi.viewOrder(orderId)
      setOrder(data.order)
      setTask(data.task ?? previewTask(data.order))
      setPeople(data.people || [])
    } catch {
      toast.error('Erro ao carregar pedido')
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => { fetchData() }, [fetchData])

  // JON-57: timer de debounce da busca de produtos nao era limpo no unmount
  // -- desmontar a pagina antes dos 300ms disparava a busca de qualquer jeito.
  useEffect(() => () => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
  }, [])

  useEffect(() => {
    if (confirm.mode === 'ean') {
      setTimeout(() => eanInputRef.current?.focus(), 100)
    }
  }, [confirm.mode])

  // Esperando o cliente (08/10/2026): ele pode responder pelo site, em Minha
  // conta. A tela se atualiza sozinha para o separador ver a resposta.
  const waitingCount = order ? suggestionsOf(order).waiting.length : 0
  const taskId = task?.id
  const busyRef = useRef(false)
  busyRef.current = actionLoading
  useEffect(() => {
    if (!waitingCount || !taskId) return
    const timer = window.setInterval(async () => {
      if (busyRef.current) return
      try {
        const { data } = await pickerApi.getTask(taskId)
        if (busyRef.current) return
        const answered = data.order ? waitingCount - suggestionsOf(data.order).waiting.length : 0
        setTask(data)
        setOrder(data.order || null)
        if (answered > 0) toast.success('O cliente respondeu pelo site', { duration: 5000 })
      } catch { /* tenta de novo na proxima volta */ }
    }, 10000)
    return () => window.clearInterval(timer)
  }, [waitingCount, taskId])

  // Ajuste ainda nao chegou ao ERP (28/12/2026): a API tenta a cada minuto, e a
  // tela acompanha para o separador saber a hora de liberar o caixa.
  // O desconto nunca passa do valor dos produtos (mesma regra do servidor).
  const pdvDiscount = Math.min(Number(order?.discount || 0), Number(order?.subtotal || 0))
  const waitingErp = order?.status === 'READY_FOR_CHECKOUT' && order.erpItemsSync === 'PENDING'
  useEffect(() => {
    if (!waitingErp) return
    const timer = window.setInterval(async () => {
      try {
        const { data } = await pickerApi.viewOrder(orderId)
        setOrder(data.order)
        if (data.order.erpItemsSync === 'SENT') toast.success('O ajuste chegou ao caixa', { duration: 5000 })
      } catch { /* tenta de novo na proxima volta */ }
    }, 10000)
    return () => window.clearInterval(timer)
  }, [waitingErp, orderId])

  // Abrir e so olhar: a separacao comeca aqui, na primeira acao em um item.
  // Repetir e seguro -- a API devolve a tarefa que ja existe.
  const beginPicking = async (taskItem: PickingTaskItem): Promise<{ taskId: string; itemId: string }> => {
    if (task?.id) return { taskId: task.id, itemId: taskItem.id }
    const { data } = await pickerApi.startOrderPicking(orderId)
    const real = data.items.find((i) => i.orderItemId === taskItem.orderItemId)
    if (!real) throw new Error('Item fora da separacao')
    return { taskId: data.id, itemId: real.id }
  }

  /** Com nomes cadastrados, nada comeca sem saber quem separa. */
  const withPicker = (then: (task: PickingTask) => void) => {
    if (!task) return
    if (people.length > 0 && !task.pickerPersonId) setIdentify({ then })
    else then(task)
  }

  const onItem = (taskItem: PickingTaskItem, run: (item: PickingTaskItem) => void) =>
    withPicker((current) => {
      // Ao iniciar, a lista de previa vira a tarefa de verdade, com outros ids.
      const real = current.items.find((i) => i.orderItemId === taskItem.orderItemId)
      if (real) run(real)
    })

  const startPicking = async (person?: PickerPerson) => {
    setActionLoading(true)
    try {
      const { data } = await pickerApi.startOrderPicking(orderId, person?.id)
      setTask(data)
      setOrder(data.order || null)
      const then = identify?.then
      setIdentify(null)
      if (then) then(data)
      else toast.success(person ? `Separação com ${person.name}` : 'Separação iniciada')
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Não foi possível iniciar a separação')
    } finally {
      setActionLoading(false)
    }
  }

  const refreshTask = async (id = task?.id) => {
    if (!id) return
    try {
      const { data } = await pickerApi.getTask(id)
      setTask(data)
      setOrder(data.order || null)
    } catch { /* keep current */ }
  }

  // Pedido preso a outro separador (ex.: aberto no admin e abandonado): sem
  // isso o app so recusava cada acao com "sendo separado por outro membro".
  const currentUser = (() => {
    try { return JSON.parse(localStorage.getItem('picker_user') || 'null') as { id?: string; role?: string } | null } catch { return null }
  })()
  const lockedByOther = Boolean(
    task && task.assignedToId && currentUser?.id && task.assignedToId !== currentUser.id &&
    currentUser.role !== 'admin' && ['IN_PROGRESS', 'WAITING_SUBSTITUTION'].includes(task.status),
  )

  const handleTakeover = async () => {
    if (!task) return
    setActionLoading(true)
    try {
      await pickerApi.claimTask(task.id)
      await refreshTask()
      setTakeoverConfirm(false)
      toast.success('Separação assumida')
      // Outra pessoa assumiu: o nome de quem separa muda junto.
      if (people.length > 0) setIdentify({})
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Erro ao assumir')
    } finally {
      setActionLoading(false)
    }
  }

  const getProductForTaskItem = (taskItem: PickingTaskItem) => {
    const orderItem = order?.items?.find(i => i.id === taskItem.orderItemId)
    return orderItem?.product
  }

  const getOrderItemForTaskItem = (taskItem: PickingTaskItem) => {
    return order?.items?.find(i => i.id === taskItem.orderItemId)
  }

  const isWeightedProduct = (product?: { unit?: string | null; isFractional?: boolean | null } | null) => {
    return Boolean(product?.isFractional) || ['kg', 'quilo', 'g'].includes(String(product?.unit || '').toLowerCase())
  }

  // Etiqueta impressa na balanca da loja usa o padrao GS1 de "prefixo 2":
  // 2 + 5 digitos de codigo interno + 5 digitos de peso em gramas + digito
  // verificador (13 digitos) -- nunca bate com o EAN de catalogo fixo do
  // produto, que era o unico formato aceito antes. Decodifica pra validar
  // pelo codigo interno (sufixo do EAN cadastrado) e usar o peso real pesado
  // em vez de assumir que bateu com o peso pedido.
  // ponytail: layout assumido (peso em gramas nos digitos 7-11) -- confirmar
  // contra etiqueta real da balanca da loja; se divergir, so ajustar os
  // indices do slice abaixo.
  const decodeScaleBarcode = (barcode: string): { code: string; weightKg: number } | null => {
    if (!/^2\d{12}$/.test(barcode)) return null
    const code = barcode.slice(1, 6)
    const weightGrams = Number(barcode.slice(6, 11))
    if (!Number.isFinite(weightGrams) || weightGrams <= 0) return null
    return { code, weightKg: weightGrams / 1000 }
  }

  const handleScan = (taskItem: PickingTaskItem) => {
    setConfirm({ mode: 'scan', itemId: null, taskItemId: taskItem.id, ean: '' })
  }

  const handleEanMode = (taskItem: PickingTaskItem) => {
    setConfirm({ mode: 'ean', itemId: null, taskItemId: taskItem.id, ean: '' })
  }

  const handleManualMode = (taskItem: PickingTaskItem) => {
    if (isWeighed(getProductForTaskItem(taskItem))) {
      setWeightFor({ taskItemId: taskItem.id, method: 'MANUAL' })
      return
    }
    const orderItem = getOrderItemForTaskItem(taskItem)
    const inicial = Number(orderItem?.requestedQuantity ?? orderItem?.quantity ?? 1)
    setAdjustQty(inicial)
    setAdjustQtyText(qtdInput(inicial))
    setConfirm({ mode: 'manual', itemId: null, taskItemId: taskItem.id, ean: '' })
  }

  // Aceita digito por digito enquanto o campo esta vazio ou incompleto (ex.:
  // "1," no meio da digitacao de "1,25") sem forcar nenhum valor default --
  // so atualiza o numero validado (adjustQty) quando o texto ja parseia pra
  // um numero de verdade. O valor exibido aceita virgula OU ponto.
  const handleAdjustQtyTextChange = (raw: string) => {
    let sanitized = raw.replace(/[^\d.,]/g, '')
    const partes = sanitized.split(/[.,]/)
    if (partes.length > 2) {
      const separador = sanitized.includes(',') ? ',' : '.'
      sanitized = partes[0] + separador + partes.slice(1).join('')
    }
    setAdjustQtyText(sanitized)

    const normalizado = sanitized.replace(',', '.')
    if (normalizado !== '' && normalizado !== '.' && !normalizado.endsWith('.') && !Number.isNaN(Number(normalizado))) {
      setAdjustQty(Number(normalizado))
    }
  }

  // Ao sair do campo (ou confirmar), aplica o minimo -- so aqui, nunca
  // durante a digitacao, senao volta o bug de nao deixar apagar.
  const handleAdjustQtyBlur = (minValue: number) => {
    const normalizado = adjustQtyText.replace(',', '.')
    const parsed = Number(normalizado)
    const valido = Number.isFinite(parsed) && parsed > 0 ? Math.max(minValue, parsed) : minValue
    const arredondado = Number(valido.toFixed(3))
    setAdjustQty(arredondado)
    setAdjustQtyText(qtdInput(arredondado))
  }

  const handleBarcodeResult = async (barcode: string) => {
    if (!task || !confirm.taskItemId) return
    const taskItem = task.items.find(i => i.id === confirm.taskItemId)
    if (!taskItem) return
    const product = getProductForTaskItem(taskItem)
    const orderItem = getOrderItemForTaskItem(taskItem)

    const scaleDecoded = isWeightedProduct(product) ? decodeScaleBarcode(barcode) : null
    const eanMatches = !product?.ean || barcode === product.ean || (scaleDecoded && product.ean.endsWith(scaleDecoded.code))

    if (!eanMatches) {
      toast.error(`EAN ${barcode} não corresponde ao produto (${product?.ean})`)
      setConfirm({ mode: null, itemId: null, taskItemId: null, ean: '' })
      return
    }

    // Item de balanca: o peso e confirmado pelo separador, mesmo lendo a
    // etiqueta -- o codigo de barras pode trazer o peso ou o preco, conforme a
    // balanca; a tela mostra o que leu e ele confere com o numero impresso.
    if (isWeighed(product)) {
      setConfirm({ mode: null, itemId: null, taskItemId: null, ean: '' })
      setWeightFor({ taskItemId: taskItem.id, prefillKg: scaleDecoded?.weightKg ?? null, barcode, method: confirm.mode === 'ean' ? 'TYPED' : 'CAMERA' })
      return
    }

    setActionLoading(true)
    try {
      const qty = Number(orderItem?.requestedQuantity ?? orderItem?.quantity ?? 1)
      const finalWeight = scaleDecoded ? scaleDecoded.weightKg : qty
      const { taskId: startedId, itemId } = await beginPicking(taskItem)
      const { data } = await pickerApi.pickItem(startedId, itemId, {
        quantity: qty,
        barcode,
        // A camera e o campo digitado chegam aqui; o modo aberto diz qual foi.
        method: confirm.mode === 'ean' ? 'TYPED' : 'CAMERA',
        ...(isWeightedProduct(product) ? { finalWeight } : {}),
      })
      setTask(data)
      setOrder(data.order || null)
      toast.success('Item separado')
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Erro ao separar')
    } finally {
      setActionLoading(false)
      setConfirm({ mode: null, itemId: null, taskItemId: null, ean: '' })
    }
  }

  const handleEanSubmit = () => {
    if (confirm.ean.trim()) handleBarcodeResult(confirm.ean.trim())
  }

  const handleManualConfirm = async () => {
    if (!task || !confirm.taskItemId) return
    const taskItem = task.items.find(i => i.id === confirm.taskItemId)
    if (!taskItem) return
    const product = getProductForTaskItem(taskItem)
    const orderItem = getOrderItemForTaskItem(taskItem)
    const requested = Number(orderItem?.requestedQuantity ?? orderItem?.quantity ?? 1)

    setActionLoading(true)
    try {
      const isAdjusted = adjustQty !== requested
      const { taskId: startedId, itemId } = await beginPicking(taskItem)
      const { data } = await pickerApi.pickItem(startedId, itemId, {
        quantity: adjustQty,
        method: 'MANUAL',
        notes: isAdjusted ? `Quantidade corrigida: ${qtd(adjustQty)} de ${qtd(requested)}` : 'Marcação manual',
        ...(isWeightedProduct(product) ? { finalWeight: adjustQty } : {}),
      })
      setTask(data)
      setOrder(data.order || null)
      toast.success(isAdjusted ? `Item separado (${qtd(adjustQty)} de ${qtd(requested)})` : 'Item separado')
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Erro ao separar')
    } finally {
      setActionLoading(false)
      setConfirm({ mode: null, itemId: null, taskItemId: null, ean: '' })
    }
  }

  const handleWeightConfirm = async (kg: number) => {
    if (!task || !weightFor) return
    const taskItem = task.items.find((i) => i.id === weightFor.taskItemId)
    if (!taskItem) return
    setActionLoading(true)
    try {
      const { taskId: startedId, itemId } = await beginPicking(taskItem)
      const { data } = await pickerApi.pickItem(startedId, itemId, {
        quantity: kg,
        finalWeight: kg,
        method: weightFor.method,
        ...(weightFor.barcode ? { barcode: weightFor.barcode } : {}),
      })
      setTask(data)
      setOrder(data.order || null)
      toast.success(`Separado: ${weightShort(kg)}`)
      setWeightFor(null)
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Erro ao separar')
    } finally {
      setActionLoading(false)
    }
  }

  // Faltante em um toque (08/10/2026): antes pedia o motivo por escrito.
  // Devolve o item ja na tarefa de verdade (a troca sugerida precisa do id dele).
  const markMissing = async (taskItem: PickingTaskItem): Promise<PickingTaskItem | null> => {
    if (!task) return null
    setActionLoading(true)
    try {
      const { taskId: startedId, itemId } = await beginPicking(taskItem)
      await pickerApi.markMissing(startedId, itemId, { reason: 'Produto em falta' })
      await refreshTask(startedId)
      return { ...taskItem, id: itemId }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Erro ao marcar faltante')
      return null
    } finally {
      setActionLoading(false)
    }
  }

  const handleMissingDirect = async (taskItem: PickingTaskItem) => {
    if (await markMissing(taskItem)) toast.success('Marcado como faltante')
  }

  // Substituir: o item fica em falta e a busca do substituto ja abre.
  const handleSubstituteStart = async (taskItem: PickingTaskItem) => {
    const marked = await markMissing(taskItem)
    if (marked) openSuggest(marked)
  }

  const handleResetItem = async (taskItemId: string) => {
    if (!task) return
    setActionLoading(true)
    try {
      const { data } = await pickerApi.resetItem(task.id, taskItemId)
      setTask(data)
      setOrder(data.order || null)
      toast.success('Item reaberto para correção')
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Erro ao desfazer')
    } finally {
      setActionLoading(false)
    }
  }

  const handleRemoveItem = async (taskItemId: string) => {
    if (!task) return
    setActionLoading(true)
    try {
      const { data } = await pickerApi.removeItem(task.id, taskItemId)
      setTask(data)
      setOrder(data.order || null)
      toast.success('Item removido')
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Erro ao remover')
    } finally {
      setActionLoading(false)
    }
  }

  const handleSearchProducts = (q: string) => {
    setProductSearch(q)
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    // JON-57 (Auditoria 360, Medium): seq so avancava quando o timer
    // disparava -- limpar o campo com uma busca em voo nao invalidava a seq,
    // entao a resposta antiga ainda passava na checagem e repunha produtos
    // numa lista que deveria estar vazia. Avancar aqui, antes de qualquer
    // ramo (incluindo o curto), garante que toda resposta pendente perca a
    // corrida contra a proxima interacao do usuario.
    const seq = ++searchRequestSeq.current

    if (q.trim().length < 2) {
      setProductResults([])
      setSearchLoading(false)
      return
    }

    setSearchLoading(true)
    searchDebounceRef.current = setTimeout(async () => {
      try {
        const { data } = await pickerApi.searchProducts(q)
        if (seq !== searchRequestSeq.current) return // resposta antiga, ignorar
        setProductResults(data)
      } catch (err: any) {
        if (seq !== searchRequestSeq.current) return
        setProductResults([])
        toast.error(err.response?.data?.message || 'Erro ao buscar produtos')
      } finally {
        if (seq === searchRequestSeq.current) setSearchLoading(false)
      }
    }, 300)
  }

  const handleAddItem = async (productId: string, weightKg?: number) => {
    if (!order) return
    setActionLoading(true)
    try {
      if (!task?.id) await pickerApi.startOrderPicking(order.id)
      const { data } = await pickerApi.addItemToOrder(order.id, { productId, quantity: weightKg ?? addQty })
      setTask(data)
      setOrder(data.order || null)
      toast.success('Item incluido no pedido')
      setAddItemModal(false)
      setProductSearch('')
      setProductResults([])
      setAddQty(1)
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Erro ao incluir')
    } finally {
      setActionLoading(false)
    }
  }

  // ---- Troca sugerida (08/10/2026) ----
  const applyTask = (data: PickingTask) => {
    setTask(data)
    setOrder(data.order || null)
  }

  const suggestionForItem = (orderItemId: string) => {
    const list = (order?.substitutionSuggestions || []).filter((s) => s.orderItemId === orderItemId && s.status !== 'CANCELLED')
    return list.length ? list[list.length - 1] : null
  }

  const openSuggest = (taskItem: PickingTaskItem) => {
    const orderItem = getOrderItemForTaskItem(taskItem)
    setAddQty(Math.max(1, Math.round(Number(orderItem?.requestedQuantity ?? orderItem?.quantity ?? 1))))
    setLastScan(null)
    setSuggestFor(taskItem.id)
  }

  const closeSuggest = () => {
    setSuggestFor(null)
    setProductSearch('')
    setProductResults([])
    setAddQty(1)
    setLastScan(null)
  }

  const handleSuggest = async (productId: string, weightKg?: number) => {
    if (!task || !suggestFor) return
    const product = productResults.find((p) => p.id === productId)
    const scanned = Boolean(lastScan && product?.ean === lastScan)
    setActionLoading(true)
    try {
      const { data } = await pickerApi.suggestSubstitution(task.id, suggestFor, {
        productId,
        quantity: weightKg ?? addQty,
        ...(scanned ? { method: 'CAMERA' as const, barcode: lastScan! } : {}),
      })
      applyTask(data)
      toast.success('Troca sugerida. Envie ao cliente quando terminar.')
      closeSuggest()
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Não foi possível sugerir a troca')
    } finally {
      setActionLoading(false)
    }
  }

  const runSuggestion = async (fn: () => Promise<{ data: PickingTask }>, done?: string) => {
    setActionLoading(true)
    try {
      const { data } = await fn()
      applyTask(data)
      if (done) toast.success(done)
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Não foi possível concluir')
    } finally {
      setActionLoading(false)
    }
  }

  const handleSendSuggestions = async () => {
    if (!order) return
    setActionLoading(true)
    try {
      const { data } = await pickerApi.sendSuggestions(order.id)
      applyTask(data.task)
      // Abre o WhatsApp do aparelho (o da loja) com a mensagem pronta.
      window.open(data.whatsappUrl, '_blank', 'noopener')
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Não foi possível montar a mensagem')
    } finally {
      setActionLoading(false)
    }
  }

  const handleDecideAll = async (accept: boolean) => {
    if (!order) return
    const waiting = suggestionsOf(order).waiting
    setActionLoading(true)
    try {
      let last: PickingTask | null = null
      for (const s of waiting) last = (await pickerApi.decideSuggestion(s.id, accept)).data
      if (last) applyTask(last)
      toast.success(accept ? 'Trocas aceitas' : 'Seguimos sem as trocas')
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Não foi possível registrar a resposta')
      await refreshTask()
    } finally {
      setActionLoading(false)
    }
  }

  // Enquanto o entregador nao usa o app dele, quem separa finaliza o pedido (03/10/2026).
  const handleFinishOrder = async () => {
    if (!finishNext || !window.confirm(finishNext.confirm)) return
    setActionLoading(true)
    try {
      await pickerApi.finishOrder(orderId)
      toast.success(finishNext.done)
      await fetchData()
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Não foi possível finalizar o pedido')
    } finally {
      setActionLoading(false)
    }
  }

  const handleSendToCashier = async () => {
    setActionLoading(true)
    try {
      const { data } = await pickerApi.sendToCashier(orderId, {
        deliveryInstructions: deliveryInstructions.trim() || undefined,
      })
      setOrder(data)
      if (task) setTask({ ...task, status: 'COMPLETED' })
      if (data.erpItemsSync === 'PENDING') toast.error('Pedido enviado, mas o ajuste ainda não chegou ao caixa', { duration: 6000 })
      else toast.success('Pedido enviado ao caixa')
      setSendConfirm(false)
      setReviewMode(false)
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Erro ao enviar')
    } finally {
      setActionLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 size={32} className="animate-spin text-brand-500" />
      </div>
    )
  }

  if (!order) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3">
        <p className="text-gray-500">Pedido não encontrado</p>
        <button onClick={onBack} className="text-brand-500 font-medium">Voltar</button>
      </div>
    )
  }

  const taskItems = task?.items || []
  const pending = taskItems.filter(i => i.status === 'PENDING')
  const done = taskItems.filter(i => ['PICKED', 'MISSING', 'SUBSTITUTED', 'CANCELLED'].includes(i.status))
  const allDone = taskItems.length > 0 && pending.length === 0
  const isSeparated = ['CONFERENCE_PENDING', 'PACKING', 'COMPLETED'].includes(task?.status || '')
  const isSentToCashier = order.status in PAST_CASHIER_LABEL
  const canSendToCashier = (isSeparated || allDone) && !isSentToCashier
  const finishNext = FINISH_NEXT[order.status] || null
  const adjustment = orderAdjustment(order)
  const subs = suggestionsOf(order)
  const replyLeft = minutesLeft(subs.lastSent, now)
  const schedule = scheduleInfo(order.scheduledFor, new Date(), order.alertFrom)
  const address = order.fulfillmentType === 'PICKUP' ? null : addressLines(order.addressSnapshot)

  return (
    <div className="flex flex-col h-full">
      <header className="bg-brand-600 text-white px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="w-10 h-10 flex items-center justify-center rounded-xl active:bg-white/10">
            <ArrowLeft size={20} />
          </button>
          <div className="flex-1 min-w-0">
            <p className="font-semibold truncate">{order.customer?.name || 'Pedido'}</p>
            <p className="text-xs text-white/60">
              {hasPdvCode(order) ? `DAV ${getOrderPdvCode(order)}` : `#${getOrderPdvCode(order)}`} · {done.length}/{taskItems.length} itens
            </p>
            {adjustment && (
              <p className="mt-0.5 text-xs text-white/80 tabular-nums">
                Aprovado {brl(adjustment.approved)}
                {Math.abs(adjustment.diff) >= 0.01 && (
                  <>
                    {' → agora '}
                    <span className="font-semibold text-white">{brl(adjustment.final)}</span>
                    {` (${signedBrl(adjustment.diff)})`}
                  </>
                )}
              </p>
            )}
          </div>
        </div>
        {taskItems.length > 0 && (
          <div className="mt-2 h-1.5 bg-white/20 rounded-full overflow-hidden">
            <div
              className="h-full bg-white rounded-full transition-all"
              style={{ width: `${(done.length / taskItems.length) * 100}%` }}
            />
          </div>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-4 pt-3 pb-32 space-y-2">
        {lockedByOther && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800">
            <p>Em separação por <strong>{task?.assignedToName || 'outro membro da equipe'}</strong>.</p>
            <button
              onClick={() => setTakeoverConfirm(true)}
              disabled={actionLoading}
              className="mt-2 w-full h-10 rounded-xl bg-red-600 text-white font-semibold active:scale-[0.98] transition-transform disabled:opacity-60"
            >
              Assumir separação
            </button>
          </div>
        )}
        {task?.id && !lockedByOther && (task.pickerName || (people.length > 0 && !isSentToCashier)) && (
          <div className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-gray-100 bg-white px-4 py-2 text-sm">
            <User size={16} className="shrink-0 text-brand-500" />
            <span className="min-w-0 flex-1 truncate text-gray-900">
              {task.pickerName ? <>{isSentToCashier ? 'Separado por' : 'Separando'}: <strong>{task.pickerName}</strong></> : 'Quem está separando?'}
            </span>
            {!isSentToCashier && people.length > 0 && (
              <button onClick={() => setIdentify({})} disabled={actionLoading} className="-mr-2 h-10 shrink-0 rounded-lg px-3 font-semibold text-brand-600 active:bg-gray-100">
                {task.pickerName ? 'Trocar' : 'Escolher'}
              </button>
            )}
          </div>
        )}
        {schedule && (
          <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 text-sm text-blue-800">
            <strong>Agendado para {schedule.when}.</strong>
            {schedule.startAt && !isSentToCashier && <span className="block text-xs mt-0.5">Ainda é cedo: separe a partir de {schedule.startAt}.</span>}
          </div>
        )}
        <div className="bg-white border border-gray-100 rounded-xl px-4 py-3 text-sm text-gray-700">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span><strong>Pagamento:</strong> {paymentLabel(order.paymentMethod)}</span>
            <span className="text-red-600 font-semibold">{deliveryLabel(order)}</span>
          </div>
          {address && (
            <a href={address.mapsUrl} target="_blank" rel="noreferrer" className="mt-2 flex items-start gap-2 border-t border-gray-100 pt-2 active:bg-gray-50">
              <MapPin size={16} className="mt-0.5 shrink-0 text-brand-500" />
              <span className="min-w-0">
                <span className="block text-gray-900">{address.line1}</span>
                {address.line2 && <span className="block text-xs text-gray-500">{address.line2}</span>}
                {address.reference && <span className="block text-xs text-gray-500">Ref.: {address.reference}</span>}
              </span>
            </a>
          )}
        </div>
        {order.riskLevel === 'HIGH' && !order.riskReviewedAt && (
          <div role="alert" className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800">
            <strong>Ligue para o cliente antes de separar.</strong>
            {order.customer?.whatsapp && (
              <a href={`tel:+55${order.customer.whatsapp.replace(/\D/g, '').replace(/^55/, '')}`} className="ml-2 underline">ligar</a>
            )}
            {order.riskReasons?.length ? <span className="block text-xs mt-1">{order.riskReasons.join(' · ')}</span> : null}
          </div>
        )}
        {order.notes && (
          <div className="bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 text-sm text-amber-800">
            <strong>Obs:</strong> {order.notes}
          </div>
        )}

        {/* Pending items */}
        {pending.length > 0 && (
          <>
            <p className="text-xs text-gray-400 uppercase tracking-wide pt-1 pb-1">
              Pendentes ({pending.length})
            </p>
            {pending.map(item => (
              <ItemCard
                key={item.id}
                product={getProductForTaskItem(item)}
                orderItem={getOrderItemForTaskItem(item)}
                expanded={expandedItem === item.id}
                onToggle={() => setExpandedItem(expandedItem === item.id ? null : item.id)}
                onScan={() => onItem(item, handleScan)}
                onEan={() => onItem(item, handleEanMode)}
                onManual={() => onItem(item, handleManualMode)}
                onMissing={() => onItem(item, handleMissingDirect)}
                onSubstitute={() => onItem(item, handleSubstituteStart)}
                disabled={actionLoading || isSentToCashier}
              />
            ))}
          </>
        )}

        {/* Done items */}
        {done.length > 0 && (
          <>
            <p className="text-xs text-gray-400 uppercase tracking-wide pt-3 pb-1">
              Concluídos ({done.length})
            </p>
            {done.map(item => (
              <DoneItemCard
                key={item.id}
                taskItem={item}
                product={getProductForTaskItem(item)}
                orderItem={getOrderItemForTaskItem(item)}
                allItems={order.items}
                suggestion={suggestionForItem(item.orderItemId)}
                onSuggest={['MISSING', 'SUBSTITUTED'].includes(item.status) ? () => openSuggest(item) : undefined}
                onCancelSuggestion={() => {
                  const s = suggestionForItem(item.orderItemId)
                  if (s) runSuggestion(() => pickerApi.cancelSuggestion(s.id), 'Sugestão apagada')
                }}
                onDecideSuggestion={(accept) => {
                  const s = suggestionForItem(item.orderItemId)
                  if (s) runSuggestion(() => pickerApi.decideSuggestion(s.id, accept), accept ? 'Troca aceita' : 'Troca recusada')
                }}
                onReset={item.status === 'SUBSTITUTED' ? undefined : () => { if (window.confirm('Desfazer a separação deste item?')) handleResetItem(item.id) }}
                onRemove={() => { if (window.confirm('Remover este item já separado?')) handleRemoveItem(item.id) }}
                disabled={actionLoading || isSentToCashier}
              />
            ))}
          </>
        )}

        {/* Add item button */}
        {!isSentToCashier && task && (
          <button
            onClick={() => withPicker(() => setAddItemModal(true))}
            className="w-full h-12 rounded-xl border-2 border-dashed border-gray-300 text-gray-500 text-sm font-medium flex items-center justify-center gap-2 active:bg-gray-50 mt-2"
          >
            <Plus size={16} />
            Incluir Item no Pedido
          </button>
        )}

        {/* Fim da separacao (08/10/2026): avisar o cliente das trocas e o ultimo passo. */}
        {!isSentToCashier && (
          <SubstitutionPanel
            order={order}
            busy={actionLoading}
            now={now}
            onSend={handleSendSuggestions}
            onDecideAll={handleDecideAll}
            onExpire={() => runSuggestion(() => pickerApi.expireSuggestions(order.id), 'Seguimos sem as trocas')}
          />
        )}

        {/* Fim do pedido: de onde vem a diferenca entre o aprovado e o agora. */}
        {done.length > 0 && <div className="pt-2"><AdjustmentSummary order={order} /></div>}

        {taskItems.length === 0 && (
          <div className="flex flex-col items-center justify-center h-40 text-gray-400 gap-2">
            <Package size={32} />
            <p className="text-sm">
              {!task && ORDER_NOT_PICKABLE_LABEL[order.status]
                ? ORDER_NOT_PICKABLE_LABEL[order.status]
                : 'Nenhum item para separar'}
            </p>
          </div>
        )}
      </div>

      {/* Scan modal */}
      {confirm.mode === 'scan' && (
        <Modal onClose={() => setConfirm({ mode: null, itemId: null, taskItemId: null, ean: '' })}>
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Escanear Codigo</h2>
          <BarcodeScanner
            onResult={handleBarcodeResult}
            onClose={() => setConfirm({ mode: null, itemId: null, taskItemId: null, ean: '' })}
          />
        </Modal>
      )}

      {identify && (
        <IdentifyModal
          people={people}
          currentId={task?.pickerPersonId}
          started={Boolean(task?.id)}
          busy={actionLoading}
          onPick={startPicking}
          onClose={() => setIdentify(null)}
        />
      )}

      {takeoverConfirm && (
        <Modal onClose={() => setTakeoverConfirm(false)}>
          <h2 className="text-lg font-semibold text-gray-900 mb-2">Assumir separação?</h2>
          <p className="text-sm text-gray-600 mb-4">
            {task?.assignedToName || 'Outro membro da equipe'} está separando este pedido. Ao assumir, os itens já marcados continuam e só você poderá continuar.
          </p>
          <div className="flex gap-2">
            <button onClick={() => setTakeoverConfirm(false)} className="flex-1 h-11 rounded-xl border border-gray-200 text-gray-700 font-semibold">Cancelar</button>
            <button onClick={handleTakeover} disabled={actionLoading} className="flex-1 h-11 rounded-xl bg-red-600 text-white font-semibold disabled:opacity-60">
              {actionLoading ? <Loader2 size={16} className="animate-spin mx-auto" /> : 'Assumir'}
            </button>
          </div>
        </Modal>
      )}

      {/* EAN input modal */}
      {confirm.mode === 'ean' && (
        <Modal onClose={() => setConfirm({ mode: null, itemId: null, taskItemId: null, ean: '' })}>
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Digitar EAN</h2>
          <input
            ref={eanInputRef}
            type="text"
            inputMode="numeric"
            placeholder="Digite o código EAN"
            value={confirm.ean}
            onChange={(e) => setConfirm(s => ({ ...s, ean: e.target.value }))}
            onKeyDown={(e) => e.key === 'Enter' && handleEanSubmit()}
            className="w-full h-12 px-4 rounded-xl border border-gray-200 text-lg text-center tracking-widest focus:outline-none focus:border-brand-500 mb-4"
          />
          <div className="flex gap-2">
            <button
              onClick={() => setConfirm({ mode: null, itemId: null, taskItemId: null, ean: '' })}
              className="flex-1 h-12 rounded-xl border border-gray-200 text-gray-600 font-medium"
            >
              Cancelar
            </button>
            <button
              onClick={handleEanSubmit}
              disabled={!confirm.ean.trim() || actionLoading}
              className="flex-1 h-12 rounded-xl bg-brand-500 text-white font-semibold disabled:opacity-40"
            >
              {actionLoading ? <Loader2 size={18} className="animate-spin mx-auto" /> : 'Confirmar'}
            </button>
          </div>
        </Modal>
      )}

      {/* Manual confirmation modal */}
      {confirm.mode === 'manual' && (() => {
        const taskItem = task?.items.find(i => i.id === confirm.taskItemId)
        const product = taskItem ? getProductForTaskItem(taskItem) : null
        const orderItem = taskItem ? getOrderItemForTaskItem(taskItem) : null
        return (
          <ManualConfirmModal
            product={product}
            orderItem={orderItem}
            adjustQty={adjustQty}
            adjustQtyText={adjustQtyText}
            actionLoading={actionLoading}
            onAdjustQtyTextChange={handleAdjustQtyTextChange}
            onAdjustQtyBlur={handleAdjustQtyBlur}
            onDecrement={(step, minValue) => {
              const next = Math.max(minValue, Number((adjustQty - step).toFixed(3)))
              setAdjustQty(next)
              setAdjustQtyText(qtdInput(next))
            }}
            onIncrement={(step) => {
              const next = Number((adjustQty + step).toFixed(3))
              setAdjustQty(next)
              setAdjustQtyText(qtdInput(next))
            }}
            onConfirm={handleManualConfirm}
            onClose={() => setConfirm({ mode: null, itemId: null, taskItemId: null, ean: '' })}
          />
        )
      })()}

      {weightFor && (() => {
        const taskItem = task?.items.find((i) => i.id === weightFor.taskItemId)
        const product = taskItem ? getProductForTaskItem(taskItem) : null
        const orderItem = taskItem ? getOrderItemForTaskItem(taskItem) : null
        return (
          <WeightConfirmModal
            product={product}
            requestedKg={Number(orderItem?.requestedQuantity ?? orderItem?.quantity ?? 0)}
            prefillKg={weightFor.prefillKg}
            actionLoading={actionLoading}
            onConfirm={handleWeightConfirm}
            onClose={() => setWeightFor(null)}
          />
        )
      })()}

      {/* Add item modal */}
      {addItemModal && (
        <AddItemScreen
          productSearch={productSearch}
          productResults={productResults}
          searchLoading={searchLoading}
          addQty={addQty}
          actionLoading={actionLoading}
          addItemScanner={addItemScanner}
          onSearchChange={handleSearchProducts}
          onOpenScanner={() => setAddItemScanner(true)}
          onCloseScanner={() => setAddItemScanner(false)}
          onScanResult={(barcode) => { setAddItemScanner(false); handleSearchProducts(barcode) }}
          onAddQtyChange={setAddQty}
          onAddItem={handleAddItem}
          onClose={() => { setAddItemModal(false); setProductSearch(''); setProductResults([]); setAddQty(1) }}
        />
      )}

      {/* Sugerir troca: mesma busca do incluir item (nome, EAN digitado ou camera) */}
      {suggestFor && (() => {
        const taskItem = task?.items.find((i) => i.id === suggestFor)
        const original = taskItem ? getProductForTaskItem(taskItem) : null
        const originalItem = taskItem ? getOrderItemForTaskItem(taskItem) : null
        return (
          <AddItemScreen
            title="Sugerir troca"
            defaultWeightKg={isWeighed(original) ? Number(originalItem?.requestedQuantity ?? originalItem?.quantity ?? 0) : null}
            hint={original ? `No lugar de: ${original.name}` : undefined}
            confirmLabel="Sugerir"
            productSearch={productSearch}
            productResults={productResults}
            searchLoading={searchLoading}
            addQty={addQty}
            actionLoading={actionLoading}
            addItemScanner={addItemScanner}
            onSearchChange={handleSearchProducts}
            onOpenScanner={() => setAddItemScanner(true)}
            onCloseScanner={() => setAddItemScanner(false)}
            onScanResult={(barcode) => { setAddItemScanner(false); setLastScan(barcode); handleSearchProducts(barcode) }}
            onAddQtyChange={setAddQty}
            onAddItem={handleSuggest}
            onClose={closeSuggest}
          />
        )
      })()}

      {/* Proximo passo sempre no polegar (08/10/2026): o separador desce a lista
          separando, e o que vem depois (avisar o cliente, ir ao caixa) fica aqui,
          sem voltar ao topo. */}
      {!reviewMode && !suggestFor && taskItems.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur">
          <div className="mx-auto max-w-lg">
            {isSentToCashier ? (
              <div className="space-y-2">
                <div className="flex h-11 items-center justify-center gap-2 rounded-xl border border-green-200 bg-green-50 text-sm font-semibold text-green-700">
                  <Check size={16} /> {PAST_CASHIER_LABEL[order.status]}
                </div>
                {order.status === 'READY_FOR_CHECKOUT' && hasPdvCode(order) && order.erpItemsSync !== 'TOO_LATE' && (
                  <div role="status" className="rounded-xl border border-green-300 bg-green-50 px-3 py-2.5 text-green-900">
                    <div className="flex items-end justify-between gap-3">
                      <p className="text-sm">Digite no PDV<span className="block text-2xl font-bold leading-tight tabular-nums">{getOrderPdvCode(order)}</span></p>
                      <p className="text-right text-sm">Tem que dar<span className="block text-2xl font-bold leading-tight tabular-nums">{brl(Number(order.total) - Number(order.delivery || 0) + pdvDiscount)}</span></p>
                    </div>
                    {pdvDiscount > 0 && (
                      <p className="mt-2 rounded-lg bg-amber-100 px-2.5 py-2 text-base font-bold text-amber-900">Dê {brl(pdvDiscount)} de desconto</p>
                    )}
                    <p className="mt-1.5 text-sm font-semibold">Deu diferente? Não cobre. Confira os itens.</p>
                  </div>
                )}
                {waitingErp && (
                  <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                    <p className="font-semibold">Espere para passar no caixa</p>
                    <p>O número do pedido aparece aqui sozinho, em instantes.</p>
                  </div>
                )}
                {order.erpItemsSync === 'TOO_LATE' && ['READY_FOR_CHECKOUT', 'READY_FOR_DELIVERY', 'READY_FOR_PICKUP'].includes(order.status) && (
                  <div role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3 py-2.5 text-sm text-red-900">
                    <p className="font-semibold">Confira o cupom antes de entregar</p>
                    <p>Ele saiu antes de o ajuste ser confirmado. Compare faltas, trocas e pesos com esta tela.</p>
                  </div>
                )}
                {finishNext && (
                  <button onClick={handleFinishOrder} disabled={actionLoading} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gray-900 font-semibold text-white disabled:opacity-60">
                    {actionLoading ? <Loader2 size={16} className="animate-spin" /> : <><Check size={16} /> {finishNext.label}</>}
                  </button>
                )}
              </div>
            ) : pending.length > 0 && !task?.id ? (
              <>
                <button onClick={() => (people.length > 0 ? setIdentify({}) : startPicking())} disabled={actionLoading} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 font-semibold text-white disabled:opacity-60">
                  {actionLoading ? <Loader2 size={16} className="animate-spin" /> : `Iniciar separação (${pending.length} ${pending.length === 1 ? 'item' : 'itens'})`}
                </button>
                <p className="pt-1.5 text-center text-xs text-gray-500">Só conferindo? Pode voltar, nada muda no pedido.</p>
              </>
            ) : pending.length > 0 ? (
              <p className="py-2 text-center text-sm font-semibold text-gray-600">
                Falta separar {pending.length} {pending.length === 1 ? 'item' : 'itens'}
              </p>
            ) : subs.unsent.length > 0 ? (
              <button onClick={handleSendSuggestions} disabled={actionLoading} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] font-semibold text-white disabled:opacity-60">
                {actionLoading ? <Loader2 size={16} className="animate-spin" /> : <><MessageCircle size={18} /> Enviar trocas ao cliente</>}
              </button>
            ) : subs.waiting.length > 0 && replyLeft > 0 ? (
              <p className="py-2 text-center text-sm font-semibold text-amber-700">
                Esperando o cliente ({replyLeft} min). Respondeu no WhatsApp? Toque na resposta acima.
              </p>
            ) : subs.waiting.length > 0 ? (
              <button onClick={() => runSuggestion(() => pickerApi.expireSuggestions(order.id), 'Seguimos sem as trocas')} disabled={actionLoading} className="h-12 w-full rounded-xl bg-gray-900 font-semibold text-white disabled:opacity-60">
                Sem resposta: seguir sem as trocas
              </button>
            ) : canSendToCashier ? (
              <button onClick={() => withPicker(() => setReviewMode(true))} disabled={actionLoading} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-green-600 font-semibold text-white disabled:opacity-60">
                <ClipboardList size={16} /> Revisar e enviar ao caixa
              </button>
            ) : null}
          </div>
        </div>
      )}

      {/* Review screen */}
      {reviewMode && order && (
        <ReviewScreen
          order={order}
          doneItems={done}
          deliveryInstructions={deliveryInstructions}
          sendConfirm={sendConfirm}
          actionLoading={actionLoading}
          onBack={() => { setReviewMode(false); setSendConfirm(false) }}
          onDeliveryInstructionsChange={setDeliveryInstructions}
          onAskConfirm={() => setSendConfirm(true)}
          onSend={handleSendToCashier}
          onCancelConfirm={() => setSendConfirm(false)}
        />
      )}
    </div>
  )
}

