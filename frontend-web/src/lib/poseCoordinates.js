



export function toAnalysisLandmarks(landmarks, width, height) {
  if (!Array.isArray(landmarks) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return []
  const aspect = width / height
  return landmarks.map(point => point ? { ...point, x: point.x * aspect } : point)
}
