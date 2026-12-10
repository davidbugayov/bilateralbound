#!/bin/bash

# Show dev service logs
# Usage: npm run deploy:dev:logs

ssh -o StrictHostKeyChecking=no root@144.31.254.153 'journalctl -u emdrbilateral-dev -n 100 --no-pager'
