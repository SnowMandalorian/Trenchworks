import { createRoot } from 'react-dom/client'
import { Workspaces } from '../Workspaces'

createRoot(document.getElementById('workspaces')!).render(<Workspaces active="battlefield" />)
