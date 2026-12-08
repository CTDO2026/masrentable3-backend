import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TURNSTILE_HEADER, TURNSTILE_KEY } from '@common/decorators/turnstile.decorator';
import { TurnstileService } from '@common/services/turnstile.service';

/**
 * Runs first among the global guards, so an unverified request never reaches the attendance
 * matching, which reads MasRentable2.
 *
 * Does nothing on a route without @Turnstile(), which is every route but the attendance form.
 */
@Injectable()
export class TurnstileGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly turnstile: TurnstileService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const exigido = this.reflector.getAllAndOverride<boolean>(TURNSTILE_KEY, [context.getHandler(), context.getClass()]);
    if (!exigido) return true;

    const request = context.switchToHttp().getRequest<{ headers: Record<string, string | string[] | undefined>; ip?: string }>();
    const bruto = request.headers[TURNSTILE_HEADER];
    const token = Array.isArray(bruto) ? bruto[0] : bruto;

    await this.turnstile.verificar(token, request.ip);
    return true;
  }
}
