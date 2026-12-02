



export function registerServiceWorker() {
  if (import.meta.env.PROD !== true) return
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      
      
    })
  })
}



export function notifyUpdateReady(registration) {
  registration?.waiting?.postMessage('SKIP_WAITING')
}
