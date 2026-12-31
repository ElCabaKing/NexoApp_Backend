import { ArrayMaxSize, IsArray, IsIn, IsInt, Matches } from 'class-validator';
import { TeamDto } from '../assault/assault.dto.js';
import { BOONS, type BoonKey } from './engine/content.js';

export class StartDto extends TeamDto {}

export class FinishDto {
  /** The version of the rules the run was played with. */
  @IsInt()
  rules: number;

  /** Far more than the longest run needs. */
  @IsArray()
  @ArrayMaxSize(3000)
  @Matches(/^[a-z]{1,10}(:\d)?$/, { each: true })
  decisions: string[];
}

export class BoonDto {
  @IsInt()
  week: number;

  @IsIn(BOONS)
  boon: BoonKey;
}
