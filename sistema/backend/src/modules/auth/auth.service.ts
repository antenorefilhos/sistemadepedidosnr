import { isValidCpf } from '../../common/cpf'
import { FraudService } from '../fraud/fraud.service'
import type { DeviceContext } from '../fraud/fraud.util'
import { Injectable, Optional, BadRequestException, UnauthorizedException, ConflictException, NotFoundException, ForbiddenException } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { createHash, randomBytes } from 'crypto'
import { Prisma, type Customer } from '@prisma/client'
import { PrismaService } from '../../common/prisma.service'
import { CreateAdminDto, STAFF_MODULES, UpdateStaffDto } from './dto/create-admin.dto'
import { CreateCustomerRegisterDto } from './dto/create-customer-register.dto'
import { CreateGuestCheckoutDto } from './dto/create-guest-checkout.dto'
import { LoginDto, CustomerLoginDto } from './dto/login.dto'
import { CustomerGoogleDto } from './dto/customer-google.dto'
import { GoogleIdentityService, type GoogleIdentity } from './google-identity.service'
import * as bcrypt from 'bcrypt'
import { DEFAULT_STORE_ID, DEFAULT_TENANT_ID } from '../../common/tenant/tenant.constants'
import { EmailService } from '../notifications/email.service'
import { realEmail } from '../../common/customer-email'

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000 // 1 hora

/**
 * Quanto tempo o cliente fica logado.
 *
 * Constante, e nao variavel de ambiente, de proposito: o `docker-compose.yml`
 * so repassa o que esta listado em `environment:`, e esta base ja acumula
 * variaveis documentadas que nunca chegam no container (ver CLAUDE.md e
 * `scripts/check-env.js`). Knob que parece existir e nao existe e pior que
 * constante -- mudar aqui e rebuildar e explicito.
 */
const CUSTOMER_TOKEN_TTL: `${number}d` = '30d'

/**
 * Separacao e entrega rodam no CELULAR do funcionario e precisam da sessao
 * viva pra avisar quem esta com o aparelho na mao -- pedir login a cada turno
 * mata o proposito do app. Por isso `picker`/`driver` ganham a mesma sessao
 * longa do cliente.
 *
 * `admin` fica de fora: e a conta que mexe em preco, catalogo e equipe, roda
 * no computador da loja, e nao tem o problema de estar num bolso.
 *
 * Isto so e seguro porque a JwtStrategy passou a conferir a conta no banco a
 * cada requisicao (ver o comentario la): desativar alguem na tela Equipe
 * derruba a sessao na hora. Sem essa checagem, 30 dias aqui significaria um
 * mes de acesso pra quem foi demitido -- token assinado nao se revoga.
 */
const STAFF_TOKEN_TTL: `${number}d` = '30d'

const ttlDoPapel = (role: string) => (role === 'admin' ? undefined : { expiresIn: STAFF_TOKEN_TTL })

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private emailService: EmailService,
    @Optional() private fraud?: FraudService,
    @Optional() private google?: GoogleIdentityService,
  ) {}

  /**
   * Antifraude no cadastro/login (01/10/2026): identificador bloqueado (CPF,
   * WhatsApp, e-mail, aparelho) nao entra nem com conta nova. Mensagem
   * generica de proposito: nao conta a quem tenta qual dado esta bloqueado.
   *
   * O log guarda qual identificador bateu no bloqueio, o que foi submetido e
   * o aparelho/IP da tentativa (16/10/2026) -- antes so registrava que
   * "alguem tentou", sem jeito de saber quem.
   */
  private async assertIdentityAllowed(ids: { cpf?: string | null; whatsapp?: string | null; email?: string | null }, ctx?: DeviceContext, customerId?: string) {
    const match = await this.fraud?.blockedReason(DEFAULT_TENANT_ID, ids, ctx)
    if (!match) return
    await this.fraud?.logEvent(DEFAULT_TENANT_ID, 'BLOCKED', 'cadastro/login', customerId || null, null, {
      matchedKind: match.kind,
      matchedValue: match.value,
      attempted: { cpf: ids.cpf || null, whatsapp: ids.whatsapp || null, email: ids.email || null },
      device: ctx ? { deviceId: ctx.deviceId, ip: ctx.ip, country: ctx.country } : null,
    }, ctx)
    throw new ForbiddenException({ statusCode: 403, message: 'Não foi possível continuar. Fale com a loja pelo WhatsApp.', error: 'Conta suspensa' })
  }

  /** Registra aparelho, rede e e-mail no grafo de identidade (nunca derruba o login). */
  private rememberIdentity(customer: { id: string; email: string | null }, ctx?: DeviceContext) {
    if (ctx) this.fraud?.recordSignals(DEFAULT_TENANT_ID, customer.id, ctx, customer.email).catch(() => null)
  }

  /**
   * Sempre responde generico (nunca revela se o e-mail existe) pra nao virar
   * oraculo de enumeracao de contas. So envia e-mail de verdade se achar a
   * conta.
   */
  async forgotPassword(email: string) {
    const admin = await this.prisma.admin.findUnique({ where: { email } })
    if (admin) {
      const token = randomBytes(32).toString('hex')
      const tokenHash = createHash('sha256').update(token).digest('hex')
      await this.prisma.admin.update({
        where: { id: admin.id },
        data: { resetTokenHash: tokenHash, resetTokenExpiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) },
      })
      const adminUrl = process.env.ADMIN_URL || 'http://localhost:3002'
      const resetUrl = `${adminUrl}/redefinir-senha?token=${token}`
      await this.emailService.sendPasswordReset(admin.email, admin.name, resetUrl)
    }
    return { message: 'Se o e-mail existir, enviamos um link de redefinicao.' }
  }

  async resetPassword(token: string, newPassword: string) {
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const admin = await this.prisma.admin.findFirst({
      where: { resetTokenHash: tokenHash, resetTokenExpiresAt: { gt: new Date() } },
    })
    if (!admin) {
      throw new BadRequestException('Link invalido ou expirado. Peca uma nova redefinicao.')
    }
    const password = await bcrypt.hash(newPassword, 10)
    // JON-139 (Auditoria 360): ler o token, calcular bcrypt (assincrono) e so
    // depois gravar por id deixava uma janela -- duas requisicoes concorrentes
    // com o mesmo token liam antes de qualquer uma consumir, e as duas
    // escreviam. updateMany com o MESMO where do findFirst (id + hash +
    // ainda-nao-expirado) e a claim atomica: a segunda chamada nao acha mais
    // a linha nesse estado e count vem 0.
    const claimed = await this.prisma.admin.updateMany({
      where: { id: admin.id, resetTokenHash: tokenHash, resetTokenExpiresAt: { gt: new Date() } },
      // JON-138: incrementa tokenVersion -- qualquer JWT emitido antes
      // deste reset passa a falhar em JwtStrategy.validate().
      data: { password, resetTokenHash: null, resetTokenExpiresAt: null, tokenVersion: { increment: 1 } },
    })
    if (claimed.count === 0) {
      throw new BadRequestException('Link invalido ou expirado. Peca uma nova redefinicao.')
    }
    return { message: 'Senha redefinida com sucesso.' }
  }

  /**
   * Mesmo padrao de forgotPassword do admin, mas para clientes do storefront.
   * Desde 26/12/2026 o site usa o codigo de 6 numeros (CustomerLoginCodeService);
   * esta rota fica para o site antigo ainda em cache no aparelho do cliente.
   * Aceita e-mail, CPF ou celular (07/10/2026), como o login: quem comprou
   * como convidado lembra do WhatsApp, nao do e-mail. O link vai sempre para
   * o e-mail do cadastro; sem e-mail nao ha como mandar, e a resposta continua
   * generica (nao conta se a conta existe).
   */
  async customerForgotPassword(identifier: string) {
    const customer = await this.findCustomerByLoginIdentifier(String(identifier || '').trim())
    if (customer && realEmail(customer.email)) {
      const token = randomBytes(32).toString('hex')
      const tokenHash = createHash('sha256').update(token).digest('hex')
      await this.prisma.customer.update({
        where: { id: customer.id },
        data: { resetTokenHash: tokenHash, resetTokenExpiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) },
      })
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000'
      const resetUrl = `${frontendUrl}/redefinir-senha?token=${token}`
      await this.emailService.sendPasswordReset(customer.email!, customer.name, resetUrl)
    }
    return { message: 'Se encontrarmos sua conta, enviamos um link para o e-mail cadastrado.' }
  }

  async customerResetPassword(token: string, newPassword: string) {
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const customer = await this.prisma.customer.findFirst({
      where: { resetTokenHash: tokenHash, resetTokenExpiresAt: { gt: new Date() } },
    })
    if (!customer) {
      throw new BadRequestException('Este link já foi usado ou venceu. Peça um novo.')
    }
    const password = await bcrypt.hash(newPassword, 10)
    // JON-139: mesma claim atomica do reset de admin -- ver comentario la.
    const claimed = await this.prisma.customer.updateMany({
      where: { id: customer.id, resetTokenHash: tokenHash, resetTokenExpiresAt: { gt: new Date() } },
      // JON-138: mesma revogacao do reset de admin.
      data: { password, resetTokenHash: null, resetTokenExpiresAt: null, tokenVersion: { increment: 1 } },
    })
    if (claimed.count === 0) {
      throw new BadRequestException('Este link já foi usado ou venceu. Peça um novo.')
    }
    const message = 'Senha redefinida com sucesso.'
    if (customer.blocked) return { message }
    // Ja entra: pedir a senha que a pessoa acabou de criar so atrapalha.
    return { message, ...this.buildCustomerTokenResponse({ ...customer, password, tokenVersion: customer.tokenVersion + 1 }) }
  }

  /**
   * Cliente ja autenticado define (ou troca) a propria senha.
   *
   * Conta criada pelo checkout convidado nasce com `password: null`. O
   * cadastro em si funciona -- `guestCheckout` reusa o cliente existente por
   * WhatsApp/CPF/e-mail, entao o historico de pedidos se acumula certo --,
   * mas sem senha ninguem consegue VOLTAR pra ver esse historico: o login
   * falha, e "esqueci minha senha" depende de e-mail, que e opcional no
   * checkout convidado. Na pratica o cliente virava convidado pra sempre.
   *
   * Nao pede senha atual quando ainda nao ha nenhuma (o caso do convidado);
   * quando ja existe, exige -- senao um token vazado viraria tomada de conta
   * permanente.
   */
  async customerSetPassword(customerId: string, newPassword: string, currentPassword?: string) {
    const customer = await this.prisma.customer.findUnique({ where: { id: customerId } })
    if (!customer) throw new UnauthorizedException('Sessao invalida.')
    // JON-119: reforco explicito -- JwtStrategy ja bloqueia blocked=true antes
    // de chegar aqui, mas nao depende so disso pra impedir reativar conta
    // anonimizada por essa via.
    if (customer.blocked) throw new UnauthorizedException('Conta bloqueada.')

    if (customer.password) {
      if (!currentPassword || !(await bcrypt.compare(currentPassword, customer.password))) {
        throw new BadRequestException('Senha atual incorreta.')
      }
    }

    const password = await bcrypt.hash(newPassword, 10)
    const updated = await this.prisma.customer.update({
      where: { id: customer.id },
      // Invalida qualquer link de redefinicao pendente: quem acabou de definir
      // senha nao deve continuar alcancavel por um token antigo no e-mail.
      // JON-138: tokenVersion revoga tambem o JWT em uso na hora da troca --
      // por isso devolve um access_token novo abaixo: senao a propria pessoa
      // que acabou de trocar a senha ficaria deslogada da propria sessao.
      data: { password, resetTokenHash: null, resetTokenExpiresAt: null, tokenVersion: { increment: 1 } },
    })
    return { message: 'Senha definida com sucesso.', ...this.buildCustomerTokenResponse(updated) }
  }

  /**
   * Cliente muda nome, e-mail e WhatsApp da propria conta (07/10/2026: antes so
   * o admin mudava). E-mail e WhatsApp sao unicos e entram no login, entao
   * conferem conflito com outra conta e o bloqueio do antifraude. Devolve um
   * token novo: nome e e-mail vao dentro dele.
   */
  async customerUpdateProfile(customerId: string, dto: { name?: string; email?: string; whatsapp?: string }) {
    const customer = await this.prisma.customer.findUnique({ where: { id: customerId } })
    if (!customer) throw new UnauthorizedException('Sessao invalida.')
    if (customer.blocked) throw new UnauthorizedException('Conta bloqueada.')

    const data: { name?: string; email?: string | null; whatsapp?: string } = {}
    if (dto.name !== undefined) {
      const name = dto.name.trim().replace(/\s+/g, ' ')
      if (name.length < 3) throw new BadRequestException('Informe seu nome completo.')
      data.name = name
    }
    if (dto.email !== undefined) {
      const email = dto.email.trim().toLowerCase() || null
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('E-mail inválido.')
      if (email && email !== customer.email) {
        const other = await this.prisma.customer.findFirst({ where: { email, NOT: { id: customer.id } }, select: { id: true } })
        if (other) throw new ConflictException('Este e-mail já está em outra conta.')
      }
      data.email = email
    }
    if (dto.whatsapp !== undefined) {
      const whatsapp = dto.whatsapp.replace(/\D/g, '')
      if (whatsapp.length < 10 || whatsapp.length > 11) throw new BadRequestException('Informe o WhatsApp com DDD.')
      if (whatsapp !== customer.whatsapp) {
        const other = await this.prisma.customer.findFirst({ where: { whatsapp, NOT: { id: customer.id } }, select: { id: true } })
        if (other) throw new ConflictException('Este WhatsApp já está em outra conta.')
      }
      data.whatsapp = whatsapp
    }
    if (Object.keys(data).length === 0) throw new BadRequestException('Nada para atualizar.')

    // So os valores novos: o atual ja passou pelo antifraude no cadastro.
    await this.assertIdentityAllowed(
      {
        email: data.email && data.email !== customer.email ? data.email : null,
        whatsapp: data.whatsapp && data.whatsapp !== customer.whatsapp ? data.whatsapp : null,
      },
      undefined,
      customer.id,
    )

    const updated = await this.prisma.customer.update({ where: { id: customer.id }, data })
    return { message: 'Dados atualizados.', ...this.buildCustomerTokenResponse(updated) }
  }

  async login(loginDto: LoginDto) {
    const admin = await this.prisma.admin.findUnique({
      where: { email: loginDto.email },
    })

    if (!admin || !await bcrypt.compare(loginDto.password, admin.password)) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'E-mail ou senha inválidos',
        error: 'Nao autorizado',
      })
    }

    const tenantId = admin.tenantId || DEFAULT_TENANT_ID
    const storeId = DEFAULT_STORE_ID
    const role = admin.role || 'admin'
    const moduleAccess = role === 'admin' ? [...STAFF_MODULES] : admin.moduleAccess || []

    if (role === 'admin') {
      await this.grantDefaultAdminAccess(admin.id, tenantId, storeId)
    }

    const access_token = this.jwtService.sign(
      {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role,
        moduleAccess,
        tenantId,
        storeId,
        tokenVersion: admin.tokenVersion,
      },
      // picker/driver: sessao longa (celular do funcionario). admin: fica no
      // padrao de 24h do modulo. Ver STAFF_TOKEN_TTL.
      ttlDoPapel(role),
    )

    return { access_token, admin: { id: admin.id, email: admin.email, name: admin.name, role, moduleAccess, tenantId, storeId } }
  }

  async customerLogin(loginDto: CustomerLoginDto, ctx?: DeviceContext) {
    const identifier = (loginDto.identifier ?? loginDto.email ?? '').trim()
    const customer = await this.findCustomerByLoginIdentifier(identifier)

    if (!customer || !customer.password || !await bcrypt.compare(loginDto.password, customer.password)) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Credenciais invalidas',
        error: 'Nao autorizado',
      })
    }

    if (customer.blocked) {
      throw new ForbiddenException({
        statusCode: 403,
        message: customer.blockedReason || 'Sua conta está suspensa. Fale com a loja para saber mais.',
        error: 'Conta suspensa',
      })
    }

    await this.assertIdentityAllowed(customer, ctx, customer.id)
    this.rememberIdentity(customer, ctx)
    return this.buildCustomerTokenResponse(customer)
  }

  /**
   * Entrar com Google (24/12/2026). Sem estado no servidor: o site reenvia o
   * mesmo token com o que faltou.
   *
   * Uma conta que ja existe so e ligada ao Google com prova de posse:
   * - e-mail que o Google garante ser da pessoa (gmail/Workspace), a mesma
   *   regua do "Esqueci a senha", que ja abre a conta a quem le o e-mail; ou
   * - a senha da conta; ou
   * - conta de convidado, sem senha: CPF E WhatsApp iguais, como no checkout.
   */
  async customerGoogleLogin(dto: CustomerGoogleDto, ctx?: DeviceContext) {
    if (!this.google) throw new BadRequestException('Entrar com Google não está disponível agora.')
    const google = await this.google.verify(dto.credential)

    const linked = await this.prisma.customer.findUnique({ where: { googleId: google.sub } })
    if (linked) return this.finishGoogleLogin(linked, ctx)

    const sameEmail = google.email ? await this.prisma.customer.findUnique({ where: { email: google.email } }) : null
    if (sameEmail) {
      if (!google.ownsEmail) {
        const missing = await this.requirePassword(sameEmail, dto.password)
        if (missing) return missing
      }
      return this.linkGoogle(sameEmail, google, ctx)
    }

    const name = String(dto.name || google.name).trim().replace(/\s+/g, ' ')
    if (!dto.cpf || !dto.whatsapp) return { status: 'NEEDS_PROFILE' as const, name, email: google.email }

    const cpf = dto.cpf.replace(/\D/g, '')
    const whatsapp = dto.whatsapp.replace(/\D/g, '')
    if (name.length < 3) throw new BadRequestException('Informe seu nome completo.')
    if (!isValidCpf(cpf)) throw new BadRequestException('CPF inválido. Confira os números.')
    if (whatsapp.length < 10 || whatsapp.length > 11) throw new BadRequestException('Informe o WhatsApp com DDD.')
    await this.assertIdentityAllowed({ cpf, whatsapp, email: google.email }, ctx)

    const matches = await this.prisma.customer.findMany({ where: { OR: [{ cpf }, { whatsapp }] }, take: 2 })
    if (matches.length) {
      const existing = matches[0]
      if (matches.length === 1 && existing.password) {
        const missing = await this.requirePassword(existing, dto.password)
        if (missing) return missing
      } else if (matches.length > 1 || existing.cpf !== cpf || existing.whatsapp !== whatsapp) {
        throw new ConflictException('Esse CPF ou WhatsApp já está em outro cadastro. Use o mesmo CPF e WhatsApp da sua primeira compra, ou fale com a loja.')
      }
      return this.linkGoogle(existing, google, ctx)
    }

    const customer = await this.prisma.customer
      .create({ data: { name, cpf, whatsapp, email: google.email, googleId: google.sub, origin: 'google' } })
      .catch((error) => this.rethrowDuplicate(error))
    return this.finishGoogleLogin(customer, ctx)
  }

  /** Devolve o que falta quando a conta exige senha; null quando a senha confere. */
  private async requirePassword(customer: { password: string | null }, password?: string) {
    if (!customer.password) {
      throw new ConflictException('Já existe um cadastro com esses dados. Toque em "Esqueci a senha" para criar uma senha e entrar.')
    }
    if (!password) return { status: 'PASSWORD_REQUIRED' as const }
    if (!(await bcrypt.compare(password, customer.password))) throw new BadRequestException('Senha incorreta.')
    return null
  }

  private async linkGoogle(customer: Customer, google: GoogleIdentity, ctx?: DeviceContext) {
    if (customer.googleId) throw new ConflictException('Esta conta já está ligada a outro Google. Entre com ele ou com sua senha.')
    if (!customer.blocked) await this.assertIdentityAllowed(customer, ctx, customer.id)
    const updated = customer.blocked
      ? customer
      : await this.prisma.customer
          .update({ where: { id: customer.id }, data: { googleId: google.sub, ...(!customer.email && google.email ? { email: google.email } : {}) } })
          .catch((error) => this.rethrowDuplicate(error))
    return this.finishGoogleLogin(updated, ctx)
  }

  private async finishGoogleLogin(customer: Customer, ctx?: DeviceContext) {
    return { status: 'OK' as const, ...(await this.openCustomerSession(customer, ctx)) }
  }

  /** Sessao de quem ja provou ser o dono da conta (Google, codigo por e-mail). */
  async openCustomerSession(customer: Customer, ctx?: DeviceContext) {
    const session = this.buildCustomerTokenResponse(customer) // recusa conta suspensa
    await this.assertIdentityAllowed(customer, ctx, customer.id)
    this.rememberIdentity(customer, ctx)
    return session
  }

  /** Dois toques ao mesmo tempo: o banco recusa o segundo (CPF, WhatsApp, e-mail e Google sao unicos). */
  private rethrowDuplicate(error: unknown): never {
    if ((error as { code?: string })?.code === 'P2002') throw new ConflictException('Esses dados acabaram de ser cadastrados. Tente entrar de novo.')
    throw error
  }

  /**
   * Garante que todo admin tenha acesso RBAC granular (catalog.write,
   * pricing.write etc) via a role "Administrador" do tenant. Sem isso o
   * PermissionGuard bloqueia edicoes mesmo para quem tem role='admin' --
   * o token JWT nao carrega permissions e user_store_access fica vazio
   * se ninguem popular manualmente. Idempotente: nao faz nada se ja existe.
   */
  /**
   * Login do storefront aceita e-mail, CPF ou celular num campo unico.
   * Detecta pelo formato: contem "@" -> email; senao normaliza removendo
   * mascara e busca por digitos. CPF (11 digitos) e celular com DDD (10-11
   * digitos, celular novo tem o 9 na frente) se sobrepoem em quantidade de
   * digitos, entao busca por CPF OU whatsapp igual e deixa o banco resolver
   * -- ambos sao @unique, so pode bater um customer.
   */
  async findCustomerByLoginIdentifier(identifier: string) {
    if (!identifier) return null

    if (identifier.includes('@')) {
      return this.prisma.customer.findUnique({ where: { email: identifier.toLowerCase() } })
    }

    const digits = identifier.replace(/\D/g, '')
    if (digits.length < 10 || digits.length > 11) return null

    return this.prisma.customer.findFirst({ where: { OR: [{ cpf: digits }, { whatsapp: digits }] } })
  }

  private async grantDefaultAdminAccess(userId: string, tenantId: string, storeId: string) {
    const existing = await this.prisma.userStoreAccess.findFirst({
      where: { userId, storeId },
    })
    if (existing) return

    const adminRole = await this.prisma.role.findFirst({
      where: { tenantId, name: 'Administrador' },
    })
    if (!adminRole) return

    await this.prisma.userStoreAccess.create({
      data: { userId, storeId, roleId: adminRole.id },
    })
  }

  async register(createAdminDto: CreateAdminDto) {
    const existingAdmin = await this.prisma.admin.findUnique({
      where: { email: createAdminDto.email },
    })

    if (existingAdmin) {
      throw new ConflictException({
        statusCode: 409,
        message: 'Email ja cadastrado',
        error: 'Conflito',
      })
    }

    const hashedPassword = await bcrypt.hash(createAdminDto.password, 10)

    // 'role' fica reservado para o marcador legado (admin = master/superuser, com bypass
    // total). Contas de equipe criadas com moduleAccess/permissions usam role='staff' --
    // assim elas nunca herdam checagens `@Roles('admin')` as quais nao deveriam ter acesso
    // so por terem o modulo Admin liberado; o que elas podem fazer dentro do Admin e
    // decidido pelas permissoes granulares (RequirePermission), nao pelo role.
    const isMaster = createAdminDto.role === 'admin'
    const role = isMaster ? 'admin' : 'staff'
    const moduleAccess = isMaster ? [] : (createAdminDto.moduleAccess || [])

    // JON-74 (Auditoria 360, Medium): staff (role != admin) podia salvar
    // moduleAccess=['admin'] -- o login do painel exige role==='admin' de
    // verdade (linha ~199 acima), entao essa conta SEMPRE era rejeitada no
    // login apesar do cadastro anunciar acesso. So Administrador Master
    // (role='admin') recebe o modulo admin, e isso ja e implicito via
    // effectiveModuleAccess abaixo -- staff nunca precisa pedir 'admin'.
    if (!isMaster && moduleAccess.includes('admin')) {
      throw new BadRequestException('Modulo "admin" so esta disponivel para Administrador Master.')
    }

    const admin = await this.prisma.admin.create({
      data: {
        email: createAdminDto.email,
        name: createAdminDto.name,
        password: hashedPassword,
        role,
        moduleAccess,
      },
    })

    const tenantId = admin.tenantId || DEFAULT_TENANT_ID
    const storeId = DEFAULT_STORE_ID

    if (isMaster) {
      await this.grantDefaultAdminAccess(admin.id, tenantId, storeId)
    } else {
      await this.syncStaffPermissions(admin.id, tenantId, storeId, createAdminDto.permissions || [])
      if (moduleAccess.includes('delivery')) {
        await this.ensureDriverProfile(admin.id, tenantId, storeId, admin.name)
      }
    }

    const effectiveModuleAccess = isMaster ? [...STAFF_MODULES] : moduleAccess
    const access_token = this.jwtService.sign({
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role,
      moduleAccess: effectiveModuleAccess,
      tokenVersion: admin.tokenVersion,
      tenantId,
      storeId,
    })

    return { access_token, admin: { id: admin.id, email: admin.email, name: admin.name, role, moduleAccess: effectiveModuleAccess, tenantId, storeId } }
  }

  /**
   * Sincroniza as permissoes granulares de uma conta de equipe (nao-master) usando o
   * pipeline RBAC ja existente (Role -> RolePermission -> UserStoreAccess), o mesmo lido
   * pelo PermissionGuard. Cada conta de equipe tem uma Role privada 1:1 ("Permissoes de
   * <nome>"), recriada a cada chamada -- assim a UI so precisa mandar a lista final de
   * permission keys marcadas, sem se preocupar em criar/gerenciar roles.
   */
  private async syncStaffPermissions(adminId: string, tenantId: string, storeId: string, permissionKeys: string[]) {
    const roleKey = `staff_${adminId}`
    const role = await this.prisma.role.upsert({
      where: { tenantId_key: { tenantId, key: roleKey } },
      create: { tenantId, key: roleKey, name: `Permissoes de ${adminId}`, isSystem: false },
      update: {},
    })

    const validPermissions = permissionKeys.length
      ? await this.prisma.permission.findMany({ where: { key: { in: permissionKeys } }, select: { id: true } })
      : []

    await this.prisma.rolePermission.deleteMany({ where: { roleId: role.id } })
    if (validPermissions.length) {
      await this.prisma.rolePermission.createMany({
        data: validPermissions.map((p) => ({ roleId: role.id, permissionId: p.id })),
        skipDuplicates: true,
      })
    }

    await this.prisma.userStoreAccess.upsert({
      where: { userId_storeId_roleId: { userId: adminId, storeId, roleId: role.id } },
      create: { userId: adminId, storeId, roleId: role.id },
      update: {},
    })

    // Remove vinculos a outras roles de equipe antigas (ex: role foi recriada com outro id
    // em algum cenario de migracao) para nao deixar permissao "fantasma" sobrando.
    await this.prisma.userStoreAccess.deleteMany({
      where: { userId: adminId, storeId, roleId: { not: role.id }, role: { key: { startsWith: 'staff_' } } },
    })
  }

  /** Cria o perfil de motorista (tabela Driver) para quem ganhou acesso ao modulo delivery. Idempotente. */
  private async ensureDriverProfile(adminId: string, tenantId: string, storeId: string, name: string) {
    await this.prisma.driver.upsert({
      where: { adminId },
      create: { adminId, tenantId, storeId, name },
      // O perfil de entregador acompanha o nome da pessoa (29/09/2026: a Equipe
      // dizia "Entregador 01" e as Entregas "Motorista Antenor").
      update: { name },
    })
  }

  async customerRegister(dto: CreateCustomerRegisterDto, ctx?: DeviceContext) {
    const cpf = String(dto.cpf || '').replace(/\D/g, '')
    if (!isValidCpf(cpf)) {
      throw new BadRequestException({ statusCode: 400, message: 'CPF inválido. Confira os números.', error: 'Dados invalidos' })
    }
    dto = { ...dto, cpf }
    const existing = await this.prisma.customer.findFirst({
      where: { OR: [{ email: dto.email }, { cpf }, { whatsapp: dto.whatsapp }] },
    })
    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        message: 'Email, CPF ou WhatsApp ja cadastrado',
        error: 'Conflito',
      })
    }

    await this.assertIdentityAllowed({ cpf, whatsapp: dto.whatsapp, email: dto.email }, ctx)
    const hashedPassword = await bcrypt.hash(dto.password, 10)
    const customer = await this.prisma.customer.create({
      data: {
        name: dto.name,
        email: dto.email,
        cpf: dto.cpf,
        whatsapp: dto.whatsapp,
        password: hashedPassword,
        ...(dto.origin && { origin: dto.origin }),
      },
    })
    this.rememberIdentity(customer, ctx)

    const tenantId = customer.tenantId || DEFAULT_TENANT_ID
    const storeId = DEFAULT_STORE_ID
    const access_token = this.jwtService.sign(
      {
        id: customer.id,
        email: customer.email,
        name: customer.name,
        cpf: customer.cpf,
        whatsapp: customer.whatsapp,
        role: 'customer',
        tenantId,
        storeId,
        tokenVersion: customer.tokenVersion,
      },
      // Cliente fica logado por 30 dias; equipe (admin/separacao/entrega)
      // continua nas 24h do padrao do modulo -- conta que opera a loja tem
      // que expirar rapido, conta de comprador nao.
      //
      // O prazo longo e aceitavel AQUI por dois motivos concretos: (1) a conta
      // nao guarda meio de pagamento -- dinheiro, PIX e cartao acontecem na
      // entrega, entao nao ha o que um token roubado gaste; (2) o proprio
      // guestCheckout ja entrega token pra quem souber nome + WhatsApp + CPF,
      // entao essa e a regua de acesso a conta por decisao de produto, e 30
      // dias nao a move.
      //
      // Quando a conta passar a guardar cartao, ou quando for preciso derrubar
      // a sessao de alguem, isto aqui vira refresh token com sessao no banco:
      // token assinado nao tem revogacao.
      { expiresIn: CUSTOMER_TOKEN_TTL },
    )

    return { access_token, user: { id: customer.id, email: customer.email, name: customer.name, cpf: customer.cpf, whatsapp: customer.whatsapp, role: 'customer', tenantId, storeId } }
  }

  /**
   * Checkout convidado (08/10/2026): o cliente digita WhatsApp/CPF que ja sao
   * de uma conta com senha e so descobria no "Finalizar", com o aviso no topo
   * da pagina. Agora o checkout pergunta antes e abre o login ali mesmo.
   * Revela o mesmo que o 409 do guestCheckout ja revelava; limitado no bucket auth.
   */
  async customerAccountCheck(dto: { whatsapp?: string; cpf?: string; email?: string }) {
    const whatsapp = String(dto.whatsapp || '').replace(/\D/g, '')
    const cpf = String(dto.cpf || '').replace(/\D/g, '')
    const email = String(dto.email || '').trim().toLowerCase()
    const or: Prisma.CustomerWhereInput[] = []
    if (whatsapp.length === 10 || whatsapp.length === 11) or.push({ whatsapp })
    if (cpf.length === 11) or.push({ cpf })
    if (email.includes('@') && !email.endsWith('@checkout.local')) or.push({ email })
    if (!or.length) return { exists: false }
    const found = await this.prisma.customer.findFirst({
      where: { OR: or, password: { not: null } },
      select: { whatsapp: true, cpf: true, email: true },
    })
    if (!found) return { exists: false }
    const via = found.whatsapp === whatsapp ? 'whatsapp' : found.cpf === cpf ? 'cpf' : 'email'
    return { exists: true, via }
  }

  async guestCheckout(dto: CreateGuestCheckoutDto, ctx?: DeviceContext) {
    const allowGuestCheckout = (process.env.ALLOW_GUEST_CHECKOUT || 'true').toLowerCase() !== 'false'
    if (!allowGuestCheckout) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Checkout convidado desabilitado',
        error: 'Nao autorizado',
      })
    }

    const name = String(dto.name || '').trim()
    const whatsapp = String(dto.whatsapp || '').replace(/\D/g, '')
    const cpfInput = String(dto.cpf || '').replace(/\D/g, '')
    const emailInput = String(dto.email || '').trim().toLowerCase()

    if (!name || !whatsapp) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Nome e WhatsApp são obrigatórios para checkout convidado',
        error: 'Dados invalidos',
      })
    }

    // CPF real (nao mais gerado a partir do whatsapp): sem ele, o
    // antifraude de frete gratis e a deduplicacao de cliente por CPF
    // (linha OR abaixo) nunca tinham um identificador de verdade pra
    // cruzar contra outro pedido.
    if (!isValidCpf(cpfInput)) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'CPF inválido. Confira os números para finalizar o pedido.',
        error: 'Dados invalidos',
      })
    }
    const cpf = cpfInput
    await this.assertIdentityAllowed({ cpf, whatsapp, email: emailInput || null }, ctx)

    const existing = await this.prisma.customer.findFirst({
      where: {
        OR: [{ whatsapp }, { cpf }, ...(emailInput ? [{ email: emailInput }] : [])],
      },
    })

    if (existing) {
      // Auditoria 360 JON-131: o OR acima casa por QUALQUER UM dos tres
      // identificadores -- so o e-mail da vitima ja bastava pra emitir o JWT
      // completo dela, mesmo numa conta protegida por senha (ex: cliente que
      // se cadastrou de verdade, nao um guest). Conta com senha exige prova
      // de posse (login normal); conta de origem guest (sem senha) continua
      // reconhecendo o cliente que volta sem senha nenhuma, que e o
      // comportamento que o checkout convidado sempre teve por decisao de
      // produto (ver comentario em buildCustomerTokenResponse).
      if (existing.password) {
        throw new ConflictException({
          statusCode: 409,
          message: 'Já existe uma conta com esses dados. Entre com sua senha para continuar.',
          error: 'Conta ja cadastrada',
        })
      }

      // So autocorrige o caso especifico de DDD faltando (numero salvo
      // truncado por um bug antigo) -- o novo numero precisa terminar
      // exatamente com o numero salvo, senao seria dar a qualquer um que
      // souber o CPF/e-mail do cliente o poder de trocar o contato dele
      // pra um numero arbitrario (sequestro de conta). Nunca mexe no nome.
      const isDddFix =
        existing.whatsapp !== whatsapp &&
        whatsapp.length > existing.whatsapp.length &&
        whatsapp.endsWith(existing.whatsapp)
      // 01/10/2026: reconhecia por QUALQUER um dos dados -- so o CPF (ou o
      // e-mail) de outra pessoa que comprou sem senha ja devolvia o token dela,
      // com enderecos e pedidos. Agora o cliente que volta precisa repetir CPF
      // E WhatsApp do cadastro; um so batendo e outra pessoa (ou dado errado).
      // Cadastro antigo com CPF invalido (digitado errado antes da validacao):
      // mesmo WhatsApp e CPF novo valido e livre -> corrige em vez de barrar.
      if (existing.whatsapp === whatsapp && existing.cpf !== cpf && !isValidCpf(existing.cpf)) {
        const owner = await this.prisma.customer.findFirst({ where: { cpf, id: { not: existing.id } }, select: { id: true } })
        if (!owner) {
          const fixed = await this.prisma.customer.update({ where: { id: existing.id }, data: { cpf } })
          this.rememberIdentity(fixed, ctx)
          return this.buildCustomerTokenResponse(fixed)
        }
      }
      if (existing.cpf !== cpf || (existing.whatsapp !== whatsapp && !isDddFix)) {
        throw new ConflictException({
          statusCode: 409,
          message: 'Esse CPF ou WhatsApp já está em outro cadastro. Use o mesmo CPF e WhatsApp da sua primeira compra, ou fale com a loja.',
          error: 'Dados de outro cadastro',
        })
      }
      const updated = isDddFix
        ? await this.prisma.customer.update({ where: { id: existing.id }, data: { whatsapp } })
        : existing
      this.rememberIdentity(updated, ctx)
      return this.buildCustomerTokenResponse(updated)
    }

    const customer = await this.prisma.customer.create({
      data: {
        name,
        whatsapp,
        cpf,
        ...(emailInput ? { email: emailInput } : {}),
        origin: 'guest_checkout',
      },
    })

    this.rememberIdentity(customer, ctx)
    return this.buildCustomerTokenResponse(customer)
  }

  async listStaff(tenantId: string) {
    const staff = await this.prisma.admin.findMany({
      where: { tenantId },
      select: { id: true, email: true, name: true, role: true, moduleAccess: true, active: true, createdAt: true, lastSeenAt: true },
      orderBy: { createdAt: 'desc' },
    })

    const accessRows = await this.prisma.userStoreAccess.findMany({
      where: { userId: { in: staff.map((s) => s.id) }, role: { key: { startsWith: 'staff_' } } },
      select: { userId: true, role: { select: { permissions: { select: { permission: { select: { key: true } } } } } } },
    })
    const permissionsByUserId = new Map<string, string[]>()
    for (const row of accessRows) {
      permissionsByUserId.set(row.userId, row.role.permissions.map((p) => p.permission.key))
    }

    return staff.map((s) => ({ ...s, permissions: permissionsByUserId.get(s.id) || [] }))
  }

  async updateStaff(id: string, dto: UpdateStaffDto, actorId?: string, actorTenantId?: string) {
    // JON-142 (Auditoria 360, High): findUnique so por id deixava admin de UM
    // tenant editar/reativar staff de OUTRO so adivinhando o id -- nada aqui
    // conferia tenant. findFirst com tenantId do ator fecha isso.
    const staff = await this.prisma.admin.findFirst({ where: { id, tenantId: actorTenantId || DEFAULT_TENANT_ID } })
    if (!staff) throw new NotFoundException('Membro nao encontrado')
    // Admin so edita a propria conta de admin, nunca a de outro -- senao uma
    // conta admin comprometida troca email/senha de qualquer outra (account
    // takeover). Editar staff normal continua livre pra qualquer admin.
    if (staff.role === 'admin' && staff.id !== actorId) {
      throw new ForbiddenException('Nao e possivel editar outra conta admin')
    }

    const data: Record<string, unknown> = {}
    if (dto.name) data.name = dto.name
    if (dto.email) data.email = dto.email
    if (dto.password) {
      data.password = await bcrypt.hash(dto.password, 10)
      // JON-138: revoga qualquer JWT emitido antes desta troca.
      data.tokenVersion = { increment: 1 }
    }

    const isMaster = staff.role === 'admin'
    // JON-74: mesma trava do register() -- editar staff pra incluir 'admin'
    // no moduleAccess produzia a mesma conta que anuncia acesso e o login
    // sempre rejeita.
    if (!isMaster && dto.moduleAccess?.includes('admin')) {
      throw new BadRequestException('Modulo "admin" so esta disponivel para Administrador Master.')
    }
    if (!isMaster && dto.moduleAccess) data.moduleAccess = dto.moduleAccess

    const updated = await this.prisma.admin.update({
      where: { id },
      data,
      select: { id: true, email: true, name: true, role: true, moduleAccess: true, active: true, createdAt: true },
    })

    const tenantId = staff.tenantId || DEFAULT_TENANT_ID
    if (!isMaster && dto.permissions) {
      await this.syncStaffPermissions(id, tenantId, DEFAULT_STORE_ID, dto.permissions)
    }
    if (!isMaster && dto.moduleAccess?.includes('delivery')) {
      await this.ensureDriverProfile(id, tenantId, DEFAULT_STORE_ID, updated.name)
    } else if (dto.name) {
      await this.prisma.driver.updateMany({ where: { adminId: id }, data: { name: updated.name } })
    }

    return updated
  }

  async toggleStaffActive(id: string, actorTenantId?: string) {
    const staff = await this.prisma.admin.findFirst({ where: { id, tenantId: actorTenantId || DEFAULT_TENANT_ID } })
    if (!staff) throw new NotFoundException('Membro nao encontrado')
    if (staff.role === 'admin') {
      throw new ForbiddenException('Conta admin nao pode ser desativada por aqui')
    }
    return this.prisma.admin.update({
      where: { id },
      data: { active: !staff.active },
      select: { id: true, email: true, name: true, role: true, active: true, createdAt: true },
    })
  }

  private buildCustomerTokenResponse(customer: {
    id: string
    email: string | null
    name: string
    cpf: string
    whatsapp: string
    tenantId?: string
    blocked?: boolean
    blockedReason?: string | null
    password?: string | null
    tokenVersion?: number
  }) {
    if (customer.blocked) {
      throw new ForbiddenException({
        statusCode: 403,
        message: customer.blockedReason || 'Sua conta está suspensa. Fale com a loja para saber mais.',
        error: 'Conta suspensa',
      })
    }

    const tenantId = customer.tenantId || DEFAULT_TENANT_ID
    const storeId = DEFAULT_STORE_ID
    const access_token = this.jwtService.sign(
      {
        id: customer.id,
        email: customer.email,
        name: customer.name,
        cpf: customer.cpf,
        whatsapp: customer.whatsapp,
        role: 'customer',
        tenantId,
        storeId,
        tokenVersion: customer.tokenVersion ?? 0,
      },
      // Cliente fica logado por 30 dias; equipe (admin/separacao/entrega)
      // continua nas 24h do padrao do modulo -- conta que opera a loja tem
      // que expirar rapido, conta de comprador nao.
      //
      // O prazo longo e aceitavel AQUI por dois motivos concretos: (1) a conta
      // nao guarda meio de pagamento -- dinheiro, PIX e cartao acontecem na
      // entrega, entao nao ha o que um token roubado gaste; (2) o proprio
      // guestCheckout ja entrega token pra quem souber nome + WhatsApp + CPF,
      // entao essa e a regua de acesso a conta por decisao de produto, e 30
      // dias nao a move.
      //
      // Quando a conta passar a guardar cartao, ou quando for preciso derrubar
      // a sessao de alguem, isto aqui vira refresh token com sessao no banco:
      // token assinado nao tem revogacao.
      { expiresIn: CUSTOMER_TOKEN_TTL },
    )

    return {
      access_token,
      user: {
        id: customer.id,
        email: customer.email,
        name: customer.name,
        cpf: customer.cpf,
        whatsapp: customer.whatsapp,
        role: 'customer',
        tenantId,
        storeId,
        // Conta de checkout convidado nasce sem senha e nao consegue voltar a
        // entrar. A tela usa isso pra oferecer a criacao de senha ao cliente
        // certo, em vez de oferecer pra todo mundo. Booleano, nunca o hash.
        hasPassword: Boolean(customer.password),
      },
    }
  }
}
