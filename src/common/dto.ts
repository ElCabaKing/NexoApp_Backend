import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

const transformString = (change: (value: string) => string) =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? change(value) : value));

export const EmailField = () =>
  applyDecorators(transformString(normalizeEmail), IsEmail(), MaxLength(254));

/** A required single-line name, stored trimmed. */
export const NameField = (maxLength: number) =>
  applyDecorators(
    transformString((value) => value.trim()),
    IsString(),
    IsNotEmpty(),
    MaxLength(maxLength),
  );
