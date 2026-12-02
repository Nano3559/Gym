import { Suspense, lazy } from 'react'
const App=lazy(()=>import('./App.jsx'))
const Demo=import.meta.env.DEV?lazy(()=>import('./demo/DemoProgressApp.jsx')):null
const PredictiveDemo=lazy(()=>import('./demo/RoutinePredictiveDemo.jsx'))

export default function ApplicationEntry(){
  const demo=typeof window!=='undefined'?new URLSearchParams(window.location.search).get('demo'):null
  const showPredictive=demo==='predictivo'
  const showDemo=import.meta.env.DEV&&demo==='hito4'
  const View=showPredictive?PredictiveDemo:showDemo?Demo:App
  return <Suspense fallback={<p role="status">Cargando aplicación...</p>}><View/></Suspense>
}
