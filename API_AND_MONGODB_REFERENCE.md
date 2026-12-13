# Smart City Network Management System: API and MongoDB Reference

## Quick Postman collection check

The collection at `postman/Smart-City-Network-Management.postman_collection.json` now covers the backend's exposed API routes and methods. It contains 63 request examples, including all authentication, user-management, organization, RPC, function and operation-request routes. The four generic data actions and incoming/outgoing list filters are represented as separate examples where they share an endpoint path.

The generic data table description includes `organizations` and `zones`. Operation-request collections are database models but are **not** generic data tables; use `/api/operation-requests` and its workflow routes for them.

The collection's example admin credentials (`admin@scnms.in` / `Demo@1234`) match the local seed. They work only after the server has seeded that database and if the seeded credentials have not been changed.

## MongoDB configuration

The Express backend connects through Mongoose. The default local database is `scnms` on MongoDB port `27017`; the HTTP API listens on port `5000` by default. These are separate services/ports.

Backend environment variables (see `server/.env.example`):

| Variable | Example/default | Purpose |
|---|---|---|
| `PORT` | `5000` | Express HTTP port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/scnms` | MongoDB connection string/database |
| `JWT_SECRET` | Replace with a random secret of at least 32 characters | Signs API bearer tokens |
| `JWT_EXPIRES_IN` | `12h` | Token lifetime |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173` | Allowed browser origins, comma-separated |
| `NODE_ENV` | `development` | Environment mode |

### Local setup (PowerShell)

1. Install/start MongoDB Community Server locally, or use a hosted MongoDB connection string.
2. From the repository root, copy the example configuration and edit the backend environment file:

   ```powershell
   Copy-Item server\.env.example server\.env
   notepad server\.env
   ```

3. Set a unique `JWT_SECRET` before exposing the service; do not use the example placeholder in production. For hosted MongoDB, replace `MONGODB_URI` with the provider's URI and keep credentials out of source control.
4. Start the server and frontend in separate terminals:

   ```powershell
   Set-Location server
   npm run dev
   ```

   ```powershell
   npm run dev
   ```

   The frontend uses `/api` by default. Set `VITE_API_URL` to the backend API base (for example `http://localhost:5000/api`) if the dev server is not proxying `/api`.
5. On server startup, the app connects to MongoDB and runs the seed routine. To seed explicitly, from `server` run `npm run seed`.
6. Check `GET http://localhost:5000/api/health`; a healthy server responds with `{"ok":true,"database":"mongodb","status":"healthy"}`.

Mongo shell checks:

```javascript
use scnms
show collections
db.profiles.find({}, { email: 1, role: 1, status: 1 }).limit(5)
```

Documents have MongoDB `_id` values, exposed in API JSON as string `id` values. Schemas generally add `created_at` and `updated_at` timestamps. The API's logical table names are snake_case and may differ from Mongoose's physical collection names.

## MongoDB collections / data models

The model definitions are in `server/models/index.js`. Core fields below are representative, not exhaustive; optional fields and defaults are defined in the source schemas.

| MongoDB collection | API logical table, if available | Purpose and representative fields |
|---|---|---|
| `organizations` | `organizations` | City/operator organization: `code`, `name`, `city`, `state`, `contact_email`, `is_active`. |
| `zones` | `zones` | Operational zones: `code`, `name`, `organization_id`, `admin_profile_id`, `is_active`. |
| `departments` | `departments` | Service departments: `code`, `name`, `organization_id`, `zone_id`, `head_user_id`, `sla_hours_default`. |
| `wards` | `wards` | City wards: `ward_number`, `name`, `zone_id`, `boundaries`, `population`. |
| `profiles` | `profiles` | User accounts and access scope: `username`, `email`, `full_name`, `role`, `zone_id`, `department_id`, `ward_id`, `status`, permission overrides. Password hashes are never returned by model JSON. |
| `usersessions` | — (internal) | Issued/revoked sessions: `jti`, `user_id`, `token_version`, `expires_at`, `revoked_at`. |
| `passwordresettokens` | — (internal) | Password reset tokens: `user_id`, hashed `token_hash`, `expires_at`, `used_at`. |
| `assets` | `assets` | City infrastructure assets: `asset_code`, `name`, `asset_type`, `category`, location, status, health and maintenance fields. |
| `assetdependencies` | `asset_dependencies` | Asset relationships: `asset_id`, `depends_on_id`, `dependency_type`. |
| `iotdevices` | `iot_devices` | IoT devices and location: `device_code`, `device_type`, `asset_id`, status, battery, metadata. |
| `sensorreadings` | `sensor_readings` | Device measurements: `device_id`, `reading_type`, `value`, `unit`, `recorded_at`, anomaly fields. |
| `teams` | `teams` | Response teams: `name`, department/zone/ward, lead profile, status, skills. |
| `teammembers` | `team_members` | Team membership: `team_id`, `profile_id`, `role_in_team`, `joined_at`. |
| `vehicles` | `vehicles` | Fleet: `code`, `vehicle_type`, department/team, status, capacity. |
| `incidents` | `incidents` | Reported/automated incidents: `code`, title/type/severity/status, asset/device, location, assignment, SLA. |
| `incidenthistories` | `incident_history` | Incident event history: `incident_id`, action, actor, notes, payload. |
| `workorders` | `work_orders` | Maintenance work: `code`, title/type/status/priority, incident/asset/team, assignee, due/completed dates. |
| `complaints` | `complaints` | Citizen reports: `code`, `citizen_profile_id`, title/category/status, location, linked incident. |
| `complaintfeedbacks` | `complaint_feedback` | Citizen feedback: `complaint_id`, `citizen_profile_id`, rating, comment. |
| `notifications` | `notifications` | User notifications: `profile_id`, title/body/type, reference, read status. |
| `auditlogs` | `audit_logs` | Auditing: actor, action, entity type/id, details. |
| `environmentalreadings` | `environmental_readings` | Environmental metrics: station/ward, metric, value/unit, quality band, timestamp. |
| `trafficrecords` | `traffic_records` | Traffic observations: location/ward, density, vehicle count, speed, congestion index, timestamp. |
| `automationrules` | `automation_rules` | Automation configuration: event type, conditions, actions, active state and run statistics. |
| `maintenancerecommendations` | `maintenance_recommendations` | Predictive maintenance: asset, recommendation, risk, failure probability, status. |
| `operationrequests` | — (dedicated API) | Inter-zone operation request, source/destination, status, priority, resources, assignment, progress and completion. |
| `operationrequesthistories` | — (dedicated API) | Operation request status/action history and actor notes. |
| `operationrequestattachments` | — (dedicated API) | Request evidence/supporting files: request, uploader, MIME type, size and data URL. |
| `counters` | — (internal) | Atomic sequence counters used to generate human-readable record codes. |

The logical table names accepted by `POST /api/data/query/:table` are the 23 names shown above that have an API logical table. The three operation-request models are handled through their dedicated workflow endpoints; `usersessions`, `passwordresettokens`, and `counters` are internal.

## API conventions

- Unless noted as public, endpoints require `Authorization: Bearer <token>`. Sign in with `POST /api/auth/login` first.
- Send JSON bodies with `Content-Type: application/json`.
- User, role, and data permissions are enforced server-side and may be further limited by zone/department/ward scope.
- The server listens on `http://localhost:5000` by default. The Postman collection's `baseUrl` variable uses this value.
- List/query responses and detail shapes vary by route; errors are JSON with an `error` field.

## API endpoint inventory

### Health and authentication

| Method | Endpoint | Use / notes |
|---|---|---|
| `GET` | `/api/health` | Health and database status; no token. |
| `GET` | `/api/auth/public-options` | Registration options: organizations, zones, wards and departments; no token. |
| `POST` | `/api/auth/login` | Sign in with `identifier` (email or username) and `password`; returns token/user. |
| `POST` | `/api/auth/register` | Public self-registration; requires profile details and `confirm_password`; some roles await approval. |
| `GET` | `/api/auth/me` | Return the current authenticated user. |
| `POST` | `/api/auth/logout` | Revoke the current session. |
| `POST` | `/api/auth/logout-all` | Revoke all of the current user's sessions. |
| `POST` | `/api/auth/change-password` | Change password using `current_password`, `new_password`, `confirm_password`; returns a refreshed token. |
| `POST` | `/api/auth/forgot-password` | Request a password-reset token using `identifier`; response is generic to avoid account disclosure. |
| `POST` | `/api/auth/reset-password` | Reset using `identifier`, `token`, `new_password`, `confirm_password`. |

### User management (`/api/users`)

Except for the authenticated user's own profile, these routes require appropriate user-management permissions and authorized scope.

| Method | Endpoint | Use / notes |
|---|---|---|
| `GET` | `/api/users/meta/permissions` | Return role and permission metadata. |
| `GET` | `/api/users` | List users visible to the caller. |
| `GET` | `/api/users/:id` | User details, organization/zone/department/ward, active sessions and recent audit records. |
| `POST` | `/api/users` | Create a user; provide name, email, password and role (username may be derived from email). |
| `PATCH` | `/api/users/:id` | Edit user profile details. |
| `PATCH` | `/api/users/:id/role` | Assign a role/designation. |
| `PATCH` | `/api/users/:id/zone` | Assign zone and optional ward. |
| `PATCH` | `/api/users/:id/department` | Assign or clear department. |
| `PATCH` | `/api/users/:id/status` | Activate, pend, or suspend a user. |
| `POST` | `/api/users/:id/reset-password` | Administrator password reset; body includes `new_password`. |
| `PATCH` | `/api/users/:id/permissions` | Update `granted` and `revoked` permission overrides. |
| `POST` | `/api/users/:id/revoke-sessions` | Revoke the target user's sessions. |

### Organization and scope (`/api/org`)

| Method | Endpoint | Use / notes |
|---|---|---|
| `GET` | `/api/org/hierarchy` | Read organizations, zones, wards, departments and teams visible to the caller. |
| `POST` | `/api/org/zones` | Create a zone; body requires `code` and `name`. |
| `PATCH` | `/api/org/zones/:id` | Update zone name, description, administrator or active state. |
| `PATCH` | `/api/org/wards/:id/zone` | Assign or clear a ward's `zone_id`. |

### Generic data query

| Method | Endpoint | Use / notes |
|---|---|---|
| `POST` | `/api/data/query/:table` | Query an authorized logical table. Body supports `action` = `select`, `insert`, `update`, or `delete`, with `filters`, `payload`, `select`, `order`, `limit`, `single`, and `maybeSingle` as applicable. |

Supported `:table` values:

`organizations`, `zones`, `departments`, `wards`, `profiles`, `assets`, `asset_dependencies`, `iot_devices`, `sensor_readings`, `teams`, `team_members`, `vehicles`, `incidents`, `incident_history`, `work_orders`, `complaints`, `complaint_feedback`, `notifications`, `audit_logs`, `environmental_readings`, `traffic_records`, `automation_rules`, `maintenance_recommendations`.

Example read body:

```json
{
  "action": "select",
  "filters": [{ "col": "status", "op": "eq", "val": "open" }],
  "order": { "col": "created_at", "ascending": false },
  "limit": 20
}
```

The server caps a requested limit at 500. Supported filter operators include `eq`, `in`, and selected `not` conditions. Not every role can perform every action on every table; notifications and profiles also have special self-service restrictions.

### RPC actions (`POST /api/rpc/:name`)

All require a bearer token. These are separate endpoint paths selected by `:name`; they are not MongoDB stored procedures.

| Method | Endpoint | Use / key request values |
|---|---|---|
| `POST` | `/api/rpc/scnms_command_center` | Staff dashboard/command-center statistics. |
| `POST` | `/api/rpc/scnms_geo_points` | Map coordinates; body uses `p_table` (`assets`, `incidents`, `complaints`, or `iot_devices`). |
| `POST` | `/api/rpc/scnms_report_incident` | Report an incident; uses `p_title`, `p_type`, `p_sev`, optional description/location/device/asset. |
| `POST` | `/api/rpc/scnms_ingest_reading` | Ingest a sensor reading; uses `p_device`, `p_value`, optional `p_unit`. |
| `POST` | `/api/rpc/scnms_escalate_breached_incidents` | Escalate incidents past their SLA. |
| `POST` | `/api/rpc/scnms_auto_assign_team` | Select a team for incident `p_incident`. |
| `POST` | `/api/rpc/scnms_assign_incident` | Assign incident `p_incident` to `p_team`. |
| `POST` | `/api/rpc/scnms_complete_work_order` | Complete work order `p_wo`, optional `p_notes`. |
| `POST` | `/api/rpc/scnms_convert_complaint` | Convert complaint `p_complaint` to an incident. |
| `POST` | `/api/rpc/scnms_generate_recommendations` | Generate maintenance recommendations. |

### Server functions (`POST /api/functions/:name`)

All require a bearer token and the corresponding permission.

| Method | Endpoint | Use / notes |
|---|---|---|
| `POST` | `/api/functions/admin-create-user` | Administrator creates a user; body includes email, password, full name and role. |
| `POST` | `/api/functions/simulate-telemetry` | Generate telemetry for eligible online devices; may trigger anomalies. |
| `POST` | `/api/functions/sla-tick` | Run SLA escalation and maintenance recommendation generation. |

### Operation requests (`/api/operation-requests`)

All routes below require a bearer token. Workflow actions also check the caller's role, permissions, scope and the request's current state.

| Method | Endpoint | Use / notes |
|---|---|---|
| `GET` | `/api/operation-requests/meta` | Form metadata: zones, departments, wards, teams and personnel. |
| `GET` | `/api/operation-requests` | List visible requests; optional filters include `direction` (`all`, `incoming`, `outgoing`), zone/department, status, priority, dates and search. |
| `GET` | `/api/operation-requests/:id` | Request details, history, attachments and caller capabilities. |
| `GET` | `/api/operation-requests/:id/attachments/:attachmentId` | Download an attachment. |
| `POST` | `/api/operation-requests` | Create an inter-zone request; include title, description, source/destination zones, category, priority, reason and expected completion date. |
| `POST` | `/api/operation-requests/:id/approve` | Approve; optional `notes`. |
| `POST` | `/api/operation-requests/:id/reject` | Reject; provide `reason`. |
| `POST` | `/api/operation-requests/:id/request-info` | Ask requester for more information; provide `notes`. |
| `POST` | `/api/operation-requests/:id/provide-info` | Respond to an information request; provide `notes`. |
| `POST` | `/api/operation-requests/:id/assign` | Assign team/personnel; provide `team_id` and/or `assigned_personnel_id`, optional notes. |
| `POST` | `/api/operation-requests/:id/accept` | Accept assigned operation; optional `notes`. |
| `POST` | `/api/operation-requests/:id/start` | Start execution; optional `notes`. |
| `POST` | `/api/operation-requests/:id/progress` | Update `progress_percent` and notes. |
| `POST` | `/api/operation-requests/:id/attachments` | Upload supporting/evidence files as attachment data; size/type limits apply. |
| `POST` | `/api/operation-requests/:id/complete` | Mark execution complete; optional notes. |
| `POST` | `/api/operation-requests/:id/verify` | Verify completion; optional notes and 1–5 `rating`. |
| `POST` | `/api/operation-requests/:id/close` | Close a verified request; optional notes. |
| `POST` | `/api/operation-requests/:id/escalate` | Escalate; provide a `reason`. |
| `POST` | `/api/operation-requests/:id/cancel` | Cancel; provide a `reason`. |

## Postman usage

1. Import `postman/Smart-City-Network-Management.postman_collection.json`.
2. Set `baseUrl` to `http://localhost:5000`.
3. Run **Auth → POST Login**. The collection saves the returned bearer token for subsequent requests.
4. Set the required collection variables (`recordId`, `operationRequestId`, `sourceZoneId`, `destinationZoneId`, `departmentId`, `teamId`, `attachmentId`) before workflows that use them.
5. For a full manual/API test suite, add the missing auth, user-management and organization requests listed above. Use test users with the relevant roles/permissions; a successful login does not grant access to every route.
6. Be careful with the generic `delete` action: it permanently deletes matching records that the caller is allowed to access.

## Source of truth

This reference was checked against `server/index.js`, `server/routes/`, `server/models/index.js`, `server/config/db.js`, `server/.env.example`, and the Postman collection. Update the inventory when these backend routes or schemas change.
