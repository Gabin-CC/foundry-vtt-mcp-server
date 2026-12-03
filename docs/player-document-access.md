# Player document reads

Player-facing User reads expose public identity fields only; Setting reads expose
the three boolean dnd5e metric-unit settings. The GM retains full access.
Embedded reads resolve every segment of the parent path against an authorized
root and return the filtered child data. Unknown paths fail closed.

World document cached pages are not reauthorized by the server, because their
original document ownership can change. Player next_page therefore accepts
rules cursors (which are revision-scoped), not cached world-document pages.
For world lists use list_documents and its next_cursor with appropriate fields;
for large individual documents use get_document with path. GM pagination
is unchanged.

This is not a full Foundry permission certification: scene token delta data,
module-specific fields, and live compendium permission changes require further
review. Test both authorized and denied reads on a disposable Foundry world.
