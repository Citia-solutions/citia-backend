# ADR-19: Alertas al profesional (RF-05) — registro de hechos ocurridos, web push como canal y correo de respaldo

> **Fase:** [Fase 4 — US-05](../Fases/fase-4-us05-alertas.md) · **Feature:** [us05-alertas](../Features/us05-alertas.md) · **Plan:** [US-05](../US/05-alertas-profesional.md) · **Relacionado:** [ADR-02](ADR-02.md), [ADR-12](ADR-12.md) §4, [ADR-13](ADR-13.md) §8 y §11, [ADR-14](ADR-14.md) E6, [ADR-15](ADR-15.md), [ADR-17](ADR-17.md), [DT-28](../Deudas/DT-28.md), [DT-32](../Deudas/DT-32.md), [DT-33](../Deudas/DT-33.md), [DT-36](../Deudas/DT-36.md), [DT-43](../Deudas/DT-43.md), [DT-59](../Deudas/DT-59.md)

**Fecha:** 2026-12-27
**Estado:** ✅ **Aceptado** por el usuario el 2026-12-27, con las decisiones D1 a D9, el canal y lo marcado **(AA)**, que
propuso el desarrollador · 🔶 **en implementación** (entrega 1a)
**Relación:** es el segundo suscriptor "de verdad" del outbox que [ADR-12 §4](ADR-12.md) anticipó · **publica** por fin
`SolicitudCitaRecibida`, que ADR-12 dejó pendiente · **desbloquea una parte** de US-07.03
([ADR-14](ADR-14.md)): solo el aviso al profesional.

---

## Contexto

El profesional se entera de lo que hace el paciente **solo cuando mira la app** ([DT-43](../Deudas/DT-43.md)). El
objetivo del usuario es que se entere **sin entrar a mirar**. Una campana dentro de la app no alcanza: hace falta un canal
que llegue con Citia cerrada.

Lo que hay hoy, verificado en `develop` (`4841c8c`, 2026-12-27):

| Hecho | ¿Se publica? | Qué trae |
|---|---|---|
| El paciente confirma: `CitaConfirmada` | sí | cita, paciente, dueño (`usuarioId`), inicio y `actor.tipo = 'paciente'` |
| El paciente cancela: `CitaCancelada` | sí | lo mismo |
| El paciente pide otra hora: `ReagendamientoSolicitado` | sí | cita, dueño, solicitud y actor; **no** trae el inicio |
| Llega una solicitud del formulario público | **no** | `SolicitudesService.recibir` guarda la fila y termina |
| El riesgo de una cita cambia de nivel | no, a propósito | punto de extensión `ObservadorCambioRiesgo`, sin observadores |

- El frontend no tiene service worker ni manifest, y el backend no tiene envío push.
- Cada organización tiene un solo usuario: no existe el alta de un segundo ([DT-07](../Deudas/DT-07.md)).
- El correo del profesional no está verificado ([DT-03](../Deudas/DT-03.md)).
- Los 100 correos diarios de Resend son de toda la plataforma ([DT-36](../Deudas/DT-36.md)), y el contador local solo ve
  los recordatorios.

## Opciones evaluadas

| Tema | Elegida | Descartada |
|---|---|---|
| **Canal fuera de la app** | **Web push, con correo de respaldo.** Llega en segundos, no gasta cuota y el correo cubre a quien no lo active | Solo correo: gasta la cuota de los recordatorios y depende de mirar la bandeja · Solo push: quien rechaza el permiso queda sin aviso y sin saberlo |
| **Actualizar la pantalla** | **Consulta cada 30 s** con la pestaña visible. Es una ruta más, sin conexiones que mantener | SSE: menos de 3 s, pero suma reconexión, corte de sesión y manejo de los despliegues. Se puede agregar sin tocar la tabla ni la API · WebSockets: más piezas, y aquí solo habla el servidor |
| **Orden de los hechos** | **La alerta es un registro de algo que ocurrió**, con su fecha. No se deriva de comparar estados, así que el orden de llegada no la cambia | Orden por agregado en el outbox: cambia el despachador para todos los suscriptores |
| **Saber si el push llegó** | **Acuse desde el service worker** (AA) | Confiar en la respuesta del servicio push: solo dice que aceptó el mensaje, no que llegó |
| **Dónde vive** | **Módulo propio, `alerta`** | Dentro de `cita` o `solicitud`: escucha hechos de tres módulos |

## Decisión

### 1. Qué genera una alerta (D1, D9)

| Tipo | Hecho | Fuera de la app |
|---|---|---|
| `cita_confirmada` | `CitaConfirmada` con actor `paciente` | no: solo campana |
| `cita_cancelada` | `CitaCancelada` con actor `paciente` | push y respaldo |
| `otra_hora_solicitada` | `ReagendamientoSolicitado` | push y respaldo |
| `solicitud_recibida` | `SolicitudCitaRecibida` (**nuevo**) | push y respaldo |
| `cita_riesgo_alto` | `RiesgoCitaCambiado` (**nuevo**) cuando el nivel es `alto` | no: solo campana |

**Lo que hace el profesional nunca le avisa**, tampoco cuando registra algo a pedido del paciente. El cierre automático
de una cita sin respuesta (actor `sistema`) tampoco genera alerta.

### 2. A quién le llega (D7)

Al **dueño de la cita**. Una solicitud nueva no tiene dueño, así que llega a **todos los usuarios de la organización**.
Cada destinatario tiene su propia fila, con su propia marca de leída.

### 3. La alerta es un hecho ocurrido, no un estado (cierra la pregunta de DT-32)

- Guarda ids, tipo, la hora de la cita **en ese momento** y cuándo ocurrió. No guarda nombres ni textos: el nombre del
  paciente se lee al mostrarla, dentro de la app.
- **Idempotente** por `(usuario, hecho del outbox)`: un hecho repetido no crea otra.
- Se ordena por cuándo ocurrió, no por cuándo llegó. "El paciente confirmó" y "el paciente canceló" son dos registros
  ciertos en cualquier orden de llegada.
- El riesgo alto es la excepción: ahí sí se **reconcilia**. Al recibir el hecho se relee la última evaluación, y solo hay
  alerta si sigue en `alto` y la cita sigue vigente y futura. Una por cita y hora agendada.
- **Resolver una solicitud marca leídas sus alertas** (AA): si ya la respondiste en la bandeja, no tiene sentido que
  siga pendiente ni que salga el correo.
- **También si la petición se cierra fuera de la bandeja** (decisión del usuario, 2026-12-27): cuando el paciente pide
  otra hora y después cancela, la cita se cierra, o el profesional la mueve desde el voucher, `solicitud` publica
  `SolicitudCitaDescartada` o `SolicitudCitaAceptada`, y la alerta queda leída en cualquier orden de entrega.

### 4. Web push

- **Se activa por dispositivo y con un toque explícito.** El permiso no se pide al entrar: un rechazo es difícil de
  revertir.
- **El texto no lleva el nombre del paciente** (D5), porque se ve con la pantalla bloqueada: "Un paciente canceló su cita
  del martes 29 a las 15:00". El contenido viaja cifrado hasta el navegador.
- **El suscriptor no envía nada**: deja una fila de envío por dispositivo y un job la ejecuta
  ([ADR-12 §4](ADR-12.md), regla 4).
- **Acuse** (AA): al recibir el aviso, el service worker responde a una ruta pública con el id del envío, un UUID
  aleatorio. Es lo único que prueba que llegó. La ruta responde siempre lo mismo y solo puede marcar ese envío como
  recibido.
- **El destino lo entrega el navegador**, así que el backend lo valida contra una lista de servicios push conocidos
  (AA). Sin eso, una cuenta podría hacer que el servidor llame a cualquier dirección.
- **Cerrar sesión da de baja el dispositivo.** Que el token venza no lo hace: dura un día y los avisos dejarían de llegar
  a la mañana siguiente.
- **Cambiar la contraseña corta los demás dispositivos** (AA): solo se envía a los verificados después de
  `usuarios.sesiones_validas_desde` ([ADR-15](ADR-15.md)).

- **Sonido propio con Citia a la vista** (decisión del usuario, 2026-12-27): un tono corto, con interruptor por dispositivo
  en Mi perfil. Web push no permite elegir el sonido de la notificación, así que con la app cerrada suena el del
  dispositivo. La pestaña y el service worker se coordinan para que no suenen los dos.

### 5. Correo de respaldo (D3, D4, D5, D6)

- Sale **a los 2 minutos** y solo si se cumple todo: la alerta sigue sin leer, **ningún dispositivo acusó recibo**, la
  preferencia está prendida y hay cupo. Se revisa justo antes de enviar.
- **Viene prendido**, con interruptor en Mi perfil. Tampoco lleva el nombre: el correo no está verificado y podría
  llegarle a otra persona.
- **Topes:** las alertas paran cuando la plataforma llega al **80 %** de la cuota diaria o mensual, y a **20 al día por
  organización**. El resto queda para los recordatorios. Así, un abuso del formulario público no deja a los pacientes sin
  su recordatorio.
- Lo que no sale por tope **no se reintenta después**: la alerta sigue en la campana.
- El canal de correo pasa a `shared/` y un **contador común** ve los tres tipos de envío: recordatorios, soporte y
  alertas. Es lo que pedían [DT-59](../Deudas/DT-59.md) y [DT-36](../Deudas/DT-36.md) para el tercer consumidor.

### 6. Cuánto se guardan (D8)

**90 días**, leídas o no, con borrado diario. Los envíos se van con su alerta.

### 7. El riesgo alto desbloquea solo el aviso al profesional (D9)

- `riesgo` publica `RiesgoCitaCambiado` con **solo ids**, como fijó [ADR-14 E6](ADR-14.md). `alerta` lee el nivel con su
  lector SQL.
- El texto habla de la cita, nunca del paciente: "La cita del martes 29 a las 15:00 está en riesgo alto".
- **Sigue bloqueado** el resto de US-07.03 (el recordatorio extra al paciente) y no se califica a nadie (US-07.04).

### 8. Dependencias

`alerta` no importa módulos de negocio, y ninguno lo importa. Escucha el outbox y lee tablas ajenas con lectores
declarados ([ADR-17](ADR-17.md)).

## Consecuencias

**Positivas**

- Se cumple el objetivo: el aviso llega con la app cerrada, y quien no active el push recibe el correo.
- El rezago del acuse juega a favor: si el computador está apagado, a los 2 minutos sale el correo.
- Cierra [DT-43](../Deudas/DT-43.md), [DT-32](../Deudas/DT-32.md), [DT-59](../Deudas/DT-59.md) y la pieza 1 de
  [DT-28](../Deudas/DT-28.md); corrige el contador de [DT-36](../Deudas/DT-36.md).

**Negativas y riesgos**

- **La pantalla no cumple los 3 segundos de RNF-01** para lo que hace el paciente: hasta 5 s del despachador más 30 s de
  la consulta. Con la app abierta y el push activo, los tres tipos que salen por push la refrescan al llegar.
  [DT-33](../Deudas/DT-33.md) sigue abierta.
- **iPhone exige agregar Citia a la pantalla de inicio** (iOS 16.4 o superior) y activar los avisos desde ahí. Es la
  principal barrera de uso.
- **En computador depende de que el navegador siga corriendo.** Cerrado del todo, el aviso espera, y sale el correo.
- **Un acuse perdido produce un correo de más**, nunca un silencio. Es el lado correcto para equivocarse.
- **Un tercero más en el camino**: Google, Apple o Mozilla entregan el aviso. No pueden leer el contenido, pero saben que
  hubo uno.
- **La ruta anónima de solicitudes pasa a abrir una transacción**, algo que su módulo evitaba a propósito. ADR-12 ya lo
  preveía: un `INSERT` más una fila de salida. La respuesta sigue siendo la misma en todos los casos.
- **Las claves del push no se pueden rotar sin costo**: cambiarlas invalida todos los dispositivos y hay que activarlos
  de nuevo.
- Un correo de alerta que rebota no se registra. Se ficha como deuda al implementar la entrega 3.

## Fuentes consultadas (2026-12-27)

- [Web Push en iOS y iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) (WebKit): exige la
  app en la pantalla de inicio, un gesto del usuario y mostrar siempre una notificación.
- [Preguntas frecuentes de push](https://web.dev/articles/push-notifications-faq) (web.dev): qué pasa con el navegador
  cerrado.
- [`web-push`](https://github.com/web-push-libs/web-push): la librería de envío. Se usa la 3.6.7, porque la 4.0.0 viene
  solo como módulo ES (2026-12-27).
- Reportes de WebKit [249766](https://bugs.webkit.org/show_bug.cgi?id=249766) y
  [319865](https://bugs.webkit.org/show_bug.cgi?id=319865): Safari no siempre avisa que una suscripción murió, y un
  usuario reporta avisos aceptados que no se entregaron. Son reportes, no comportamiento confirmado; motivan el acuse.
