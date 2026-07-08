import { AppProvider, useApp } from './state'
import { TopBar } from './components/ui'
import { Start } from './screens/Start'
import { Processing } from './screens/Processing'
import { NoImagery } from './screens/NoImagery'
import { Editor } from './screens/Editor'
import { Calibrate } from './screens/Calibrate'
import { Panels } from './screens/Panels'
import { Quote } from './screens/Quote'
import { Dashboard } from './screens/Dashboard'

function Screens() {
  const app = useApp()
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
      <TopBar />
      <div key={app.screen} className="screen-enter" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        {app.screen === 'start' && <Start />}
        {app.screen === 'processing' && <Processing />}
        {app.screen === 'noimagery' && <NoImagery />}
        {app.screen === 'editor' && <Editor />}
        {app.screen === 'calibrate' && <Calibrate />}
        {app.screen === 'panels' && <Panels />}
        {app.screen === 'quote' && <Quote />}
        {app.screen === 'dashboard' && <Dashboard />}
      </div>
    </div>
  )
}

export default function App() {
  return (
    <AppProvider>
      <Screens />
    </AppProvider>
  )
}
