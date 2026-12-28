import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDate,
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { NameField } from '../common/dto.js';

export class CreateEventDto {
  @IsUUID()
  id: string;

  @NameField(80)
  title: string;

  @NameField(80)
  place: string;

  @Type(() => Date)
  @IsDate()
  startsAt: Date;
}

export class AttendanceDto {
  @IsBoolean()
  going: boolean;
}

export class CreatePollDto {
  @IsUUID()
  id: string;

  @NameField(120)
  question: string;

  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? value.map((text: unknown) => (typeof text === 'string' ? text.trim() : text))
      : value,
  )
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(6)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(80, { each: true })
  options: string[];
}

export class VoteDto {
  @IsUUID()
  optionId: string;
}
