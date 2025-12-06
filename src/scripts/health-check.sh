#!/bin/bash

# COMIN Node Health Check Script
# Usage: ./health-check.sh [node-url]

NODE_URL=${1:-http://localhost:3000}
TIMEOUT=5

echo "COMIN Node Health Check"
echo "======================="
echo "Target: $NODE_URL"
echo ""

check_endpoint() {
  local endpoint=$1
  local description=$2
  
  echo -n "✓ $description: "
  if curl -s --max-time $TIMEOUT "${NODE_URL}${endpoint}" | grep -q "success\|running"; then
    echo "OK"
    return 0
  else
    echo "FAILED"
    return 1
  fi
}

# Check basic connectivity
echo -n "✓ Basic connectivity: "
if curl -s --max-time $TIMEOUT "$NODE_URL" > /dev/null; then
  echo "OK"
else
  echo "FAILED - Node not reachable"
  exit 1
fi

# Check endpoints
check_endpoint "/" "Server status"
check_endpoint "/nodes" "Node info"
check_endpoint "/neighbors" "Neighbors list"
check_endpoint "/live-nodes" "Live nodes"

# Check node-live endpoint requires node ID
NODE_ID=$(curl -s "${NODE_URL}/nodes" | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)
if [ -n "$NODE_ID" ]; then
  echo -n "✓ Node live status: "
  if curl -s "${NODE_URL}/node-live?id=$NODE_ID" | grep -q '"live":true'; then
    echo "OK (Node is live)"
  else
    echo "WARNING (Node may not be reporting as live)"
  fi
fi

echo ""
echo "Health check completed!"