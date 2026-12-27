import type { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import type { Destinatario } from '../domain/alerta.repository';

/** El dueño de las alertas, siempre del token. */
export function destinatario(usuario: AuthenticatedUser): Destinatario {
  return { tenantId: usuario.tenantId, usuarioId: usuario.userId };
}
