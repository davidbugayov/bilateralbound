#!/bin/bash

# Show dev service status
# Usage: npm run deploy:dev:status

ssh -o StrictHostKeyChecking=no root@144.31.254.153 \
    'systemctl status emdrbilateral-dev --no-pager'
