



export const FORECAST_CALIBRATION = Object.freeze({
  calibrated: true,
  source: 'simulador (supuestos sin verificar), variante fusión + contracción 0,03, semilla 20261126',
  q: Object.freeze({
    todos: Object.freeze({
      7: Object.freeze({ 0.8: 1.5969, 0.9: 2.1025 }),
      28: Object.freeze({ 0.8: 1.5449, 0.9: 2.0433 }),
      84: Object.freeze({ 0.8: 1.1441, 0.9: 1.6216 }),
    }),
    alta: Object.freeze({
      7: Object.freeze({ 0.8: 1.7491, 0.9: 2.2701 }),
      28: Object.freeze({ 0.8: 1.8928, 0.9: 2.4619 }),
      84: Object.freeze({ 0.8: 1.6659, 0.9: 2.2491 }),
    }),
    media: Object.freeze({
      7: Object.freeze({ 0.8: 1.7304, 0.9: 2.2466 }),
      28: Object.freeze({ 0.8: 1.7060, 0.9: 2.2606 }),
      84: Object.freeze({ 0.8: 1.3343, 0.9: 1.9317 }),
    }),
    baja: Object.freeze({
      7: Object.freeze({ 0.8: 1.4393, 0.9: 1.9143 }),
      28: Object.freeze({ 0.8: 1.3359, 0.9: 1.7099 }),
      84: Object.freeze({ 0.8: 0.9559, 0.9: 1.2345 }),
    }),
  }),
})
