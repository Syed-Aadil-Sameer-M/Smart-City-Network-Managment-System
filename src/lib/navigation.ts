import { createContext, useContext } from 'react';

export interface NavItem {
  id: string;
  label: string;
  icon: string;
  roles: string[]; // empty = all roles
  group: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'command', label: 'Command Center', icon: 'LayoutDashboard', roles: [], group: 'Operations' },
  { id: 'gis', label: 'GIS City Map', icon: 'Map', roles: [], group: 'Operations' },
  { id: 'incidents', label: 'Incident Management', icon: 'AlertTriangle', roles: [], group: 'Operations' },
  { id: 'emergency', label: 'Emergency Operations', icon: 'Siren', roles: ['super_admin','commissioner','operations_controller','department_head','field_officer'], group: 'Operations' },

  { id: 'infrastructure', label: 'Infrastructure', icon: 'Building2', roles: [], group: 'Assets & Monitoring' },
  { id: 'iot', label: 'IoT & Sensors', icon: 'RadioTower', roles: [], group: 'Assets & Monitoring' },
  { id: 'water', label: 'Water Management', icon: 'Droplets', roles: [], group: 'Assets & Monitoring' },
  { id: 'electricity', label: 'Electricity', icon: 'Zap', roles: [], group: 'Assets & Monitoring' },
  { id: 'traffic', label: 'Traffic', icon: 'Car', roles: [], group: 'Assets & Monitoring' },
  { id: 'waste', label: 'Waste Management', icon: 'Trash2', roles: [], group: 'Assets & Monitoring' },
  { id: 'environment', label: 'Environment', icon: 'Leaf', roles: [], group: 'Assets & Monitoring' },
  { id: 'drainage', label: 'Drainage', icon: 'Waves', roles: [], group: 'Assets & Monitoring' },

  { id: 'workforce', label: 'Workforce', icon: 'Users', roles: [], group: 'Response & Maintenance' },
  { id: 'workorders', label: 'Work Orders', icon: 'ClipboardList', roles: [], group: 'Response & Maintenance' },
  { id: 'predictive', label: 'Predictive Maintenance', icon: 'TrendingUp', roles: [], group: 'Response & Maintenance' },

  { id: 'citizen', label: 'Citizen Services', icon: 'HeartHandshake', roles: [], group: 'Public & Insights' },
  { id: 'analytics', label: 'Analytics & Reports', icon: 'BarChart3', roles: [], group: 'Public & Insights' },
  { id: 'admin', label: 'Administration', icon: 'ShieldCheck', roles: ['super_admin','commissioner','iot_admin','operations_controller'], group: 'Public & Insights' },
  { id: 'audit', label: 'Audit Logs', icon: 'ScrollText', roles: [], group: 'Public & Insights' },
  { id: 'settings', label: 'Settings', icon: 'Settings', roles: [], group: 'Public & Insights' },
];

interface Perms {
  canSee: (id: string) => boolean;
  isStaff: boolean;
  role: string;
}

export const PermContext = createContext<Perms>({ canSee: () => true, isStaff: false, role: 'citizen' });
export const usePerms = () => useContext(PermContext);
