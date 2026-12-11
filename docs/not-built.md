---
title: Not built, on purpose
nav_order: 7
parent: Reference
---

# Not built, on purpose

These ideas were weighed and left out. Each item under a research page gives the evidence from that page;
the last section is a choice made while building, with no research behind it.
The limits of what was built are in [Known limitations](limitations.md).

## From the review of agent code quality

The page is [Kvalitet koda koji pišu agenti](research/2026-12-07-kvalitet-koda/index.md), section 4.

- **A model as judge at the Done gate.** A hook that asks a model is not deterministic and has a default
  limit of 30 or 60 seconds. A reviewer asked to find problems always finds something, and a critic model
  invents bugs. The projects already hold 852 first reviews in their plans, so the gate would repeat that
  work. A finding that repeats across reviews becomes a rule instead, as the 250-line limit without
  comments, mutation testing and `swallowed-error` did.
- **A hook that demands a plan before writing.** Almost every session that changed several files already
  had a plan before its first write. Six review findings were errors the plan itself prescribed, so a
  plan does not guarantee quality. The hook would only add friction.
- **`no-unnecessary-condition` and `prefer-nullish-coalescing`.** They look like a cure for defensive
  code. On ten projects they gave 577 and 441 hits, mostly noise. The first reports a correct `?? ""`
  where TypeScript does not know that an array element can be missing.

## From the review of quality tools

The page is [Alati za bolji kod](research/2026-12-08-alati-za-kvalitet/index.md), section "Šta ne
dodavati".

- **A cognitive-complexity rule.** On the harness's own code it gave 18 hits at a limit of 15.
  `complexity` 20 catches 11 of them, and of the other 7 only 2 were real. The rule comes from eslint-plugin-sonarjs 4.2.3, which brings the
  LGPL-3.0-only license and 15 direct dependencies. Biome's version would be a second linter that counts
  differently, and oxlint has no such rule.
- **eslint-plugin-unicorn.** No measured problem calls for it. Its naming rule targets abbreviations,
  not empty names, and gave 214 hits, none of them real.
- **Hosted code-quality services.** SonarQube Cloud's default gate asks for 80 % coverage and at most
  3 % copies on new code; both come locally from Vitest and jscpd. CodeScene measures hotspots, and no
  finding in the projects was about one. Qlty would be a second runner of the tools the harness already
  runs, under the Business Source License 1.1.
- **A model as reviewer on a pull request.** Of 31 073 comments by CodeRabbit in 239 repositories,
  36.4 % were accepted and 56.3 % rejected. On real pull requests the best model scored an F1 of 0.066.
  The vendors' own figures are better. Independent measurements show authors accept fewer than half of
  the comments, and the projects already review every task in their plans.

## From the review of full folders

The page is [Puni folderi i dubina rasporeda](research/2026-12-09-puni-folderi/index.md).

- **A skill that carries the layout rules.** The block in `AGENTS.md` is always loaded; a skill loads
  only when the agent decides it needs one. The `folder-size` finding arrives at the moment the advice
  is needed and names `tooling/harness/guides/full-folder.md`, which every agent can read and which
  comes with the harness. A skill would be a second copy of that text, with an install step for each
  agent.
- **A deeper folder level inside a module.** A module elsewhere already has three levels of grouping:
  the module, a part such as `components/`, and an area subfolder. On nine projects, seven full area
  subfolders in five projects had no suffixed folder beside them, so no module showed a split by count.
- **A second level of area folders in the Electron main process.** The page proposed
  `src/main/<area>/<part>/`, since the main process had one level of grouping. On 2026-12-09 the user
  chose modules in `src/main/modules/` instead: they give each unit one entry and the rule that units
  import each other only through it, which a second folder level does not.

## From building the main-process modules

- **A rule that `ipcMain.handle` is called only in a module's `handlers.ts`.** It was left out when the
  main process got modules. The layout and the guide name `handlers.ts` as the place for handlers, and
  no check enforces it. The gap is in [Known limitations](limitations.md).
