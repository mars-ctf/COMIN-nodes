#!/bin/bash

# COMIN Node Deployment Script for Linux
# Usage: ./deploy-linux.sh [options]

set -e  # Exit on error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Default configuration
NODE_PORT=3000
NODE_NAME="COMIN-Node-$(hostname)"
INSTALL_DIR="/opt/comin-node"
SERVICE_NAME="comin-node"

print_usage() {
    echo "COMIN Node Deployment Script"
    echo "Usage: $0 [options]"
    echo ""
    echo "Options:"
    echo "  -h, --help                 Show this help message"
    echo "  -p, --port PORT            Set node port (default: 3000)"
    echo "  -n, --name NAME            Set node name (default: COMIN-Node-\$(hostname))"
    echo "  -d, --dir DIRECTORY        Installation directory (default: /opt/comin-node)"
    echo "  -c, --certificate FILE     Path to node certificate JSON file"
    echo "  -a, --api-address ADDRESS  Public API address (e.g., http://1.2.3.4:3000)"
    echo "  --skip-deps                Skip dependency installation"
    echo "  --skip-service             Skip service creation"
    echo ""
}

# Parse arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        -h|--help)
            print_usage
            exit 0
            ;;
        -p|--port)
            NODE_PORT="$2"
            shift 2
            ;;
        -n|--name)
            NODE_NAME="$2"
            shift 2
            ;;
        -d|--dir)
            INSTALL_DIR="$2"
            shift 2
            ;;
        -c|--certificate)
            CERTIFICATE_FILE="$2"
            shift 2
            ;;
        -a|--api-address)
            API_ADDRESS="$2"
            shift 2
            ;;
        --skip-deps)
            SKIP_DEPS=true
            shift
            ;;
        --skip-service)
            SKIP_SERVICE=true
            shift
            ;;
        *)
            echo -e "${RED}Unknown option: $1${NC}"
            print_usage
            exit 1
            ;;
    esac
done

# Check if running as root
if [[ $EUID -ne 0 ]]; then
   echo -e "${YELLOW}Warning: Not running as root. Some operations may require sudo.${NC}"
fi

print_header() {
    echo -e "${GREEN}"
    echo "╔══════════════════════════════════════════════════════════╗"
    echo "║                 COMIN Node Deployment                    ║"
    echo "╚══════════════════════════════════════════════════════════╝"
    echo -e "${NC}"
}

print_step() {
    echo -e "${GREEN}[+]${NC} $1"
}

print_error() {
    echo -e "${RED}[!]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[!]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[✓]${NC} $1"
}

check_dependencies() {
    print_step "Checking dependencies..."
    
    # Check for Node.js
    if ! command -v node &> /dev/null; then
        print_warning "Node.js not found. Installing..."
        
        if command -v apt-get &> /dev/null; then
            # Debian/Ubuntu
            curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
            sudo apt-get install -y nodejs
        elif command -v yum &> /dev/null; then
            # RHEL/CentOS
            curl -fsSL https://rpm.nodesource.com/setup_18.x | sudo bash -
            sudo yum install -y nodejs
        else
            print_error "Cannot determine package manager. Please install Node.js manually."
            exit 1
        fi
    fi
    
    # Check Node.js version
    NODE_VERSION=$(node -v | cut -d'v' -f2)
    REQUIRED_VERSION="16.0.0"
    
    if [ "$(printf '%s\n' "$REQUIRED_VERSION" "$NODE_VERSION" | sort -V | head -n1)" != "$REQUIRED_VERSION" ]; then 
        print_error "Node.js version $NODE_VERSION is too old. Required: $REQUIRED_VERSION+"
        exit 1
    fi
    
    print_success "Node.js $NODE_VERSION detected"
    
    # Check for npm
    if ! command -v npm &> /dev/null; then
        print_warning "npm not found. Installing..."
        if command -v apt-get &> /dev/null; then
            sudo apt-get install -y npm
        elif command -v yum &> /dev/null; then
            sudo yum install -y npm
        fi
    fi
    
    print_success "npm $(npm -v) detected"
}

setup_environment() {
    print_step "Setting up environment..."
    
    # Create installation directory
    sudo mkdir -p "$INSTALL_DIR"
    sudo chown -R $(whoami):$(whoami) "$INSTALL_DIR"
    
    # Create necessary directories
    mkdir -p "$INSTALL_DIR/src/config"
    mkdir -p "$INSTALL_DIR/logs"
    mkdir -p "$INSTALL_DIR/scripts"
    
    print_success "Directory structure created"
}

copy_files() {
    print_step "Copying files..."
    
    # Copy application files
    cp app.js "$INSTALL_DIR/"
    cp package.json "$INSTALL_DIR/"
    
    # Copy source files
    cp -r src/* "$INSTALL_DIR/src/"
    
    # Copy scripts
    cp scripts/*.sh "$INSTALL_DIR/scripts/"
    chmod +x "$INSTALL_DIR/scripts"/*.sh
    
    print_success "Files copied to $INSTALL_DIR"
}

setup_certificate() {
    print_step "Setting up node certificate..."
    
    if [ -n "$CERTIFICATE_FILE" ] && [ -f "$CERTIFICATE_FILE" ]; then
        # Use provided certificate
        cp "$CERTIFICATE_FILE" "$INSTALL_DIR/src/config/node-certificate.json"
        print_success "Certificate copied from $CERTIFICATE_FILE"
    else
        # Generate default certificate
        cat > "$INSTALL_DIR/src/config/node-certificate.json" << EOF
{
  "id": "$(cat /proc/sys/kernel/random/uuid | tr -d '-')",
  "name": "$NODE_NAME",
  "data": "Generated during deployment",
  "source-authority": "deployment-script",
  "proof-certificate": "$(openssl rand -hex 2048)",
  "function": "validator",
  "address": "cosmos1$(openssl rand -hex 20)",
  "pub-key": "pubkey-$(openssl rand -hex 24)",
  "private-key": "privkey-$(openssl rand -hex 32)",
  "deployment-date": "$(date -Iseconds)",
  "deployment-ip": "$(curl -s ifconfig.me || hostname -I | awk '{print $1}')"
}
EOF
        print_success "Default certificate generated"
    fi
    
    # Set proper permissions
    chmod 600 "$INSTALL_DIR/src/config/node-certificate.json"
}

setup_neighbors_config() {
    print_step "Setting up neighbors configuration..."
    
    # Get public IP address
    PUBLIC_IP=$(curl -s ifconfig.me || hostname -I | awk '{print $1}')
    API_ADDRESS=${API_ADDRESS:-"http://$PUBLIC_IP:$NODE_PORT"}
    
    # Create neighbors.json template
    cat > "$INSTALL_DIR/src/config/neighbors.json" << EOF
{
  "myself": {
    "id": "REPLACE_WITH_ACTUAL_ID",
    "name": "$NODE_NAME",
    "data": "Date pentru utilizare ulterioară",
    "source-authority": "REPLACE_WITH_SOURCE_AUTH",
    "proof-certificate": "REPLACE_WITH_PROOF_CERT",
    "function": "validator",
    "address": "REPLACE_WITH_COSMOS_ADDRESS",
    "pub-key": "REPLACE_WITH_PUB_KEY",
    "api-address": "$API_ADDRESS"
  },
  "neighbornodes": [
    // Adaugă aici nodurile vecine
    // Exemplu:
    // {
    //   "id": "id_nod_vecin",
    //   "name": "Nume Nod Vecin",
    //   "api-address": "http://ip_nod_vecin:port"
    // }
  ]
}
EOF
    
    # Update with actual certificate data if available
    if [ -f "$INSTALL_DIR/src/config/node-certificate.json" ]; then
        NODE_DATA=$(cat "$INSTALL_DIR/src/config/node-certificate.json")
        NODE_ID=$(echo "$NODE_DATA" | grep -o '"id": *"[^"]*"' | cut -d'"' -f4)
        SOURCE_AUTH=$(echo "$NODE_DATA" | grep -o '"source-authority": *"[^"]*"' | cut -d'"' -f4)
        PROOF_CERT=$(echo "$NODE_DATA" | grep -o '"proof-certificate": *"[^"]*"' | cut -d'"' -f4)
        COSMOS_ADDR=$(echo "$NODE_DATA" | grep -o '"address": *"[^"]*"' | cut -d'"' -f4)
        PUB_KEY=$(echo "$NODE_DATA" | grep -o '"pub-key": *"[^"]*"' | cut -d'"' -f4)
        
        # Replace placeholders
        sed -i "s/REPLACE_WITH_ACTUAL_ID/$NODE_ID/g" "$INSTALL_DIR/src/config/neighbors.json"
        sed -i "s/REPLACE_WITH_SOURCE_AUTH/$SOURCE_AUTH/g" "$INSTALL_DIR/src/config/neighbors.json"
        sed -i "s/REPLACE_WITH_PROOF_CERT/$PROOF_CERT/g" "$INSTALL_DIR/src/config/neighbors.json"
        sed -i "s/REPLACE_WITH_COSMOS_ADDRESS/$COSMOS_ADDR/g" "$INSTALL_DIR/src/config/neighbors.json"
        sed -i "s/REPLACE_WITH_PUB_KEY/$PUB_KEY/g" "$INSTALL_DIR/src/config/neighbors.json"
    fi
    
    print_success "Neighbors configuration created"
    print_warning "Edit $INSTALL_DIR/src/config/neighbors.json to add actual neighbor nodes"
}

install_dependencies() {
    print_step "Installing Node.js dependencies..."
    
    cd "$INSTALL_DIR"
    npm install --production
    
    if [ $? -eq 0 ]; then
        print_success "Dependencies installed"
    else
        print_error "Failed to install dependencies"
        exit 1
    fi
}

create_service() {
    print_step "Creating systemd service..."
    
    SERVICE_FILE="/etc/systemd/system/$SERVICE_NAME.service"
    
    cat > /tmp/$SERVICE_NAME.service << EOF
[Unit]
Description=COMIN Blockchain Node
After=network.target

[Service]
Type=simple
User=$(whoami)
WorkingDirectory=$INSTALL_DIR
Environment=NODE_PORT=$NODE_PORT
Environment=NODE_ENV=production
ExecStart=/usr/bin/node $INSTALL_DIR/app.js
Restart=on-failure
RestartSec=10
StandardOutput=syslog
StandardError=syslog
SyslogIdentifier=$SERVICE_NAME

# Security
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=$INSTALL_DIR/logs

[Install]
WantedBy=multi-user.target
EOF
    
    sudo cp /tmp/$SERVICE_NAME.service "$SERVICE_FILE"
    sudo systemctl daemon-reload
    sudo systemctl enable $SERVICE_NAME
    
    print_success "Systemd service created"
}

setup_firewall() {
    print_step "Configuring firewall..."
    
    if command -v ufw &> /dev/null; then
        sudo ufw allow $NODE_PORT/tcp
        sudo ufw reload
        print_success "Firewall configured (UFW)"
    elif command -v firewall-cmd &> /dev/null; then
        sudo firewall-cmd --permanent --add-port=$NODE_PORT/tcp
        sudo firewall-cmd --reload
        print_success "Firewall configured (firewalld)"
    else
        print_warning "No firewall manager found. Please open port $NODE_PORT manually"
    fi
}

start_node() {
    print_step "Starting COMIN node..."
    
    if [ -z "$SKIP_SERVICE" ]; then
        sudo systemctl start $SERVICE_NAME
        sleep 3
        
        if sudo systemctl is-active --quiet $SERVICE_NAME; then
            print_success "Node service started successfully"
            echo ""
            echo -e "${GREEN}Service Status:${NC}"
            sudo systemctl status $SERVICE_NAME --no-pager -l
        else
            print_error "Failed to start service"
            sudo journalctl -u $SERVICE_NAME -n 50 --no-pager
            exit 1
        fi
    else
        # Start manually
        cd "$INSTALL_DIR"
        nohup node app.js > "$INSTALL_DIR/logs/node.log" 2>&1 &
        PID=$!
        echo $PID > "$INSTALL_DIR/node.pid"
        print_success "Node started with PID $PID"
    fi
    
    # Wait a bit and test
    sleep 2
    if curl -s http://localhost:$NODE_PORT > /dev/null; then
        print_success "Node is responding on port $NODE_PORT"
    else
        print_warning "Node may not be fully started yet"
    fi
}

print_summary() {
    echo ""
    echo -e "${GREEN}╔══════════════════════════════════════════════════════════╗"
    echo "║                 DEPLOYMENT COMPLETE!                      ║"
    echo "╚══════════════════════════════════════════════════════════╝${NC}"
    echo ""
    echo -e "${GREEN}Node Information:${NC}"
    echo "  Name:          $NODE_NAME"
    echo "  Port:          $NODE_PORT"
    echo "  Directory:     $INSTALL_DIR"
    echo "  API Address:   ${API_ADDRESS:-http://$(hostname -I | awk '{print $1}'):$NODE_PORT}"
    echo ""
    echo -e "${GREEN}Next Steps:${NC}"
    echo "  1. Edit neighbors configuration:"
    echo "     $INSTALL_DIR/src/config/neighbors.json"
    echo ""
    echo "  2. Add neighbor nodes to the neighbornodes array"
    echo ""
    echo "  3. Manage node service:"
    echo "     sudo systemctl status $SERVICE_NAME"
    echo "     sudo systemctl restart $SERVICE_NAME"
    echo "     sudo journalctl -u $SERVICE_NAME -f"
    echo ""
    echo "  4. View logs:"
    echo "     tail -f $INSTALL_DIR/logs/node.log"
    echo ""
    echo -e "${GREEN}API Endpoints:${NC}"
    echo "  http://localhost:$NODE_PORT/                - Status"
    echo "  http://localhost:$NODE_PORT/nodes          - Node info"
    echo "  http://localhost:$NODE_PORT/neighbors      - Neighbors"
    echo "  http://localhost:$NODE_PORT/live-nodes     - Live nodes"
    echo ""
}

# Main execution
main() {
    print_header
    
    # Check dependencies unless skipped
    if [ -z "$SKIP_DEPS" ]; then
        check_dependencies
    fi
    
    setup_environment
    copy_files
    setup_certificate
    setup_neighbors_config
    
    if [ -z "$SKIP_DEPS" ]; then
        install_dependencies
    fi
    
    if [ -z "$SKIP_SERVICE" ]; then
        create_service
    fi
    
    setup_firewall
    start_node
    print_summary
}

# Run main function
main