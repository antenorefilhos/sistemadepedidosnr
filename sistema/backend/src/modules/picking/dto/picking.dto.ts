import { IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator'

export class CreatePickingTaskDto {
  @IsString()
  orderId: string

  @IsOptional()
  @IsString()
  assignedToId?: string

  @IsOptional()
  @IsDateString()
  slaDueAt?: string

  @IsOptional()
  @IsNumber()
  priority?: number
}

export class AssignPickingTaskDto {
  @IsString()
  pickerId: string
}

/** Quem esta separando (PickerPerson); sem ele, a separacao segue sem nome. */
export class IdentifyPickerDto {
  @IsOptional()
  @IsString()
  personId?: string
}

export class PickerPersonDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  name?: string

  @IsOptional()
  @IsBoolean()
  active?: boolean

  /** Codigo de vendedor no ERP; null apaga. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  erpCode?: number | null
}

export class CommissionPercentDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  percent: number

  /** Vazio = todos. */
  @IsOptional()
  @IsString()
  personId?: string
}

export class CommissionEnabledDto {
  @IsBoolean()
  enabled: boolean
}

export class PickPickingItemDto {
  @IsNumber()
  @Min(0.000001)
  quantity: number

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  finalWeight?: number

  @IsOptional()
  @IsString()
  barcode?: string

  /** Como o separador confirmou: camera, EAN digitado ou marcado a mao (08/10/2026). */
  @IsOptional()
  @IsIn(['CAMERA', 'TYPED', 'MANUAL'])
  method?: 'CAMERA' | 'TYPED' | 'MANUAL'

  @IsOptional()
  @IsString()
  notes?: string
}

export class MissingPickingItemDto {
  @IsString()
  reason: string

  @IsOptional()
  @IsBoolean()
  requestSubstitution?: boolean

  @IsOptional()
  @IsString()
  notes?: string
}

/** Troca sugerida para item em falta (08/10/2026). */
export class SuggestSubstitutionDto {
  @IsString()
  productId: string

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  quantity?: number

  @IsOptional()
  @IsIn(['CAMERA', 'TYPED', 'MANUAL'])
  method?: 'CAMERA' | 'TYPED' | 'MANUAL'

  @IsOptional()
  @IsString()
  barcode?: string
}

export class DecideSuggestionDto {
  @IsBoolean()
  accept: boolean
}

export class SubstitutePickingItemDto {
  @IsString()
  substituteProductId: string

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  quantity?: number

  @IsOptional()
  @IsString()
  reason?: string

  @IsOptional()
  @IsString()
  notes?: string
}

export class AddItemToOrderDto {
  @IsString()
  productId: string

  @IsNumber()
  @Min(0.000001)
  quantity: number

  @IsOptional()
  @IsString()
  notes?: string
}

export class ResetPickedItemDto {
  @IsOptional()
  @IsString()
  reason?: string
}

export class FinishPickingTaskDto {
  @IsOptional()
  @IsString()
  notes?: string
}

export class ConferencePickingTaskDto {
  @IsOptional()
  @IsString()
  justification?: string

  @IsOptional()
  @IsString()
  notes?: string
}

export class PackingChecklistDto {
  @IsOptional()
  @IsString()
  notes?: string

  @IsOptional()
  @IsArray()
  items?: Array<Record<string, unknown>>

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>
}
