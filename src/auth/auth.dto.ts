import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { EmailField } from '../common/dto.js';
import { MAX_PASSWORD_LENGTH } from './password.service.js';

export class LoginDto {
  @EmailField()
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PASSWORD_LENGTH)
  password: string;
}
