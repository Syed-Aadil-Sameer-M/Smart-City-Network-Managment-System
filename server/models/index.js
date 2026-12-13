import mongoose from 'mongoose';
import { ROLES, resolveEffectivePermissions } from '../config/rbac.js';

const baseOptions = {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: {
    virtuals: true,
    versionKey: false,
    transform: (_doc, ret) => {
      ret.id = String(ret._id);
      delete ret._id;
      delete ret.password_hash;
      return ret;
    },
  },
};

const profileOptions = {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  toJSON: {
    virtuals: true,
    versionKey: false,
    transform: (_doc, ret) => {
      ret.id = String(ret._id);
      delete ret._id;
      delete ret.password_hash;
      ret.permissions = resolveEffectivePermissions(ret);
      if (!ret.status) {
        ret.status = ret.is_active ? 'active' : 'suspended';
      }
      return ret;
    },
  },
};

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});
export const Counter = mongoose.model('Counter', counterSchema);

export async function nextCode(key, prefix) {
  const doc = await Counter.findByIdAndUpdate(
    key,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `${prefix}-${String(doc.seq).padStart(6, '0')}`;
}

const organizationSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    city: { type: String, default: 'Mysuru' },
    state: { type: String, default: 'Karnataka' },
    contact_email: { type: String, default: null },
    is_active: { type: Boolean, default: true },
  },
  baseOptions
);

const zoneSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    organization_id: { type: String, default: null, index: true },
    admin_profile_id: { type: String, default: null },
    is_active: { type: Boolean, default: true },
  },
  baseOptions
);

const departmentSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    organization_id: { type: String, default: null, index: true },
    zone_id: { type: String, default: null, index: true },
    head_user_id: { type: String, default: null },
    contact_email: { type: String, default: null },
    sla_hours_default: { type: Number, default: 24 },
  },
  baseOptions
);

const wardSchema = new mongoose.Schema(
  {
    ward_number: { type: Number, required: true, unique: true },
    name: { type: String, required: true },
    organization_id: { type: String, default: null, index: true },
    zone_id: { type: String, default: null, index: true },
    boundaries: { type: mongoose.Schema.Types.Mixed, default: null },
    population: { type: Number, default: null },
  },
  baseOptions
);

const profileSchema = new mongoose.Schema(
  {
    user_code: { type: String, unique: true, sparse: true, trim: true },
    username: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password_hash: { type: String, required: true },
    full_name: { type: String, required: true, trim: true },
    role: {
      type: String,
      enum: ROLES,
      default: 'citizen',
    },
    designation: { type: String, default: null, trim: true },
    organization_id: { type: String, default: null, index: true },
    zone_id: { type: String, default: null, index: true },
    department_id: { type: String, default: null, index: true },
    ward_id: { type: String, default: null, index: true },
    phone: { type: String, default: null, trim: true },
    status: {
      type: String,
      enum: ['active', 'pending', 'suspended'],
      default: 'active',
      index: true,
    },
    is_active: { type: Boolean, default: true },
    permissions_override: {
      granted: { type: [String], default: [] },
      revoked: { type: [String], default: [] },
    },
    token_version: { type: Number, default: 0 },
    failed_login_attempts: { type: Number, default: 0 },
    locked_until: { type: Date, default: null },
    last_login_at: { type: Date, default: null },
    approved_by: { type: String, default: null },
    approved_at: { type: Date, default: null },
  },
  profileOptions
);

const userSessionSchema = new mongoose.Schema(
  {
    jti: { type: String, required: true, unique: true, index: true },
    user_id: { type: String, required: true, index: true },
    token_version: { type: Number, required: true },
    ip: { type: String, default: null },
    user_agent: { type: String, default: null },
    expires_at: { type: Date, required: true, index: true },
    revoked_at: { type: Date, default: null },
  },
  baseOptions
);

const passwordResetSchema = new mongoose.Schema(
  {
    user_id: { type: String, required: true, index: true },
    token_hash: { type: String, required: true, index: true },
    expires_at: { type: Date, required: true, index: true },
    used_at: { type: Date, default: null },
    requested_ip: { type: String, default: null },
  },
  baseOptions
);

const assetSchema = new mongoose.Schema(
  {
    asset_code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    asset_type: { type: String, required: true },
    category: { type: String, required: true },
    department_id: { type: String, default: null },
    zone_id: { type: String, default: null, index: true },
    ward_id: { type: String, default: null },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    status: { type: String, default: 'operational' },
    installed_date: { type: String, default: null },
    criticality: { type: String, default: 'medium' },
    health_score: { type: Number, default: 100 },
    last_maintenance_at: { type: Date, default: null },
    next_maintenance_due: { type: String, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  baseOptions
);

const assetDependencySchema = new mongoose.Schema(
  {
    asset_id: { type: String, required: true },
    depends_on_id: { type: String, required: true },
    dependency_type: { type: String, default: 'supported_by' },
  },
  baseOptions
);
assetDependencySchema.index({ asset_id: 1, depends_on_id: 1 }, { unique: true });

const iotDeviceSchema = new mongoose.Schema(
  {
    device_code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    device_type: { type: String, required: true },
    asset_id: { type: String, default: null },
    zone_id: { type: String, default: null, index: true },
    ward_id: { type: String, default: null },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    status: { type: String, default: 'online' },
    battery_level: { type: Number, default: 100 },
    last_seen_at: { type: Date, default: null },
    firmware_version: { type: String, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  baseOptions
);

const sensorReadingSchema = new mongoose.Schema(
  {
    device_id: { type: String, required: true, index: true },
    reading_type: { type: String, required: true },
    value: { type: Number, required: true },
    unit: { type: String, default: '' },
    recorded_at: { type: Date, default: Date.now, index: true },
    is_anomaly: { type: Boolean, default: false },
    anomaly_reason: { type: String, default: null },
  },
  baseOptions
);

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    department_id: { type: String, default: null },
    zone_id: { type: String, default: null, index: true },
    ward_id: { type: String, default: null },
    lead_profile_id: { type: String, default: null },
    status: { type: String, default: 'active' },
    skills: { type: [String], default: [] },
  },
  baseOptions
);

const teamMemberSchema = new mongoose.Schema(
  {
    team_id: { type: String, required: true },
    profile_id: { type: String, required: true },
    role_in_team: { type: String, default: null },
    joined_at: { type: Date, default: Date.now },
  },
  baseOptions
);
teamMemberSchema.index({ team_id: 1, profile_id: 1 }, { unique: true });

const vehicleSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    vehicle_type: { type: String, required: true },
    department_id: { type: String, default: null },
    team_id: { type: String, default: null },
    status: { type: String, default: 'available' },
    capacity_kg: { type: Number, default: null },
  },
  baseOptions
);

const incidentSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    description: { type: String, default: null },
    incident_type: { type: String, required: true },
    severity: { type: String, default: 'medium' },
    status: { type: String, default: 'open' },
    source: { type: String, default: 'automation' },
    asset_id: { type: String, default: null },
    device_id: { type: String, default: null },
    ward_id: { type: String, default: null },
    zone_id: { type: String, default: null, index: true },
    department_id: { type: String, default: null },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    reported_by_profile: { type: String, default: null },
    assigned_team_id: { type: String, default: null },
    sla_due_at: { type: Date, default: null },
    sla_breached: { type: Boolean, default: false },
    escalation_level: { type: Number, default: 0 },
    resolved_at: { type: Date, default: null },
    verified_at: { type: Date, default: null },
    verification_rating: { type: Number, default: null },
  },
  baseOptions
);

const incidentHistorySchema = new mongoose.Schema(
  {
    incident_id: { type: String, required: true, index: true },
    action: { type: String, required: true },
    actor_profile_id: { type: String, default: null },
    notes: { type: String, default: null },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  baseOptions
);

const workOrderSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    description: { type: String, default: null },
    wo_type: { type: String, default: 'repair' },
    status: { type: String, default: 'pending' },
    priority: { type: String, default: 'medium' },
    incident_id: { type: String, default: null },
    asset_id: { type: String, default: null },
    team_id: { type: String, default: null },
    assigned_profile_id: { type: String, default: null },
    department_id: { type: String, default: null },
    zone_id: { type: String, default: null, index: true },
    ward_id: { type: String, default: null },
    due_at: { type: Date, default: null },
    completed_at: { type: Date, default: null },
    completion_notes: { type: String, default: null },
    created_by_profile: { type: String, default: null },
  },
  baseOptions
);

const complaintSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    citizen_profile_id: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: null },
    category: { type: String, required: true },
    status: { type: String, default: 'submitted' },
    incident_id: { type: String, default: null },
    zone_id: { type: String, default: null, index: true },
    ward_id: { type: String, default: null },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    photo_url: { type: String, default: null },
  },
  baseOptions
);

const complaintFeedbackSchema = new mongoose.Schema(
  {
    complaint_id: { type: String, required: true, unique: true },
    citizen_profile_id: { type: String, default: null },
    rating: { type: Number, required: true },
    comment: { type: String, default: null },
  },
  baseOptions
);

const notificationSchema = new mongoose.Schema(
  {
    profile_id: { type: String, required: true, index: true },
    title: { type: String, required: true },
    body: { type: String, default: null },
    notification_type: { type: String, default: 'info' },
    ref_table: { type: String, default: null },
    ref_id: { type: String, default: null },
    is_read: { type: Boolean, default: false },
  },
  baseOptions
);

const auditLogSchema = new mongoose.Schema(
  {
    actor_profile_id: { type: String, default: null },
    action: { type: String, required: true },
    entity_type: { type: String, required: true },
    entity_id: { type: String, default: null },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  baseOptions
);

const environmentalReadingSchema = new mongoose.Schema(
  {
    station_asset_id: { type: String, default: null },
    ward_id: { type: String, default: null },
    metric: { type: String, required: true },
    value: { type: Number, required: true },
    unit: { type: String, default: null },
    recorded_at: { type: Date, default: Date.now },
    quality_band: { type: String, default: null },
  },
  baseOptions
);

const trafficRecordSchema = new mongoose.Schema(
  {
    location_asset_id: { type: String, default: null },
    ward_id: { type: String, default: null },
    density_level: { type: String, required: true },
    vehicle_count: { type: Number, default: null },
    avg_speed_kph: { type: Number, default: null },
    congestion_index: { type: Number, default: null },
    recorded_at: { type: Date, default: Date.now },
  },
  baseOptions
);

const automationRuleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    description: { type: String, default: null },
    event_type: { type: String, required: true },
    conditions: { type: mongoose.Schema.Types.Mixed, default: {} },
    actions: { type: [mongoose.Schema.Types.Mixed], default: [] },
    is_active: { type: Boolean, default: true },
    run_count: { type: Number, default: 0 },
    last_run_at: { type: Date, default: null },
  },
  baseOptions
);

const maintenanceRecommendationSchema = new mongoose.Schema(
  {
    asset_id: { type: String, required: true },
    recommendation: { type: String, required: true },
    risk_level: { type: String, required: true },
    failure_probability: { type: Number, required: true },
    basis: { type: String, default: null },
    status: { type: String, default: 'open' },
  },
  baseOptions
);

const operationRequestSchema = new mongoose.Schema(
  {
    request_code: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true },
    category: {
      type: String,
      enum: [
        'water_support',
        'power_restoration',
        'traffic_diversion',
        'waste_clearance',
        'drainage_emergency',
        'equipment_loan',
        'workforce_backup',
        'environmental_inspection',
        'infrastructure_repair',
        'other',
      ],
      default: 'other',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'medium',
      index: true,
    },
    status: {
      type: String,
      enum: [
        'submitted',
        'pending_approval',
        'info_requested',
        'approved',
        'rejected',
        'assigned',
        'in_progress',
        'completed',
        'verified',
        'closed',
        'cancelled',
      ],
      default: 'pending_approval',
      index: true,
    },
    source_zone_id: { type: String, required: true, index: true },
    source_department_id: { type: String, default: null, index: true },
    source_ward_id: { type: String, default: null },
    destination_zone_id: { type: String, required: true, index: true },
    destination_department_id: { type: String, default: null, index: true },
    destination_ward_id: { type: String, default: null },
    requested_by_user_id: { type: String, required: true, index: true },
    requested_by_name: { type: String, required: true },
    required_resources: { type: String, default: '' },
    reason: { type: String, required: true },
    expected_completion_date: { type: Date, required: true },
    linked_incident_id: { type: String, default: null },
    linked_work_order_id: { type: String, default: null },
    submitted_at: { type: Date, default: Date.now },
    approved_by_user_id: { type: String, default: null },
    approved_at: { type: Date, default: null },
    approval_notes: { type: String, default: null },
    rejected_by_user_id: { type: String, default: null },
    rejected_at: { type: Date, default: null },
    rejection_reason: { type: String, default: null },
    info_request_note: { type: String, default: null },
    assigned_team_id: { type: String, default: null, index: true },
    assigned_personnel_id: { type: String, default: null, index: true },
    assigned_by_user_id: { type: String, default: null },
    assigned_at: { type: Date, default: null },
    accepted_by_user_id: { type: String, default: null },
    accepted_at: { type: Date, default: null },
    started_at: { type: Date, default: null },
    progress_percent: { type: Number, default: 0, min: 0, max: 100 },
    latest_progress_note: { type: String, default: null },
    completed_by_user_id: { type: String, default: null },
    completed_at: { type: Date, default: null },
    completion_notes: { type: String, default: null },
    verified_by_user_id: { type: String, default: null },
    verified_at: { type: Date, default: null },
    verification_notes: { type: String, default: null },
    verification_rating: { type: Number, default: null, min: 1, max: 5 },
    closed_by_user_id: { type: String, default: null },
    closed_at: { type: Date, default: null },
    cancelled_by_user_id: { type: String, default: null },
    cancelled_at: { type: Date, default: null },
    cancellation_reason: { type: String, default: null },
    is_escalated: { type: Boolean, default: false, index: true },
    escalation_level: { type: Number, default: 0 },
    escalated_at: { type: Date, default: null },
    escalation_reason: { type: String, default: null },
  },
  baseOptions
);

const operationRequestHistorySchema = new mongoose.Schema(
  {
    request_id: { type: String, required: true, index: true },
    action: { type: String, required: true },
    from_status: { type: String, default: null },
    to_status: { type: String, default: null },
    actor_profile_id: { type: String, default: null },
    actor_name: { type: String, default: null },
    actor_role: { type: String, default: null },
    actor_zone_id: { type: String, default: null },
    notes: { type: String, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  baseOptions
);

const operationRequestAttachmentSchema = new mongoose.Schema(
  {
    request_id: { type: String, required: true, index: true },
    uploaded_by_user_id: { type: String, required: true },
    uploaded_by_name: { type: String, default: null },
    attachment_type: {
      type: String,
      enum: ['supporting', 'evidence'],
      default: 'supporting',
    },
    file_name: { type: String, required: true },
    mime_type: { type: String, required: true },
    size_bytes: { type: Number, required: true },
    data_url: { type: String, required: true },
    notes: { type: String, default: null },
  },
  baseOptions
);

export const Organization = mongoose.model('Organization', organizationSchema);
export const Zone = mongoose.model('Zone', zoneSchema);
export const Department = mongoose.model('Department', departmentSchema);
export const Ward = mongoose.model('Ward', wardSchema);
export const Profile = mongoose.model('Profile', profileSchema);
export const UserSession = mongoose.model('UserSession', userSessionSchema);
export const PasswordResetToken = mongoose.model('PasswordResetToken', passwordResetSchema);
export const Asset = mongoose.model('Asset', assetSchema);
export const AssetDependency = mongoose.model('AssetDependency', assetDependencySchema);
export const IotDevice = mongoose.model('IotDevice', iotDeviceSchema);
export const SensorReading = mongoose.model('SensorReading', sensorReadingSchema);
export const Team = mongoose.model('Team', teamSchema);
export const TeamMember = mongoose.model('TeamMember', teamMemberSchema);
export const Vehicle = mongoose.model('Vehicle', vehicleSchema);
export const Incident = mongoose.model('Incident', incidentSchema);
export const IncidentHistory = mongoose.model('IncidentHistory', incidentHistorySchema);
export const WorkOrder = mongoose.model('WorkOrder', workOrderSchema);
export const Complaint = mongoose.model('Complaint', complaintSchema);
export const ComplaintFeedback = mongoose.model('ComplaintFeedback', complaintFeedbackSchema);
export const Notification = mongoose.model('Notification', notificationSchema);
export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
export const EnvironmentalReading = mongoose.model('EnvironmentalReading', environmentalReadingSchema);
export const TrafficRecord = mongoose.model('TrafficRecord', trafficRecordSchema);
export const AutomationRule = mongoose.model('AutomationRule', automationRuleSchema);
export const MaintenanceRecommendation = mongoose.model(
  'MaintenanceRecommendation',
  maintenanceRecommendationSchema
);
export const OperationRequest = mongoose.model('OperationRequest', operationRequestSchema);
export const OperationRequestHistory = mongoose.model(
  'OperationRequestHistory',
  operationRequestHistorySchema
);
export const OperationRequestAttachment = mongoose.model(
  'OperationRequestAttachment',
  operationRequestAttachmentSchema
);

export const TABLE_MODELS = {
  organizations: Organization,
  zones: Zone,
  departments: Department,
  wards: Ward,
  profiles: Profile,
  assets: Asset,
  asset_dependencies: AssetDependency,
  iot_devices: IotDevice,
  sensor_readings: SensorReading,
  teams: Team,
  team_members: TeamMember,
  vehicles: Vehicle,
  incidents: Incident,
  incident_history: IncidentHistory,
  work_orders: WorkOrder,
  complaints: Complaint,
  complaint_feedback: ComplaintFeedback,
  notifications: Notification,
  audit_logs: AuditLog,
  environmental_readings: EnvironmentalReading,
  traffic_records: TrafficRecord,
  automation_rules: AutomationRule,
  maintenance_recommendations: MaintenanceRecommendation,
  operation_requests: OperationRequest,
  operation_request_history: OperationRequestHistory,
  operation_request_attachments: OperationRequestAttachment,
};
