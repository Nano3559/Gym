



export const PANEL_SECTIONS = {
  
  dashboard: {
    key: 'dashboard',
    label: 'Dashboard',
    icon: 'LayoutDashboard',
    adminOnly: false,
    receptionOnly: false,
    trainerOnly: false,
  },
  attendance: {
    key: 'attendance',
    label: 'Control de Asistencia',
    icon: 'Clock3',
    
    
    adminOnly: false,
    receptionOnly: false,
    trainerOnly: false,
  },
  clients: {
    key: 'clients',
    label: 'Gestión de Clientes',
    icon: 'Users',
    
    adminOnly: true,
    receptionOnly: true,
    trainerOnly: false,
  },
  cash: {
    key: 'cash',
    label: 'Caja',
    icon: 'Wallet',
    
    adminOnly: true,
    receptionOnly: true,
    trainerOnly: false,
  },
  products: {
    key: 'products',
    label: 'POS / Productos',
    icon: 'Package',
    
    
    
    adminOnly: true,
    receptionOnly: false,
    trainerOnly: false,
  },
  reports: {
    key: 'reports',
    label: 'Reportes',
    icon: 'FileBarChart',
    
    adminOnly: true,
    receptionOnly: false,
    trainerOnly: false,
  },
  finance: {
    key: 'finance',
    label: 'Finanzas',
    icon: 'Banknote',
    
    adminOnly: true,
    receptionOnly: false,
    trainerOnly: false,
  },
  plans: {
    key: 'plans',
    label: 'Gestión de Planes',
    icon: 'Settings2',
    
    adminOnly: true,
    receptionOnly: false,
    trainerOnly: false,
  },
  staff: {
    key: 'staff',
    label: 'Staff',
    icon: 'UserRoundCog',
    
    adminOnly: true,
    receptionOnly: false,
    trainerOnly: false,
  },
  
  
  
  settings: {
    key: 'settings',
    label: 'Configuración',
    icon: 'SlidersHorizontal',
    adminOnly: false,
    receptionOnly: false,
    trainerOnly: false,
  },
}





export function buildPanelSections({ isAdmin, isTrainer }) {
  const allSections = [
    PANEL_SECTIONS.dashboard,
    PANEL_SECTIONS.attendance,
    PANEL_SECTIONS.clients,
    PANEL_SECTIONS.cash,
    PANEL_SECTIONS.products,
    PANEL_SECTIONS.reports,
    PANEL_SECTIONS.finance,
    PANEL_SECTIONS.plans,
    PANEL_SECTIONS.staff,
    
  ]

  const visible = allSections.filter((section) => {
    
    if (section.key === 'dashboard') return true

    
    if (section.key === 'attendance') return true

    
    if (section.key === 'clients') return isAdmin || (!isAdmin && !isTrainer)

    
    if (section.key === 'cash') return isAdmin || (!isAdmin && !isTrainer)

    
    if (section.key === 'products') return isAdmin

    
    if (section.key === 'reports') return isAdmin

    
    if (section.key === 'finance') return isAdmin

    
    if (section.key === 'plans') return isAdmin

    
    if (section.key === 'staff') return isAdmin

    return false
  })

  
  let panelTitle, panelSubtitle

  if (isAdmin) {
    panelTitle = 'Panel Administrativo'
    panelSubtitle = 'Métricas, reportes y gestión de planes'
  } else if (isTrainer) {
    panelTitle = 'Panel de Entrenador'
    panelSubtitle = 'Control de asistencia y perfiles mínimos'
  } else {
    
    panelTitle = 'Panel de Recepción'
    panelSubtitle = 'Control de asistencia y gestión de clientes'
  }

  return { visible, panelTitle, panelSubtitle }
}