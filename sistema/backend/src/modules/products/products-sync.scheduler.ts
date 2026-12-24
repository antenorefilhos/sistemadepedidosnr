import { Injectable } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { ProductsService } from './products.service'
import { winstonLogger } from '../../common/logger'

const ESPERA_MS = 5_000
const ESPERA_MAX_MS = 15 * 60_000

/**
 * Agenda a sincronização automática do catálogo com o ERP Solidcom.
 *
 * Controlado por variáveis de ambiente:
 * - ERP_SYNC_CRON_ENABLED: 'true' para habilitar (default: desabilitado).
 * - ERP_SYNC_CRON: expressão cron (default: '0 4 * * *' — 04:00 diariamente).
 * - TZ: fuso horário do processo (recomendado 'America/Sao_Paulo').
 *
 * O sync manual (endpoint admin) continua funcionando independentemente.
 * Uma trava em memória evita execuções concorrentes (cron sobrepondo sync manual/anterior).
 */
@Injectable()
export class ProductsSyncScheduler {
  // winston, nao o Logger do Nest: aquele e mudo em producao (`logger: false`).
  private readonly logger = {
    log: (m: string) => winstonLogger.info(`erp_sync: ${m}`),
    warn: (m: string) => winstonLogger.warn(`erp_sync: ${m}`),
    error: (m: string, detail?: string) => winstonLogger.error(`erp_sync: ${m}`, { error: detail }),
  }
  private readonly enabled = String(process.env.ERP_SYNC_CRON_ENABLED || '').toLowerCase() === 'true'
  private isRunning = false
  private fullPending = false

  constructor(private readonly productsService: ProductsService) {
    if (this.enabled) {
      this.logger.log(
        `Sync automático do ERP HABILITADO (cron: ${process.env.ERP_SYNC_CRON || '0 4 * * *'}).`,
      )
    } else {
      this.logger.log('Sync automático do ERP desabilitado (defina ERP_SYNC_CRON_ENABLED=true para ativar).')
    }
  }

  /**
   * Sync incremental: so o que o ERP mexeu na janela recente.
   *
   * Roda de hora em hora porque custa ~2s contra os ~190s do completo — e o que
   * faz produto novo e promocao nova chegarem rapido na vitrine, em vez de
   * esperarem ate as 04:00. Ver docs/solidcom-api.md.
   *
   * - ERP_SYNC_INCREMENTAL_CRON: expressao cron (default: de hora em hora).
   * - ERP_SYNC_INCREMENTAL_HOURS: tamanho da janela (default: 2h, com folga
   *   proposital sobre o intervalo de 1h para nao perder mudanca na virada).
   */
  @Cron(process.env.ERP_SYNC_INCREMENTAL_CRON || '0 * * * *', {
    name: 'erp-product-sync-incremental',
  })
  async handleIncrementalSync(): Promise<void> {
    if (!this.enabled) return

    if (this.isRunning) {
      this.logger.warn('Sync incremental ignorado: uma sincronizacao ainda esta em andamento.')
      return
    }

    this.isRunning = true
    try {
      const hours = Number(process.env.ERP_SYNC_INCREMENTAL_HOURS || 2)
      const result = await this.productsService.syncRecentFromERP(hours)

      if ((result as { skipped?: boolean }).skipped) return

      const changed = (result as { changed?: number }).changed ?? 0
      if (changed > 0) {
        this.logger.log(`Sync incremental: ${changed} mudancas comerciais aplicadas.`)
      }
    } catch (error) {
      this.logger.error('Falha no sync incremental do ERP:', error instanceof Error ? error.stack : String(error))
    } finally {
      this.isRunning = false
    }
  }

  @Cron(process.env.ERP_SYNC_CRON || '0 4 * * *', {
    name: 'erp-product-sync',
  })
  async handleScheduledSync(): Promise<void> {
    if (!this.enabled) return
    if (this.fullPending) {
      this.logger.warn('Carga completa ignorada: a anterior ainda não terminou.')
      return
    }

    // O cron completo (04, 11, 16, 20h) e o incremental (toda hora) disparam no
    // mesmo minuto e dividem a trava. Ate 24/12/2026 o completo desistia calado
    // quando perdia a corrida: em 23/12 a carga das 20h nao rodou. Agora ele
    // espera a vez, inclusive de sync manual ou de webhook (`busy`).
    this.fullPending = true
    const startedAt = Date.now()
    try {
      for (;;) {
        if (!this.isRunning) {
          this.isRunning = true
          try {
            const result = (await this.productsService.syncFromERP()) as {
              skipped?: boolean; busy?: boolean; reason?: string; synced?: number; errors?: number
            }
            if (!result.busy) {
              if (result.skipped) {
                this.logger.warn(`Carga completa pulada: ${result.reason || 'módulo desativado'}.`)
              } else {
                const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1)
                this.logger.log(`Carga completa concluída em ${elapsed}s: ${result.synced ?? 0} sincronizados, ${result.errors ?? 0} erros.`)
              }
              return
            }
          } finally {
            this.isRunning = false
          }
        }
        if (Date.now() - startedAt >= ESPERA_MAX_MS) {
          this.logger.error('Carga completa não rodou: outra sincronização ocupou a vez por 15 minutos.')
          return
        }
        await new Promise((resolve) => setTimeout(resolve, ESPERA_MS))
      }
    } catch (error) {
      this.logger.error('Falha na carga completa do ERP', error instanceof Error ? error.stack : String(error))
    } finally {
      this.fullPending = false
    }
  }
}
