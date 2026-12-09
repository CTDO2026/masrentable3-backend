import { ConfigService } from '@nestjs/config';
import { Mr2ApiClient, Mr2ApiError } from './mr2-api.client';

const SECRETO = 's'.repeat(40);

function cliente() {
  const valores: Record<string, string> = { mr2_api_url: 'http://mr2.test/api/v1/', mr2_service_secret: SECRETO };
  return new Mr2ApiClient({ get: (clave: string) => valores[clave] } as unknown as ConfigService);
}

describe('Mr2ApiClient', () => {
  const fetchOriginal = global.fetch;
  afterEach(() => {
    global.fetch = fetchOriginal;
  });

  it('manda el secreto y la cuenta que actúa, y desenvuelve `data`', async () => {
    const fetchMock = jest.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, data: { ok: 1 } }), { status: 200 }));
    global.fetch = fetchMock;

    await expect(cliente().solicitar('POST', '/servicio-mr3/x', { body: { a: 1 }, actuadoPor: 'u1' })).resolves.toEqual({ ok: 1 });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://mr2.test/api/v1/servicio-mr3/x');
    expect(init.headers).toMatchObject({ 'x-servicio-secreto': SECRETO, 'x-actuado-por': 'u1', 'content-type': 'application/json' });
  });

  it('convierte el error de MR2 en Mr2ApiError con su código', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ code: 'SERVICIO_NO_AUTORIZADO', message: 'no' }), { status: 401 }));

    await expect(cliente().verificar()).rejects.toMatchObject({ status: 401, code: 'SERVICIO_NO_AUTORIZADO' });
  });

  it('sincronizarSeguimientos manda el lote por PUT, sin cuenta que actúa, y devuelve los resultados', async () => {
    const resultados = [{ id: 'a', resultado: 'APLICADO' }];
    const fetchMock = jest.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, data: { resultados } }), { status: 200 }));
    global.fetch = fetchMock;

    await expect(cliente().sincronizarSeguimientos([])).resolves.toEqual(resultados);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://mr2.test/api/v1/servicio-mr3/seguimientos');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ seguimientos: [] });
    expect(init.headers).not.toHaveProperty('x-actuado-por');
  });

  it('un MR2 caído es status 0, no una excepción cruda', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed'));
    const error = await cliente()
      .verificar()
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Mr2ApiError);
    expect(error).toMatchObject({ status: 0, code: 'MR2_INALCANZABLE' });
  });
});
