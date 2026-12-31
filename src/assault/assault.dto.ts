import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsUUID } from 'class-validator';
import { type Character, CHARACTERS, keysOf } from '../tycoon/catalog.js';
import { TEAM_SIZE } from './fight.js';

export class TeamDto {
  /** Different characters, in the order they fight. */
  @IsArray()
  @ArrayMinSize(TEAM_SIZE)
  @ArrayMaxSize(TEAM_SIZE)
  @ArrayUnique()
  @IsIn(keysOf(CHARACTERS), { each: true })
  team: Character[];
}

export class AttackDto extends TeamDto {
  /** Made by the client, so that a repeated request is recognised. */
  @IsUUID()
  id: string;

  @IsUUID()
  rivalId: string;
}
