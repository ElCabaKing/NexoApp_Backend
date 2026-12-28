import { IsIn, IsInt, Max, Min } from 'class-validator';
import { TAP_BURST } from './catalog.js';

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

/** Taps are sent in groups. */
export class TapDto extends ActionDto {
  @IsInt()
  @Min(1)
  @Max(TAP_BURST)
  taps: number;
}
