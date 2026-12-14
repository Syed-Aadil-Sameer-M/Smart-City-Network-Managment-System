output "docker_network_name" {
  description = "Docker bridge network shared by the SCNMS services."
  value       = docker_network.scnms.name
}

output "mongodb_volume_name" {
  description = "Persistent Docker volume used by MongoDB."
  value       = docker_volume.mongodb_data.name
}
