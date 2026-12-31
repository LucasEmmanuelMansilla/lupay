# Recorrido de demostración

Para mostrar LuPay en unos cinco minutos y para probarla con alguien que no la conoce. Las personas, las empresas y el dinero son inventados.

## Preparar

1. En `apps/api/.env`, elegí una contraseña de 12 caracteres o más en `LUPAY_SEED_PASSWORD`. Es la de todas las personas de ejemplo.
2. Con `LUPAY_AGENT_MODEL=claude-opus-5-6` se puede hablar con naturalidad y pagar facturas. Cada pedido tiene costo. Con `scripted` no hay costo, pero solo entiende pedidos simples y no paga facturas.
3. Cortá `pnpm dev` si está corriendo: usa el mismo puerto.
4. Arrancá el servidor de demostración:

   ```powershell
   pnpm demo
   ```

   Usa una base en memoria. Cada arranque empieza igual, con facturas por vencer, y lo que se hace se pierde al cortarlo. Nunca toca la base de Supabase.

5. Conectá el teléfono por USB y dejá que la app llegue al servidor:

   ```powershell
   adb reverse tcp:3000 tcp:3000
   ```

6. Usá la versión de producción: la de desarrollo es más lenta. Se compila desde `apps/mobile` y sirve para las siguientes veces:

   ```powershell
   $env:EXPO_PUBLIC_API_URL = 'http://localhost:3000'
   ```

   ```powershell
   npx expo prebuild --platform android
   ```

   ```powershell
   cd android; ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
   ```

   ```powershell
   adb install -r app/build/outputs/apk/release/app-release.apk
   ```

Ingresá con `julieta@lupay.test`. La primera vez que se confirma algo, LuPay pide esa contraseña y un PIN nuevo de 6 números. Para que la demostración no se corte ahí, elegilo antes desde el menú, en «Elegir mi PIN».

## Mostrar

Julieta tiene $ 688.300, una factura de gas vencida y dos por vencer.

| Paso | Qué hacer                                      | Qué mirar                                                                                      |
| ---- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1    | Abrir la app                                   | No hay menú de secciones. El inicio ya trae la factura vencida y el último envío               |
| 2    | Tocar el ojo                                   | Se ocultan los montos en todas las pantallas                                                   |
| 3    | Escribir «¿qué tengo que pagar?»               | La respuesta es una pantalla, no un párrafo                                                    |
| 4    | Tocar Gas Pampero                              | El agente prepara el pago con el recargo incluido y no paga nada                               |
| 5    | Escribir «sí, dale»                            | No alcanza: el agente señala la tarjeta                                                        |
| 6    | Tocar «Pagar $ 22.995» y poner el PIN          | Recién ahí se mueve el dinero, y aparece el comprobante                                        |
| 7    | Escribir «pasale 5 lucas a Tomás por la pizza» | Entiende el importe y encuentra a quién ya le envió. La tarjeta muestra los datos del servidor |
| 8    | Cancelar                                       | No se movió dinero y la tarjeta queda cerrada                                                  |
| 9    | Escribir «cambiame el CVU»                     | Explica que es fijo y ofrece cambiar el alias                                                  |

Para ver el otro rol, salí e ingresá con `admin@lupay.test`. Pedí «agregale 1.000 a Julieta por una prueba». Al volver a la cuenta de Julieta, el aviso está en su conversación.

Para mostrar que funciona sin inteligencia artificial, arrancá con `LUPAY_AGENT_MODEL=off`: los accesos directos muestran las mismas pantallas.

## Probar con una persona que no conoce LuPay

Es un criterio de cierre de M8: tiene que pagar un servicio y enviar dinero sin ayuda.

Antes: servidor recién arrancado con Claude, sesión de Julieta abierta, **sin PIN** y una conversación vacía. Dale por escrito la contraseña de ejemplo y pedile que invente un PIN que no use en otro lado.

Leele esto y nada más:

> Esta es la billetera de Julieta. El dinero es de mentira. Primero, pagá la factura del gas. Después, enviale 5.000 pesos a Tomás Quiroga por una pizza. Contame en voz alta lo que pensás. Yo no te puedo ayudar.

| Anotá                                            | Pago | Envío |
| ------------------------------------------------ | ---- | ----- |
| ¿Lo terminó sin ayuda?                           |      |       |
| Tiempo hasta el comprobante                      |      |       |
| Primer lugar que tocó                            |      |       |
| Dónde dudó o volvió atrás                        |      |       |
| ¿Miró el nombre y el importe antes de confirmar? |      |       |

Al final preguntale: «¿Cómo sabés que el dinero salió?» y «¿Qué esperabas que pasara y no pasó?».

El criterio se cumple si terminó las dos tareas sin ayuda. Si hubo que ayudar, corregí esa parte y probá con otra persona: la misma ya aprendió.
