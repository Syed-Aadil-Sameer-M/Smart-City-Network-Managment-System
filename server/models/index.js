import mongoose from 'mongoose';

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

const departmentSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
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
    boundaries: { type: mongoose.Schema.Types.Mixed, default: null },
    population: { type: Number, default: null },
  },
  baseOptions
);

const profileSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password_hash: { type: String, required: true },
    full_name: { type: String, required: true },
    role: {
      type: String,
      enum: [
        'super_admin',
        'commissioner',
        'department_head',
        'operations_controller',
        'field_officer',
        'maintenance_engineer',
        'iot_admin',
        'data_analyst',
        'citizen',
      ],
      default: 'citizen',
    },
    department_id: { type: String, default: null },
    ward_id: { type: String, default: null },
    phone: { type: String, default: null },
    is_active: { type: Boolean, default: true },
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

export const Department = mongoose.model('Department', departmentSchema);
export const Ward = mongoose.model('Ward', wardSchema);
export const Profile = mongoose.model('Profile', profileSchema);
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

export const TABLE_MODELS = {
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
};
