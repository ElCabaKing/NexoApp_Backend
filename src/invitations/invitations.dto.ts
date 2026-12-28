import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../auth/password.service.js';
import { EmailField, NameField } from '../common/dto.js';

export class CreateInvitationDto {
  @EmailField()
  email: string;
}

export class InvitationTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  token: string;
}

export class AcceptInvitationDto extends InvitationTokenDto {
  @NameField(80)
  displayName: string;

  @IsString()
  @MinLength(MIN_PASSWORD_LENGTH)
  @MaxLength(MAX_PASSWORD_LENGTH)
  password: string;

  /** The version of the terms the person was shown and accepted. */
  @IsString()
  @MaxLength(20)
  termsVersion: string;
}
