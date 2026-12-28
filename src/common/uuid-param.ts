import { HttpStatus, Param, ParseUUIDPipe } from '@nestjs/common';

/** A malformed id is simply a resource that does not exist. */
export const UuidParam = (name: string) =>
  Param(name, new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND }));
