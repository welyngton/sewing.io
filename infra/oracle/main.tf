terraform {
  required_version = ">= 1.2"
  required_providers {
    oci = {
      source  = "oracle/oci"
      version = ">= 6.0"
    }
  }
}

provider "oci" {
  region = var.region
}

variable "region" {
  type = string
}

variable "tenancy_ocid" {
  type = string
}

variable "compartment_ocid" {
  type = string
}

variable "shape" {
  type    = string
  default = "VM.Standard.A1.Flex"
  validation {
    condition     = contains(["VM.Standard.A1.Flex", "VM.Standard.E2.1.Micro"], var.shape)
    error_message = "Escolha um dos dois tipos de máquina do Always Free."
  }
}

variable "dominio" {
  type     = string
  default  = ""
  nullable = false
  validation {
    condition     = can(regex("^[a-z0-9.-]*$", var.dominio))
    error_message = "Use só o domínio, sem https:// nem barras."
  }
}

variable "ssh_public_key" {
  type     = string
  default  = ""
  nullable = false
}

locals {
  flexivel = var.shape == "VM.Standard.A1.Flex"
  portas   = concat([80, 443], var.ssh_public_key == "" ? [] : [22])
  endereco = var.dominio != "" ? var.dominio : "${replace(oci_core_instance.servidor.public_ip, ".", "-")}.sslip.io"
}

data "oci_identity_availability_domains" "todos" {
  compartment_id = var.tenancy_ocid
}

data "oci_core_images" "ubuntu" {
  compartment_id           = var.compartment_ocid
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "24.04"
  shape                    = var.shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

resource "oci_core_vcn" "rede" {
  compartment_id = var.compartment_ocid
  cidr_blocks    = ["10.20.0.0/16"]
  display_name   = "sewing-io"
}

resource "oci_core_internet_gateway" "saida" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.rede.id
  display_name   = "sewing-io"
}

resource "oci_core_route_table" "rotas" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.rede.id
  display_name   = "sewing-io"
  route_rules {
    destination       = "0.0.0.0/0"
    network_entity_id = oci_core_internet_gateway.saida.id
  }
}

resource "oci_core_security_list" "portas" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.rede.id
  display_name   = "sewing-io"
  egress_security_rules {
    destination = "0.0.0.0/0"
    protocol    = "all"
  }
  dynamic "ingress_security_rules" {
    for_each = local.portas
    content {
      source   = "0.0.0.0/0"
      protocol = "6"
      tcp_options {
        min = ingress_security_rules.value
        max = ingress_security_rules.value
      }
    }
  }
}

resource "oci_core_subnet" "publica" {
  compartment_id    = var.compartment_ocid
  vcn_id            = oci_core_vcn.rede.id
  cidr_block        = "10.20.1.0/24"
  display_name      = "sewing-io"
  route_table_id    = oci_core_route_table.rotas.id
  security_list_ids = [oci_core_security_list.portas.id]
}

resource "oci_core_instance" "servidor" {
  compartment_id      = var.compartment_ocid
  availability_domain = data.oci_identity_availability_domains.todos.availability_domains[0].name
  display_name        = "sewing-io"
  shape               = var.shape

  # Metade da cota grátis de processador dá conta de várias salas. Com 2 GB, o uso normal de memória
  # tende a passar dos 20% abaixo dos quais a Oracle considera a máquina ociosa.
  dynamic "shape_config" {
    for_each = local.flexivel ? [1] : []
    content {
      ocpus         = 1
      memory_in_gbs = 2
    }
  }

  source_details {
    source_type = "image"
    source_id   = data.oci_core_images.ubuntu.images[0].id
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.publica.id
    assign_public_ip = true
  }

  metadata = merge(
    {
      user_data = base64encode("#!/bin/bash\nexport DOMINIO='${var.dominio}'\n${file("${path.module}/instalar.sh")}")
    },
    var.ssh_public_key == "" ? {} : { ssh_authorized_keys = var.ssh_public_key },
  )

  # Imagem nova do Ubuntu ou script novo não devem recriar a máquina e trocar o endereço.
  lifecycle {
    ignore_changes = [source_details, metadata, availability_domain]
  }
}

output "endereco" {
  value = "https://${local.endereco}"
}

output "teste" {
  value = "https://${local.endereco}/saude"
}

output "ip" {
  value = oci_core_instance.servidor.public_ip
}
