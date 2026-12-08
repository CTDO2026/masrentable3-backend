import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { JwtPayload } from '@auth/interfaces/jwt-payload.interface';
import { EnlaceAsistencia } from './entities/enlace-asistencia.entity';
import { SesionGrupal, SesionGrupalEstado } from './entities/sesion-grupal.entity';
import { PlanSeguimientoService } from './plan-seguimiento.service';
import { conConflictos } from './conflictos';

export type EstadoEnlace = 'AUN_NO_ABRE' | 'ABIERTO' | 'CERRADO';

export interface EnlaceVigente {
  url: string;
  abreAt: Date;
  cierraAt: Date;
  estado: EstadoEnlace;
}

export function estadoEnlace(enlace: Pick<EnlaceAsistencia, 'abreAt' | 'cierraAt'>, ahora = new Date()): EstadoEnlace {
  if (ahora < enlace.abreAt) return 'AUN_NO_ABRE';
  if (ahora > enlace.cierraAt) return 'CERRADO';
  return 'ABIERTO';
}

/**
 * The window a link accepts submissions in: from a quarter of the grace period before the
 * start (15 minutes with the default hour) until the grace period after the end. Issued late,
 * for a session already over, it still gives a full grace period from now.
 */
export function ventanaDelEnlace(sesion: Pick<SesionGrupal, 'inicioAt' | 'finAt'>, graciaMinutos: number, ahora = new Date()) {
  const gracia = graciaMinutos * 60_000;
  // Issued late, this is already in the past, so the link is open at once.
  const abreAt = new Date(sesion.inicioAt.getTime() - gracia / 4);
  const cierraAt = new Date(Math.max(sesion.finAt.getTime(), ahora.getTime()) + gracia);
  return { abreAt, cierraAt };
}

/**
 * A session's public attendance link.
 *
 * The token is `HMAC(ASISTENCIA_ENLACE_SECRETO, link id)` and only its SHA-256 is stored:
 * - the table alone does not open any link;
 * - staff can see the link again at any time (it is recomputed, not stored), so it never has
 *   to be reissued just because someone closed a tab, which would break it for everyone who
 *   already has it open in the meeting.
 * Issuing a new link revokes the old one; that is the way to kill a link that leaked.
 */
@Injectable()
export class EnlacesAsistenciaService {
  private readonly secreto: string;
  private readonly frontendUrl: string;
  private readonly gracia: number;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly plan: PlanSeguimientoService,
    config: ConfigService,
  ) {
    this.secreto = config.get<string>('asistencia_enlace_secreto') ?? '';
    this.frontendUrl = (config.get<string>('frontend_url') ?? '').replace(/\/+$/, '');
    this.gracia = config.get<number>('asistencia_gracia_minutos') ?? 60;
  }

  token(enlaceId: string): string {
    return createHmac('sha256', this.secreto).update(enlaceId).digest('base64url');
  }

  static hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  url(enlaceId: string): string {
    return `${this.frontendUrl}/asistencia/${this.token(enlaceId)}`;
  }

  async emitir(sesionId: string, actor: JwtPayload): Promise<EnlaceVigente> {
    return conConflictos(() =>
      this.db.transaction(async (manager) => {
        const sesion = (await this.plan.bloquearSesiones(manager, [sesionId])).get(sesionId);
        if (!sesion) throw new NotFoundException({ code: 'SESION_NOT_FOUND', message: 'No existe esa sesión' });
        if (sesion.estado !== SesionGrupalEstado.PROGRAMADA) {
          throw new ConflictException({
            code: 'SESION_NO_PROGRAMADA',
            message: 'Solo una sesión programada puede abrir un enlace de asistencia.',
          });
        }

        await this.revocar(manager, sesionId);
        const id = randomUUID();
        const enlace = await manager.save(
          manager.create(EnlaceAsistencia, {
            id,
            sesionGrupalId: sesionId,
            tokenHash: EnlacesAsistenciaService.hash(this.token(id)),
            ...ventanaDelEnlace(sesion, this.gracia),
            emitidoPor: actor.sub,
          }),
        );
        return this.describir(enlace);
      }),
    );
  }

  /**
   * Revokes the session's live link, if any: its token stops resolving (404), as if it never
   * existed. For a link that is wrong, not finished: one replaced by a new one, or one whose
   * window no longer matches the session's time. Inside the caller's transaction.
   */
  async revocar(manager: EntityManager, sesionId: string): Promise<void> {
    await manager.update(EnlaceAsistencia, { sesionGrupalId: sesionId, revocadoAt: IsNull() }, { revocadoAt: new Date() });
  }

  /**
   * Ends the live link's window now. Unlike revoking, the token still resolves: whoever opens
   * it late reads "closed" (410) rather than "invalid", and staff still see it as Cerrado.
   * Moving `abre_at` back too keeps `chk_enlace_ventana` when it is closed before opening.
   */
  async terminar(manager: EntityManager, sesionId: string): Promise<void> {
    await manager.query(
      `UPDATE enlaces_asistencia
          SET abre_at = LEAST(abre_at, now() - interval '1 second'),
              cierra_at = LEAST(cierra_at, now())
        WHERE sesion_grupal_id = $1 AND revocado_at IS NULL`,
      [sesionId],
    );
  }

  async cerrar(sesionId: string): Promise<void> {
    await this.db.transaction((manager) => this.terminar(manager, sesionId));
  }

  async vigente(sesionId: string): Promise<EnlaceVigente | null> {
    const enlace = await this.db.manager.findOne(EnlaceAsistencia, { where: { sesionGrupalId: sesionId, revocadoAt: IsNull() } });
    return enlace ? this.describir(enlace) : null;
  }

  /** The live link a token belongs to, or null. A revoked link is as good as a wrong one. */
  buscar(token: string): Promise<EnlaceAsistencia | null> {
    return this.db.manager.findOne(EnlaceAsistencia, {
      where: { tokenHash: EnlacesAsistenciaService.hash(token), revocadoAt: IsNull() },
    });
  }

  private describir(enlace: EnlaceAsistencia): EnlaceVigente {
    return { url: this.url(enlace.id), abreAt: enlace.abreAt, cierraAt: enlace.cierraAt, estado: estadoEnlace(enlace) };
  }
}
