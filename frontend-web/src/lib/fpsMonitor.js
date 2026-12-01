



















export const QUALITY_LEVELS = [
  { name: 'alta', inferenceFps: 30, scale: 1 },
  { name: 'media', inferenceFps: 30, scale: 0.75 },
  { name: 'baja', inferenceFps: 20, scale: 0.6 },
]

export const DEFAULT_PERF_CONFIG = {
  
  targetFps: 30,
  
  
  windowMs: 2000,
  
  
  degradeCostRatio: 0.8,
  
  recoverCostRatio: 0.45,
  
  
  warmupFrames: 12,
}


function workOf(level) {
  return level.inferenceFps * level.scale * level.scale
}

export function intervalForFps(inferenceFps) {
  return 1000 / inferenceFps
}

export function createFpsMonitor(overrides = {}) {
  const config = { ...DEFAULT_PERF_CONFIG, ...overrides }
  const budget = 1000 / config.targetFps

  let levelIndex = 0
  let frames = 0
  let costTotal = 0
  let warmup = 0
  let windowStart = null
  let fps = 0
  let avgCostMs = 0

  function reset() {
    levelIndex = 0
    frames = 0
    costTotal = 0
    warmup = 0
    windowStart = null
    fps = 0
    avgCostMs = 0
  }

  
  
  function tick(now, costMs = 0) {
    
    
    
    if (warmup < config.warmupFrames) {
      warmup += 1
      return snapshot(false)
    }

    if (windowStart === null) windowStart = now
    frames += 1
    costTotal += Math.max(0, costMs)

    const elapsed = now - windowStart
    if (elapsed < config.windowMs) return snapshot(false)

    fps = (frames * 1000) / elapsed
    avgCostMs = costTotal / frames

    const current = QUALITY_LEVELS[levelIndex]
    let changed = false

    if (avgCostMs > budget * config.degradeCostRatio) {
      if (levelIndex < QUALITY_LEVELS.length - 1) {
        levelIndex += 1
        changed = true
      }
    } else if (levelIndex > 0) {
      
      
      
      const previous = QUALITY_LEVELS[levelIndex - 1]
      const previousCost = avgCostMs * (workOf(previous) / workOf(current))
      if (previousCost <= budget * config.degradeCostRatio) {
        levelIndex -= 1
        changed = true
      }
    }

    
    frames = 0
    costTotal = 0
    windowStart = now

    return snapshot(changed)
  }

  function snapshot(changed) {
    const level = QUALITY_LEVELS[levelIndex]
    return {
      fps: Math.round(fps),
      levelIndex,
      level: level.name,
      inferenceFps: level.inferenceFps,
      scale: level.scale,
      intervalMs: intervalForFps(level.inferenceFps),
      avgCostMs: Math.round(avgCostMs * 10) / 10,
      budgetMs: Math.round(budget),
      changed,
      isDegraded: levelIndex > 0,
    }
  }

  return { tick, reset, config, getState: snapshot }
}
