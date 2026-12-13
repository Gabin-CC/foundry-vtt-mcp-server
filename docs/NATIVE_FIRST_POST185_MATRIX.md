# Post-185 integration: 52-commit disposition matrix

Baseline: `7c0c5150d21767b5f3000f427772677488de9bb9`. Full-checkout audit: [run 48646886015](https://github.com/Gabin-CC/foundry-vtt-mcp-server/actions/runs/48646886015), exact 39 + 5 + 8 divergent commits, no patch-id equivalence (not proof of absent functionality). Three actual merge parents checked with git merge-base --is-ancestor in [run 48648828105](https://github.com/Gabin-CC/foundry-vtt-mcp-server/actions/runs/48648828105). Tested published code SHA `06024176c67c227d6753512b33e429181ba608b9`: 362/362 FR and 362/362 EN. Tests are mocked/unit/CI, not live Foundry qualification.

Each source SHA is in the corresponding merge's ancestry. I = source contribution retained without further conflict adaptation in its source-owned file(s); historical commits may be superseded by later source commits. Adaptations specify functional rationale, and test suites that exercise relevant boundaries (not proof of every live behavior). The matrix does not assert workspace #34 evidence compliance. D = documentation review, no executable test applicable. All release/live gates remain open.

Test legend (under scripts/): R=test-rules-compliance.mjs; V=test-native-resolution.mjs; A=test-native-actions.mjs; N=test-native-world-actions.mjs; W=test-native-world-routing.mjs; C=test-native-completion.mjs; T=test-tool-dispatch.mjs plus test-native-queue.mjs. D=documentation.

## PR #179 — 39 commits

Integration merge: [`e854c942fc275d02926e0977e4b14693d36d5e78`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/e854c942fc275d02926e0977e4b14693d36d5e78).

| Exact source SHA | Intent | Disposition | Tests |
|---|---|---|---|
| [`e2ab9a1d3e458a38c6af439113befdc7213aacb8`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/e2ab9a1d3e458a38c6af439113befdc7213aacb8) | Primary ability constraints for 13 classes | I | R |
| [`ab48309151a41ea729d5e77dd7b0028e112ad011`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/ab48309151a41ea729d5e77dd7b0028e112ad011) | Official class constraint tests | I | R |
| [`6f8713308a56b90e0882de6412651c7fe6d3243f`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/6f8713308a56b90e0882de6412651c7fe6d3243f) | Exact native source admission | I | R |
| [`d58087cef018f8659c9e4d8c1e62fb405e2aedae`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/d58087cef018f8659c9e4d8c1e62fb405e2aedae) | Live upstream redirects and explicit SRD labels | I | R |
| [`b8e46a505de43e17da71c0da6359dc5a2e11bad2`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/b8e46a505de43e17da71c0da6359dc5a2e11bad2) | Advance/progress admission | Keep candidate exact source and catalogue guard; repeatability from #181 | R,V |
| [`1d6577139c9f7c5516e3ab1ee58bd34edf26e300`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/1d6577139c9f7c5516e3ab1ee58bd34edf26e300) | Build preview and creation admission | Keep candidate sourceDeclaration and all root source checks before native build; equipment plan added after class 1 | R,V |
| [`962c11dcf7fbe93e2fdab1522eaa632f4c6830dc`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/962c11dcf7fbe93e2fdab1522eaa632f4c6830dc) | Multiclass source and prerequisites | I | R |
| [`6311565bb6e2fe889c326abaf2c6e320ab1c973d`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/6311565bb6e2fe889c326abaf2c6e320ab1c973d) | Choice provenance and feat predicates | Retain candidate choiceAdmission and reviewed source checks rather than duplicate validator | R,V |
| [`76d8543373900d427863d85a93ee448c5fad515e`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/76d8543373900d427863d85a93ee448c5fad515e) | Forward decision/clone admission | Keep candidate pre-commit clone spell grant guard plus explicit choice provenance and #181 session closure | R,V |
| [`7694d1ae44fe9d56ee13968700f5e7c38959cfe3`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/7694d1ae44fe9d56ee13968700f5e7c38959cfe3) | No standalone elective feat bypass | Keep candidate standalone feat admission, merge native repeatable feat path | R,V |
| [`57c847f286b77921f65b1ec16ff22b4ad661fa83`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/57c847f286b77921f65b1ec16ff22b4ad661fa83) | Exact spell membership, level, context | I | R |
| [`d5f72c63e7cde96b8ff6117e17c3196bc6bd36d3`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/d5f72c63e7cde96b8ff6117e17c3196bc6bd36d3) | Spellbook plan/source preflight | Retain reviewed catalogue and exact caller-visible source before mutation; keep internal acquisition context | R,C,V |
| [`a8e0841d8078acefa9d5bb1e716e2c1621bff63b`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/a8e0841d8078acefa9d5bb1e716e2c1621bff63b) | Internal build context and partial failure | Keep candidate partial actor result and commit-stage journal uncertainty, not successful response after partial spellbook/equipment write | R,V,T |
| [`4943f1d4ceca6154290dcf57ec7c5197d95658f1`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/4943f1d4ceca6154290dcf57ec7c5197d95658f1) | Refuse preparation without context | Keep preparationContext in editItems, no manual bypass; native equipment unchanged | R,A |
| [`cbf4c4858c6f70c6329261333972e8d0d2026ac8`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/cbf4c4858c6f70c6329261333972e8d0d2026ac8) | Audit class-specific spell eligibility and grants | I | R |
| [`f91d7b4381052c789cdd0e8ab7a6afc885846557`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/f91d7b4381052c789cdd0e8ab7a6afc885846557) | Shared native progression adapter | Retain candidate shared nativeSpellClassFacts and #181 exact native choices, no duplicate progression calculator | R,V |
| [`ae8a5c72b95f44bed050ab3696ceea2e416530fb`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/ae8a5c72b95f44bed050ab3696ceea2e416530fb) | Audit membership, ceiling and grant origins | I | R |
| [`4e017fc5a1b7b22f7b769402201637ac3859dc61`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/4e017fc5a1b7b22f7b769402201637ac3859dc61) | Pool restriction and duplicate canonical choices | Keep candidate canonical source and reviewed catalogue guards, native ItemChoice validation | R,V |
| [`fe673a6080480a237dbed30c7d746b7d5763db50`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/fe673a6080480a237dbed30c7d746b7d5763db50) | Separate decision origin and fidelity | I | R |
| [`ac20170e32ed275e470b8a2008b6d3eb5305dad0`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/ac20170e32ed275e470b8a2008b6d3eb5305dad0) | Conservative decision provenance | Retain operationHistory on actual applied choices and source compliance findings | R,V |
| [`da2391e1429fcf16f008140d320b60ba747769cb`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/da2391e1429fcf16f008140d320b60ba747769cb) | Historical candidate status in build | Keep candidate recovered metadata and partial-status semantics; equipment not silently inferred | R,V |
| [`471caf227b1494cff3b6bc19f05e2ebaf027161c`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/471caf227b1494cff3b6bc19f05e2ebaf027161c) | Name recovery is inference | Retain inferred recovery history; native spell decisions and shortage reporting | R,V |
| [`11796be88c3a0300764d06e9c52ca5b7b0544d37`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/11796be88c3a0300764d06e9c52ca5b7b0544d37) | Source/choice/spell/context/history tests | I | R |
| [`d3335dd7f3c597ee98f00cd0f1a738fc1bc5fd4d`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/d3335dd7f3c597ee98f00cd0f1a738fc1bc5fd4d) | Wizard actual native stage ceiling | I | R |
| [`eacb5924daf3fbd6f55c2aec8ebece61bbda9b50`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/eacb5924daf3fbd6f55c2aec8ebece61bbda9b50) | Capture Wizard stage ceiling | Retain candidate captureWizard at preview and persisted stages, validate pre-origin scores | R,V |
| [`11098cab247bf35d2c03933d233cb8b1aaae2185`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/11098cab247bf35d2c03933d233cb8b1aaae2185) | No final-level Wizard shortcut | Retain wizardCeilings in native spellbook plan plus exact required counts | R,V |
| [`8802a0a20c45d154d52980edb6955cf5b522c3b5`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/8802a0a20c45d154d52980edb6955cf5b522c3b5) | Rest eligibility without mutation | I | R |
| [`bf2e73e432c78eeb8e8abb327eb3cbf93f69f60e`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/bf2e73e432c78eeb8e8abb327eb3cbf93f69f60e) | Rest preflight before native call | Keep candidate rest eligibility gate alongside native actions | R,A |
| [`9d61e4f6b303b85ffe5131e1df30a9348c6e683b`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/9d61e4f6b303b85ffe5131e1df30a9348c6e683b) | Spell admission and consumption override | Retain owned spell admission and consumption guard; add linked Cast source admission before cached/uncached selection; full workspace digest proof deferred | R,A,C |
| [`c27e11ef50cc06d13994a3e5d75be75a9501a18b`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/c27e11ef50cc06d13994a3e5d75be75a9501a18b) | Unverified Wizard stage | Keep null native facts, no guessed ceiling | R,V |
| [`244e15e8cbc1c0c6f0d8ba7b94ceffbf4165da5c`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/244e15e8cbc1c0c6f0d8ba7b94ceffbf4165da5c) | Wizard/rest boundary tests | I | R |
| [`a11ce1eb1f16911d708f1ab1ea9900a9950ce958`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/a11ce1eb1f16911d708f1ab1ea9900a9950ce958) | Reviewed catalogue contract | I; runtime #34 consumer not yet qualified | R,C |
| [`376a519c4a13efdd85b46d4e7ab9ccb68ad67b12`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/376a519c4a13efdd85b46d4e7ab9ccb68ad67b12) | Catalogue version, uniqueness, corrections tests | I | R |
| [`4167401032777f7fddc1692c136cfb63eb7addbf`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/4167401032777f7fddc1692c136cfb63eb7addbf) | Semantic legacy guard register | I | D |
| [`244f96e1e0744122db4079a8943f53910955955a`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/244f96e1e0744122db4079a8943f53910955955a) | Second increment matrix and protocol | I | D |
| [`a94fa4959cd7286384c673fa2dec2c9baf904265`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/a94fa4959cd7286384c673fa2dec2c9baf904265) | Compliance doc link | I | D |
| [`b4dc3844fb708884249f6030ccfb68816b68c8d2`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/b4dc3844fb708884249f6030ccfb68816b68c8d2) | Handover doc link | I | D |
| [`679a46c7d4e942e6a4f8336a642c822774668c4d`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/679a46c7d4e942e6a4f8336a642c822774668c4d) | Test matrix doc link | I | D |
| [`565422f3f4dd10063afe7c17df4b9097776c7aff`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/565422f3f4dd10063afe7c17df4b9097776c7aff) | Legacy register doc link | I | D |

## PR #180 — 5 commits

Integration merge: [`06a9ad40a10e1c913a83001a5557d995406b7f4e`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/06a9ad40a10e1c913a83001a5557d995406b7f4e).

| Exact source SHA | Intent | Disposition | Tests |
|---|---|---|---|
| [`d1327fb4ffbeb8d086a2cffafee2be5c924abafe`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/d1327fb4ffbeb8d086a2cffafee2be5c924abafe) | World public routes | Do not register action:world or handler-level routing; central tool-dispatch selects typed world request after role/transaction binding, retire gm_native_world | W,T |
| [`f15254625c3f06ed1d922cc59f64a1a6a4d333bb`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/f15254625c3f06ed1d922cc59f64a1a6a4d333bb) | Expanded native operations and confirmed end | Keep #185 exact end confirmation, exact full GM staging, root fixture approval and character inventory acknowledgement; delegate native combat/table/card/playlist/import methods | W,N,C |
| [`f55a6d6bfe0dddfe68ea7a2930a4172f6c40396d`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/f55a6d6bfe0dddfe68ea7a2930a4172f6c40396d) | Detached lifecycle observer and public tests | Keep candidate worker observer and durable receipt; local promise drain cannot certify persistence; adapt tests to worker kind:world, preserve npm check list | W,C,T |
| [`854a0bdb5bda96acd0c89326a1a1e7b330dc5e9c`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/854a0bdb5bda96acd0c89326a1a1e7b330dc5e9c) | Snapshots and actor/container imports | Keep actor snapshot and exact inventory policy, approved exact root UUID; staged imports always unqualified pending real persistence | W,N,C,T |
| [`5061d061fd0bd9c70190467a922551ee99635c14`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/5061d061fd0bd9c70190467a922551ee99635c14) | Staging docs and recipe | Original source docs preserved; post-185 recipe supersedes obsolete staging env and generic tool | D |

## PR #181 — 8 commits

Integration merge: [`02bbf7c813921f5b5b70dd352304f0a7525ea916`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/02bbf7c813921f5b5b70dd352304f0a7525ea916).

| Exact source SHA | Intent | Disposition | Tests |
|---|---|---|---|
| [`416fa3c1558771896da2d1ca08d425e5d10e7f92`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/416fa3c1558771896da2d1ca08d425e5d10e7f92) | Uncached Cast choices | Native detached cache plan and actual cache binding; keep character linked exact source admission before selection | A,R |
| [`a6b71d9c243b3d5a75511e4e67b56fd1985349b3`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/a6b71d9c243b3d5a75511e4e67b56fd1985349b3) | Explicit native starting equipment | Plan/prepare at native class 1 preview, compare persisted plan, acquire once after spellbook; preserve partial actor result on failure | V,T |
| [`5e8803930ddb38e44b0166df41b6054375e9d120`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/5e8803930ddb38e44b0166df41b6054375e9d120) | Bounded Enchant and Forward | Keep native activity methods and typed options, union original native-actions tests with #185 safety tests | A,T |
| [`3ff7c180f9a81534039623fee65af62cc6a914fd`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/3ff7c180f9a81534039623fee65af62cc6a914fd) | Spell shortage and expired sessions | Keep candidate reviewed options shortage and exact preflight plus #181 required counts/session closure | V,R |
| [`0df252d5dba14fad0c6b1252098d7eb925c56cd7`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/0df252d5dba14fad0c6b1252098d7eb925c56cd7) | Pool choices and repeatable feats | Keep candidate reviewed source/clone checks and native readable pool/prerequisites/repeatability | V,R |
| [`167e1fb41cac10b453e002b958547dcfef63d913`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/167e1fb41cac10b453e002b958547dcfef63d913) | Bounded Bastion order | Keep native quoted dialog and stale quote refusal; preserve typed action boundary and journal | A,T |
| [`c4471abe0cc68c6897d4a5e5f46d70e8a2aeec61`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/c4471abe0cc68c6897d4a5e5f46d70e8a2aeec61) | Self-form Transform | Use native callback only for bounded self transformation; preserve permission/transaction envelope | A,T |
| [`5ddab6b8942e7035af8e335c9f4b5f0cb24fa9be`](https://github.com/Gabin-CC/foundry-vtt-mcp-server/commit/5ddab6b8942e7035af8e335c9f4b5f0cb24fa9be) | Decision/provenance/test docs | I | D |

## Staging and release limits

Only public tool routing in explicit isolated staging uses the new world adapters. Outside staging the pre-existing legacy behavior is preserved, not a fallback from a failed native call. Non-native staging operations outside the supported routes are refused rather than silently raw-mutated. All staged world mutations intentionally retain the uncertain receipt, including acknowledged native results; one mutation per disposable fixture/operator reconciliation. Native Foundry and physical persistence still require actual isolated-world tests. No production deployment. Workspace #34 requires a distinct proof consumer gate; do not strip the offline_only envelope or treat metadata declarations as certified sources. No automatic aliases or split replacements.

The three source merges preserve #182/#185 transaction, role recheck, operation_id, journal, snapshot and receipt protections. No merge to main. The temporary workflow and scripts were removed from the candidate tree.
