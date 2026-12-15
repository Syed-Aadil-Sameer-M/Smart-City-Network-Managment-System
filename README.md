# Smart City Network Management System

A web-based operations dashboard for monitoring and managing smart city networks,
infrastructure, incidents, departments, workforce, work orders, and citizen
services.

## Technology

- React 18 and TypeScript
- Vite
- Tailwind CSS
- Leaflet maps
- Node.js and Express
- MongoDB
- Docker and Nginx

## Requirements

- Node.js 22 or later
- MongoDB 7 or later
- Docker Desktop (optional)

## Run locally

1. Install frontend dependencies:

   ```powershell
   npm install
   ```

2. Configure and start the backend:

   ```powershell
   Copy-Item server/.env.example server/.env
   cd server
   npm install
   npm run dev
   ```

   Make sure MongoDB is running locally and the `MONGODB_URI` in `server/.env`
   points to your database.

3. In a new terminal, start the frontend:

   ```powershell
   npm run dev
   ```

4. Open the address printed by Vite, usually `http://localhost:5173`.

To seed the backend database, run this command from the `server` directory:

```powershell
npm run seed
```

## Run with Docker

Create the shared network and MongoDB volume, then copy and update the Docker
environment file:

```powershell
docker network create scnms-local
docker volume create scnms-mongodb-data
Copy-Item .env.docker.example .env.docker
docker compose --env-file .env.docker up --build -d
```

With the default settings, the application is available at
`http://localhost:8080`.

## Available commands

From the project root:

```powershell
npm run dev
npm run build
npm run lint
npm run typecheck
npm run preview
```

From the `server` directory:

```powershell
npm run dev
npm start
npm test
npm run seed
```
