import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { NameField } from '../common/dto.js';

const MAX_CENTS = 100_000_00;

export class CreateExpenseDto {
  @IsUUID()
  id: string;

  @NameField(80)
  title: string;

  @IsInt()
  @Min(1)
  @Max(MAX_CENTS)
  cents: number;

  @IsUUID()
  paidById: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  sharedWith: string[];
}

/** One of the debts of the current list. */
export class SettleDto {
  @IsUUID()
  id: string;

  @IsUUID()
  fromId: string;

  @IsUUID()
  toId: string;

  @IsInt()
  @Min(1)
  cents: number;
}
