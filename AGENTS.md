# Eco-Metrics Agent & Contributor Guidelines

## Git Workflow (Branch → PR → Verify → Squash Merge → Issue Update)
1. **Always create a branch per task/issue** before committing changes (e.g., `feat/issue-<n>-<slug>`, `fix/issue-<n>-<slug>`). Never commit feature work directly to `main`.
2. **Commit locally as you go** on the feature branch.
3. **Push the branch and open a Pull Request** targeting `main` once ready for review (referencing the issue).
4. **Wait for explicit user approval** (including live verification when applicable) before merging.
5. **Once approved:**
   - Merge the **Pull Request** into `main` with a **squash commit** (`gh pr merge <pr-number> --squash --delete-branch`).
   - Update the corresponding GitHub issue with:
     - The **squash commit ID merged into `main`** (short SHA).
     - An **extremely concise, human-readable summary** of what was done and the key decisions/verification result.

## Environment & Privacy Notes
- Keep raw IP addresses (`publicIp`) in-process; prefer offline MMDB lookups (`GEOIP_PROVIDER=maxmind` + `GEOIP_DB_PATH`) over third-party HTTP APIs.
- Never commit `.env` files or `*.mmdb` binary databases.
- Note: Node services read `process.env` directly (no `dotenv` loader), so source `.env` before starting them (`set -a; source .env; set +a; pnpm services:dev`).
