import { IsOptional, IsString, MaxLength } from 'class-validator'

export class CustomerGoogleDto {
  /** ID token devolvido pelo botao do Google. */
  @IsString()
  @MaxLength(4096)
  credential: string

  // Primeiro acesso: o Google nao informa CPF nem WhatsApp.
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string

  @IsOptional()
  @IsString()
  @MaxLength(20)
  cpf?: string

  @IsOptional()
  @IsString()
  @MaxLength(20)
  whatsapp?: string

  /** Para ligar o Google a uma conta que ja tem senha. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string
}
