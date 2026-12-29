# Eco-Metrics Agent & Contributor Guidelines

## Git Workflow (Branch → Verify → Squash Merge → Issue Update)
1. **Always create a branch per task/issue** before committing changes (e.g., `feat/issue-<n>-<slug>`, `fix/issue-<n>-<slug>`). Never commit feature work directly to `main`.
2. **Commit locally as you go** on the feature branch. Do not push until requested or after live verification is complete.
3. **Wait for explicit user approval** (including live verification when applicable) before merging.
4. **Once approved:**
   - Merge the branch into `main` with a **squash commit** (`git merge --squash <branch>` or GitHub PR squash merge).
   - Update the corresponding GitHub issue with:
     - The **squash commit ID** (short SHA).
     - An **extremely concise, human-readable summary** of what was done and the key decisions/verification result.

## Environment & Privacy Notes
- Keep raw IP addresses (`publicIp`) in-process; prefer offline MMDB lookups (`GEOIP_PROVIDER=maxmind` + `GEOIP_DB_PATH`) over third-party HTTP APIs.
- Never commit `.env` files or `*.mmdb` binary databases.
- Note: Node services read `process.env` directly (no `dotenv` loader), so source `.env` before starting them (`set -a; source .env; set +a; pnpm services:dev`).
