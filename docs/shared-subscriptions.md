# Shared subscription checks

Run the Telegram webhook and payment ledger on the online service only.
Set SUBSCRIPTION_SOCKET=/run/bb-subscriptions/access.sock there with systemd
RuntimeDirectory=bb-subscriptions and RuntimeDirectoryMode=0700.
The RU service runs under the same OS user on the same host and sets
SUBSCRIPTION_AUTHORITY=/run/bb-subscriptions/access.sock instead.
Never publish the socket via the reverse proxy. Keep DATA_DIR, browser
cookies and live session state separate. Before switching, reconcile any
active subscriptions on the secondary service. Keep its old ledger intact.

Start the primary first. Check POST /check through the socket with a
synthetic id, then start the secondary. If the primary is unreachable,
paid checks return 503 and the local free window remains available.
For rollback remove the secondary override first, reload systemd and
restart when idle. Standalone mode only knows its local subscriptions.
Reconcile any new purchases before switching back to separate ledgers.

Run node scripts/e2e/test-shared-subscriptions.js in an isolated network.
It uses temporary data and ports 31671 and 31672 by default.
