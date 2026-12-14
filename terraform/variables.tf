variable "docker_host" {
  description = "Optional Docker Engine API endpoint; leave null to use Docker's configured default."
  type        = string
  default     = null
}

variable "network_name" {
  description = "Name of the Docker bridge network shared by the SCNMS services."
  type        = string
  default     = "scnms-local"

  validation {
    condition     = can(regex("^[A-Za-z0-9][A-Za-z0-9_.-]*$", var.network_name))
    error_message = "network_name must contain only letters, numbers, dots, underscores, and hyphens."
  }
}

variable "mongo_volume_name" {
  description = "Name of the persistent Docker volume used by MongoDB."
  type        = string
  default     = "scnms-mongodb-data"

  validation {
    condition     = can(regex("^[A-Za-z0-9][A-Za-z0-9_.-]*$", var.mongo_volume_name))
    error_message = "mongo_volume_name must contain only letters, numbers, dots, underscores, and hyphens."
  }
}
