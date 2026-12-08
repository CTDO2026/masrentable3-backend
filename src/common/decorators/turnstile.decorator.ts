import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';

export const TURNSTILE_KEY = 'turnstile';

/** The header Cloudflare's own widget names its field, kept so the two sides read alike. */
export const TURNSTILE_HEADER = 'cf-turnstile-response';

/**
 * Requires a valid Turnstile token on a route.
 *
 * Opt IN, unlike the audit interceptor: a captcha on an authenticated route would ask a person
 * who is already identified to prove they are a person, so this belongs only on what is
 * reachable without a session.
 *
 * The token travels in a header rather than the body because the global ValidationPipe runs
 * with `forbidNonWhitelisted`, so a field absent from the DTO would be rejected with a 400
 * before any guard could read it — and because the alternative is adding an infrastructure
 * field to every public DTO in the codebase.
 */
export const Turnstile = () =>
  applyDecorators(
    SetMetadata(TURNSTILE_KEY, true),
    ApiHeader({
      name: TURNSTILE_HEADER,
      required: false,
      description: 'Token de Cloudflare Turnstile. Obligatorio cuando TURNSTILE_SECRET_KEY está configurada.',
    }),
  );
