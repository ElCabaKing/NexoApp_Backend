import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { applyDecorators } from '@nestjs/common';

const Content = (maxLength: number) =>
  applyDecorators(IsString(), IsNotEmpty(), MaxLength(maxLength));

const Optional = () => ValidateIf((_object, value) => value !== undefined);

export class TemplateDto {
  @Content(200)
  subject: string;

  @Content(50_000)
  html: string;

  @Content(20_000)
  text: string;
}

export class TemplateDraftDto {
  @Optional()
  @Content(200)
  subject?: string;

  @Optional()
  @Content(50_000)
  html?: string;

  @Optional()
  @Content(20_000)
  text?: string;
}
