#!/bin/bash

# Script pentru actualizarea configurației vecinilor
# Folosește: ./update-neighbors.sh <neighbors-json-file>

set -e

CONFIG_DIR="/opt/comin-node/src/config"
BACKUP_DIR="/opt/comin-node/backups"

# Creează backup
mkdir -p "$BACKUP_DIR"
BACKUP_FILE="$BACKUP_DIR/neighbors-$(date +%Y%m%d-%H%M%S).json"
cp "$CONFIG_DIR/neighbors.json" "$BACKUP_FILE"
echo "Backup creat: $BACKUP_FILE"

# Verifică și actualizează
if [ -f "$1" ]; then
    # Validează JSON
    if jq empty "$1" >/dev/null 2>&1; then
        cp "$1" "$CONFIG_DIR/neighbors.json"
        echo "Configurație actualizată cu succes"
        
        # Restart nod pentru a încărca noii vecini
        systemctl restart comin-node
        echo "Nod restartat"
    else
        echo "EROARE: Fișierul nu conține JSON valid"
        exit 1
    fi
else
    echo "EROARE: Fișierul $1 nu există"
    exit 1
fi