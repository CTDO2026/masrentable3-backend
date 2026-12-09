import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { generateKeyPairSync } from 'node:crypto';
import { Mr2LecturaService } from 'src/mr2/mr2-lectura.service';
import { UserRole } from 'src/mr2/enums/mr2.enums';
import { JwtStrategy } from './jwt.strategy';
import { JwtPayload } from '../interfaces/jwt-payload.interface';

const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = publicKey.export({ type: 'spki', format: 'pem' }).toString();

const ID = '6c7a2e2b-55a1-4b8f-9d0e-1f2a3b4c5d6e';
const TOKEN: JwtPayload = {
  sub: ID,
  name: 'Token',
  email: 'viejo@x.test',
  role: UserRole.SUPER_USER,
  entidadId: null,
  mustChangePassword: false,
};

function estrategia(usuario: Record<string, unknown> | null) {
  const config = { get: jest.fn().mockReturnValue(PEM.replace(/\n/g, '\\n')) } as unknown as ConfigService;
  const mr2 = { usuario: jest.fn().mockResolvedValue(usuario) } as unknown as Mr2LecturaService;
  return new JwtStrategy(config, mr2);
}

const activo = {
  id: ID,
  name: 'Consultora',
  email: 'c@x.test',
  role: UserRole.PROFESIONAL_ENTIDAD,
  entidadId: 'e1',
  isActive: true,
  mustChangePassword: false,
  accesoMr3: true,
};

describe('JwtStrategy (tokens de MasRentable2)', () => {
  it('toma rol y entidad de la base de MR2, no del token', async () => {
    await expect(estrategia(activo).validate(TOKEN)).resolves.toMatchObject({
      sub: ID,
      role: UserRole.PROFESIONAL_ENTIDAD,
      entidadId: 'e1',
      email: 'c@x.test',
    });
  });

  it('rechaza una cuenta que ya no existe', async () => {
    await expect(estrategia(null).validate(TOKEN)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rechaza una cuenta desactivada en MR2 aunque el token siga vigente', async () => {
    await expect(estrategia({ ...activo, isActive: false }).validate(TOKEN)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('no deja entrar al rol retirado', async () => {
    await expect(estrategia({ ...activo, role: UserRole.ANALISTA_ENTIDAD }).validate(TOKEN)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('no deja entrar a una cuenta sin el acceso a MR3 activado en MR2', async () => {
    await expect(estrategia({ ...activo, accesoMr3: false }).validate(TOKEN)).rejects.toMatchObject({
      response: { code: 'SIN_ACCESO_MR3' },
    });
  });

  it('exige el cambio de contraseña pendiente en MR2', async () => {
    await expect(estrategia({ ...activo, mustChangePassword: true }).validate(TOKEN)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
