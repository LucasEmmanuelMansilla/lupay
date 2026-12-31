# Dirección visual

Pedida por la persona usuaria el 2026-12-29: moderna, sencilla, parecida a las billeteras virtuales de hoy y sin importes que se lean de lejos. Reemplaza a «Colectivo», que se construyó y se descartó ese mismo día. Los valores exactos están en `apps/mobile/src/ui/theme/tokens.ts`, que manda si hay diferencia.

## Concepto

Una billetera que no llama la atención en público. Quien la usa encuentra todo donde lo espera; quien mira de costado no se lleva ningún dato.

Lo familiar es una ventaja: nadie tiene que aprender a leer su plata. Lo propio de LuPay está en los logos inventados, en el billete con flecha y, desde M4, en que las pantallas llegan conversando.

## Privacidad de los importes

- Ningún importe supera los 30 puntos con el texto al 100 %. La jerarquía sale del peso y del espacio, no del tamaño.
- El ojo del saldo oculta los montos **en todas las pantallas**, no solo ahí: saldo, lista de movimientos, «Tu saldo ahora» y «Te van a quedar», y el saldo que ve el superusuario.
- Un monto oculto se ve `$ ••••` y el lector de pantalla dice «un monto oculto». En la lista conserva el signo.
- Nunca se oculta lo que se está por enviar o pagar, el comprobante, el detalle de un movimiento, las facturas ni los límites: se abren a propósito y hay que poder revisarlos. En el inicio nadie los pidió: ahí la factura también se oculta.
- El comprobante no muestra el saldo, porque se comparte.

## Quién es quién

| De quién se trata              | Qué se ve                                                        |
| ------------------------------ | ---------------------------------------------------------------- |
| Una empresa                    | Su logo inventado, en un cuadrado redondeado                     |
| Una persona con foto de perfil | Su foto, en un círculo                                           |
| Una persona sin foto           | Un billete con una flecha: sale si se envió, entra si se recibió |
| LuPay                          | Una billetera blanca sobre azul                                  |

- La flecha no es la única señal: el importe lleva signo y el lector de pantalla dice «Enviaste» o «Recibiste».
- Un logo es una figura llena sobre un color propio, sin letras, dibujada en 64 × 64. Tiene que distinguirse a 44 dp, en claro y oscuro, sin cambiar de color. Nunca se parece al de una empresa real.
- Los logos viajan dentro de la app. El servidor manda solo su nombre, nunca una dirección de internet.
- Un logo o una foto que no está disponible se ve como el billete.

## Tipografía

Figtree, en 400, 600 y 700. Es una letra geométrica, neutra y con números claros, como las que usan las billeteras actuales. Una sola familia y seis estilos. Los números son siempre tabulares.

Un importe se achica solo lo necesario para entrar completo. Nunca se corta ni pasa a otra línea.

## Color

- **Azul** para lo que se puede tocar. Es un color liso, sin degradados.
- **Verde** para el dinero recibido y lo que salió bien. **Rojo ladrillo** para vencimientos, bloqueos y errores. Los dos van siempre con signo o palabras.
- Todo lo demás es neutro.
- El modo oscuro tiene su propia paleta: el azul se aclara y el botón principal lleva texto oscuro.
- El texto tiene contraste de 4,5:1 o más, y el borde de los campos para escribir, 3:1. Lo controla `tokens.test.ts`.

## Forma

- Cada bloque es una tarjeta clara sobre un fondo apenas gris, sin sombra. No hay tarjetas dentro de tarjetas: un aviso adentro es un fondo de color suave.
- Tres radios con sentido: 20 para la tarjeta, 12 para logos y avisos, completo para botones y personas.
- Listas alineadas a la izquierda con el importe a la derecha. Se centra solo la cabeza de una operación: a quién, qué y cuánto.
- En una confirmación, el botón principal dice el verbo y el importe, y «Cancelar» está justo debajo.
- Desde el 130 % de texto, lo que estaba lado a lado pasa a ir uno debajo del otro. El campo para escribir deja de ganar altura al 150 %, para que la conversación no se quede sin lugar: lo que no entra se desplaza.

## Conversación

- Lo que escribe la persona va en una burbuja azul suave, a la derecha. Lo que responde el agente no lleva burbuja: es una tarjeta a todo el ancho y, debajo, una o dos oraciones.
- El saldo y el ojo están siempre arriba; los accesos directos y el campo para escribir, siempre abajo y por encima del teclado.
- El primer acceso directo es «Enviar dinero»: deja «Quiero enviar» en el campo y abre el teclado. El botón de enviar se apaga si no hay nada escrito.
- La conversación se abre por lo último y sigue la respuesta. Si la persona va hacia atrás, se queda donde está.
- Un detalle se abre en una hoja inferior con un borde fino, porque en oscuro la sombra no se ve.
- Mientras espera, dice qué está haciendo. Si algo falla, el aviso queda en la conversación y lo escrito vuelve al campo.

## Movimiento

Pocas animaciones y siempre con un motivo:

- Un bloque nuevo aparece con un fundido corto y un desplazamiento mínimo hacia arriba. Lo que ya estaba al abrir la conversación no se anima.
- Una confirmación que se vence o se cancela cambia con un fundido, sin moverse de lugar.
- Al escribir, al desplazarse y al tocar un acceso directo no hay animaciones: se hacen muchas veces por día.
- Una respuesta al dedo es inmediata y no rebota.
- Nada se mueve mientras alguien lee un importe o está por confirmar.
- Con movimiento reducido, todo pasa a fundido.

## Referencias

Ninguna es una app de IA. Se toma la estructura, nunca la marca, los colores ni los dibujos.

1. **Las billeteras virtuales argentinas de uso masivo.** Saldo arriba con el ojo, accesos redondos y movimientos debajo.
2. **El extracto bancario.** Cada dato con su nombre a la izquierda y su valor a la derecha.
3. **El comprobante de un cajero automático.** Se entiende de un vistazo y dice solo lo necesario.

## Qué no hacer

- Importes gigantes o pantallas donde el saldo sea lo primero que ve otra persona.
- Un color por persona o por empresa en lugar de su logo o su foto.
- Fotos de personas reales en ejemplos, pruebas o capturas. Las de muestra son dibujos.
- Copiar la marca de una billetera real.
