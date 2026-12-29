import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { BADGE_KEYS, type BadgeKey } from './badges.js';
import {
  AUTO_SELL_MODES,
  type AutoSellMode,
  BOX_BATCHES,
  type BoxBatch,
  TAP_BURST,
} from './catalog.js';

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

export class OpenBatchDto extends ActionDto {
  @IsIn(BOX_BATCHES)
  count: BoxBatch = BOX_BATCHES[0];
}

export class UseItemDto extends ActionDto {
  @IsInt()
  @Min(1)
  @Max(10_000)
  count = 1;
}

/** Taps are sent in groups. */
export class TapDto extends ActionDto {
  @IsInt()
  @Min(1)
  @Max(TAP_BURST)
  taps: number;
}

export class BadgeDto extends ActionDto {
  /** NONE shows nothing. */
  @IsIn([...BADGE_KEYS, 'NONE'])
  badge: BadgeKey | 'NONE';
}

export class AutoSellDto extends ActionDto {
  @IsIn(AUTO_SELL_MODES)
  mode: AutoSellMode;

  /** "CHARACTER:VARIANT". Only used by CHOSEN, but always replaced. */
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsString({ each: true })
  versions: string[];
}
