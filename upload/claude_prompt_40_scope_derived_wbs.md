# PROMPT 40 OF 40 — MASTER WORK BREAKDOWN STRUCTURE: COMPLETE, SCOPE-DERIVED TASK DECOMPOSITION, MILESTONES, AND EXECUTION GOVERNANCE

This is the final prompt in the design series. The design domains have now been discussed across all preceding prompts. Your task is to convert the approved design into a genuinely actionable, extremely granular development plan. Do not begin implementation.

## Core requirement: a complete, scope-derived project map — no arbitrary task count

Create a complete Work Breakdown Structure (WBS) that covers **every approved requirement needed to design, build, integrate, test, balance, document, and verify the full 2D game**. The number of tasks is not predetermined. Do not impose a minimum, target, or maximum count. Do not treat 2,000, 5,000, 10,000, or any other number as a quota. The correct number is whatever results from a rigorous decomposition of the approved scope.

The WBS may contain fewer or many more than several thousand tasks. A smaller WBS is acceptable only if it genuinely covers the entire approved scope at an actionable level. A very large WBS is acceptable only when every additional task represents real, non-duplicated work. Never pad the plan to reach a number, and never merge distinct work merely to keep the list short.

A task is **atomic and individually trackable** when it has one clear outcome, a bounded scope, identifiable inputs, a verifiable deliverable, and objective acceptance criteria. It must be small enough that an agent can estimate, execute, review, and mark it complete without guessing. It must not be so tiny that it becomes meaningless bookkeeping (for example, a task for changing one arbitrary line with no independent outcome). If a task contains multiple independent deliverables, separate them. If several tiny actions are inseparable parts of one verifiable outcome, keep them together.

Avoid vague tasks such as “build economy,” “finish AI,” or “make UI.” Break each approved system into concrete work that can be assigned, executed, reviewed, and verified. Include design-approved implementation work, data work, integration work, failure handling, testing, balancing, performance, persistence, and documentation where applicable.

### Decomposition stopping rule

Continue decomposing a feature until each leaf task:
- has one primary outcome and a clear boundary;
- can be assigned to a responsible role or agent;
- has explicit prerequisites or explicitly states that it has none;
- produces an identifiable artifact, behavior, test, decision, or verified result;
- has acceptance criteria that can be checked objectively;
- can be independently tracked as not started, in progress, blocked, in review, verified, or accepted; and
- is not hiding multiple unrelated implementation or verification outcomes.

Stop splitting when further subdivision would create artificial micro-tasks with no independent deliverable or useful verification value. Explain the decomposition policy and give examples of an appropriately sized task and an over-fragmented task.

### Completeness rule

Do not declare the WBS complete based only on task count. Prove coverage by mapping every approved design requirement and every system to its relevant tasks. Identify omissions, unresolved decisions, and deliberately deferred work. A requirement with no corresponding task must be explained as either (a) intentionally excluded, (b) blocked by an unresolved decision, or (c) missing from the WBS and therefore requiring additional tasks.

## 1. Hierarchy and identifiers

Use a stable hierarchy such as:
- Program / project
- Domain
- Epic
- Feature
- Subfeature
- Atomic task

Assign stable IDs. Example format:
- `WLD-MAP-EP03-FE02-TK014`
- `SIM-TIME-EP01-FE04-TK008`
- `ECO-MARKET-EP05-FE01-TK027`

Each ID must remain stable even if task ordering changes. Do not recycle completed IDs.

## 2. Required fields for every atomic task

Each task must include:
1. **ID**
2. **Title** — specific, action-oriented, and unique
3. **Domain/epic/feature**
4. **Description** — what must be produced or changed
5. **Reason** — why the task exists and which approved requirement it supports
6. **Dependencies** — exact task IDs that must be completed first
7. **Inputs/data** — required information, assets, decisions, or schemas
8. **Expected output/artifact** — what will exist when completed
9. **Acceptance criteria** — observable conditions that prove completion
10. **Verification method** — test, review, simulation run, screenshot, data audit, or other evidence
11. **Risk level** — low/medium/high/critical, with reason
12. **Priority** — must/should/could/deferred
13. **Estimate band** — XS/S/M/L/XL; do not pretend to know exact hours yet
14. **Milestone** — the milestone to which it contributes
15. **Status** — not started / ready / in progress / blocked / in review / verified / accepted
16. **Owner role** — architect, systems designer, implementer, tester, data engineer, UI designer, or other role
17. **Traceability** — exact design decision IDs and prompt sections supporting the task
18. **Notes/open issue** — only if needed

## 3. Task decomposition rules

- Decompose every approved system into data/model, rules, UI, AI behavior, integration, testing, balancing, performance, save/load, and documentation tasks where applicable.
- Include negative-path and edge-case work, not just happy-path implementation.
- Include data validation, migration, error reporting, observability, and automated test coverage.
- Include integration tasks that verify two or more systems interact correctly.
- Include long-run simulation tasks that reveal economic, political, demographic, and AI degeneration.
- Include accessibility and user-experience verification.
- Include content/data pipeline work for historical scenarios and geography.
- Include task dependencies. Do not create a flat checklist with no execution order.
- Do not create artificial dependencies where tasks can be parallelized safely.
- Identify critical-path tasks and high-risk dependencies.
- Distinguish foundational work from optional polish.
- Keep the 3D battlefield feature outside all current implementation milestones. Put only a single clearly labeled future-expansion placeholder or a separate future program with no current task execution.

## 4. Required workstreams

At minimum, create workstreams for:
1. Project foundations and technical architecture
2. Real-world geography and map data
3. Historical scenario data and validation
4. Country/state/province/city model
5. Simulation time and scheduler
6. Population and social systems
7. Resource deposits and extraction
8. Agriculture and food security
9. Industrial production chains
10. Macroeconomy, budgets, currency, debt, and inflation
11. Global and domestic markets
12. Bilateral trade negotiation and contracts
13. Government forms and constitutions
14. Political parties, elections, parliament, cabinets
15. Laws, policy implementation, legitimacy, unrest, regime change
16. Diplomacy, treaty obligations, and credibility
17. International organizations and regional blocs
18. Military structure, manpower, equipment, readiness
19. 2D warfare, movement, battles, occupation, peace
20. Logistics, transport networks, ports, and strategic waterways
21. Infrastructure, urban growth, automatic siting, governors
22. Climate, water, environment, and disasters
23. Technology and research
24. Autonomous country AI and memory
25. Event engine, news, causal crises, and history archive
26. UI, map overlays, charts, accessibility, and analytics
27. Save/load, persistence, data versions, and recovery
28. Performance optimization and profiling
29. Balance and long-run simulation validation
30. Integration, release readiness, regression, and documentation

Add other workstreams only if justified by approved design.

## 5. Milestone plan

Group tasks into milestones that produce testable, integrated states of the game. Each milestone must state:
- goal and playable/testable outcome;
- included systems;
- excluded systems;
- entry criteria;
- exit criteria;
- key dependencies;
- performance and quality gates;
- evidence required for acceptance;
- rollback or containment plan if integration fails.

Do not organize milestones only by menu or visual screen. Build in dependency order so the world model and simulation foundations exist before dependent systems.

## 6. Dependency and critical-path analysis

Produce:
- a domain dependency graph;
- a milestone dependency graph;
- a critical-path summary;
- high-risk integration clusters;
- tasks that may be parallelized;
- tasks that require design approval before coding.

Explain the hard dependencies between geography, country data, time, population, resources, economy, markets, politics, diplomacy, warfare, AI, events, and UI.

## 7. Progress tracking and “what is next?” protocol

Design a project tracker that always answers:
- What milestone is active?
- What epic is active?
- What exact task is active?
- Why is this task next?
- What are its dependencies?
- What is already complete?
- What is blocked and why?
- What evidence proves completion?
- What is the next task after acceptance?

Use a master dashboard and a detailed task checklist. Completed tasks must be checked only after verification, not merely after code is written. Distinguish “implemented,” “tested,” “verified,” and “accepted.”

Design a daily/turn-based agent handoff format so that a new Claude conversation or a different agent can resume without losing context. The handoff must identify exact task IDs, current state, files/artifacts (once implementation is authorized), tests run, results, blockers, and next action.

## 8. Agent roles and review gates

Propose separate roles or passes for:
- systems architect;
- domain implementer;
- code reviewer;
- simulation/balance tester;
- UI/visual reviewer;
- integration owner.

The implementer must not approve their own work as fully verified. Define evidence and independent review for high-risk systems such as economy, market settlement, AI decisions, save/load, and long-run simulation.

## 9. Release and verification strategy

Define what counts as:
- design complete;
- architecture approved;
- first internal prototype;
- minimum playable simulation;
- system-complete 2D build;
- content/data-complete build;
- performance-accepted build;
- release candidate.

The 2D game must be complete and tested before the future 3D battlefield program can be reconsidered.

## 10. Final required deliverables

Produce all of the following in the response:
1. A project-level roadmap summary.
2. A milestone table with entry/exit criteria.
3. The complete, scope-derived WBS with every required atomic task and all required fields. Do not set a numerical quota. If the response/token limit prevents printing all tasks at once, do not pretend the list is complete. Split the WBS into clearly numbered, consecutive parts or well-defined domain files; preserve stable IDs, report the exact completed range, state the remaining range, and continue only when the user asks for the next part. Never skip, duplicate, or silently summarize task records.
4. A dependency graph or readable dependency table.
5. A critical-path analysis.
6. A risk-first execution order.
7. A project progress dashboard template.
8. An agent handoff template.
9. A verification and evidence policy.
10. A clearly separated deferred-future-expansion register for 3D battles.
11. A list of remaining user decisions that truly block implementation.
12. A **requirement-to-task traceability matrix** mapping every approved requirement/decision ID to one or more WBS task IDs.
13. A **coverage and duplication audit** showing which domains are fully covered, partially covered, blocked, intentionally deferred, or out of scope.
14. A **task-count explanation** stating the actual number of leaf tasks produced and why that number naturally follows from the decomposition. This is explanatory only; it must not be used as a quota or quality score.
15. A **WBS quality audit** that checks for vague titles, duplicated tasks, missing dependencies, orphan tasks, tasks without acceptance criteria, over-fragmented micro-tasks, and requirements with no implementation or verification path.

**Critical final rule:** The roadmap is a plan, not permission to code. Stop after delivering the design and roadmap. Wait for the user to explicitly approve implementation.

**End of Prompt 40. The 40-prompt design series is complete. Do not begin implementation.**

---

# APPENDIX A — CROSS-SYSTEM CAUSAL SCENARIOS TO USE DURING DESIGN REVIEW

These are design-review examples, not scripted events. Use them to test whether systems are causally connected.

## Scenario A1 — Food shock across several countries

A drought reduces yields in several agricultural provinces. Domestic inventories buffer the first shock. A major exporter restricts exports to protect its population. Import-dependent countries compete for remaining supply. Global and domestic prices rise. Poor households reduce consumption. The government considers releasing reserves, subsidizing food, importing from alternative suppliers, or rationing. Budget pressure increases. Opposition parties criticize the government. Protests emerge in the most exposed provinces. A cabinet crisis or election shift may follow. Another country offers emergency food aid, changing diplomatic credibility and relations.

The design must explain every link and show where the chain can be interrupted or mitigated.

## Scenario A2 — Strategic strait disruption

A state controlling a major maritime chokepoint changes transit fees or closes passage during a crisis. Shipping reroutes where possible. Delivery times and transport costs increase. Import-dependent industries face shortages. Energy and food markets react. A regional organization debates mediation. Naval forces reposition. The controlling state weighs toll revenue against reputation, retaliation, and possible military escalation.

The design must not teleport trade through closed routes or make closure cost-free.

## Scenario A3 — Industrial dependence and currency crisis

A country relies on imported components and fuel. Its currency weakens, import costs rise, and factories reduce utilization. Exports become more competitive only if the country can access inputs and logistics. Inflation affects household purchasing power. The central bank and government face conflicting goals. Parliament resists austerity. Creditors demand guarantees. A bilateral supplier offers a long-term contract in another currency.

The design must distinguish nominal prices, real production, inventories, foreign exchange, and debt obligations.

## Scenario A4 — Political transition and treaty credibility

An election changes the ruling coalition. The new government wants to cancel a foreign defense agreement and renegotiate a resource contract. Parliament is divided. Courts or constitutional rules may constrain cancellation. The foreign partner questions the country's reliability. Investors and suppliers adjust contract terms. The government may compromise, breach the agreement, or face internal coalition collapse.

The design must preserve state continuity while modeling government change and credibility effects.

## Scenario A5 — Military overextension

A country wins several early battles and advances beyond its supply network. Fuel, ammunition, food, spare parts, and reinforcements cannot keep up. Units become fatigued and understrength. The opponent uses terrain and defensive lines. Domestic war costs increase. Allies disagree about escalation. A negotiated settlement becomes attractive.

The design must make logistics and political limits matter; victory must not automatically compound into effortless conquest.

## Scenario A6 — Long-run demographic and industrial transition

A country becomes wealthier and more urbanized. Fertility declines, the population ages, and labor supply tightens. Wages and pension costs rise. The government considers immigration, automation, education, retirement reform, or productivity investment. These decisions affect party support, industry, tax revenue, and diplomatic relations.

The design must avoid a simplistic rule that prosperity always produces unlimited population growth or automatic decline.

## Scenario A7 — Small-state strategy

A small country has few resources and a small army but controls a valuable transit corridor. It negotiates access agreements, diversifies trade, maintains a credible defense, joins an international organization, and invests in education and a specialized industry. Larger powers compete for influence. The small state must balance revenue, sovereignty, reputation, and security.

The design must allow small states to matter without granting them implausible power.

---

# APPENDIX B — REQUIRED TERMINOLOGY AND DATA DISCIPLINE

Use terms consistently:
- **Sovereignty:** legal/political independence of a state.
- **Ownership/claim:** legal or asserted claim over territory.
- **Control/occupation:** who currently administers or militarily controls a territory.
- **Government:** the current executive and administrative leadership of a state.
- **Regime/constitutional system:** the rules and institutions governing political authority.
- **Party:** an organized political actor competing for influence or office.
- **Vote share:** proportion of votes cast for a party/candidate.
- **Seat share:** proportion of legislative seats held.
- **Production capacity:** maximum feasible output under specified inputs and conditions.
- **Actual output:** what is produced during a period.
- **Inventory/stockpile:** goods physically stored and available, subject to access and condition.
- **Reserve/deposit:** natural resource remaining in the ground or environment.
- **Global reference price:** common benchmark price signal for a resource.
- **Domestic price:** price within a specific country's internal market.
- **Contract price:** price and terms agreed in a bilateral or multilateral deal.
- **Nominal value:** value expressed in current money units.
- **Real value:** value adjusted for price-level changes.
- **Simulation state:** authoritative in-game data and rules.
- **UI representation:** charts, numbers, labels, animations, and reports that display simulation state.

Never use an unexplained single “power” score as a substitute for distinct economic, political, demographic, military, technological, and diplomatic capabilities.

When historical figures or geographic claims are included in the design, identify the source and confidence level. If no source is available, label the value as illustrative or unresolved. Do not make up historical facts to fill a table.

---

# APPENDIX C — DESIGN REVIEW CHECKLIST

Before declaring any system design complete, verify:

- [ ] Its purpose and player-facing value are clear.
- [ ] Its authoritative state and ownership are clear.
- [ ] Its inputs and outputs are defined.
- [ ] Its time/update behavior is specified.
- [ ] Its effects on other systems are mapped.
- [ ] The AI follows the same rules as the player.
- [ ] Normal behavior and failure behavior are both defined.
- [ ] Edge cases and exploits are identified.
- [ ] UI feedback explains important outcomes.
- [ ] Save/load persistence is considered.
- [ ] Data provenance and quality are considered.
- [ ] Performance implications are considered.
- [ ] Test scenarios and acceptance criteria are measurable.
- [ ] Open questions are recorded rather than silently guessed.
- [ ] The user has approved the important decisions.

# APPENDIX D — FUTURE EXPANSION REGISTER: PLAYABLE 3D BATTLEFIELDS

**Status: accepted as a future ambition; deferred and not part of current implementation.**

The long-term idea is that during a war the player may enter a 3D battlefield and personally participate as infantry or control land vehicles, tanks, aircraft, and ships. This could become a connected experience in which the outcome of a playable battle affects the 2D world's casualties, equipment, territory, morale, and strategic situation.

For the current project:
- Do not ask detailed 3D design questions.
- Do not define first-person or third-person camera behavior.
- Do not define soldier classes, weapon lists, vehicle controls, aircraft handling, or ship controls.
- Do not create 3D missions, maps, assets, prototypes, or code.
- Do not allow 3D work to delay or distort the 2D project's architecture.
- Preserve only the principle that the future expansion should be able to exchange validated battle outcomes with the 2D simulation if it is approved later.
- Reconsider the 3D program only after the 2D game is complete, integrated, performance-tested, and accepted by the user.

---

# APPENDIX E — MASTER PROMPT SEQUENCE TRACKER

Use this tracker in every design checkpoint. Update status only when a prompt has genuinely been reviewed and its decisions have been recorded.

| Prompt | Subject | Status |
|---|---|---|
| 01 | Master charter and governance | Not started |
| 02 | Vision, player role, gameplay loop | Not started |
| 03 | Scenarios and historical starts | Not started |
| 04 | Geography, borders, provinces, cities | Not started |
| 05 | Time and simulation scheduler | Not started |
| 06 | Country model and national accounts | Not started |
| 07 | Population and migration | Not started |
| 08 | Resources, deposits, extraction | Not started |
| 09 | Agriculture and food security | Not started |
| 10 | Industry and production chains | Not started |
| 11 | Macroeconomy and anti-snowball | Not started |
| 12 | Global/domestic markets and bilateral trade | Not started |
| 13 | Government and electoral systems | Not started |
| 14 | Laws, legitimacy, unrest, regime change | Not started |
| 15 | Diplomacy and credibility | Not started |
| 16 | International organizations | Not started |
| 17 | Military structure and readiness | Not started |
| 18 | 2D warfare and peace | Not started |
| 19 | Logistics and strategic waterways | Not started |
| 20 | Infrastructure, cities, governors | Not started |
| 21 | Climate, water, environment | Not started |
| 22 | Technology and research | Not started |
| 23 | Autonomous country AI | Not started |
| 24 | Causal events and history archive | Not started |
| 25 | Strategic chokepoints | Not started |
| 26 | Information and intelligence | Not started |
| 27 | Interface, charts, analytics | Not started |
| 28 | Architecture, saves, performance | Not started |
| 29 | Balance and long-run validation | Not started |
| 30 | Currency, central banking, foreign exchange | Not started |
| 31 | Market microstructure and chart integrity | Not started |
| 32 | Household economy and living standards | Not started |
| 33 | Electoral rules and voter behavior | Not started |
| 34 | Territorial claims, secession, recognition | Not started |
| 35 | Diplomatic crises and escalation | Not started |
| 36 | Military campaigns and command | Not started |
| 37 | AI explainability and multi-country coordination | Not started |
| 38 | Historical data pipeline and map replay | Not started |
| 39 | End-to-end testing and evidence standards | Not started |
| 40 | Scope-derived complete WBS and roadmap | Not started |

**Reminder:** A prompt may be considered complete only when its subject has been designed, unresolved issues have been recorded, important decisions have been approved or deferred, and the next prompt is clearly identified. “Prompt read” is not the same as “system designed.”
