/**
 * Una clave PEM tal como sobrevive a una variable de entorno.
 *
 * Un panel como el de Railway guarda el PEM en una sola línea, con cada salto escrito como la
 * secuencia de dos caracteres \n. Un archivo .env local suele llevar los saltos de verdad.
 * Node solo acepta la segunda forma: contra la primera, createPublicKey falla con
 * «error:1E08010C:DECODER routines::unsupported», así que hay que deshacer el escape antes de
 * entregarle la clave a nadie.
 *
 * Es una función y no una línea repetida porque ya estuvo repetida y las dos copias
 * divergieron. La de firma deshacía el escape; la de verificación decía
 * `replace(/\n/g, '\n')`, que cambia un salto de línea por un salto de línea y por tanto no
 * hace nada. Salía la combinación más difícil de leer: el login funcionaba, porque firmaba con
 * una clave bien formada, y todas las peticiones autenticadas respondían 401 «Unauthorized» a
 * secas — sin un solo registro que señalara a la clave.
 *
 * Idempotente a propósito: una clave que ya trae saltos de verdad pasa intacta, que es lo que
 * la hace segura de aplicar en los dos lados.
 */
export function pemDesdeEntorno(clave: string): string {
  return clave.replace(/\\n/g, '\n');
}
