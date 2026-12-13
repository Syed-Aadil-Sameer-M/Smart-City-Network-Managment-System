export const ROLES = [
  'super_admin',
  'commissioner',
  'zone_admin',
  'department_head',
  'operations_controller',
  'supervisor',
  'field_officer',
  'maintenance_engineer',
  'iot_admin',
  'data_analyst',
  'citizen',
] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Super Administrator',
  commissioner: 'Commissioner',
  zone_admin: 'Zone Administrator',
  department_head: 'Department Head',
  operations_controller: 'Operations Controller',
  supervisor: 'Supervisor',
  field_officer: 'Field Officer',
  maintenance_engineer: 'Maintenance Engineer',
  iot_admin: 'IoT Administrator',
  data_analyst: 'Data Analyst',
  citizen: 'Citizen',
};

export const STAFF_ROLES = new Set<string>([
  'super_admin',
  'commissioner',
  'zone_admin',
  'department_head',
  'operations_controller',
  'supervisor',
  'field_officer',
  'maintenance_engineer',
  'iot_admin',
  'data_analyst',
]);

export const SELF_REGISTER_STAFF_ROLES: Array<{ id: Role; label: string }> = [
  { id: 'field_officer', label: 'Field Officer' },
  { id: 'maintenance_engineer', label: 'Maintenance Engineer' },
  { id: 'data_analyst', label: 'Data Analyst' },
];

export const PERMISSION_GROUPS: Array<{ group: string; permissions: string[] }> = [
  {
    group: 'User & Access Management',
    permissions: [
      'users.view',
      'users.create',
      'users.edit',
      'users.assign_role',
      'users.assign_scope',
      'users.activate',
      'users.approve',
      'users.reset_password',
      'users.manage_permissions',
      'users.delete',
    ],
  },
  {
    group: 'Organization & Geography',
    permissions: [
      'zones.view',
      'zones.manage',
      'departments.view',
      'departments.manage',
      'wards.view',
      'wards.manage',
      'teams.view',
      'teams.manage',
    ],
  },
  {
    group: 'Infrastructure & IoT',
    permissions: [
      'assets.view',
      'assets.create',
      'assets.edit',
      'assets.delete',
      'iot.view',
      'iot.create',
      'iot.edit',
      'iot.simulate',
      'iot.delete',
    ],
  },
  {
    group: 'Incidents, Work Orders & Complaints',
    permissions: [
      'incidents.view',
      'incidents.create',
      'incidents.edit',
      'incidents.assign',
      'incidents.verify',
      'incidents.delete',
      'work_orders.view',
      'work_orders.create',
      'work_orders.edit',
      'work_orders.assign',
      'work_orders.complete',
      'work_orders.delete',
      'complaints.view',
      'complaints.create',
      'complaints.triage',
      'complaints.approve',
      'complaints.reject',
      'complaints.feedback',
    ],
  },
  {
    group: 'Inter-Zone Operations',
    permissions: [
      'op_requests.view',
      'op_requests.create',
      'op_requests.approve',
      'op_requests.assign',
      'op_requests.execute',
      'op_requests.verify',
      'op_requests.escalate',
      'op_requests.cancel',
    ],
  },
  {
    group: 'Analytics, Audit & Automation',
    permissions: [
      'analytics.view',
      'analytics.generate',
      'analytics.export',
      'audit.view',
      'automation.view',
      'automation.manage',
      'sla.run',
    ],
  },
];

export function canManageTargetRoleClient(actorRole: string, targetRole: string): boolean {
  if (actorRole === 'super_admin') return true;
  if (actorRole === 'commissioner') return targetRole !== 'super_admin';
  if (actorRole === 'zone_admin') {
    return !['super_admin', 'commissioner', 'zone_admin'].includes(targetRole);
  }
  return false;
}
