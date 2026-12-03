# Rules index build

This folder builds the D&D rules index served by `rules_search`,
`rules_read_page` and `rules_list_sources`. It uses the MCP's own
`src/rules/` modules, so the files it writes are exactly what the server
loads. **Never commit a built index, rendered pages or 5etools data:** they
contain book text. Only the selection, the edition classification and the
scripts are public.

The index contains:

- the official **SRD 5.2.1** (English, CC-BY-4.0), checked against its pinned
  SHA-256, for everyone;
- the books listed in `selection.json` → `common`, for everyone;
- the adventures listed in `selection.json` → `gm`, **GM-only**;
- optionally, other sources (PDF books) kept from a previous index.

`selection.json` also lists the reviewed sources that are not indexed
(`excluded`: cookbooks, activity books, tarot…). A catalogue entry that is
neither selected nor excluded stops the build. `editions.json` classifies each
selected source as `2024`, `2014` or `2014-compatible`; the edition is stored
in the index (`RULES_EDITIONS_FILE` can still override it on the server).

## Inputs

| Input | Option / variable | Example |
| --- | --- | --- |
| 5etools data directory (read only) | `--data` / `RULES_DATA_DIR` | Plutonium's module data, e.g. a copy of `/opt/foundry/data/Data/modules/plutonium/data` |
| 5etools site of the **same release** (renderer) | `--site` / `RULES_5ETOOLS_SITE` | extracted `5etools-v2.41.4` |
| Chrome or Chromium | `--chrome` / `RULES_CHROME` | `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` |
| Official SRD 5.2.1 PDF (optional, otherwise downloaded) | `--pdf` / `RULES_SRD_PDF` | `SRD_CC_v5.2.1.pdf` |
| Poppler `pdftotext` | `PATH` | `apt install poppler-utils`, `brew install poppler` |

Plutonium's data matches 5etools v2.41.4 (`selection.json` → `release`). The
renderer must come from the same release; the build never copies 5etools
files. 5etools is MIT-licensed (© TheGiddyLimit and contributors).

## Build

Everything below happens in `rules-index/work/`, which Git ignores.

```sh
W=rules-index/work && mkdir -p $W/plutonium
# 1. Local copy of Plutonium's data (read only on the Foundry server)
ssh root@FOUNDRY_HOST "tar -C /opt/foundry/data/Data/modules/plutonium -cz data" | tar -C $W/plutonium -xz

# 2. SRD 5.2.1 pages (downloads the official PDF, or --pdf a local copy)
node rules-index/srd.mjs --out $W/srd-pages.json

# 3. Markdown of the selected books, adventures and data-file entities
node rules-index/render.mjs --data $W/plutonium/data \
  --site ~/Downloads/5etools-v2.41.4 --chrome "$CHROME" --out $W/rendered

# 4. Index, search sidecar and access policy, in a new empty directory
node rules-index/build.mjs --data $W/plutonium/data \
  --rendered $W/rendered --srd $W/srd-pages.json --out $W/out
```

`build.mjs` can start from a deployed index instead of the SRD pages:
`--base rules-index.json [--access access.json]` keeps its SRD pages and its
non-5etools sources (PDF books) with their access entries, and replaces all
5etools sources. Without `--access`, only the selected books are for everyone.
For routine rebuilds, `--base` keeps the deployed SRD text byte for byte:
`srd.mjs` output depends slightly on the Poppler version (line breaks only, same
pages and words).

The output directory receives:

| File | Content |
| --- | --- |
| `rules-index.json` | SRD and source pages (`book-<id>.json`, `adventure-<id>.json`) |
| `search-v1.json` | Precomputed BM25 lookup bound to the index SHA-256 (packed postings) |
| `access.json` | `{"version":1,"rules_for_all":[…]}`: SRD + `common` books; adventures stay GM-only |
| `entities-report.json` | Entities added, already printed in the book, without page, skipped at render |

`node rules-index/editions.mjs --data DIR` fills `editions.json` for newly
selected sources from their publication date (2024 rules from 2024-09-17).

## What is indexed

Each selected book or adventure becomes one source:

1. the chapters, page by page, with the stat blocks printed in them;
2. the entities of the data files whose `source` is that book (classes,
   subclasses with their features, spells, feats, species, backgrounds, items,
   creatures, optional features, conditions, deities…), appended to the page
   given by their `page` field, so that a citation stays `book-xphb.json, p. 78`
   and the edition and access follow the book.

An entity is not added twice when the book already shows it as a stat block or
prints its text as prose. Generated 5etools variants (magic weapons per base
weapon, `Dragonborn (Black)`…) are skipped; their base is indexed. Entities
without a page go to one extra section after the last chapter. Unpaginated
chapters are indexed as `1000000 + N` and cited `section N`.

## Install on the server

The systemd service template sets `RULES_DIR=/var/lib/foundry-mcp/rules`,
outside the checkout. When launched directly without that environment variable,
the MCP defaults to `.rules` in its working directory. Explicit
`RULES_INDEX_PATH` and `RULES_ACCESS_FILE` override the derived paths.
Existing systemd drop-ins and `RULES_EDITIONS_FILE` overrides remain supported.
For a new installation, use the directory owned by the MCP service account:

```sh
install -d -o foundrymcp -g foundrymcp -m 750 /var/lib/foundry-mcp/rules
cd /var/lib/foundry-mcp/rules
# Sidecar first, then the index (atomic rename), then the policy.
for f in search-v1.json rules-index.json access.json; do
  install -o foundrymcp -g foundrymcp -m 640 /path/to/out/$f .$f.new && mv .$f.new $f
done
```

The MCP reloads the index when its size or modification time changes, and
reads `access.json` on every call: no restart is needed after the first
installation. Players can only see the SRD and the sources listed in
`access.json`; a new source is GM-only until it is listed.
