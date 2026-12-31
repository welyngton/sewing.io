#!/bin/bash
# Coloca no ar a versão que está nesta pasta. O systemd chama a cada 10 minutos, depois do git pull;
# se nada mudou, o Docker não reinicia nada e as partidas continuam.
set -euo pipefail
cd "$(dirname "$0")"

# DOMINIO pode vir de /etc/sewing.env. Sem ele, usa um endereço gratuito ligado ao IP da máquina.
if [ -z "${DOMINIO:-}" ]; then
  ip=$(curl -fsS --retry 5 --max-time 20 https://checkip.amazonaws.com)
  [[ $ip =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "IP inesperado: $ip" >&2; exit 1; }
  DOMINIO="${ip//./-}.sslip.io"
fi
export DOMINIO

docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null
echo "No ar em https://$DOMINIO"
