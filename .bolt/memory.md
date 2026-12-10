# Project memory

## Product intent & audience

- SCNMS: Smart City Network Management System for Mysuru — 20 screens behind role-based navigation, live incident engine, IoT telemetry simulation, citizen portal; all business logic in the database, UI talks to it directly over a secure connection.
- Users span municipal roles (Super Admin, Commissioner, Department Heads, Operations Controller, Field Officer, Maintenance Engineer, IoT Admin, Data Analyst) plus Citizens.
- User asked for a final report of implemented/incomplete features and run instructions at project end — delivered (Part 1 + Part 2 combined).

## Brand personality & voice

- Operational/governmental command-center tone, not consumer-marketing; copy is clear, role-appropriate, data-driven.
- Demo-account chips on sign-in; honest limitations list expected in reporting voice.

## Visual design & UX direction

- All 20 screens built: Sign-in (split-screen, demo chips), Command Center (KPIs, workload chart, city-health gauge, pies, ward hotspots, live feed, 60s refresh), Incidents (report form, filter chips, sortable register, detail view, star verification, timeline), Emergency Ops, Infrastructure + dependency graph, IoT Management (thresholds, anomaly-highlighted feed, history charts), 6 department modules (Water, Electricity, Traffic, Waste, Environment, Drainage — shared data-driven component pattern), Workforce, Work Orders, GIS map (OpenStreetMap, 4 switchable layers, marker popovers), Citizen Services (photo complaints, triage, star ratings), Analytics/Predictive, Administration (user creation via secure server function), Audit & Rules, Settings (manual telemetry/SLA-sweep buttons).
- Role-based sidebar adapts per signed-in account.
- Charts + map libraries make the bundle large; code-splitting noted as future improvement.

## Decisions, constraints & rationale

- Environment can't host MongoDB/Express/Socket.IO; logic lives in secure database functions; realtime via platform change streams (functionally equivalent to Socket.IO).
- Incident engine: auto department routing, SLA deadlines (critical 2h → low 48h), severity-based auto work orders, smart team assignment (ward match + workload), SLA-breach escalation — verified end-to-end (sensor anomaly → incident → work order → healed asset → reporter notified).
- Admin user creation runs through a secure server function (now live).
- 16 interconnected tables incl. assets dependency graph, IoT devices/readings, incidents+history, teams, vehicles, work orders, complaints+feedback, notifications, audit logs, automation rules, maintenance recommendations.
- Mysuru seed data: 6 departments, 10 wards, 23 geolocated assets, 13 sensors, 12 teams, 10 vehicles, 6 automation rules; 10 demo accounts, password `Demo@1234`.
- Known limitations (accepted for demo): ward polygons absent (point markers only), no vehicle GPS on map, complaint photos stored in-record (dedicated file store would suit production), large bundle.

## Open questions & assumptions

- Both Part 1 and Part 2 are complete per the delivered report; next user direction (post-report) not yet given.
- Whether MERN naming should surface in UI/docs given the Postgres/change-stream substitution — unresolved.
- Production hardening items unaddressed: code-splitting, file storage, ward polygons, GPS tracking.