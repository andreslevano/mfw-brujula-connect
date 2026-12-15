terraform {
  required_version = ">= 1.9"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.50"
    }
  }
  # Bucket creado a mano (GCP-SETUP.md, paso 4).
  backend "gcs" {
    bucket = "brujula-mfw-tfstate"
    prefix = "brujula"
  }
}

provider "google" {
  project = var.project
  region  = var.region
}
