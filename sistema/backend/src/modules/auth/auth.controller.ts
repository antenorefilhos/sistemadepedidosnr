import type { Request } from 'express'
import { deviceContextFrom } from '../fraud/fraud.util'
import { Controller, Post, Body, Get, Patch, Param, HttpCode, HttpStatus, UseGuards, Req, UnauthorizedException } from '@nestjs/common'
import { ApiTags, ApiOperation, ApiResponse, ApiBody, ApiBearerAuth } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { AuthService } from './auth.service'
import { CreateAdminDto, UpdateStaffDto } from './dto/create-admin.dto'
import { CreateCustomerRegisterDto } from './dto/create-customer-register.dto'
import { CreateGuestCheckoutDto } from './dto/create-guest-checkout.dto'
import { LoginDto, CustomerLoginDto } from './dto/login.dto'
import { CustomerGoogleDto } from './dto/customer-google.dto'
import { CustomerLoginCodeDto, CustomerLoginCodeVerifyDto } from './dto/customer-login-code.dto'
import { CustomerLoginCodeService } from './customer-login-code.service'
import { CustomerAccountCheckDto, CustomerForgotPasswordDto, ForgotPasswordDto, ResetPasswordDto, SetPasswordDto, UpdateCustomerProfileDto } from './dto/forgot-password.dto'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { RolesGuard } from '../../common/guards/roles.guard'
import { Roles } from '../../common/decorators/roles.decorator'
import { PrismaService } from '../../common/prisma.service'
import { RelaxedThrottle } from '../../common/decorators/relaxed-throttle.decorator'

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly prisma: PrismaService,
    private readonly loginCodes: CustomerLoginCodeService,
  ) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Login de Administrador',
    description: 'Autentica um administrador e retorna um token JWT.',
  })
  @ApiBody({
    type: LoginDto,
    description: 'Credenciais de login (email e password)',
  })
  @ApiResponse({
    status: 200,
    description: 'Login realizado com sucesso',
    schema: {
      example: {
        access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
        user: {
          id: 1,
          email: 'admin@antenorefilhos.com.br',
          role: 'admin',
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Credenciais inválidas',
  })
  login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto)
  }

  @Post('customer/login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Login de Cliente',
    description: 'Autentica um cliente e retorna um token JWT.',
  })
  @ApiBody({
    type: CustomerLoginDto,
    description: 'identifier (e-mail, CPF ou celular) e password',
  })
  @ApiResponse({
    status: 200,
    description: 'Login realizado com sucesso',
    schema: {
      example: {
        access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
        user: {
          id: 1,
          email: 'cliente@email.com',
          role: 'customer',
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Credenciais inválidas',
  })
  customerLogin(@Body() dto: CustomerLoginDto, @Req() req?: Request) {
    return this.authService.customerLogin(dto, deviceContextFrom(req as never))
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Solicitar redefinicao de senha (admin)',
    description: 'Envia um link de redefinicao por e-mail se a conta existir. Resposta sempre generica.',
  })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email)
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Redefinir senha com token (admin)',
    description: 'Troca a senha usando o token recebido por e-mail.',
  })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.newPassword)
  }

  @Post('customer/account-check')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Os dados do checkout convidado ja sao de uma conta com senha?',
    description: 'O checkout abre o login na hora, em vez de recusar so no Finalizar.',
  })
  customerAccountCheck(@Body() dto: CustomerAccountCheckDto) {
    return this.authService.customerAccountCheck(dto)
  }

  @Post('customer/forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Solicitar redefinicao de senha (cliente)',
    description: 'Envia um link de redefinicao por e-mail se a conta existir. Resposta sempre generica.',
  })
  customerForgotPassword(@Body() dto: CustomerForgotPasswordDto) {
    return this.authService.customerForgotPassword(dto.identifier ?? dto.email ?? '')
  }

  @Post('customer/reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Redefinir senha com token (cliente)',
    description: 'Troca a senha usando o token recebido por e-mail.',
  })
  customerResetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.customerResetPassword(dto.token, dto.newPassword)
  }

  @Post('customer/set-password')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Definir senha da propria conta (cliente)',
    description:
      'Conta criada pelo checkout convidado nasce sem senha e por isso nao consegue voltar a entrar. ' +
      'Esta rota deixa o cliente autenticado definir a dele. Se ja houver senha, exige a atual.',
  })
  customerSetPassword(@Req() req: { user?: { id?: string; role?: string } }, @Body() dto: SetPasswordDto) {
    // O id vem SEMPRE do token, nunca do corpo: aceitar customerId do cliente
    // deixaria qualquer autenticado trocar a senha de outra pessoa.
    const customerId = req.user?.id
    if (!customerId || req.user?.role !== 'customer') {
      throw new UnauthorizedException('Rota exclusiva de cliente.')
    }
    return this.authService.customerSetPassword(customerId, dto.newPassword, dto.currentPassword)
  }

  @Patch('customer/profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ auth: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Atualizar os proprios dados (cliente)',
    description: 'Nome, e-mail e WhatsApp da conta do cliente autenticado. CPF nao muda por aqui. Devolve token novo.',
  })
  customerUpdateProfile(@Req() req: { user?: { id?: string; role?: string } }, @Body() dto: UpdateCustomerProfileDto) {
    // O id vem SEMPRE do token: aceitar do corpo deixaria um cliente mudar a conta de outro.
    const customerId = req.user?.id
    if (!customerId || req.user?.role !== 'customer') {
      throw new UnauthorizedException('Rota exclusiva de cliente.')
    }
    return this.authService.customerUpdateProfile(customerId, dto)
  }

  @Post('customer/register')
  @Throttle({ auth: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Registro de novo Cliente',
    description: 'Cria uma nova conta de cliente e retorna um token JWT.',
  })
  @ApiBody({
    type: CreateCustomerRegisterDto,
    description: 'Dados do cliente',
  })
  @ApiResponse({
    status: 201,
    description: 'Cliente registrado com sucesso',
  })
  @ApiResponse({
    status: 400,
    description: 'Dados inválidos ou cliente já existe',
  })
  customerRegister(@Body() dto: CreateCustomerRegisterDto, @Req() req?: Request) {
    return this.authService.customerRegister(dto, deviceContextFrom(req as never))
  }

  @Post('customer/login-code')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Pedir codigo de 6 numeros por e-mail (cliente)',
    description: 'SENT (com o e-mail mascarado), NOT_FOUND, NO_EMAIL ou EMAIL_DOWN.',
  })
  customerLoginCode(@Body() dto: CustomerLoginCodeDto) {
    return this.loginCodes.request(dto.identifier)
  }

  @Post('customer/login-code/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Entrar com o codigo recebido por e-mail (cliente)',
    description: 'Devolve a sessao e um passwordToken de uso unico para criar a senha nova, se quiser.',
  })
  customerLoginCodeVerify(@Body() dto: CustomerLoginCodeVerifyDto, @Req() req?: Request) {
    return this.loginCodes.verify(dto.identifier, dto.code, deviceContextFrom(req as never))
  }

  @Post('customer/google')
  @HttpCode(HttpStatus.OK)
  @Throttle({ auth: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Entrar com Google (cliente)',
    description: 'Recebe o ID token do Google. Devolve a sessao (OK) ou o que falta: NEEDS_PROFILE (CPF e WhatsApp) ou PASSWORD_REQUIRED.',
  })
  customerGoogle(@Body() dto: CustomerGoogleDto, @Req() req?: Request) {
    return this.authService.customerGoogleLogin(dto, deviceContextFrom(req as never))
  }

  @Post('customer/guest-checkout')
  @HttpCode(HttpStatus.OK)
  @Throttle({ checkout: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Autenticação para checkout convidado',
    description: 'Cria ou reutiliza um cliente a partir do WhatsApp e retorna token para finalizar pedido sem login explícito.',
  })
  @ApiBody({
    type: CreateGuestCheckoutDto,
    description: 'Dados mínimos do cliente convidado',
  })
  @ApiResponse({
    status: 200,
    description: 'Checkout convidado autorizado com sucesso',
  })
  guestCheckout(@Body() dto: CreateGuestCheckoutDto, @Req() req?: Request) {
    return this.authService.guestCheckout(dto, deviceContextFrom(req as never))
  }

  @Post('register')
  @RelaxedThrottle()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Registro de novo Administrador',
    description: 'Cria uma nova conta de administrador (requer autenticação de admin).',
  })
  @ApiBody({
    type: CreateAdminDto,
    description: 'Dados do administrador',
  })
  @ApiResponse({
    status: 201,
    description: 'Administrador registrado com sucesso',
  })
  @ApiResponse({
    status: 400,
    description: 'Dados inválidos ou admin já existe',
  })
  register(@Body() createAdminDto: CreateAdminDto) {
    return this.authService.register(createAdminDto)
  }

  @Get('permissions')
  @RelaxedThrottle()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Catalogo de permissoes granulares disponiveis' })
  listPermissions() {
    return this.prisma.permission.findMany({
      select: { key: true, description: true },
      orderBy: { key: 'asc' },
    })
  }

  @Get('staff')
  @RelaxedThrottle()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Listar membros da equipe' })
  listStaff(@Req() req: any) {
    const tenantId = req.user?.tenantId || 'tenant_default'
    return this.authService.listStaff(tenantId)
  }

  @Patch('staff/:id')
  @RelaxedThrottle()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Editar membro da equipe' })
  updateStaff(@Param('id') id: string, @Body() dto: UpdateStaffDto, @Req() req: any) {
    return this.authService.updateStaff(id, dto, req.user?.id, req.user?.tenantId)
  }

  @Post('staff/:id/toggle-active')
  @RelaxedThrottle()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Ativar/desativar membro da equipe' })
  toggleStaffActive(@Param('id') id: string, @Req() req: any) {
    return this.authService.toggleStaffActive(id, req.user?.tenantId)
  }
}
