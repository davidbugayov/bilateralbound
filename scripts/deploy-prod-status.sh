#!/bin/bash

# Show production service status
# Usage: npm run deploy:prod:status

ssh -o StrictHostKeyChecking=no root@144.31.254.153 \
    'systemctl status emdrbilateral-online emdrbilateral-ru --no-pager'
