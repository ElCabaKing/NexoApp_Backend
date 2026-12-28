import { IsIn, IsInt, Min } from 'class-validator';

/** Every action names the state it was decided on (see TycoonService). */
export class ActionDto {
  @IsInt()
  @Min(0)
  revision: number;
}

export class OpenBoxDto extends ActionDto {
  @IsIn(['free', 'coins'])
  payment: 'free' | 'coins';
}
