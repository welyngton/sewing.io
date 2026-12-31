#!/bin/bash
# Instala o servidor do Sewing.io em um Ubuntu 24.04 recém-criado. A stack da Oracle roda no primeiro boot;
# em outra máquina, rode à mão: sudo DOMINIO=meu.dominio bash instalar.sh (o domínio é opcional).
set -euo pipefail
REPO="${REPO:-https://github.com/welyngton/sewing.io.git}"
RAMO="${RAMO:-main}"
DOMINIO="${DOMINIO:-}"
export DEBIAN_FRONTEND=noninteractive

# Folga para a máquina de 1 GB montar o servidor.
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

for tentativa in 1 2 3 4 5; do
  apt-get -o DPkg::Lock::Timeout=300 update &&
    apt-get -o DPkg::Lock::Timeout=300 install -y docker.io docker-compose-v2 docker-buildx git curl && break
  [ "$tentativa" = 5 ] && exit 1
  sleep 20
done
systemctl enable --now docker

[ -d /opt/sewing.io ] || git clone --depth 1 --branch "$RAMO" "$REPO" /opt/sewing.io
echo "DOMINIO=$DOMINIO" > /etc/sewing.env

cat > /etc/systemd/system/sewing.service <<UNIT
[Unit]
Description=Servidor do Sewing.io
After=docker.service network-online.target
Wants=network-online.target
Requires=docker.service

[Service]
Type=oneshot
TimeoutStartSec=20min
EnvironmentFile=/etc/sewing.env
WorkingDirectory=/opt/sewing.io
# Sem internet no momento, segue com a versão que já está na máquina.
ExecStartPre=-/usr/bin/git fetch --depth 1 origin $RAMO
ExecStartPre=-/usr/bin/git reset --hard FETCH_HEAD
ExecStart=/opt/sewing.io/server/atualizar.sh
UNIT

cat > /etc/systemd/system/sewing.timer <<UNIT
[Unit]
Description=Atualiza o servidor do Sewing.io

[Timer]
OnBootSec=1min
OnUnitInactiveSec=10min

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now sewing.timer
systemctl start sewing.service
