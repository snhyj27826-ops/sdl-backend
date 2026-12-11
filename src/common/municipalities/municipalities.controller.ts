import { Controller, Get, Header, Module } from '@nestjs/common';
import { MUNICIPALITIES } from './municipalities';

// The fixed list behind every municipality dropdown: the website forms and
// sdl-admin. Public, and the same for everyone.
@Controller('municipalities')
export class MunicipalitiesController {
  @Get()
  @Header('Cache-Control', 'public, max-age=3600')
  list() {
    return MUNICIPALITIES;
  }
}

@Module({ controllers: [MunicipalitiesController] })
export class MunicipalitiesModule {}
