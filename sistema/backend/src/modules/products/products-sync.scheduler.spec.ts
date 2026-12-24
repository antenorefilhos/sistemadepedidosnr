process.env.ERP_SYNC_CRON_ENABLED = 'true'
import { ProductsSyncScheduler } from './products-sync.scheduler'

describe('ProductsSyncScheduler', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  const ok = { synced: 10, errors: 0 }

  it('a carga completa espera a de hora em hora terminar, em vez de desistir', async () => {
    let soltar!: () => void
    const service = {
      syncRecentFromERP: jest.fn(() => new Promise((r) => { soltar = () => r({ changed: 0 }) })),
      syncFromERP: jest.fn().mockResolvedValue(ok),
    }
    const scheduler = new ProductsSyncScheduler(service as any)

    const incremental = scheduler.handleIncrementalSync()
    const completa = scheduler.handleScheduledSync()
    await jest.advanceTimersByTimeAsync(5_000)
    expect(service.syncFromERP).not.toHaveBeenCalled()

    soltar()
    await incremental
    await jest.advanceTimersByTimeAsync(5_000)
    await completa
    expect(service.syncFromERP).toHaveBeenCalledTimes(1)
  })

  it('tenta de novo quando um sync manual ou de webhook esta em andamento', async () => {
    const service = {
      syncFromERP: jest.fn().mockResolvedValueOnce({ skipped: true, busy: true }).mockResolvedValue(ok),
    }
    const completa = new ProductsSyncScheduler(service as any).handleScheduledSync()
    await jest.advanceTimersByTimeAsync(5_000)
    await completa
    expect(service.syncFromERP).toHaveBeenCalledTimes(2)
  })

  it('desiste depois de 15 minutos e libera a proxima', async () => {
    const service = { syncFromERP: jest.fn().mockResolvedValue({ skipped: true, busy: true }) }
    const scheduler = new ProductsSyncScheduler(service as any)
    const completa = scheduler.handleScheduledSync()
    await jest.advanceTimersByTimeAsync(15 * 60_000)
    await completa

    service.syncFromERP.mockReset().mockResolvedValue(ok)
    await scheduler.handleScheduledSync()
    expect(service.syncFromERP).toHaveBeenCalledTimes(1)
  })

  it('modulo desligado nao fica tentando', async () => {
    const service = { syncFromERP: jest.fn().mockResolvedValue({ skipped: true, reason: 'desligado' }) }
    await new ProductsSyncScheduler(service as any).handleScheduledSync()
    expect(service.syncFromERP).toHaveBeenCalledTimes(1)
  })
})
