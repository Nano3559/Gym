import { analyzeImageWithGemini, isGeminiConfigured } from './geminiClient.js'





export { isGeminiConfigured }

export async function analyzeFoodImage(file, options = {}) {
  return analyzeImageWithGemini(file, { task: 'food-detail', ...options })
}
