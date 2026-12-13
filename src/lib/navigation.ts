import { createContext, useContext } from 'react';

export interface NavItem {
  id: string;
  label: string;
  icon: string;
  roles: string[]; // empty = any authenticated role matching permissions
  permissions?: string[]; // any of these permissions grants access
  staffOnly?: boolean;
  group: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'command', label: 'Command Center', icon: 'LayoutDashboard', roles: [], staffOnly: true, group: 'Operations' },
  { id: 'gis', label: 'GIS City Map', icon: 'Map', roles: [], staffOnly: true, group: 'Operations' },
  { id: 'incidents', label: 'Incident Management', icon: 'AlertTriangle', roles: [], staffOnly: true, permissions: ['incidents.view'], group: 'Operations' },
  {
    id: 'emergency',
    label: 'Emergency Operations',
    icon: 'Siren',
    roles: ['super_admin', 'commissioner', 'zone_admin', 'operations_controller', 'department_head', 'supervisor', 'field_officer'],
    permissions: ['incidents.view'],
    staffOnly: true,
    group: 'Operations',
  },

  { id: 'infrastructure', label: 'Infrastructure', icon: 'Building2', roles: [], staffOnly: true, permissions: ['assets.view'], group: 'Assets & Monitoring' },
  { id: 'iot', label: 'IoT & Sensors', icon: 'RadioTower', roles: [], staffOnly: true, permissions: ['iot.view'], group: 'Assets & Monitoring' },
  { id: 'water', label: 'Water Management', icon: 'Droplets', roles: [], staffOnly: true, permissions: ['assets.view', 'incidents.view'], group: 'Assets & Monitoring' },
  { id: 'electricity', label: 'Electricity', icon: 'Zap', roles: [], staffOnly: true, permissions: ['assets.view', 'incidents.view'], group: 'Assets & Monitoring' },
  { id: 'traffic', label: 'Traffic', icon: 'Car', roles: [], staffOnly: true, permissions: ['assets.view', 'incidents.view'], group: 'Assets & Monitoring' },
  { id: 'waste', label: 'Waste Management', icon: 'Trash2', roles: [], staffOnly: true, permissions: ['assets.view', 'incidents.view'], group: 'Assets & Monitoring' },
  { id: 'environment', label: 'Environment', icon: 'Leaf', roles: [], staffOnly: true, permissions: ['assets.view', 'incidents.view'], group: 'Assets & Monitoring' },
  { id: 'drainage', label: 'Drainage', icon: 'Waves', roles: [], staffOnly: true, permissions: ['assets.view', 'incidents.view'], group: 'Assets & Monitoring' },

  { id: 'workforce', label: 'Workforce', icon: 'Users', roles: [], staffOnly: true, permissions: ['teams.view', 'work_orders.view'], group: 'Response & Maintenance' },
  { id: 'workorders', label: 'Work Orders', icon: 'ClipboardList', roles: [], staffOnly: true, permissions: ['work_orders.view'], group: 'Response & Maintenance' },
  { id: 'oprequests', label: 'Inter-Zone Requests', icon: 'ArrowLeftRight', roles: [], staffOnly: true, permissions: ['op_requests.view'], group: 'Inter-Zone Operations' },
  { id: 'predictive', label: 'Predictive Maintenance', icon: 'TrendingUp', roles: [], staffOnly: true, permissions: ['analytics.view'], group: 'Response & Maintenance' },

  { id: 'citizen', label: 'Citizen Services', icon: 'HeartHandshake', roles: [], permissions: ['complaints.view', 'complaints.create'], group: 'Public & Insights' },
  { id: 'analytics', label: 'Analytics & Reports', icon: 'BarChart3', roles: [], staffOnly: true, permissions: ['analytics.view'], group: 'Public & Insights' },
  {
    id: 'admin',
    label: 'Administration',
    icon: 'ShieldCheck',
    roles: ['super_admin', 'commissioner', 'zone_admin', 'department_head', 'iot_admin', 'operations_controller'],
    permissions: ['users.view', 'zones.view', 'departments.view', 'automation.view'],
    staffOnly: true,
    group: 'Public & Insights',
  },
  { id: 'audit', label: 'Audit Logs', icon: 'ScrollText', roles: [], staffOnly: true, permissions: ['audit.view'], group: 'Public & Insights' },
  { id: 'settings', label: 'Settings', icon: 'Settings', roles: [], group: 'Public & Insights' },
];

interface Perms {
  canSee: (id: string) => boolean;
  isStaff: boolean;
  role: string;
}

export const PermContext = createContext<Perms>({ canSee: () => true, isStaff: false, role: 'citizen' });
export const usePerms = () => useContext(PermContext);
