# Release checklist

This is a source preview. The npm package remains private and server.json is draft MCP Registry metadata. No package or registry entry has been published.

1. Confirm repository ownership, npm scope, package name and MCP namespace. Check the [current registry process](https://modelcontextprotocol.io/registry/quickstart), validate server.json against its schema and test the packaged stdio invocation before publishing. Obtain approval for terms, visibility and any service costs.
2. Check Node 24 compatibility. Run `npm ci --ignore-scripts`, `npm audit --omit=dev`, `npm test`, `npm run demo`, `node standalone.js`, `python test/ui.py` and the optional read-only proof. Keep the mock and historical evidence separate.
3. Run `npm pack --dry-run`. Inspect every file. Exclude local credentials, SQLite databases, reports, logs and QA assets. Check package metadata, license, version alignment and export paths. Remove the private flag only in a separately reviewed release.
4. Before accepting real commerce, obtain an independent security review, live protocol interoperability tests, finality policy, restore drill, key isolation, access controls and monitored merchant recovery. The current preview is testnet only.
5. For public demonstration publish only the generated bursar-lab.html as static content after approval. Test offline in a clean browser. Do not expose the CLI server, the repository directory or any data volume. Verify hosting costs and rollback settings first.
6. Before merging check existing auto-deploy hooks. The legacy Render blueprint targets main. This change does not edit it. To roll back, stop new admissions, retain the private database and result files, reconcile active work and revert the PR. Never roll back the database to retry a claim. Remove any static demo independently.
