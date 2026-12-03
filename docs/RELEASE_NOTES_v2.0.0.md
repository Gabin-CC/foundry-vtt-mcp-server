# Foundry VTT MCP Server v2.0.0

Release candidate — not published. Major version chosen because the tightened
permission and pagination contract changes behavior for existing clients.

## Breaking changes

- Shared GM credentials with a player rules audience can only invoke rules
  lookup and its pagination. Use actual player credentials for world tools.
- Player User and Setting reads expose only explicitly public fields; embedded
  document reads fail closed when the parent path cannot be authorized.
- Cached world-document next_page is disabled for players; use list_documents
  with next_cursor and selected fields, or get_document with a targeted path.
- Restores refuse missing credentials or an absent GM in the compiled users
  database by default. Offline exceptions must remain isolated.

## Additions

- Session identity/role revalidation, bounded reauthentication and request leases.
- Persistent systemd rules directory; revision-aware rules sources and cursors.
- Maintained 2024 subclass selection for new advancement and build previews.
- Explicit character build outcomes and scoped validation; no claim of full
  character legality. Historical reconstruction retains original choices.
- Exact-commit CI deployment checks, synthetic LevelDB backup/restore test.

## Upgrade and publication gate

Preserve the external rules directory, access and edition policies, service
drop-ins, snapshots, backups and secrets. Never regenerate the rules corpus
just to upgrade. Install changed root-owned service/deploy templates deliberately.
Run CI for the exact release commit, verify the authenticated MCP initialize
version, both roles' rules and document access, and real GM/player agent
whispers. Verify the actual host's isolation and perform an offline recovery
drill with a copy of the real backup. Record deployed module/client versions.
Enable required checks and protect main before publishing; do not make a
private repository public to enable protections. Scan public repository history
for credentials/private content. Publish only after these gates pass.

Unit tests and scoped character validation are not complete D&D 2024
certification or proof of host isolation. Do not tag this candidate yet.
