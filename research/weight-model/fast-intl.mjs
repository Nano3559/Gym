// Las funciones de fechas de la aplicación crean un Intl.DateTimeFormat en cada
// llamada (~100 ms por proyección). Este caché devuelve la misma instancia para
// las mismas opciones: no cambia ningún resultado y acelera ~20 veces. Debe
// importarse antes que projectionData.js.
const Original = Intl.DateTimeFormat
if (!Original.__cached) {
  const cache = new Map()
  const Cached = function (locale, options) {
    const key = JSON.stringify([locale, options])
    let instance = cache.get(key)
    if (!instance) { instance = new Original(locale, options); cache.set(key, instance) }
    return instance
  }
  Cached.prototype = Original.prototype
  Cached.supportedLocalesOf = Original.supportedLocalesOf.bind(Original)
  Cached.__cached = true
  Intl.DateTimeFormat = Cached
}
