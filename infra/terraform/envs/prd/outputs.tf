output "load_balancer_ip" { value = module.loadbalancer.ip }
output "egress_ip" {
  value       = module.network.egress_ip
  description = "IP que el cliente puede permitir en su Odoo."
}
output "console_dns" {
  value = var.console_entry == "hosting" ? "Dominio personalizado en Firebase Hosting" : "Registro A hacia load_balancer_ip"
}
