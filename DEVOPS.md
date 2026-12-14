# Local Docker, Jenkins, and Terraform

This setup is a **local development/demo stack**, not production infrastructure. Terraform provisions the Docker network and persistent MongoDB volume; Docker Compose runs MongoDB, the Express API, and the Vite frontend served by Nginx. Jenkins runs checks, integration tests, and Docker image builds.

## Prerequisites

- Docker Desktop with Docker Compose v2.17 or later and a running Docker Engine
- Node.js 22 and npm
- Terraform 1.5 or later
- A Linux Jenkins agent with Node.js 22, npm, Docker/Compose, Terraform, and permission to access the Docker daemon

## Run locally

From the project root in PowerShell:

```powershell
Copy-Item .env.docker.example .env.docker
notepad .env.docker
```

Replace `JWT_SECRET` with a unique random secret of at least 32 characters. Then create the Docker network and volume and start the services:

```powershell
terraform -chdir=terraform init
terraform -chdir=terraform apply
docker compose --env-file .env.docker up --build -d
```

Open `http://localhost:8080`. Nginx serves the frontend and proxies `/api` requests to Express. MongoDB is available on `127.0.0.1:27017`; it is not exposed on other host interfaces.

Useful commands:

```powershell
docker compose --env-file .env.docker ps
docker compose --env-file .env.docker logs -f
docker compose --env-file .env.docker down
```

The MongoDB volume persists after `docker compose down`. To remove the Terraform-managed network and volume, stop Compose first and then run:

```powershell
terraform -chdir=terraform destroy
```

**Destroying the Terraform resources deletes the MongoDB data volume. Back up any data you need first.**

On Windows, if Terraform cannot find Docker Desktop's engine automatically, set the provider endpoint before Terraform commands:

```powershell
$env:DOCKER_HOST = 'npipe:////./pipe/docker_engine'
```

## Jenkins pipeline

The root `Jenkinsfile` expects a Linux agent with the prerequisites above and host port `27017` available for the integration-test MongoDB container. It validates Terraform, installs dependencies, runs frontend lint/type checks/build, starts an isolated MongoDB service for backend integration tests, and builds both Docker images. It does not push images or deploy to a registry.

CI-only networks and volumes are named per build and destroyed during cleanup. The pipeline disables concurrent builds because the backend tests use host port `27017`.

## Configuration and security notes

- `.env.docker.example` is a template. Keep `.env.docker` untracked and never commit real secrets.
- The local MongoDB container has no authentication and is intended only for local development/testing. Do not expose it publicly or reuse this setup as production infrastructure.
- For a production deployment, use managed MongoDB and a secret manager, choose a cloud Terraform provider, and add protected Jenkins credentials and an image registry/deployment stage.
