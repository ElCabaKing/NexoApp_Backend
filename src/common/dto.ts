import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, isEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

const transformString = (change: (value: string) => string) =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? change(value) : value));

const MAX_EMAIL_LENGTH = 254;

export const EmailField = () =>
  applyDecorators(transformString(normalizeEmail), IsEmail(), MaxLength(MAX_EMAIL_LENGTH));

/** The rule of EmailField, for values that do not come from a request. */
export const isValidEmail = (email: string) => isEmail(email) && email.length <= MAX_EMAIL_LENGTH;

/** A required single-line name, stored trimmed. */
export const NameField = (maxLength: number) =>
  applyDecorators(
    transformString((value) => value.trim()),
    IsString(),
    IsNotEmpty(),
    MaxLength(maxLength),
  );
