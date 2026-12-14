terraform {
  required_version = ">= 1.5.0"

  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "3.9.0"
    }
  }
}

provider "docker" {
  host = var.docker_host
}

resource "docker_network" "scnms" {
  name   = var.network_name
  driver = "bridge"
}

resource "docker_volume" "mongodb_data" {
  name   = var.mongo_volume_name
  driver = "local"
}
