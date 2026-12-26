import { IsString, Matches, MaxLength } from 'class-validator'

export class CustomerLoginCodeDto {
  /** E-mail, CPF ou celular, igual ao login. */
  @IsString()
  @MaxLength(120)
  identifier: string
}

export class CustomerLoginCodeVerifyDto extends CustomerLoginCodeDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Digite os 6 números do código.' })
  code: string
}
