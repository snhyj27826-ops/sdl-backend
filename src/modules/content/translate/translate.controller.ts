import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  Post,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { grants, Permission, Role } from '../../auth/roles.enum';
import { TranslateDto } from './dto/translate.dto';
import { TranslateService } from './translate.service';

// The sdl-admin areas whose forms have texts in three languages.
export const TRANSLATE_PERMISSIONS = [
  Permission.Documents,
  Permission.Organization,
  Permission.History,
  Permission.Branches,
  Permission.News,
];

// Staff who hold any one of those areas.
@Injectable()
export class TranslatorGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user } = context.switchToHttp().getRequest();
    const held: string[] = user?.permissions ?? [];
    return (
      user?.role === Role.Staff &&
      TRANSLATE_PERMISSIONS.some((permission) => grants(held, permission))
    );
  }
}

@Controller('admin/translate')
@UseGuards(JwtAuthGuard, TranslatorGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class TranslateController {
  constructor(private readonly translations: TranslateService) {}

  // Whether the server has an API key, so sdl-admin can hide the button.
  @Get()
  status() {
    return { enabled: this.translations.enabled };
  }

  // Changes nothing; the admin reviews the result and saves the form.
  @Post()
  @HttpCode(200)
  translate(@Body() dto: TranslateDto) {
    return this.translations.translate(dto.fields);
  }
}
