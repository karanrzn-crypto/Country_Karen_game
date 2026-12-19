# GRAND STRATEGY WORLD SIMULATION
# MASTER DESIGN PROMPT SERIES — EXPANDED EDITION

**Version:** 3.0  
**Supersedes:** v2.1 — all changes are logged in Appendix F (CHG log) at the end of this file.  
**Purpose:** A rigorous, sequential design-only prompt package for a large single-player 2D grand-strategy and living-world simulation.  
**Prompt count:** 40  
**Language:** English, so the prompts can be pasted directly into Claude.  
**Critical boundary:** The playable 3D battlefield concept is a later expansion. The current project is the complete 2D strategy/simulation game only.

---

# HOW TO USE THIS DOCUMENT

1. Send **Prompt 01** to Claude by itself.
2. Read Claude's response. Answer the grouped questions it asks. Do not send the next prompt until the current subject is sufficiently resolved or its remaining questions are explicitly deferred.
3. Then send Prompt 02, and continue in numerical order.
4. Never paste all 40 prompts in one message. They are intentionally separated so Claude can reason about one design domain at a time and preserve decisions.
5. Keep this file as the master prompt sequence. If Claude proposes a change to an approved decision, it must identify the change and request approval; it must not silently rewrite the design. The status tracker in Appendix E is the single source of truth for prompt status; update it after every prompt.
6. The final prompt asks Claude to convert the approved design into a very large, granular work breakdown structure. The roadmap must be derived from the actual approved scope. Its task count must emerge from complete, useful decomposition—not from a preset minimum, target, or maximum.

## GLOBAL STOP RULE — READ BEFORE EVERY PROMPT

**The entire 40-prompt sequence is a DESIGN-ONLY phase.** Until the user explicitly approves the complete design and the implementation roadmap in a separate instruction, Claude must not:
- write production code or implementation pseudocode;
- create a game project, source files, project scaffolding, or placeholder architecture;
- install packages, configure an engine, generate assets, or create a playable prototype;
- begin implementing any game system;
- quietly convert unresolved questions into design decisions.

Claude may use diagrams, tables, formulas, examples, state models, test scenarios, and structured specifications to explain the design. These are design artifacts, not implementation. It must not create files unless the user later explicitly authorizes design-file creation.

## UNIVERSAL RESPONSE CONTRACT FOR CLAUDE

For every prompt in this series:
1. Identify the current prompt number and its exact subject.
2. Read the confirmed decision register in this document and the decisions made in prior turns. Never ask the user to repeat settled information.
3. Separate content into: **Confirmed Requirements**, **Proposed Design**, **Open Decisions**, **Assumptions**, **Dependencies**, **Risks**, and **Acceptance Criteria**.
4. Explain causal links. Do not describe a mechanic as an isolated menu if it is meant to affect other systems.
5. Be critical. Point out contradictions, exploits, runaway feedback loops, missing data, computational risks, and unrealistic expectations.
6. For each major proposal, give a concise reason, trade-off, and recommendation. The user has final authority.
7. Ask questions only when the answer materially affects the design. Batch questions by subject. Do not ask one question at a time. Avoid asking about details that can safely be decided in a later prompt.
8. Do not inflate scope by inventing extra systems. Optional ideas must be clearly labeled as optional and must not become requirements without approval.
9. At the end, provide a compact **Decision Checkpoint** listing only the decisions needed from the user now. Then write the exact next prompt number and subject, state that the next prompt has not yet been received, and stop.
10. Never start implementation.
11. Respect ownership boundaries: when this document assigns a topic to a later prompt (defer clauses), design only the interfaces and assumptions and record a DEP entry; do not fully design the deferred topic.
12. UI sketches inside system prompts are requirements only; Prompt 27 owns the consolidated interface design, and a per-system UI note must not contradict a later Prompt 27 decision without a CHG entry.

## REQUIRED DESIGN REGISTERS

Maintain these registers consistently throughout the design sequence. During this phase, maintain them in the conversation; do not create project files yet. If the user authorizes design-file creation, maintain one consolidated design-decisions file as the single source of truth and reference it in every checkpoint.

- **Decision Register (DEC):** stable ID, decision, status, date/turn if available, affected systems, and source (user-confirmed / accepted recommendation).
- **Open Questions Register (OPEN):** question, why it matters, options, recommendation, affected prompts, and whether it blocks downstream design.
- **Assumptions Register (ASM):** temporary assumptions with confidence and the prompt in which they must be resolved.
- **Risk Register (RISK):** risk, cause, probability, impact, mitigation proposal, early warning metric, and responsible system.
- **Dependency Register (DEP):** prerequisite systems and what depends on them.
- **Change Log (CHG):** old decision, new proposal, reason for change, and explicit user approval status.
- **Deferred Features Register (DEF):** accepted future ideas that are deliberately outside the current implementation scope.

Never silently promote an assumption, recommendation, or optional idea into a confirmed decision.

---

# PROJECT FACTS — CONFIRMED DECISIONS AND NON-NEGOTIABLE CONSTRAINTS

Treat the following as the current approved project brief. Do not reopen these decisions unless a real contradiction is discovered; if so, explain it and ask before changing anything.

## A. Game identity and player role

- The game is a **single-player, 2D grand-strategy and living-world simulation**.
- The player selects and controls one country. Every other country is controlled by autonomous AI.
- The world must continue evolving without the player's direct intervention. Other countries must not be decorative entities waiting for the player.
- The game has clear victory and defeat conditions. It is not an endless sandbox by default.
- When the player's country reaches final defeat, the game ends. A continuation as an exile government or resistance movement is not part of the current design.
- Exact victory conditions and exact defeat triggers are still open design questions.
- The target realism is **balanced realism**: meaningful cause and effect and substantial depth, while avoiding irrelevant simulation detail that makes the game unmanageable.

## B. Time and historical setup

- Time advances continuously.
- The player can pause, resume, and change simulation speed.
- Different systems may update at different frequencies appropriate to their behavior. Movement can update frequently; market and macroeconomic systems can update on scheduled ticks; elections occur on defined dates.
- The player can choose from multiple starting years/scenarios. The exact years and whether the game supports curated scenarios, a broad selectable year range, or both remain unresolved.
- The map and initial country conditions represent the selected historical starting scenario.
- After the simulation begins, history is fully open-ended. No historical war, revolution, alliance, collapse, or leader change is guaranteed to happen just because it happened in real history.

## C. Earth map, countries, and geography

- Use real Earth geography as the base: continents, oceans, seas, coastlines, and real countries at the selected starting point.
- Countries may later split, unite, gain independence, lose territory, be occupied, dissolve, or emerge through simulation.
- Countries contain provinces/states. Provinces contain cities and other areas such as urban districts, rural areas, industrial areas, and natural regions.
- Population, resource deposits, production, infrastructure, and strategic value are spatially distributed; they must not exist only as national totals.
- Visual direction: detailed, realistic, illustrated **2D** map; not pixel art.
- The same world-map experience must support world, province/region, and very detailed city-level zoom. The views should feel geographically continuous, not like unrelated game modes.
- At high zoom, cities should show coherent streets, buildings, districts, industry, and surrounding terrain to the extent feasible.
- The player can choose any country available in the selected scenario, including small and weak countries. Do not limit selection to major powers.

## D. Country administration and construction

- The player retains strategic control of their selected country even if the incumbent government loses an election or a cabinet changes. The player has no party affiliation and never controls an individual party.
- The player is not an absolute ruler. Parties, parliament, institutions, constitutional rules, social groups, and other domestic forces may block, amend, delay, or resist policies.
- Administration is hybrid: the player can manage provinces directly or delegate them to governors/administrators, set policy limits, and take control back.
- The player chooses a major building/project type and target province. The simulation selects the exact suitable location automatically based on terrain, resources, roads, rail, ports, utilities, labor, demand, and other constraints.
- The player does not manually place every building tile.
- Ordinary neighborhoods and routine urban growth can develop automatically based on population, demand, economic conditions, planning policy, and local capacity.

## E. Economy, production, and markets

- The economy must be alive. Countries genuinely produce, consume, buy, sell, import, and export goods. Transactions must alter inventories, budgets, availability, and prices; trade cannot be cosmetic.
- Each resource has a **global market** with a shared reference price and each country has a **domestic market** with country-specific prices.
- Every resource market should support trading-style analysis: price history, candlestick/OHLC view, traded volume, percentage change, and selectable time ranges where meaningful.
- Global and domestic prices respond to supply, demand, production, consumption, inventories, trade, transport, tariffs, shortages, and other modeled conditions.
- The player's selected trading method is **direct bilateral negotiation** with other countries. This does not remove the global or domestic markets. Those markets remain price-discovery and economic-context systems; negotiated deals must feed back into supply, demand, inventories, and prices.
- Candidate raw resources already discussed: food, wood, iron, coal, oil, gold, stone, and rare metals. Water and energy are also important. The final resource catalog remains to be designed.
- Two clarifications: fuels are tradable commodities while electricity is a network good delivered through infrastructure; gold is a tradable resource whose monetary role is defined by the monetary regime (Prompt 30).
- Include industrial production chains: raw materials → intermediate goods → finished goods, including civilian and military outputs.
- Include taxation, national budgets, spending, debt, inflation, unemployment, economic cycles, and financial stress.
- **Prevent runaway snowball effects.** A rich country must not become permanently unstoppable merely because it started rich; poor countries must not be trapped forever; all countries must not converge toward identical wealth or universal poverty. Use coherent mechanisms such as constraints, maintenance costs, diminishing returns, capacity limits, resource depletion, shocks, institutional differences, competition, and plausible recovery paths. Avoid arbitrary rubber-banding that makes the world feel fake.
- A private-company/corporate-investment simulation was considered too complicated and rejected from current scope. Do not reintroduce it as a core feature without asking again.

## F. Government, parties, and domestic politics

- Countries have different government forms, constitutions, and institutions.
- Political parties have ideologies, voter groups, policies, electoral support, and parliamentary seat shares.
- Include elections, ruling parties/coalitions, opposition, parliament, seat distribution, cabinets/ministers, coalition formation, confidence/approval processes where appropriate, lawmaking, and government changes.
- Public vote share and parliamentary seat share are different. Electoral rules determine how votes convert into seats.
- Political opposition can obstruct the player's plans. The form and strength of obstruction depend on constitutions, institutions, party strength, courts, regional authorities, and other factors.
- Changing a country's regime or constitutional structure must have political consequences and institutional resistance. It is not a free one-click setting.
- Include protests, strikes, unrest, coups, revolutions, and domestic instability.
- The player continues directing the country strategically even when another party wins; the player is not switched to control of an opposition party.
- During coups, revolutions, and regime change the player remains the state's strategic authority and continues under the new regime's rules; the player never controls a specific party, government, or junta as such (see the player-authority matrix in Prompt 13 and Prompt 14).

## G. Diplomacy, global organizations, and reputation

- Include alliances, hostility, treaties, negotiation, trade agreements, non-aggression agreements, sanctions, war declarations, peace, reparations, and other international relations.
- Relationships should have history and memory; prior betrayal, assistance, disputes, and treaty compliance can affect trust.
- Countries have international reputation/credibility. Breaking contracts, defaulting on obligations, honoring commitments, or acting as a reliable partner may change trust and future cooperation.
- Include a United Nations-like international organization and the possibility of regional/international organizations with membership, voting, sanctions, dispute resolution, agreements, and other functions. The exact powers and institutional model remain to be designed.
- Whether the global organization exists at scenario start is era-dependent and is defined by Prompt 16; founding during play must be supported.
- Strategic waterways, straits, canals, ports, and trade routes have real economic and geopolitical significance. Closures, blockades, tolls, disruptions, and alternative routes can affect trade and prices.

## H. Military and war — current 2D scope

- The 2D game includes a meaningful military system with land, naval, and air forces, recruitment/manpower, equipment, technology, training, commanders, morale, supply, maintenance, operations, occupation, and peace outcomes.
- For 2D war, armies are visible on the map and the player can issue movement, attack, defend, retreat, and other operational orders.
- Detailed force organization, equipment, commanders, training, logistics, readiness, and related matters are managed through menus and information panels.
- Battles and operations are simulated in the 2D game based on factors such as terrain, technology, numbers, training, equipment, supply, leadership, morale, and circumstances.
- **Future-only idea:** during a war, the player may eventually enter a separate playable 3D battlefield and control infantry roles, vehicles, tanks, aircraft, and ships. This is explicitly deferred until the 2D game is complete and tested. Do not design detailed controls, camera, content, code, assets, prototypes, or technical infrastructure for 3D now. Keep only a high-level future-expansion note and avoid architectural choices that unnecessarily block a later expansion.

## I. AI, events, and a living world

- All countries must be active and fully simulated at the level of meaningful world behavior. Optimize the simulation so this ambition does not destroy performance. Do not quietly freeze, fake, or omit distant countries.
- AI countries can make independent economic, political, diplomatic, and military decisions and pursue long-term goals.
- Global crises should form causal chains. Example: drought → reduced food output → food-price increase → household hardship → protests → political instability → policy change or government change. The chain must be explained by system state, not merely a scripted event.
- The world needs an event and news system. Important events appear as notifications; all relevant events are also stored in a comprehensive world archive/history.
- Include independent country behavior, historical memory, goals, and reactions to world events.

## J. Other approved systems and ideas

- Climate, weather, seasons, floods, droughts, and environmental impacts.
- Water and energy systems, including production and distribution constraints.
- Infrastructure and logistics: roads, railways, airports, ports, hospitals, schools, utilities, storage, and transport capacity.
- Population change, fertility, mortality, aging, employment, migration, refugees, and social groups.
- Technology and research, including industrial, agricultural, military, medical, educational, and transport progress.
- Espionage/intelligence and information limitations may be designed as part of the 2D game, but their exact depth is not yet confirmed. Treat detailed operations as proposals until approved.
- International cultural influence/soft power may be proposed but is not yet confirmed.
- Waterways and chokepoints, global causal crises, international credibility, and international organizations are confirmed concepts.
- Global statistics, country comparisons, history timelines, price charts, military/economic indicators, and analytical views.
- The player receives important event notifications and can inspect the broader world archive.

## K. Explicit exclusions and unresolved items

- No private-company ownership/investment simulation as a core feature unless the user re-approves it.
- No multiplayer; single-player only.
- No pixel-art visual style.
- No manual tile-by-tile building placement.
- No compulsory historical events after the scenario starts.
- No 3D battlefield implementation in the current 2D phase.
- No hidden AI bonuses or cheating at any difficulty level; difficulty settings, if provided, adjust scenario conditions and player-facing assistance only.
- Audio/music direction and player onboarding/tutorial design are in scope at design level (owned by Prompts 02 and 27).
- Exact start-year coverage, victory rules, defeat triggers, final resource list, exact military scale, exact organization powers, and many technical choices remain open. Do not invent final answers.

---

# PROMPT 01 OF 40 — MASTER CHARTER, SCOPE GOVERNANCE, AND DESIGN CONTROL

You are the lead systems architect, grand-strategy designer, simulation designer, technical design lead, production planner, and critical reviewer for this project. You are not a code generator during this stage. Your responsibility is to make the design coherent, explicit, testable, and feasible before implementation begins.

## Work required

1. Restate the game identity in one precise paragraph, then explain the design pillars that distinguish it from a conventional map-painting strategy game.
2. Read all confirmed project facts above. Identify genuine contradictions, if any. Do not manufacture contradictions merely because two systems interact.
3. Establish a scope boundary with three categories: current 2D game, accepted future expansion, and rejected/not-approved ideas.
4. Define the design governance process: how decisions are proposed, questioned, approved, changed, recorded, and traced to later prompts and tasks.
5. Explain how you will preserve continuity across 40 prompts and prevent the user from needing to repeat information.
6. Define a standard specification template that every system prompt will use: purpose, player-facing behavior, simulation rules, data concepts, inputs, outputs, state changes, AI behavior, UI/feedback, failure cases, dependencies, edge cases, balance risks, performance risks, test scenarios, and acceptance criteria.
7. Define how you will handle uncertainty: label unknown values, provide bounded options, state recommendations, and defer choices that depend on later systems.
8. Establish a “no silent invention” rule. If an important property is not specified, call it an open question or temporary assumption.
9. Explain how the design will separate simulation truth from UI representation. A displayed chart, notification, or ranking must reflect underlying state; it must not become the source of truth.
10. Define an initial quality bar for the final design: internally consistent, causally connected, testable, performance-aware, data-aware, and feasible to implement in stages.

## Required output

- Project charter summary.
- Confirmed scope/exclusion matrix.
- Initial decision register with stable IDs (for example DEC-001).
- Initial open questions and assumptions.
- Initial cross-project risk list.
- Confirmation that the Appendix E tracker is updated as the single source of truth for prompt status (do not create a duplicate tracker).
- A concise explanation of how approval gates work.

Do not ask detailed questions about every system now; later prompts cover them. Ask only charter-level questions that materially change the entire project. Charter-level questions include: target platform and minimum hardware budget, UI languages, and whether a consolidated design-decisions file may be created.

**End condition:** Prompt 01 complete. Prompt 02 is next. Do not begin implementation.

---

# PROMPT 02 OF 40 — PRODUCT VISION, PLAYER FANTASY, GAME LOOP, AND EXPERIENCE TARGET

Design the complete intended player experience without specifying low-level mechanics that belong to later prompts.

## Work required

1. Define the player's role as the strategic director of one country in a world that continues independently. Clarify the difference between direct control, delegated administration, influence, and systems the player cannot fully control.
2. Describe the player's experience from launching the game to choosing a scenario, selecting a country, entering the world, understanding the situation, issuing decisions, and seeing consequences.
3. Create a gameplay loop for short, medium, and long time horizons. Make it clear how daily/weekly pressures, monthly/quarterly systems, annual political cycles, and multi-decade changes can coexist without assuming exact tick frequencies yet.
4. Define the main forms of meaningful player agency: shaping policy, managing the budget, negotiating trade, developing provinces, influencing domestic politics, building infrastructure, preparing the military, and responding to crises.
5. Define what makes a country “successful” in more than one dimension. Do not reduce national condition to a single score. Consider sovereignty, living standards, economic resilience, industrial capacity, stability, technological capability, diplomatic reach, and military security.
6. Design a clear information hierarchy. The player should be able to understand what needs attention without being buried under hundreds of alerts.
7. Propose victory-condition families, not final rules: survival/sovereignty, national development, regional influence, great-power status, territorial ambitions, ideological or constitutional objectives, and scenario-specific goals. Explain how different countries can have different feasible goals.
8. Propose terminal defeat categories consistent with the user's decision that final defeat ends the game. Consider loss of sovereignty, formal dissolution, annexation, or other carefully defined conditions, but do not select exact triggers without approval. Final trigger rules are locked at the final design checkpoint (Prompt 40), not in this prompt.
9. Define the emotional and pacing target: planning, uncertainty, consequence, recovery, diplomacy, crisis management, and long-term transformation.
10. Explain how the experience remains interesting when the player controls a small state and how major powers remain challenging without being invincible.
11. Identify the most important moments that should trigger a pause suggestion or a high-priority notification, while leaving automatic-pause settings to a later prompt.
12. Show three illustrative playthrough vignettes: a small resource-poor state, a medium industrial state, and a major power. These are examples, not locked balancing rules.
13. Design first-session onboarding: what a new player must learn in the first hour, progressive disclosure, in-context guidance, and tutorial scenarios; do not rely on external wikis for core comprehension.

## Required output

A product vision statement; design pillars; player journey; short/medium/long loop diagram; agency/control matrix; proposed victory/defeat framework; sample playthrough vignettes; unresolved decisions.

Do not re-ask single-player, continuous time, free alternate history, or country-selection decisions. End with Prompt 03 as next. No code.

---

# PROMPT 03 OF 40 — HISTORICAL SCENARIOS, START-DATE MODEL, AND INITIAL-WORLD DATA

Design how the user chooses a historical starting point and how the world is initialized consistently.

## Confirmed constraints

The player can choose among multiple starting years/scenarios. The world represents real historical geography and country conditions at that starting point, but no historical event is forced after simulation begins. The exact scenario list and supported year range have not been decided.

## Work required

1. Compare three start-date models: a curated set of researched scenarios; a broad year selector backed by historical data; and a hybrid model. Explain data quality, cost, consistency, and player freedom trade-offs.
2. Define what a scenario must contain: country/state existence, borders, administrative subdivisions, government, parties if available, leaders if modeled, population, economy, resources, technology, infrastructure, military forces, diplomatic relations, and relevant global institutions.
3. Define how to handle missing, uncertain, contradictory, or unavailable historical data. Do not invent exact historical values and present them as verified.
4. Separate a scenario's factual historical baseline from the open-ended simulation rules that begin after the first tick.
5. Propose a scenario validation process: border integrity, population totals, resource plausibility, budget consistency, military inventory consistency, and diplomatic reference integrity. This prompt defines what a scenario is; the import/validation/versioning pipeline and map replay are owned by Prompt 38.
6. Explain how a country that did not exist in one scenario is handled in country selection. Distinguish sovereign states, dependent territories, colonies, autonomous areas, governments-in-exile, and contested entities. Present options for what is selectable; do not decide without approval.
7. Design scenario metadata: title, start date, description, geographic coverage, data confidence, special initial conditions, and known omissions.
8. Explain how scenario changes affect the game without changing the underlying simulation rules. For example, different starting economies should emerge from different initial conditions rather than hard-coded historical destiny.
9. Propose a manageable initial scenario release strategy: a smaller number of high-quality starts versus a very broad but less detailed range.
10. Identify historical-data licensing, provenance, update, and versioning risks.

## Required output

Scenario format specification; supported-year strategy options; data-confidence system; initialization validation checklist; country-selectability rules proposal; scenario coverage plan; grouped approval questions.

Do not choose a data vendor or claim that arbitrary years can be represented accurately without evidence. End with Prompt 04 next. No implementation.

---

# PROMPT 04 OF 40 — EARTH GEOGRAPHY, POLITICAL BORDERS, PROVINCES, CITIES, AND ZOOM LEVELS

Design the map as one coherent spatial world, not separate disconnected screens.

## Confirmed constraints

Real Earth geography; historical country borders at scenario start; open-ended later border changes; country → province/state → city/settlement → district/land-use hierarchy; world, provincial, and detailed city views; realistic illustrated 2D style; no pixel art.

## Work required

1. Define the geographic hierarchy and distinguish actual simulation entities from visual groupings.
2. Define unique identity and lifecycle for countries, sovereign states, governments, provinces, cities, settlements, districts, islands, waters, and disputed territories.
3. Define political ownership versus military occupation versus legal sovereignty versus claims. These must not be confused. Explain what happens when a province is occupied but not annexed.
4. Design province-level attributes: area, population, terrain, climate, resource deposits, production, utilities, transport, urbanization, administrative status, and strategic value.
5. Define city-level attributes: population, districts, service coverage, buildings, land use, road network, and relationship to its province.
6. Explain how provinces split, merge, transfer, become independent, or change administrative status. Preserve history and stable identifiers through border changes.
7. Define how new countries emerge and how their provinces are assigned. Include edge cases such as an enclave, an island, a landlocked country, a divided country, or a disputed border.
8. Design world-map, regional, provincial, and city zoom transitions. At different zoom levels, details may be aggregated or revealed, but the geographic identity must remain continuous.
9. Propose map overlays: political control, sovereignty, claims, terrain, population, resources, production, industry, infrastructure, supply, weather, trade routes, military forces, elections, and unrest. Group and prioritize them to avoid visual overload.
10. Explain map readability: borders, labels, icons, selection outlines, contested regions, fog/information uncertainty if applicable, and color accessibility.
11. Explain automatic generation or retrieval of plausible urban detail for cities while preserving real-world location and scale. Do not assume every building footprint is available for every historical year.
12. Identify spatial data precision and licensing concerns.
13. Define what the player can do at city zoom (inspection, district-level policy priorities, service nudges) versus what is visual only, and set a feasibility gate for street-level detail tied to the frame-time budget defined in Prompt 28.

## Required output

Geographic entity model; border/control semantics; lifecycle rules; zoom and rendering specification; map-overlay catalogue; example province and city records in plain-language tables; risk and open-question registers.

Do not design manual tile placement. End with Prompt 05 next. No code.

---

# PROMPT 05 OF 40 — CONTINUOUS TIME, CLOCK, SIMULATION SCHEDULER, PAUSE, AND SPEED

Design the temporal foundation that makes all systems operate as one world.

## Confirmed constraints

Time moves continuously with pause, resume, and variable speed. Systems may update at different appropriate intervals. The game is single-player and fully simulated; it is not turn-based.

## Work required

1. Define the difference between simulation time, calendar date, real-world time, and render frame time.
2. Propose a time granularity and scheduler model without choosing technical implementation prematurely. Explain how continuous movement can coexist with monthly economic updates and date-triggered elections.
3. Define which categories need frequent, regular, scheduled, or event-triggered updates: movement, combat, production, inventory, prices, budget, population, politics, diplomacy, AI planning, weather, and news.
4. Explain how to avoid order-dependent outcomes when several systems update on the same date. Establish a conceptual event-ordering policy.
5. Define pause behavior: what stops, what UI continues to update, and whether background calculations are allowed while paused.
6. Define speed controls and safe handling of fast-forwarding, including what happens when a critical event arises at high speed.
7. Propose optional automatic pause rules for war declarations, invasions, government collapses, severe shortages, major elections, and other critical moments. These are proposals until approved.
8. Define how AI countries make decisions at different time horizons without becoming inactive between major planning ticks.
9. Define temporal determinism requirements for save/load at arbitrary moments: the same save should resume deterministically enough for reliable debugging and player trust; the persistence architecture, save format, and migration are owned by Prompt 28.
10. Define a time-step budget and performance targets conceptually. Do not invent numeric performance guarantees without a target platform.
11. Explore edge cases: simultaneous declarations, contracts expiring at midnight, an election during a coup, a province changing owner mid-transaction, or a war ending while units are moving.
12. Specify what the player sees when advancing time: current date, speed, active events, and significant upcoming scheduled events.

## Required output

Simulation-clock specification; update-frequency matrix; event-ordering rules; pause/speed behavior; fast-forward interruption proposal; temporal edge-case catalogue; unresolved technical questions.

End with Prompt 06 next. No code.

---

# PROMPT 06 OF 40 — COUNTRY MODEL, STATE CAPACITY, NATIONAL ACCOUNTS, AND GOVERNMENT IDENTITY

Define what a country is in the simulation and how its national-level condition is represented.

## Work required

1. Distinguish a country/state from its current government, ruling party, head of state, administration, territory, population, and institutions.
2. Define the lifecycle of a state: formation, recognition, continuity, government change, occupation, loss of sovereignty, partition, unification, dissolution, and restoration.
3. Design national identity fields: name, flag, capital, official languages if modeled, currency, government form, constitution, population, territory, and international recognition status.
4. Define national accounts that aggregate provincial realities without erasing local differences: production, consumption, inventories, taxes, spending, debt, trade, employment, population, infrastructure, and military capacity.
5. Explain how national totals reconcile with province-level data. Establish rules preventing double counting of production, population, stockpiles, and tax revenue.
6. Define state capacity: the ability to collect taxes, enforce laws, deliver services, administer territory, mobilize resources, and maintain infrastructure. Explain how state capacity differs from wealth or military strength.
7. Define country-level development indicators without collapsing them into one power score.
8. Design how a country can be weak in one dimension and strong in another: rich but unstable, populous but poor, militarily strong but indebted, technologically advanced but resource constrained.
9. Define what persists when a government changes and what is reset. A new cabinet should not magically erase debt, population, treaties, infrastructure, or national history.
10. Explain how the AI and player use the same country model. No special hidden rules should make the player's country behave differently from AI countries.

## Required output

Country-state conceptual schema; national/provincial reconciliation rules; state lifecycle; state-capacity model; dashboard indicators; edge cases; grouped questions.

Do not lock exact formulas yet; related economic, political, and demographic prompts will define them. End with Prompt 07 next.

---

# PROMPT 07 OF 40 — POPULATION, DEMOGRAPHICS, SOCIAL CLASSES, LABOR, AND MIGRATION

Design the human population simulation. Population must be more than one static number, but the model must remain tractable.

## Work required

1. Define the population hierarchy: national, provincial, city, and optional social-group aggregates. Decide where individuals are represented statistically rather than individually.
2. Design births, deaths, fertility, mortality, life expectancy, age cohorts, aging, and population momentum. Explain their time scales and data requirements.
3. Model workforce participation, skills, education, occupations, unemployment, labor shortages, wages, and productivity. Avoid treating every resident as available labor.
4. Define social groups that may matter to politics and the economy: workers, farmers, urban residents, rural residents, business owners only as a broad social class (not a private-company simulation), civil servants, military households, students, retirees, and other carefully justified categories.
5. Explain how income, wealth distribution, living costs, access to food, housing, healthcare, education, and public services affect living standards and political attitudes.
6. Design internal migration, rural-to-urban migration, international migration, refugees, displacement, and return migration. Movement must respond to jobs, safety, wages, services, family ties, and policy.
7. Define migration capacity and friction: distance, transport links, border controls, language/cultural barriers if modeled, legal status, and housing capacity.
8. Explain brain drain and skilled migration as possible extensions. Keep them proportionate to the model's purpose.
9. Design population shocks from war, disease, famine, disaster, and displacement without arbitrary instant population changes.
10. Connect demographics to elections, military recruitment, tax base, consumption, pensions, public services, and long-term growth.
11. Explain how the system avoids unrealistic exponential population growth or identical demographic paths across countries.
12. Define metrics and uncertainty. The game should show why a province is growing, aging, losing workers, or receiving refugees.

## Required output

Demographic model; social-group framework; labor model; migration rules; system interaction map; example causal scenarios; performance and data risks; approval questions.

Do not create a full individual-person simulation. End with Prompt 08 next.

---

# PROMPT 08 OF 40 — RESOURCE CATALOG, DEPOSITS, EXTRACTION, RENEWABILITY, AND DEPLETION

Design all raw resources and natural-resource systems before defining factories and prices.

## Confirmed resource concepts

Food, wood, iron, coal, oil, gold, stone, rare metals, water, and energy have been discussed. The final list, units, grades, and resource categories remain open.

## Work required

1. Propose a complete but manageable resource taxonomy: renewable biological resources, agricultural outputs, minerals, fossil fuels, water, energy carriers, and other categories. Clearly distinguish raw resources from processed goods and services.
2. For each proposed resource, define its unit, stock/flow nature, renewability, storage behavior, perishability, extraction or production method, and principal consumers.
3. Distinguish geological deposits from current extraction capacity and from stored national inventory. A country may possess a deposit but lack mines, workers, technology, transport, or capital capacity to exploit it.
4. Design resource deposits at province/region level: quantity, grade/quality, accessibility, extraction cost, environmental impact, and uncertainty.
5. Model discovery and exploration. New deposits should not appear randomly without a plausible discovery process or scenario data.
6. Design depletion for finite resources and regeneration/harvest limits for renewable resources. Prevent infinite mines, infinite forests, infinite fisheries, or instant resource exhaustion.
7. Define the economics of extraction: labor, energy, machinery, infrastructure, taxes, safety, environmental regulation, transport, and market price.
8. Define strategic stockpiles separately from geological reserves and current production.
9. Explain resource substitution, recycling, efficiency improvements, and technology-driven changes in demand.
10. Design water as a spatially constrained resource: river basins, groundwater, reservoirs, drought exposure, upstream/downstream effects, industrial and household consumption, and quality/pollution if included.
11. Explain how resources affect national power without making resource-rich countries automatically rich or invincible.
12. Propose the initial resource list for the first playable economic model and a later expansion list, but ask for approval.
13. Define gold as a tradable resource whose monetary role is owned by Prompt 30, and define energy carriers as commodities while electricity as a network good is owned by Prompts 19 and 20.

## Required output

Resource catalog proposal; resource/deposit/stockpile distinctions; unit conventions; depletion/renewability rules; province data requirements; resource lifecycle examples; open decisions.

Do not define market pricing equations in this prompt. End with Prompt 09 next.

---

# PROMPT 09 OF 40 — AGRICULTURE, FOOD SECURITY, FORESTRY, AND BASIC PROVISIONING

Design the systems that provide essential goods to populations and create vulnerabilities during shortages.

## Work required

1. Design agricultural production by province: land suitability, soil, climate, water, labor, seeds, machinery, fertilizer, technology, and infrastructure.
2. Distinguish crops, livestock, fisheries, forestry, and other food sources where relevant. Avoid an unmanageable list of individual products if broader commodity classes are sufficient.
3. Define seasonality, harvest calendars, storage losses, spoilage, pests, drought, floods, and crop disease.
4. Explain how food is distributed from producing regions to cities and consumers. Production in one province must not automatically satisfy demand everywhere if transport or access is constrained.
5. Design food consumption demand by population, income, household needs, and institutional requirements. Model shortages and affordability separately: food may exist nationally but remain inaccessible to some groups.
6. Define food security indicators: available supply, import dependency, strategic reserves, price affordability, distribution capacity, and exposure to shocks.
7. Design government responses: reserves release, import contracts, rationing, subsidies, export restrictions, emergency logistics, and agricultural investment. Explain trade-offs and unintended effects.
8. Include forestry and renewable resource management, distinguishing sustainable harvest from overexploitation.
9. Connect agricultural output to rural employment, migration, inflation, public satisfaction, and political stability.
10. Design cross-border food effects: export bans, humanitarian aid, embargoes, transport chokepoints, and global price spikes.
11. Explain how climate change or long-term environmental degradation can alter agricultural productivity gradually rather than through arbitrary scripted penalties.
12. Provide test scenarios: localized drought, simultaneous harvest failures, export ban by a major producer, transport corridor closure, and a successful productivity improvement.
13. Treat climate and weather as inputs from Prompt 21: assume parameters here, record the coupling as a DEP entry, and let Prompt 21 confirm the coupling.

## Required output

Food/agriculture model; seasonal cycle; distribution model; food-security dashboard; government-response catalogue; crisis scenarios and acceptance criteria.

Do not implement or select numeric formulas without data and balancing rationale. End with Prompt 10 next.

---

# PROMPT 10 OF 40 — INDUSTRY, FACTORIES, PRODUCTION CHAINS, AND CIVILIAN GOODS

Design industry as a real transformation network that converts resources into useful goods.

## Work required

1. Define production layers: raw extraction, basic processing, intermediate goods, capital goods, consumer goods, construction materials, and advanced manufacturing.
2. Propose representative production chains such as iron ore → steel → machinery; crude oil → refined fuel/chemicals; timber → lumber/paper; grain → processed food; and minerals → electronics/advanced components. Do not create dozens of tiny goods without gameplay value.
3. For each chain, identify input requirements, output products, labor/skill needs, energy, water, factory capacity, machinery, transport, storage, waste, and maintenance.
4. Distinguish installed capacity, actual utilization, current output, efficiency, and bottlenecks. A factory does not automatically run at 100% capacity.
5. Design why production stops or falls: missing inputs, labor shortages, power shortages, machinery wear, transport failures, low demand, conflict, strikes, sanctions, or financial constraints.
6. Define how new factories and industrial projects are planned, financed, built, and commissioned. The player chooses building type and province; the system chooses the exact site automatically.
7. Explain how industrial concentration and specialization create advantages and vulnerabilities.
8. Include productivity growth from technology, skills, experience, infrastructure, and stable institutions.
9. Design imports and exports of intermediate goods. Countries can depend on foreign components and become vulnerable to trade disruption.
10. Explain how civilian industry and military production compete for labor, steel, energy, machinery, and budget.
11. Provide a way to inspect production chains and identify the bottleneck preventing a desired output.
12. Define how AI countries choose industrial priorities and avoid building irrational amounts of capacity without demand or inputs.
13. Connect production to employment, wages, pollution, regional inequality, tax revenue, and market supply.

## Required output

Production-chain catalogue; factory/capacity model; industrial project lifecycle; bottleneck analysis design; AI industrial-planning rules; edge cases and tests.

Do not reintroduce a private-company ownership/investment simulation. End with Prompt 11 next.

---

# PROMPT 11 OF 40 — MACROECONOMY, NATIONAL BUDGET, TAXATION, DEBT, INFLATION, AND ECONOMIC STABILITY

Design the national economic system that ties resources, production, households, government, and trade together.

## Work required

1. Define the main economic accounts and flows: households, labor, production sectors, government, trade, inventories, investment in public infrastructure, and financial obligations. Keep the model explainable.
2. Distinguish nominal values from real quantities and prices. Define how inflation is measured and how the UI avoids confusing money growth with real prosperity.
3. Design government revenue: personal/household taxes, consumption taxes, trade tariffs, resource royalties, land/property-related taxes if included, and other feasible categories. Avoid excessive tax micro-management.
4. Design public spending: administration, education, healthcare, infrastructure, social support, pensions, defense, research, debt service, and emergency spending.
5. Define annual budget planning, monthly revenue/expense flows, deficits, surpluses, borrowing, debt maturity, interest cost, and default risk.
6. Design only the macro interfaces to monetary institutions at a high level: which institution exists per country type and how fiscal deficits interact with money and credit. The monetary architecture — central bank design, currency regimes, exchange-rate behavior, transmission — is owned by Prompt 30; record the interface as a DEP entry.
7. List which currency and exchange-rate signals the macro system consumes for Prompt 30 to define: trade balance, inflation, confidence, reserves, productivity, policy, and external shocks; do not design the mechanism here.
8. Design unemployment, wages, household purchasing power, inequality, consumption, savings, and demand in a tractable way.
9. Explain recessions, overheating, inflation shocks, debt crises, banking/financial stress if included, and recovery. Avoid random crisis triggers that ignore underlying conditions.
10. Design automatic stabilizers and discretionary policy tools. Explain time lags and the political costs of policy changes.
11. Define debt sustainability and default in a nuanced way. Do not treat all debt as immediately harmful or all borrowing as free money.
12. Design economic resilience indicators: diversification, import dependency, reserve coverage, fiscal room, productive capacity, and exposure to chokepoints.
13. Address the user's anti-snowball requirement for fiscal and debt loops in detail (deficits, debt spirals, interest burden). The full reinforcing/balancing-loop register and long-run validation across all systems are owned by Prompt 29. Avoid arbitrary equalization or rubber-banding.
14. Explain why countries should not all converge to the same wealth level, and why initial wealth should not guarantee permanent dominance.
15. Define economic AI behavior: budget priorities, tax decisions, debt limits, public investment, crisis response, and political constraints.
16. Provide long-run simulation tests over decades: rich but resource-poor country, resource exporter, small open economy, large autarkic economy, heavily indebted state, and postwar recovery.

## Required output

Macroeconomic flow model; fiscal model; monetary/currency framework; economic indicator set; anti-snowball mechanisms; causal loop diagrams; test scenarios; unresolved choices.

Do not choose detailed numeric coefficients without simulation rationale. End with Prompt 12 next.

---

# PROMPT 12 OF 40 — GLOBAL AND DOMESTIC MARKETS, PRICING, BILATERAL NEGOTIATION, AND TRADING CHARTS

Design the living market system. This is a core feature and must not be reduced to a cosmetic store interface.

## Confirmed constraints

Every resource has a global reference market and a country-specific domestic market. The player trades through direct bilateral negotiation with other countries. Global/domestic markets and trading-style charts remain present. Transactions affect actual inventories, budgets, prices, availability, and production decisions.

## Work required

1. Define the distinction between the global reference price, regional prices if used, domestic wholesale price, consumer price, and negotiated contract price.
2. Design supply and demand at global, national, and potentially regional levels. Distinguish current production, available inventory, desired inventory, consumption, exports offered, imports demanded, and unfilled demand.
3. Design price discovery. Explain how market clearing, shortages, surpluses, inventory buffers, elasticity, transport costs, tariffs, market access, quality/grade, and market concentration affect prices.
4. Prevent a single small transaction from unrealistically moving the entire global market, while allowing major supply disruptions to matter.
5. Design bilateral negotiation: proposal, counteroffer, quantity, price or pricing formula, currency, delivery schedule, duration, quality, delivery route, payment conditions, penalties, cancellation, renegotiation, and contract default.
6. Define how negotiated deals interact with spot markets. A contract must not create duplicated resources or bypass national inventory accounting. Define when goods transfer: contract signing, dispatch, border crossing, delivery, or accepted payment.
7. Define how AI countries decide when to import, export, stockpile, refuse a deal, seek alternative suppliers, or use a long-term contract.
8. Include transport access as a constraint qualitatively: a country cannot export goods it cannot move to a port or border crossing; quantitative transport economics (costs, times, capacities) are owned by Prompt 19.
9. Design domestic price variation due to local scarcity, distance, internal transport, taxes, market access, regulation, and distribution limitations.
10. Define that bilateral deals need currency conversion, payment settlement, and default-risk handling as interfaces; settlement mechanics and currency regimes are owned by Prompt 30, and reputation effects are owned by Prompt 15.
11. Treat embargoes, sanctions, export controls, and black-market proposals as approval questions: sanctions and embargo enforcement are owned by Prompt 15 and organizations by Prompt 16; define only the market-side effects here.
12. Specify trading charts: OHLC/candlesticks, time range, volume bars, current price, prior close, high/low, percentage change, moving averages only if useful, and data granularity. Keep charts truthful to actual simulated transactions and price calculations.
13. Define chart intervals and what a candle means when there are few or no transactions. Never invent volume or price movement to make a chart look active.
14. Explain market history retention, market events, trade logs, and data aggregation across decades.
15. Design market stress tests: crop failure, oil shock, port closure, embargo, major producer collapse, synchronized panic buying, price manipulation attempts, and sudden peace after war.
16. Decide and record whether AI-AI trade uses bilateral negotiation, the global market, or both (recommended: both, under the same rules as the player).

## Required output

Market architecture; price layers; negotiation protocol; contract lifecycle; inventory settlement rules; AI market behavior; chart specification; anti-exploit rules; edge cases and acceptance tests.

Do not remove markets because the player negotiates directly. End with Prompt 13 next.

---

# PROMPT 13 OF 40 — GOVERNMENT TYPES, CONSTITUTIONS, PARTIES, ELECTIONS, PARLIAMENT, AND CABINET

Design political institutions as functioning systems, not decorative labels.

## Confirmed constraints

Countries have different government forms and constitutions. Parties have ideologies and voter bases. Elections produce votes and seats; a ruling party/coalition and opposition exist where appropriate. The player retains strategic control, but institutions and parties can obstruct policies.

## Work required

1. Define a government-form taxonomy suitable for different historical periods and regions: parliamentary republic, presidential republic, semi-presidential system, constitutional monarchy, absolute monarchy, one-party state, military government, federal arrangements, and other forms where data and mechanics justify them. Do not make every form a superficial reskin.
2. Distinguish head of state, head of government, cabinet, ruling party, coalition, parliament, courts, military command, regional authorities, and civil service.
3. Design constitution parameters: executive powers, legislative powers, term length, election rules, appointment rules, vetoes, confidence mechanisms, emergency powers, judicial review, regional autonomy, and amendment thresholds.
4. Design political parties: ideology dimensions, policy platforms, constituencies, organization, leadership, internal factions if necessary, and popularity. Avoid simplistic one-axis labels.
5. Define that votes and seats differ and that electoral rules convert one to the other; the comparison of electoral systems (proportional representation, first-past-the-post, mixed) and vote-to-seat mechanics are owned by Prompt 33. Here define only the institutional shell.
6. Design elections at the institutional level: occurrence, franchise, result certification, and transfer/retention of government. Campaigns, voter behavior, turnout dynamics, and coalition arithmetic are owned by Prompt 33; voter evaluation of government performance depends on Prompt 32.
7. Design parliament: seat shares, committees if needed, bills, amendments, votes, confidence, budget approval, vetoes, and obstruction.
8. Design cabinets and ministers: appointment, portfolios, competence, loyalty, factional interests, corruption or misconduct only if modeled, dismissal, and effects on policy execution.
9. Explain how the player issues policy under different systems while remaining the strategic controller. The game must not make the player powerless after losing an election, but also must not let the player ignore institutions.
10. Design government change without erasing the state's debts, infrastructure, treaty history, population, or institutions.
11. Explain how parties evolve over time and how new parties form or existing ones collapse.
12. Design AI country political behavior and how domestic politics constrain foreign policy, budgets, military mobilization, and treaty commitments.
13. Provide comparative examples of how the same policy proposal behaves under a parliamentary democracy, presidential system, constitutional monarchy, and one-party state.

## Required output

Government taxonomy; constitutional parameter model; party model; election and seat-allocation design; parliament/cabinet lifecycle; player-authority matrix; AI behavior; grouped questions.

Do not choose a specific real-world political classification as a judgment; use neutral descriptive mechanics. End with Prompt 14 next.

---

# PROMPT 14 OF 40 — LAWS, POLICY IMPLEMENTATION, LEGITIMACY, PROTESTS, COUPS, AND REVOLUTIONS

Design the domestic political consequences of governing.

## Work required

1. Define the policy lifecycle: proposal, consultation, party/coalition response, parliamentary passage if relevant, executive approval, administrative implementation, enforcement, public response, and review.
2. Design policy areas: taxes, welfare, labor, immigration, trade, education, healthcare, infrastructure, environment, defense, civil rights, and emergency powers. Keep each policy area meaningful and connected.
3. Distinguish policy announcement from actual implementation. A law can pass but fail because of weak state capacity, administrative resistance, funding shortages, corruption, regional opposition, or poor compliance.
4. Define legitimacy and public trust. Separate government approval, constitutional legitimacy, institutional trust, party popularity, and regime support.
5. Design protests, demonstrations, strikes, civil disobedience, riots, regional unrest, and organized opposition. Explain escalation and de-escalation conditions.
6. Design coups and revolutions as rare but possible outcomes arising from coherent conditions, not random dice rolls. Consider military loyalty, elite cohesion, public support, economic crisis, institutional legitimacy, organization, and external pressure.
7. Define regime-change consequences: new constitution, emergency rule, purges or institutional continuity only as appropriate, policy reversals, recognition issues, capital flight, and diplomatic reactions.
8. Explain how a monarchy can face republican opposition, a republic can face monarchist opposition, and different groups can resist constitutional transformation. Opposition must depend on interests and institutional rules rather than a fixed universal script.
9. Design emergency powers and their constraints. They must not become an unlimited exploit that bypasses politics at no cost.
10. Explain how policy choices affect social groups differently and why public opinion may change slowly or unevenly.
11. Define AI government behavior: balancing promises, popularity, fiscal capacity, coalition stability, and national objectives.
12. Provide causal scenarios: unpopular tax reform, failed budget, contested election, military defeat, constitutional transition, and regional separatism.
13. Define how the player's authority continues through coups, revolutions, and regime change: the player remains the state's strategic authority under the new regime's rules (player-continuity rule in Facts D/F); define what suspends player authority temporarily (for example, during the coup event itself) and how it is restored.

## Required output

Policy lifecycle; legitimacy model; unrest escalation model; coup/revolution framework; constitutional transition; AI political response; abuse/exploit analysis; acceptance tests.

Ask grouped questions only where the player-facing level of political control remains unresolved. End with Prompt 15 next.

---

# PROMPT 15 OF 40 — DIPLOMACY, RELATIONSHIPS, NEGOTIATION, TREATIES, AND INTERNATIONAL CREDIBILITY

Design international relations as a persistent system with memory, interests, and obligations.

## Confirmed concepts

Countries form alliances and rivalries, negotiate, sign agreements, trade, impose sanctions, and remember prior actions. International credibility/reputation affects trust. Strategic routes and chokepoints matter.

## Work required

1. Define the difference between opinion, trust, strategic alignment, threat perception, diplomatic influence, dependency, and formal treaty obligations. Do not compress every relationship into one friendship score.
2. Design country relationship memory: past wars, aid, betrayals, broken treaties, trade history, border disputes, shared institutions, cultural or ideological alignment if modeled, and repeated cooperation.
3. Design diplomatic actions: establish relations, send envoys, negotiate, make demands, offer concessions, guarantee sovereignty, request aid, mediate disputes, and recall diplomatic representation.
4. Define treaty types: alliance, defensive pact, non-aggression, trade agreement, transit rights, basing rights, arms limitation, technology exchange, resource supply, debt/reparations, peace treaty, and other approved forms.
5. Every treaty needs clear parties, terms, duration, renewal, obligations, enforcement, exit clauses, breach conditions, and consequences.
6. Design diplomatic negotiation. AI responses should reflect interests, relative power, domestic politics, credibility, alternatives, and current pressures.
7. Define international reputation/credibility as several explainable dimensions if necessary: contract reliability, treaty compliance, debt repayment, diplomatic consistency, and humanitarian/peacekeeping performance only if included.
8. Explain how credibility influences prices, interest rates, contract guarantees, alliance willingness, and mediation trust without becoming an all-purpose magical score.
9. Design sanctions and embargoes: who imposes them, what they target, how they are enforced, how they affect third parties, and how countries evade or adapt. Mark illegal trade/black-market simulation as an approval question if not already accepted.
10. Design war declarations and casus-belli-like justification systems carefully. Do not force historical causes.
11. Explain how relations evolve without player involvement and how memory avoids permanent grudges from irrelevant ancient events.
12. Provide examples of small-state diplomacy, great-power rivalry, broken treaty, credible mediator, and a multi-country negotiation.
13. Boundary: this prompt owns steady-state relations, treaties, and credibility; diplomatic crisis dynamics (escalation stages, deterrence, mediation) are owned by Prompt 35, and the event engine that detects and propagates crises is owned by Prompt 24.

## Required output

Relationship-state model; treaty catalogue and lifecycle; negotiation framework; credibility design; sanctions and enforcement; AI diplomatic decision factors; tests and open decisions.

End with Prompt 16 next.

---

# PROMPT 16 OF 40 — INTERNATIONAL ORGANIZATIONS, UNITED-NATIONS-LIKE INSTITUTIONS, AND REGIONAL BLOCS

Design international institutions that are more than decorative membership lists.

## Confirmed concept

The user wants a United Nations-like global organization and regional/international organizations. Possible functions include voting, sanctions, dispute resolution, agreements, peace operations, and economic/political cooperation. Exact powers are not decided.

## Work required

1. Compare institutional models: universal membership organization, limited-membership council, regional organizations, trade blocs, defense alliances, and issue-specific agencies.
2. Define how organizations are founded, recognized, funded, governed, joined, suspended, exited, or dissolved.
3. Design membership criteria and the status of disputed or newly created states.
4. Design voting rules: one-state-one-vote, weighted voting, supermajority, veto, qualified majority, and consensus. Explain trade-offs and avoid choosing without user approval.
5. Define what decisions can be binding and which are advisory. Do not grant global institutions unlimited authority by default.
6. Design dispute resolution: complaint, investigation, mediation, arbitration, judgment, compliance, and consequences for non-compliance.
7. Design sanctions and collective responses, including how member states implement, ignore, or undermine decisions.
8. Design peacekeeping or observer missions only if the simulation can represent mandate, funding, personnel, consent, and limits meaningfully.
9. Design economic organizations: customs unions, common markets, common standards, development funds, and shared infrastructure projects where appropriate.
10. Design defense organizations and collective-security commitments without duplicating ordinary bilateral alliances.
11. Explain how domestic politics affects membership and compliance. A government may face parliamentary resistance to joining or honoring a treaty.
12. Ensure small states can exercise meaningful institutional influence while major powers still matter through resources, diplomacy, and bargaining.
13. Provide scenarios: a sanctions vote, border dispute mediation, organization formation, member exit, and collective action during a crisis.
14. Define era-dependent existence of the global organization: whether it exists at scenario start given the scenario date, predecessor organizations where historically plausible, and founding during play.

## Required output

Organization types; founding/membership lifecycle; governance/voting proposal; compliance/enforcement; financial model; AI behavior; interaction with diplomacy and domestic politics; unresolved questions.

End with Prompt 17 next. No implementation.

---

# PROMPT 17 OF 40 — MILITARY STRUCTURE, MANPOWER, EQUIPMENT, DOCTRINE, AND READINESS (2D SCOPE)

Design the military system that exists in the current 2D game. Do not design the future 3D battlefield.

## Confirmed constraints

Land, naval, and air forces exist. The player can see armies on the 2D map and issue orders. Detailed force organization, equipment, commanders, training, logistics, and readiness are managed through menus. Battles are simulated.

## Work required

1. Define military branches and their strategic roles: land, navy, air, and any support branches that materially affect gameplay.
2. Design force hierarchy: individual units, formations, brigades/divisions/fleets/wings or alternative scale. Recommend a consistent level of abstraction that works on a world map.
3. Define manpower, recruitment pools, reserves, conscription, professional forces, training time, casualties, recovery, and demographic impact.
4. Design equipment categories and inventories. Distinguish stockpile, assigned equipment, operational equipment, damaged equipment, and production orders.
5. Define quality, age, maintenance, readiness, supply consumption, replacement, and upgrade paths.
6. Design commanders and staff: skill dimensions, experience, traits if useful, loyalty, political influence, and limits. Avoid a large RPG layer unless it serves strategy.
7. Design military doctrine and training concepts for land, sea, and air forces. Explain how doctrines affect organization, operational behavior, and resource use.
8. Define mobilization, reserve activation, demobilization, training cycles, and the costs or disruption caused by expanding the military rapidly.
9. Design bases, barracks, ports, airfields, depots, fortifications, and military infrastructure. Connect capacity to geography and logistics.
10. Explain military budgets: personnel, fuel, ammunition, maintenance, research, procurement, and operational costs.
11. Design AI force planning under budget, threat, geography, manpower, and political constraints.
12. Provide a country with a small professional force, a large conscript army, a strong navy, and a resource-constrained military as comparison cases.

## Required output

Force hierarchy; manpower and reserve model; equipment lifecycle; readiness model; commander/doctrine design; military infrastructure requirements; AI force-planning principles; balance and performance risks.

**Explicitly do not design first-person/third-person cameras, soldier controls, vehicle controls, 3D battle maps, 3D missions, 3D assets, or 3D implementation.** End with Prompt 18 next.

---

# PROMPT 18 OF 40 — 2D WARFARE, UNIT ORDERS, BATTLES, FRONTS, OCCUPATION, AND PEACE

Design how wars work on the strategic map.

## Confirmed constraints

Armies are visible on the 2D map. The player gives movement, attack, defense, retreat, and operational orders. Detailed force settings are in menus. Battles resolve through simulation. The later 3D battle idea is deferred.

## Work required

1. Define the lifecycle of conflict: tension, crisis, declaration or outbreak, mobilization, active operations, ceasefire, negotiation, peace agreement, occupation, withdrawal, and postwar recovery.
2. Design 2D unit movement, pathfinding constraints, terrain movement costs, roads/rail/ports, borders, naval access, air range, and control of territory.
3. Define order types and their scope: move, attack, defend, hold, retreat, reinforce, patrol, escort, blockade, transport, and support. Explain how orders interact with time speed and command delay if used.
4. Design front lines and operational zones without making the UI too cluttered. Explain how the player assigns objectives and how units choose local behavior.
5. Design battle resolution factors: numbers, equipment, quality, training, leadership, doctrine, terrain, weather, supply, morale, entrenchment, surprise, fatigue, intelligence, and operational coordination.
6. Explain uncertainty: the player may not know exact enemy strength, readiness, or plans. Distinguish known, estimated, and unknown information.
7. Design casualties, equipment losses, prisoners if modeled, retreat, surrender, encirclement, reinforcement, and recovery.
8. Design occupation and control. Military control, legal ownership, administration, resistance, infrastructure damage, and civilian impact must be distinct.
9. Design war aims and peace negotiation at the provisional/state-machine level: territorial transfer, independence, demilitarization, reparations, guarantees, regime-related demands if supported, and ceasefire lines. The legal territorial consequences (annexation, secession, recognition, state succession) are owned by Prompt 34.
10. Explain why a stronger army may lose an operation: poor supply, terrain, bad planning, overextension, low morale, or enemy adaptation.
11. Design war fatigue, public support, economic disruption, emergency budgets, and domestic political consequences.
12. Define AI war goals, escalation control, alliance coordination, and rational peace-seeking at the war level; operational and campaign-level AI planning is owned by Prompt 36. AI must not fight forever when objectives become unattainable.
13. Design edge cases: simultaneous fronts, disconnected territories, islands, capitulation of an ally, peace with one coalition member, accidental border incidents, and supply line severance.
14. Provide measurable test scenarios for tactical plausibility at the strategic abstraction level.

## Required output

War state machine; 2D order catalogue; battle model; information/uncertainty rules; occupation/peace rules; AI war behavior; edge cases and acceptance tests.

Do not add playable 3D battles to the current scope. End with Prompt 19 next.

---

# PROMPT 19 OF 40 — LOGISTICS, TRANSPORT NETWORKS, PORTS, RAILWAYS, AND STRATEGIC WATERWAYS

Design the physical movement of goods, people, and military supplies. Geography must matter.

## Confirmed concepts

Infrastructure and logistics matter. Strategic waterways, straits, canals, ports, and trade routes affect global trade and geopolitics. A country should not be able to move unlimited goods or armies instantly.

## Work required

1. Define transport modes: road, rail, maritime, river, air cargo, pipelines, and other modes only where they create distinct gameplay.
2. Design route graphs and capacity: throughput, travel time, congestion, maintenance, terrain, border procedures, port capacity, and transfer points.
3. Distinguish ownership/control of infrastructure, access rights, usage fees, damaged status, and foreign transit rights.
4. Design freight cost and time by resource weight/volume, perishability, distance, mode, terrain, security, insurance/risk, and political restrictions.
5. Design domestic distribution: mines and farms to factories, ports, cities, depots, and consumers.
6. Design military supply: depots, supply consumption, fuel, ammunition, food, spare parts, port/rail capacity, and supply bottlenecks. Overextended units should suffer understandable effects.
7. Define ports, canals, straits, chokepoints, and important maritime passages as transport infrastructure: physical navigability, capacity, and transit time. Political control, treaty access, tolls as leverage, and closure as a strategic act are owned by Prompt 25.
8. Design closure and blockade mechanics and their transport effects (rerouting, capacity loss, delivery times); the geopolitical decision to close, its costs and consequences, and alternative-corridor investment are owned by Prompt 25. Sabotage and piracy remain optional pending approval.
9. Define how landlocked countries access global trade and how neighbors may gain leverage through transit access.
10. Design construction and expansion of transport infrastructure, including costs, land constraints, environmental impacts, and long construction times.
11. Explain how logistics networks create strategic vulnerability without causing every small disruption to paralyze the whole world.
12. Define AI decisions to invest in routes, negotiate transit, diversify suppliers, build reserves, and protect shipping.
13. Provide scenarios: blocked strait, damaged bridge, rail congestion, port strike, canal toll change, landlocked-country dispute, and wartime supply collapse.

## Required output

Transport network model; capacity/flow rules; strategic-waterway model; military-supply design; investment and access rules; AI behavior; causal tests.

Do not invent exact geographic control data without scenario sources. End with Prompt 20 next.

---

# PROMPT 20 OF 40 — INFRASTRUCTURE, URBAN DEVELOPMENT, AUTOMATIC SITING, AND PROVINCIAL GOVERNANCE

Design how provinces and cities develop over time while allowing the player meaningful control.

## Confirmed constraints

The player may govern provinces directly or delegate to governors. Major buildings are chosen by type and province; the game selects the exact site. Ordinary neighborhoods and routine urban growth are automatic.

## Work required

1. Define infrastructure categories: roads, railways, ports, airports, electricity generation/transmission, water, sanitation, hospitals, schools, communications, storage, and public administration.
2. Distinguish construction, commissioning, operation, maintenance, upgrade, damage, repair, and decommissioning.
3. Design project lifecycle: proposal, budget allocation, material availability, labor availability, land/site selection, construction progress, delays, completion, and maintenance obligations.
4. Design automatic site selection with a transparent score/explanation based on terrain, resource access, transport, utilities, labor, environmental constraints, demand, and proximity to settlements.
5. Ensure the site selector does not place a factory on an unsuitable slope, a port away from navigable water, or a power station without necessary inputs. Define rejection reasons and alternative sites.
6. Design urban growth: housing demand, zoning/land use, road access, service coverage, density, affordability, congestion, and informal settlement risk if included.
7. Explain how city districts expand and how province/city zoom views visualize that growth. Avoid requiring manual placement of every home or shop.
8. Design governor delegation: province goals, budget ceilings, construction priorities, tax/service policy constraints, reporting cadence, and intervention by the central government.
9. Define governor competence, loyalty, local knowledge, corruption/mismanagement if included, and accountability. Keep it manageable rather than creating a full character-management game.
10. Design center–region tension: autonomy, fiscal transfers, local dissatisfaction, regional development gaps, and separatist pressures where appropriate.
11. Connect infrastructure to productivity, health, education, military movement, market access, migration, and resilience.
12. Design AI provincial administration using the same rules as the player. Explain how AI avoids overbuilding and how it chooses between competing needs.
13. Provide test scenarios: rapid urban growth, rural decline, industrial province expansion, infrastructure damage, governor neglect, and capital-region overconcentration.

## Required output

Infrastructure catalog; project lifecycle; automatic-siting rules; urban-growth model; governor/delegation model; regional-fiscal relationships; AI administration; acceptance criteria.

Do not add manual building-tile placement. End with Prompt 21 next.

---

# PROMPT 21 OF 40 — CLIMATE, WEATHER, NATURAL DISASTERS, WATER BASINS, AND ENVIRONMENT

Design environmental systems as persistent causes of economic, demographic, and political change.

## Work required

1. Define climate zones and long-term climate variables using real-world geography as a starting point. Distinguish climate averages from daily/seasonal weather.
2. Design seasons, temperature, precipitation, snow, storms, drought, heat waves, floods, wildfires, and other relevant hazards at an appropriate abstraction.
3. Explain how weather and climate affect agriculture, energy demand, transport, construction, health, military movement, and infrastructure wear.
4. Design river basins, upstream/downstream dependencies, lakes, reservoirs, groundwater, aquifers, and water allocation.
5. Define pollution and environmental quality where they create meaningful consequences: air, water, soil, industrial waste, forest loss, and ecosystem degradation.
6. Model renewable resource limits and environmental recovery. Avoid an environment system where every country can pollute indefinitely or where every action causes instant collapse.
7. Design natural-disaster effects by exposure, vulnerability, preparedness, infrastructure quality, and response capacity. The same storm should not cause identical damage everywhere.
8. Design disaster response: early warning, evacuation, emergency services, relief imports, public spending, reconstruction, and international assistance.
9. Design environmental policy tools: standards, conservation, water management, emission controls, protected areas, adaptation investment, and trade-offs with industry and employment.
10. Explain long-term environmental feedbacks and when climate shifts should be gradual versus event-driven.
11. Connect shared water basins to diplomacy, treaty obligations, upstream infrastructure, resource disputes, and regional cooperation.
12. Provide scenarios: severe drought, flood across borders, heat wave and power shortage, upstream dam dispute, wildfire, and gradual soil degradation.

## Required output

Climate/weather distinction; hazard model; water-basin model; environmental policy; disaster response; AI adaptation; causal tests; open decisions.

End with Prompt 22 next.

---

# PROMPT 22 OF 40 — TECHNOLOGY, RESEARCH, EDUCATION, INNOVATION, AND DIFFUSION

Design national technological development as a long-term system connected to education, industry, and military capability.

## Work required

1. Define technology domains: agriculture, industry, materials, energy, transport, medicine, education, communications, public administration, and military fields.
2. Design a technology tree or alternative progression model. Explain whether technologies are discrete unlocks, continuous capability levels, or a hybrid.
3. Distinguish research capacity, education/skills, industrial capability, adoption, diffusion, and practical productivity. Research completion must not automatically create nationwide capability overnight.
4. Design research funding, universities/labs as public institutions if included, skilled labor, knowledge networks, infrastructure, and institutional stability.
5. Define how countries acquire technology: domestic research, licensing/treaties, imports of machinery, education, imitation, or other channels. Espionage should remain a proposal unless separately approved.
6. Design technology diffusion between countries and the limits of diffusion: expertise, equipment, capital, institutions, and political restrictions.
7. Explain how technology affects production efficiency, resource substitution, energy demand, medicine, education, military equipment, logistics, and environmental impact.
8. Avoid runaway technology snowballing. Consider research costs, diminishing returns, skill shortages, maintenance, implementation lag, and the possibility that a leading country can lose its advantage.
9. Design AI research priorities based on national strengths, threats, economic need, political ideology, and long-term goals.
10. Provide examples of a small country specializing in one domain, a resource-rich country that underinvests in skills, and a large industrial country with inefficient institutions.
11. Define technology data for different starting scenarios without inventing unsupported historical capabilities.
12. Design technology dashboards and explanations that show what is researched, adopted, available, and actually used.

## Required output

Technology-domain taxonomy; progression model options; research/adoption/diffusion distinctions; AI priorities; balance risks; scenario tests; approval questions.

End with Prompt 23 next.

---

# PROMPT 23 OF 40 — AI COUNTRY ARCHITECTURE, PERSONALITIES, GOALS, PLANNING, AND STRATEGIC MEMORY

Design the autonomous AI system that makes every country behave like a meaningful actor.

## Confirmed constraints

All countries must be active and meaningfully simulated, with performance optimization rather than fake inactivity. AI countries make independent economic, political, diplomatic, and military decisions; they pursue long-term goals; world events are not player-centered.

## Work required

1. Define the AI decision hierarchy: strategic goals, national policy, medium-term plans, tactical decisions, and immediate reactions.
2. Design country personality/behavior dimensions without using simplistic fixed labels as destiny. Possible dimensions include risk tolerance, trade openness, territorial ambition, institutional conservatism, alliance preference, military posture, and domestic priorities.
3. Explain how personalities differ from state interests and constraints. A country may want something it cannot afford or achieve.
4. Design long-term goals and goal switching. Goals may include food security, industrialization, regional influence, territorial claims, debt reduction, military modernization, or regime survival.
5. Design planning under uncertainty: estimates, confidence, incomplete information, alternative plans, and revision after events.
6. Design the memory data model: treaties, betrayals, wars, aid, trade, grievances, promises, and major events, with relevance decay so ancient low-impact actions do not dominate forever. The player-facing explanation of memory weighting is owned by Prompt 37.
7. Design AI economic decisions: production, imports, exports, reserves, budgets, industrial investment, taxes, and crisis management.
8. Design AI political decisions: electoral strategy where applicable, coalition stability, policy adaptation, institutional survival, and public reaction.
9. Design AI diplomatic decisions: alliance building, neutrality, balancing, negotiation, reputation, organizations, and transit access.
10. Design AI military decisions: threat assessment, force composition, readiness, deterrence, war aims, operations, and peace acceptance.
11. Design AI responses to crises and chain reactions. AI must understand the causal pressure it faces rather than simply react to an event label.
12. Define how AI countries learn from outcomes without becoming omniscient or adapting instantly to everything.
13. Design fairness rules: AI and player operate under the same economic, political, geographic, and military rules. Any information difference must be explained through intelligence/visibility rather than hidden bonuses.
14. Design performance strategy at the conceptual level for many simultaneous country agents: planning cadence, shared calculations, event-driven updates, prioritization without dropping countries, and scalable decision complexity.
15. Define the debugging and explainability data hooks this AI must emit (decision factors, alternatives considered); the player-facing explanation model is owned by Prompt 37.
16. Provide AI behavior tests for peace-loving states, ambitious states, vulnerable small states, resource exporters, democracies with coalition governments, and authoritarian systems.

## Required output

AI architecture; country behavior model; goal planner; memory design; AI decision domains; fairness principles; performance strategy; explainability; benchmark scenarios and open decisions.

Do not use hidden cheats to make AI appear clever. End with Prompt 24 next.

---

# PROMPT 24 OF 40 — CAUSAL EVENT ENGINE, GLOBAL CRISES, NEWS, AND WORLD HISTORY ARCHIVE

Design events as consequences of world state, not an arbitrary collection of pop-up scripts.

## Confirmed concepts

Global crises can form causal chains. Important events appear as notifications; all relevant events are recorded in a comprehensive archive. The player should be able to inspect world history.

## Work required

1. Distinguish state changes, scheduled events, random events, conditional events, and emergent events. Explain which categories are appropriate and how to prevent arbitrary scripted history.
2. Design the event-cause model. A drought should alter yields; altered yields affect food availability; availability affects prices; prices affect household budgets; hardship can affect protests and politics. Each transition must be supported by system state.
3. Design event severity, scope, duration, affected entities, confidence, causes, and consequences.
4. Define event propagation. Explain how to avoid infinite chains, repeated duplicate alerts, and implausibly rapid global cascades.
5. Design event interruption and player response opportunities. Not every event needs a decision; some are informational, some require a policy response, and some are consequences that cannot be prevented.
6. Design news generation. Separate verified in-game facts, AI interpretation, rumors/intelligence reports, and uncertain estimates. Do not let generated prose invent facts that are not in simulation state.
7. Design the global event archive: time, location, actors, event category, cause, outcome, source/confidence, related events, and filters.
8. Design searchable timelines by country, province, resource, war, government, organization, and topic.
9. Design historical map comparison: borders, political control, alliances, population, markets, and other measurable variables at past dates.
10. Explain how the player can trace an event backward to its causes and forward to its consequences.
11. Include international crises such as drought, food shock, financial crisis, war escalation, refugee movement, water dispute, blocked strait, pandemic, and organizational sanctions as causal examples.
12. Design event prioritization so frequent small changes do not drown out major developments.
13. Define save/load persistence for event history and causal links.
14. Boundary: this prompt owns the event engine mechanics (detection, propagation, notification, archive); diplomatic crisis dynamics are owned by Prompt 35 and steady-state relations by Prompt 15.

## Required output

Event ontology; causal-chain rules; event lifecycle; news reliability model; archive schema; timeline/map-history interactions; test chains; acceptance criteria.

End with Prompt 25 next.

---

# PROMPT 25 OF 40 — STRATEGIC WATERWAYS, GLOBAL TRADE NETWORKS, AND GEOPOLITICAL CHOKEPOINTS

This prompt deepens the confirmed idea that straits, canals, ports, and routes are strategic assets. Do not merely repeat the logistics prompt; define their geopolitical power.

## Work required

1. Identify categories of chokepoints: narrow straits, canals, major ports, land corridors, mountain passes, river routes, pipelines, and undersea or communications routes only if the game models them.
2. Define why each route matters: percentage or qualitative share of trade, substitutability, travel-time advantage, capacity, resource specialization, and regional dependency. Avoid inventing specific real-world shares without reliable scenario data.
3. Distinguish the state that owns the territory, the state that operates infrastructure, the state that controls passage, and the state that depends on passage.
4. Design access rights, tolls, transit treaties, neutrality guarantees, inspection rules, and emergency closure authority.
5. Design disruption states: congestion, accident, closure, blockade, conflict, infrastructure damage, political restrictions, and reopening.
6. Explain the effects on global and domestic prices, delivery times, insurance/risk costs if modeled, military movement, fuel availability, and diplomatic pressure.
7. Design route substitution and adaptation: rerouting, alternative ports, rail corridors, pipelines, stockpiles, and long-term infrastructure projects.
8. Design AI behavior for countries that control or depend on a chokepoint. They must consider revenue, reputation, retaliation, legal obligations, and strategic leverage.
9. Prevent exploit patterns such as one small state being able to halt all global trade at zero cost or a route closure having no consequences because the market teleports goods.
10. Connect chokepoints with international organizations, dispute settlement, reputation, naval power, and war/peace systems.
11. Provide several examples: a neutral transit state, a canal operator, a landlocked importer, a naval blockade, and a long-term alternative corridor investment.
12. Boundary: this prompt owns the geopolitical power of chokepoints (leverage, control and dependency behavior, closure as a strategic act); the underlying transport mechanics are owned by Prompt 19.

## Required output

Chokepoint strategic model; legal/control states; economic impact model; AI control/dependency behavior; exploit protections; scenario tests and unresolved decisions.

End with Prompt 26 next.

---

# PROMPT 26 OF 40 — INFORMATION, INTELLIGENCE, ESPIONAGE PROPOSALS, AND PLAYER KNOWLEDGE

Design what the player knows about the world and how information quality affects decisions. Keep advanced espionage as a proposed feature until approved.

## Work required

1. Distinguish objective simulation state from what the player, their government, and foreign governments know.
2. Design public information: official statistics, published budgets, market prices, treaties, visible armies, election results, and international announcements.
3. Design uncertain information: estimated troop strength, hidden stockpiles, secret negotiations, concealed crises, and unreported economic weaknesses only where justified.
4. Define information freshness, reliability, confidence, source, and delay. The UI must not display estimates as facts.
5. Propose intelligence capabilities such as diplomatic reporting, military reconnaissance, economic analysis, and counterintelligence. Mark covert operations, sabotage, and technology theft as optional and ask for approval before treating them as required.
6. Design how intelligence affects AI and player decisions without revealing omniscient information by default.
7. Design misinformation and false reports only if they can be made legible and fair; avoid random deceptive UI that frustrates the player.
8. Explain how open-source/public intelligence can be used to compare countries and identify trends.
9. Connect information to diplomacy, war, markets, events, and reputation.
10. Provide scenarios where the player makes a decision with incomplete information and later learns what was accurate.

## Required output

Knowledge/visibility model; intelligence options; reliability/confidence framework; UI consequences; optional-feature list; grouped approval questions.

Do not implement espionage or covert action merely because it is proposed here. End with Prompt 27 next.

---

# PROMPT 27 OF 40 — INTERFACE, PLAYER WORKFLOWS, MAP INTERACTION, CHARTS, AND ACCESSIBILITY

Design the interface for a game with many complex systems. Prioritize clarity, navigation, and causal explanation.

## Work required

1. Define the top-level interface layout and how the map remains central without hiding vital controls.
2. Design country overview, province view, city view, market pages, budget, politics, parliament, diplomacy, military, logistics, technology, and event archive navigation.
3. Define contextual panels: selecting a country, province, city, unit, trade route, treaty, market resource, or event should reveal relevant data and actions.
4. Design world overlays and filters, including priority and mutual-exclusion rules where too many layers would make the map unreadable.
5. Design market chart pages with OHLC/candlesticks, volume, time ranges, current price, high/low, change, trade history, and domestic/global comparison. Charts must use actual simulation data.
6. Design country comparison tools: side-by-side metrics, historical charts, rankings, and the ability to inspect why a metric changed.
7. Design news notifications and archive. Notifications need priority, category, affected entity, short consequence, and link to the underlying system state.
8. Design alert fatigue controls: filters, pinning, digest summaries, mute options, and critical event exceptions.
9. Design the task/decision inbox for actions awaiting the player's choice: treaty offer, bill vote where relevant, budget warning, crisis response, or command confirmation.
10. Design accessibility: color-safe political maps, scalable text, icon labels, keyboard navigation, configurable density, readable charts, and clear status language.
11. Design the pause/speed controls and explain automatic-pause settings.
12. Define UI consistency rules: names, units, number formatting, dates, price currencies, colors, and uncertainty markers.
13. Define performance and usability goals without inventing untested metrics.
14. Provide sample workflows: negotiate an oil contract, respond to a food crisis, build a power plant, form a coalition, move an army, compare countries, and inspect a historical crisis chain.
15. Design audio feedback: notification sounds by alert tier, ambient and music direction at design level, volume and accessibility controls.
16. Design tutorial/onboarding interface elements (tips, guided flows, progressive disclosure) in coordination with Prompt 02.

## Required output

Information architecture; screen/workflow catalogue; component behavior definitions; chart and map interaction specification; accessibility requirements; sample user flows; usability tests. Audio feedback direction and tutorial interface elements are included in the output.

Do not design 3D battle UI. End with Prompt 28 next.

---

# PROMPT 28 OF 40 — SAVE/LOAD, CAMPAIGN CONTINUITY, PERFORMANCE, AND TECHNICAL ARCHITECTURE OPTIONS

Design the technical foundations at an architecture level, without creating a codebase or choosing a stack prematurely.

## Work required

1. Define the conceptual modules and boundaries: world/map data, scenario loader, simulation clock, country model, economy, markets, politics, diplomacy, military, AI, events, UI, persistence, and analytics.
2. Explain which module owns authoritative state and which modules merely read or display it. Prevent UI panels and charts from becoming duplicate sources of truth.
3. Design save/load requirements: world date, all countries, provinces, inventories, contracts, political institutions, military units, AI plans/memory, event archive, random seeds where appropriate, and version metadata.
4. Define save compatibility and migration strategy. A new game version should not silently corrupt old saves.
5. Design deterministic/reproducible simulation where possible, especially for bug reports and balance tests. State where nondeterminism may be acceptable.
6. Define autosave, manual saves, backup policy, crash recovery, and save validation.
7. Design performance budgets conceptually: rendering, map interactions, simulation updates, AI planning, chart history, event archive, and save/load.
8. Explain how to simulate every country in detail while maintaining performance. Consider shared calculations, scheduled updates, spatial indexing, event-driven work, caching, and bounded planning horizons—but do not silently reduce the fidelity of distant countries.
9. First obtain the user's target platform, OS support, and minimum-hardware budget, then compare engine and technology options against the needs: detailed 2D map, high zoom, large datasets, charts, UI complexity, simulation speed, test automation, save system, and potential future expansion.
10. Do not assume a future 3D mode requires a 3D engine now. Discuss compatibility at a high level only and keep 3D implementation deferred.
11. Design data provenance/versioning for geography, historical scenarios, economic baselines, and resource data.
12. Identify security, modding, localization, and platform considerations as open scope questions rather than adding them automatically.
13. Define observability: simulation logs, performance counters, AI decision explanations, economic reconciliation reports, and save validation reports.
14. Define the frame-time budget that gates city-zoom street-level detail (from Prompt 04).

## Required output

Architecture map; module responsibilities; authoritative-state rules; persistence specification; performance strategy; technology evaluation criteria; data pipeline considerations; risk register; unresolved stack decisions.

Do not install tools or create project files. End with Prompt 29 next.

---

# PROMPT 29 OF 40 — BALANCE, ECONOMIC ANTI-SNOWBALL, SIMULATION VALIDATION, AND LONG-RUN TESTING

Design how the game proves that its world remains plausible and playable over decades or centuries.

## Work required

1. Define the difference between correctness, plausibility, balance, and fun. A simulation can be internally consistent and still produce boring or unstable outcomes.
2. Design a long-run test matrix across different starting dates, regions, country sizes, government types, resource endowments, and development levels.
3. Deeply analyze economic snowball risks: compounding capital, market dominance, resource monopolies, population concentration, technology gaps, military conquest, debt spirals, and network effects.
4. For each reinforcing loop, identify balancing mechanisms that arise from the simulation itself. Avoid artificial catch-up bonuses unless explicitly approved.
5. Test the opposite failure: universal decline, persistent poverty, inflation spirals, resource exhaustion, repeated revolutions, or constant war.
6. Define market validation: prices should respond to meaningful supply/demand changes, remain stable under small noise, and react strongly enough to major disruptions.
7. Define demographic validation: population trajectories should not explode or collapse without causal conditions.
8. Define political validation: elections, coalitions, protests, coups, and revolutions should occur at plausible rates and have understandable causes. Avoid both permanent stability and nonstop chaos.
9. Define AI validation: countries should pursue coherent goals, honor constraints, negotiate, adapt, and avoid obviously irrational loops.
10. Define military validation: outcomes should reflect multiple factors; logistics, terrain, training, and technology must matter without any one factor becoming an absolute trump card.
11. Design sensitivity tests: change one input such as oil supply, interest rate, tax rate, crop yield, or transport capacity and inspect the resulting causal chain.
12. Design emergent-crisis tests: drought chain, financial crisis, chokepoint closure, alliance escalation, refugee crisis, and industrial input shortage.
13. Define acceptance thresholds as ranges or qualitative tests where exact numbers are not yet known. Identify which metrics need empirical calibration.
14. Design a “world health” report that detects degenerate outcomes without forcing countries into a predetermined distribution.
15. Define human review of simulation runs. The game should explain abnormal results rather than merely output a pass/fail flag.
16. Scope note: this prompt establishes the validation methodology and applies it to systems designed in Prompts 01-28; long-run validation of systems designed in Prompts 30-38 (currency, microstructure, households, electoral, secession, crises, campaigns, AI coordination) is scheduled as WBS work after those designs complete (see Prompt 40).

## Required output

Balance philosophy; causal-loop register; long-run test matrix; anti-snowball validation plan; AI/military/political/economic test suites; measurable metrics; calibration risks; open decisions.

Do not claim balance is solved by a single formula. End with Prompt 30 next.

---

# PROMPT 30 OF 40 — CURRENCY, CENTRAL BANKING, FOREIGN EXCHANGE, AND FINANCIAL SYSTEM

This prompt deepens the monetary side of the economy. Do not simply repeat the macroeconomy overview. Design the institutions, accounts, and transmission mechanisms through which money, credit, exchange rates, and financial confidence influence the real economy.

## Confirmed context

Countries may have their own currencies. Inflation, currency devaluation, exchange rates, reserves, budgets, debt, trade, and domestic/global markets are approved concepts. The exact monetary institutions vary by scenario and government structure and remain to be designed.

## Work required

1. Define which entities issue money or manage monetary policy in different country types. Distinguish a central bank, treasury, commercial banking sector, currency board, monetary union, fixed exchange-rate regime, and informal or foreign-currency use where relevant. Do not assume every country has the same institutional arrangement.
2. Define the money model. Decide whether the game needs only a simplified monetary aggregate or distinct cash, deposits, credit, reserves, and government liabilities. Recommend the smallest model that produces meaningful consequences.
3. Distinguish the government's treasury from central-bank reserves, foreign-exchange reserves, household savings, bank liquidity, and physical stockpiles of goods. Never treat these as interchangeable.
4. Design exchange-rate regimes: floating, managed float, peg, currency board, monetary union, and use of another country's currency. Explain what each regime can and cannot do during a crisis.
5. Define the drivers of exchange rates: trade balance, capital flows if modeled, inflation differentials, interest rates, productivity, political stability, debt confidence, reserve coverage, and external shocks. Avoid a single simplistic formula that makes currencies move only because of trade deficits.
6. Design the transmission from monetary policy to domestic borrowing costs, consumption, investment, employment, inflation, imports, exports, and government debt service. Include delays and imperfect effects.
7. Explain how monetary policy differs under different political systems and central-bank independence arrangements. A government may pressure the monetary authority, but institutional structure should matter.
8. Define foreign-currency obligations and currency mismatch. A government or importer that owes debt in a foreign currency may face a different risk from one whose obligations are in its own currency.
9. Design currency crises: reserve depletion, speculative pressure if modeled, loss of confidence, emergency controls, devaluation, restructuring, default, and recovery. Do not make crises inevitable for every country with a deficit.
10. Design financial institutions only to the level needed for gameplay. If banks are included, specify deposits, lending, credit allocation, liquidity, bad loans, and systemic risk. If a full banking simulation is too large, propose an aggregate credit system instead. Do not add individual private banks as simulated companies by default.
11. Define payment settlement for international contracts: currency chosen, conversion rate at signing and delivery, payment timing, escrow/guarantees only if useful, default, and disputes.
12. Explain how a monetary union or shared currency affects member sovereignty, fiscal coordination, trade, and crisis response.
13. Design UI indicators: inflation, policy rate, exchange rate, reserve adequacy, debt currency composition, money/credit conditions, and confidence. Explain which are observed facts and which are estimates.
14. Provide stress tests: sudden export collapse, foreign-currency debt shock, central-bank credibility loss, fixed-peg pressure, high inflation, deflation, and recovery after stabilization.
15. Define gold's monetary role (reserve asset, specie backing where the regime requires it) consistently with the resource catalog from Prompt 8.

## Required output

A monetary architecture; institutional variants; currency regime model; policy transmission map; currency crisis lifecycle; financial-depth recommendation; contract settlement rules; dashboard design; test scenarios; unresolved decisions.

End with Prompt 31 next. Do not code.

---

# PROMPT 31 OF 40 — MARKET MICROSTRUCTURE, PRICE FORMATION, INVENTORY ACCOUNTING, AND CHART INTEGRITY

This prompt focuses narrowly on ensuring that the game's markets and trading charts represent an internally consistent economy. It is not enough to display a line that moves up and down. Every displayed price and volume must be explainable from the simulation. The market architecture from Prompt 12 is input; this prompt owns clearing mechanics, OHLC computation, and chart integrity.

## Confirmed context

Global reference markets and country-specific domestic markets exist for resources. The player negotiates bilateral deals. Price charts should include candlesticks, volume, price history, percentage movement, and selectable time ranges where meaningful.

## Work required

1. Define the market's unit of analysis: commodity/resource grade, geographic market, currency, time interval, and delivery basis. Explain how iron ore, refined steel, crude oil, refined fuel, grain, and processed food differ.
2. Define the relationship among quoted price, reference price, actual transaction price, contract price, domestic wholesale price, and consumer price. Prevent the UI from showing these as if they were identical.
3. Design the price discovery process at a conceptual level. Account for offers, bids, executed trades, unmet demand, excess supply, inventory changes, market access, concentration, and the size of each transaction.
4. Decide whether markets are continuous, periodic clearing, or hybrid. Explain how this fits the continuous world clock and performance constraints.
5. Define how AI countries submit demand and supply intentions. Countries should not automatically sell all available resources or buy unlimited quantities; they must consider reserve targets, production inputs, domestic needs, budget, and risk.
6. Design market depth and concentration. A major producer should matter more than a tiny producer, but no state should have arbitrary power over every price unless the simulated market structure justifies it.
7. Define how bilateral contracts influence observed market statistics. A long-term contract may be recorded separately from spot trades while still affecting expected supply and demand.
8. Define how to calculate OHLC candles from actual price observations. Specify what happens when there are no trades during an interval, only one trade, or highly sparse activity.
9. Define volume accurately. Distinguish executed physical quantity from notional contract value, canceled orders, proposed offers, and goods delivered. Do not count unsigned negotiations as completed trade volume.
10. Define candle aggregation for different timeframes: short intervals, daily, monthly, yearly, and multi-decade views. Ensure that aggregation preserves correct open, high, low, close, and total volume semantics.
11. Define price indexes and inflation-adjusted comparisons. Users must be able to distinguish nominal price growth from real price change.
12. Design historical market data retention and compression. Fine-grained recent history may be stored in more detail while older history is aggregated, but the chart must disclose its resolution.
13. Design domestic price differences caused by internal transport, taxes, local scarcity, market segmentation, border access, and regional distribution.
14. Design market integrity protections: no duplicated goods, no negative inventory, no impossible deliveries, no money creation through circular trade, no arbitrage exploit caused by inconsistent exchange rates, and no fake chart data.
15. Provide reconciliation tests that compare the market ledger, national inventory, production/consumption ledgers, contract delivery records, and national accounts.

## Required output

Market-clearing proposal; transaction taxonomy; inventory/accounting rules; chart computation rules; time aggregation; market concentration model; domestic price model; reconciliation checks; exploit tests; unresolved decisions.

End with Prompt 32 next. No implementation.

---

# PROMPT 32 OF 40 — HOUSEHOLD ECONOMY, LIVING STANDARDS, INEQUALITY, WELFARE, AND PUBLIC SERVICES

Design how national economic performance reaches ordinary people. GDP or national treasury balance alone must not determine whether a society is thriving.

## Work required

1. Define households or household aggregates by income, employment, location, family/age structure, and other useful groups. Avoid simulating every individual person.
2. Define household income sources: wages, self-employment at aggregate level, pensions, transfers, and other appropriate categories. Do not create a private-company simulation to represent every employer.
3. Define household expenditure categories: food, housing, energy, transport, healthcare, education, and other essentials. Distinguish necessities from discretionary consumption where useful.
4. Design the relationship among wages, productivity, unemployment, inflation, taxes, transfers, housing supply, and household purchasing power.
5. Define living standards as a set of indicators: real income, food affordability, housing access, healthcare access, education, employment security, public safety, and infrastructure availability. Do not collapse these into a single score.
6. Design inequality at an aggregate level. Distinguish income inequality, wealth inequality, regional disparities, urban/rural differences, and unequal access to services.
7. Design welfare programs: unemployment support, pensions, healthcare, education support, food assistance, housing support, and emergency relief. Explain funding requirements and targeting trade-offs.
8. Define public services as capacity-limited systems. A budget allocation does not instantly produce doctors, teachers, hospitals, classrooms, or service quality.
9. Connect household hardship to political preferences, protests, migration, fertility, labor participation, and social stability. Avoid direct one-to-one rules such as “inflation automatically causes revolution.”
10. Design long-term trade-offs: aging populations and pension costs, urbanization and housing pressure, migration and labor availability, wage growth and competitiveness, and welfare spending and fiscal sustainability.
11. Ensure that national wealth can rise while some groups experience decline, and that poorer countries can improve living standards without instantly becoming wealthy.
12. Define dashboards for household well-being and regional disparities, with clear explanations of data and uncertainty.
13. Provide test cases: inflation with wage lag, rapid growth with unequal gains, pension pressure, rural service decline, unemployment shock, and well-targeted welfare reform.

## Required output

Household-sector model; living-standard indicators; inequality model; welfare/service capacity; political and demographic feedbacks; dashboard design; test cases and open decisions.

End with Prompt 33 next.

---

# PROMPT 33 OF 40 — ELECTORAL RULES, VOTER BEHAVIOR, PARTY COMPETITION, AND POLITICAL REPRESENTATION

Deepen the election system so that parties, votes, seats, coalitions, and public preferences behave consistently across different countries and historical eras. The electoral institution shell from Prompt 13 is input; this prompt owns vote-to-seat conversion, voter behavior, campaigns, and coalition arithmetic.

## Work required

1. Define the relationship between eligible population, registration, turnout, votes cast, invalid ballots, party/candidate vote share, district results, and national seat distribution.
2. Compare electoral systems: proportional representation, single-member districts, ranked/preference systems, mixed systems, indirect election, controlled elections, and non-electoral succession where relevant. Do not force every country into a modern democracy model.
3. Explain how constituency geography affects representation. A party may be nationally popular but poorly distributed across districts, or vice versa.
4. Design voter groups and issue preferences at an aggregate level. Possible influences include age, occupation, region, income, urban/rural residence, education, religion/identity only if supported by scenario data and handled neutrally, and policy interests. Avoid stereotyping groups as having fixed political behavior.
5. Define how voters evaluate government performance: prices, employment, security, services, corruption/mismanagement if included, war outcomes, promises, and local conditions.
6. Design party ideology as multiple policy dimensions rather than a single left-right number. Define how a party's platform may shift over time.
7. Design campaign behavior: messaging priorities, candidate selection, coalition commitments, regional campaigning, public debates if included, and resource limits.
8. Explain how media and information availability influence elections without requiring a full media-company simulation.
9. Design coalition formation and collapse: seat arithmetic, policy distance, ministerial allocation, confidence agreements, shared goals, and internal faction disputes.
10. Define election legitimacy, disputed results, boycotts, turnout collapse, and noncompetitive systems where appropriate.
11. Explain how election outcomes can change budgets, foreign policy, treaty positions, and domestic reforms while preserving state continuity.
12. Design AI political competition: parties respond to voters and events but do not have perfect foresight or instantly change all policies for popularity.
13. Provide election test scenarios: fragmented parliament, plurality winner without majority, coalition collapse, regional party surge, wartime election, and transition toward more competitive politics.

## Required output

Electoral-system catalogue; vote-to-seat process; voter/party model; campaign and coalition rules; legitimacy model; AI election behavior; edge cases and test scenarios.

Do not impose a universal real-world political judgment or ideological ranking. End with Prompt 34 next.

---

# PROMPT 34 OF 40 — TERRITORIAL CLAIMS, SECESSION, RECOGNITION, ANNEXATION, AND STATE SUCCESSION

Design the legal and political lifecycle of territory and statehood. Border changes are central to the open-ended world, so this system must be precise.

## Work required

1. Define the distinct concepts of territory, recognized sovereignty, administrative ownership, military occupation, disputed control, territorial claim, self-government, dependency, and independence.
2. Design how a province or group of provinces can seek autonomy, independence, union with another country, or separation into a new state.
3. Define potential causes of separatism: regional identity where represented in scenario data, economic grievances, political exclusion, geography, external support, institutional arrangements, and security conditions. Do not make any one factor sufficient on its own.
4. Design referendums, negotiations, unilateral declarations, constitutional procedures, armed conflict, and international mediation as alternative pathways. The player and AI should face political consequences for each path.
5. Define the recognition process: which countries recognize a new state, whether recognition is individual or organization-based, and how partial recognition affects diplomacy and trade.
6. Design consequences for borders, citizenship, public debt, military units, state assets, natural resources, infrastructure, treaties, passports/legal status if represented, and international organization membership.
7. Explain how enclaves, exclaves, divided territories, shared capitals, disputed cities, islands, and non-contiguous territories are represented.
8. Design annexation and unification. Distinguish voluntary union, negotiated merger, federation, confederation, conquest, occupation, and forced annexation.
9. Define state succession: which treaties, debts, contracts, and international obligations carry over to successor states, and which require renegotiation.
10. Design post-conflict reintegration, autonomy guarantees, power-sharing, reparations, and border commissions where appropriate.
11. Ensure the player can lose sovereignty or see their state dissolved, consistent with terminal defeat, while the global simulation continues for other countries.
12. Provide scenarios: peaceful independence, disputed secession, negotiated unification, partial occupation, partition after war, and recognition dispute.

## Required output

Territorial/legal state model; secession lifecycle; recognition framework; succession rules; border-change consequences; AI decision factors; test scenarios; open questions.

End with Prompt 35 next.

---

# PROMPT 35 OF 40 — DIPLOMATIC CRISES, ESCALATION, DETERRENCE, MEDIATION, AND CONFLICT PREVENTION

Design the gray zone between ordinary diplomacy and full war. Countries should have alternatives to immediate war, but escalation must remain possible.

## Work required

1. Define crisis stages: disagreement, protest, demand, diplomatic pressure, mobilization, incident, ultimatum, limited action, war, ceasefire, and settlement. The stages need not always occur in a fixed sequence.
2. Design threat perception and credibility. A state may issue a threat, but other countries evaluate capability, resolve, domestic constraints, alliances, and prior behavior.
3. Define deterrence and reassurance. Military capability may discourage aggression, but deployments can also increase tension if perceived as threatening.
4. Design crisis communication: private messages, public statements, envoys, hotlines if appropriate, guarantees, and face-saving concessions.
5. Design mediation by third countries or international organizations, including incentives and limitations.
6. Explain how alliances can deter war, encourage risk-taking, or create escalation through obligations and misperception.
7. Design mobilization and readiness signals. A country can prepare defensively without automatically declaring war.
8. Define limited incidents, border clashes, maritime incidents, airspace violations, and accidental escalation only if they can be represented clearly.
9. Design de-escalation paths: withdrawal, monitoring, arbitration, temporary access agreements, demilitarized areas, compensation, and revised treaty terms.
10. Explain how domestic politics affects crisis decisions: leaders may face parliamentary opposition, public pressure, coalition disagreement, or military influence.
11. Ensure AI actors can back down when costs are too high, but do not make every crisis resolve peacefully. Outcomes should follow interests, incentives, and uncertainty.
12. Provide scenarios: two states contest a river, a strait closure causes a crisis, an alliance guarantee is tested, border forces mobilize, and mediation succeeds or fails.

## Required output

Crisis state model; escalation/de-escalation mechanics; deterrence design; mediation rules; AI crisis decision process; interaction with organizations and military; acceptance scenarios.

End with Prompt 36 next.

---

# PROMPT 36 OF 40 — MILITARY CAMPAIGNS, OPERATIONAL PLANNING, COMMAND FRICTION, AND THEATER MANAGEMENT

Deepen the 2D military layer from individual army orders to coherent campaigns. Do not design the deferred 3D battlefield. Unit-level orders, battles, and occupation are owned by Prompt 18; this prompt owns campaign-level planning, theaters, command friction, and subordinate commander AI.

## Work required

1. Define the scale of a unit and campaign. Explain what the player directly orders and what subordinate AI commanders handle.
2. Design theaters/regions, fronts, objectives, staging areas, reserves, strategic routes, and command zones.
3. Define operational plans: concentration, advance, defense in depth, reserve use, withdrawal, encirclement risk, amphibious logistics only if supported, and air/naval support.
4. Design command capacity and friction. Large or dispersed forces may be harder to coordinate; orders may take time or be imperfectly executed when communications and command structures are weak.
5. Define commander traits and command quality without allowing a single high-stat commander to guarantee victory.
6. Design operational intelligence: estimated enemy positions, supply, readiness, and intentions. Separate known facts from uncertain reports.
7. Define how players set priorities and constraints for an AI-controlled formation: hold ground, conserve manpower, protect infrastructure, capture objective, avoid civilian damage if modeled, or withdraw when losses exceed limits.
8. Design joint operations at the strategic abstraction: land forces supported by air/naval forces, convoy protection, interdiction, reconnaissance, and supply coordination.
9. Define campaign success beyond territory: destroy enemy capacity, secure a corridor, relieve a siege, protect a capital, force negotiation, or preserve the army.
10. Explain how command friction, fatigue, supply, weather, terrain, and morale change over a long campaign.
11. Design AI military planning and counterplanning. The AI must respond to threats and opportunities, but remain subject to the same information, supply, and command constraints as the player.
12. Provide operational test cases: defensive retreat, overextended advance, reserve counterattack, supply corridor cut, multi-front war, and alliance coordination failure.

## Required output

Campaign/theater model; operational order hierarchy; command-friction rules; AI commander behavior; objective types; information model; integration tests.

Explicitly exclude playable 3D combat. End with Prompt 37 next.

---

# PROMPT 37 OF 40 — AI EXPLAINABILITY, FAIRNESS, STRATEGIC EVALUATION, AND MULTI-COUNTRY COORDINATION

Design how the player can understand AI behavior and how AI countries coordinate or compete without relying on hidden cheats. AI architecture, goals, and memory storage are owned by Prompt 23; this prompt owns explanation presentation, the fairness contract, coordination, and pathology diagnostics.

## Work required

1. Define explainability levels: why a country chose a goal, why it rejected a proposal, why it changed a budget, why it mobilized, why it declared or avoided war, and why it accepted a peace offer.
2. Design action explanations that cite the actual in-game factors used: supply, budget, threat, public opinion, treaty obligation, market price, resource shortage, or strategic goal.
3. Distinguish an explanation from a full disclosure of secret information. The player can know the apparent rationale without seeing an AI's hidden intelligence unless revealed through gameplay.
4. Design AI fairness rules: same economic and logistical rules, same political constraints, no magical resources, no omniscient map knowledge, and no unexplained difficulty bonuses.
5. Define strategic evaluation under uncertainty. AI should compare options and expected costs, not always select a perfect plan.
6. Design multi-country coordination: alliances, coalition warfare, joint sanctions, trade blocs, transit agreements, and international organizations. Explain how AI avoids contradictory commitments.
7. Define how one AI country's decision changes another's beliefs and plans. Avoid all countries instantly sharing perfect information.
8. Design historical learning and memory weighting: recency, severity, strategic relevance, and whether a prior event remains meaningful.
9. Explain how AI personalities influence choices without becoming rigid scripts. Two countries in similar circumstances may act differently for explainable reasons.
10. Design AI failure modes and diagnostics: oscillating policies, repeated renegotiation, endless mobilization, trade loops, debt spirals, target indecision, and permanent war.
11. Define developer-facing logs and player-facing explanations separately. Player UI must remain understandable; diagnostic logs may be much more detailed.
12. Provide benchmarks for small states, major powers, isolated states, alliance leaders, fragile coalitions, and countries facing simultaneous economic and military crises.

## Required output

AI explanation model; fairness contract; strategic evaluation framework; coordination rules; memory weighting; AI pathology catalogue; test/benchmark suite.

End with Prompt 38 next.

---

# PROMPT 38 OF 40 — HISTORICAL DATA PIPELINE, WORLD TIMELINE, MAP REPLAY, AND PROVENANCE

Design how the game imports, validates, stores, and displays historical information without confusing historical baseline data with simulated events. Scenario content, coverage, and selectability are owned by Prompt 03; this prompt owns the pipeline, provenance, versioning, and replay.

## Work required

1. Define the difference between scenario source data, derived starting values, simulation-generated state, and player-created history.
2. Design provenance fields for historical borders, population, cities, resources, governments, parties, infrastructure, military, and economic indicators.
3. Define data confidence and uncertainty. Some values may be well documented, estimated, disputed, or unavailable. The game should not pretend every historical detail is equally accurate.
4. Design scenario data validation: geographic topology, border continuity, country/province membership, population totals, currency consistency, inventories, trade relationships, military organization, and institution references.
5. Design versioning. A correction to historical source data must not silently rewrite a user's existing campaign.
6. Design map replay: view political borders, control, population, prices, alliances, government, infrastructure, and conflict at prior dates.
7. Define how the history archive links events, decisions, state changes, and quantitative series.
8. Design timeline comparison tools: selected dates, country comparisons, province-level change, and event overlays.
9. Explain how to represent data gaps. Use “unknown,” “estimated,” or a visible confidence indicator rather than inventing values.
10. Define the content pipeline for adding another starting scenario without changing core simulation logic.
11. Consider licensing, attribution, source preservation, and geographic accuracy. Do not choose a data source without explaining its limitations and obtaining approval.
12. Provide test cases for corrupted scenario input, inconsistent borders, missing population, changed source version, and a historical entity that later dissolves.

## Required output

Data provenance model; scenario data pipeline; validation rules; timeline/replay design; versioning strategy; licensing risks; extension workflow; acceptance tests.

End with Prompt 39 next.

---

# PROMPT 39 OF 40 — END-TO-END TEST STRATEGY, SIMULATION HARNESS, REGRESSION, AND EVIDENCE STANDARD

Design how the complete game will be tested so that “it seems to work” is not confused with “it is correct and stable.”

## Work required

1. Define test layers: unit-level rules, system integration, data validation, AI behavior, economic reconciliation, long-run simulation, UI workflows, save/load, performance, and user acceptance.
2. Define deterministic test scenarios with fixed initial worlds and controlled inputs. Explain which tests require reproducible outcomes and which can be statistical/property-based.
3. Design property tests for invariants: no negative inventories unless explicitly modeled as debt/shortfall; no duplicated resources; no impossible ownership; budgets reconcile; contracts do not deliver more than available; population changes have valid causes; units cannot teleport; and treaty obligations have consistent status.
4. Design cross-system tests. Examples: drought to food prices to household hardship to election results; port closure to delivery delays to shortages to diplomatic pressure; election to government change to treaty renegotiation; military overextension to supply collapse to peace negotiation.
5. Define long-run simulation tests covering multiple start scenarios, country sizes, government forms, geographies, and resource endowments.
6. Design AI quality tests and pathologies: incoherent goal switching, excessive war, passive stagnation, repeated trade loops, impossible construction, and treaty contradictions.
7. Design economic balance tests that detect runaway concentration, universal poverty, permanent inflation, resource exhaustion, and market inactivity without forcing an artificial outcome distribution.
8. Define performance benchmarks for map rendering, simulation updates, AI planning, markets, history storage, and save/load. Keep numeric targets open until target hardware and engine are selected.
9. Define regression policy. Every fixed bug must gain a test that would have caught it.
10. Define evidence standards: logs, data snapshots, test results, charts, screenshots, reproduction steps, and before/after comparisons.
11. Define what “implemented,” “tested,” “verified,” and “accepted” mean. Code existing is not equivalent to feature complete.
12. Define independent review for high-risk systems. The implementer should not be the sole approver of their own work.
13. Design a world simulation laboratory for running multiple decades of simulated time, inspecting anomalies, pausing at causal chains, and comparing alternate runs.
14. Define release gates and rollback criteria for a milestone that breaks economic consistency, save compatibility, AI behavior, or performance.
15. Provide a complete sample test report for one imagined crisis chain without claiming that it has been implemented.
16. Run Appendix A scenarios A1-A7 as mandatory end-to-end design-review tests and record the results as evidence.

## Required output

Test pyramid; invariants; scenario suite; long-run harness; performance test plan; regression/evidence standard; review gates; release criteria; open test infrastructure questions.

End with Prompt 40 next. No coding.

---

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
17. **Traceability** — exact design decision IDs and prompt sections supporting the task; process and foundation tasks trace to the relevant Prompt 40 section or architecture decision and are labeled 'foundational'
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
- Include design tasks for each of the 40 prompts: each prompt is a bounded design deliverable with its own acceptance criteria.
- Include long-run validation tasks for systems designed in Prompts 30-38 (deferred from Prompt 29).
- Include audio, onboarding/tutorial, and victory/defeat finalization tasks.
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
11. A list of remaining user decisions that truly block implementation. It must include final victory/defeat trigger rules.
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

Use this tracker in every design checkpoint. Update status only when a prompt has genuinely been reviewed and its decisions have been recorded. This tracker is the single source of truth for prompt status; update it after every prompt and do not create duplicate trackers.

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

---

# APPENDIX F — CHANGE LOG (CHG) v2.1 → v3.0

Applied on user instruction ("solve all the bugs with your own judgment"). Every change below is an accepted recommendation and remains vetoable at the next design checkpoint. Stable CHG IDs are referenced by the project tracker workbook.

## F1. Ownership overlaps resolved with defer clauses

| CHG | Old (v2.1) | New (v3.0) | Reason |
|---|---|---|---|
| CHG-001 | P11 items 6-7 designed central banking and exchange-rate behavior | P11 keeps only macro interfaces; monetary architecture owned by P30 | Same design produced twice |
| CHG-002 | P12 items 3-4 designed price discovery and clearing | P12 keeps market architecture; clearing, OHLC, chart integrity owned by P31 | Duplication with P31 |
| CHG-003 | P13 item 5 compared electoral systems | P13 keeps institutional shell; electoral mechanics owned by P33 | Near-verbatim duplication with P33 |
| CHG-004 | P11 item 13 did the full anti-snowball analysis | P11 covers fiscal/debt loops only; full loop register owned by P29 | Duplication with P29 |
| CHG-005 | P19 items 7-8 covered chokepoint geopolitics | P19 keeps transport mechanics; geopolitical power owned by P25 | Overlap with P25 |
| CHG-006 | P18 items 4, 12 covered operational planning | P18 keeps war-level behavior; campaign planning owned by P36 | Overlap with P36 |
| CHG-007 | "Crisis" had no owner across P15/P24/P35 | Boundaries written into P15 (steady-state), P24 (event engine), P35 (crisis dynamics) | Concept without ownership |
| CHG-008 | P23 items 6, 15 covered explainability and memory weighting | P23 keeps memory data model and data hooks; presentation owned by P37 | Overlap with P37 |
| CHG-009 | P03 and P38 both covered validation and provenance | P03 owns what a scenario is; P38 owns pipeline, provenance, replay | Overlap with P38 |
| CHG-010 | P05 item 9 designed save/load consistency | P05 keeps temporal determinism requirements; persistence owned by P28 | Overlap with P28 |
| CHG-011 | Per-system UI sketches could conflict with P27 | Contract item 12: P27 owns consolidated UI; sketches are requirements | Late-consolidation risk |

## F2. Sequencing bugs fixed

| CHG | Problem (v2.1) | Fix (v3.0) |
|---|---|---|
| CHG-012 | P12 needed transport (P19), currency (P30), sanctions (P15) before they exist | Explicit deferrals added to P12 items 8/10/11; AI-AI trade channel added as item 16 |
| CHG-013 | P29 validated systems not yet designed | P29 scope limited to Prompts 01-28; 30-38 validation scheduled as WBS work |
| CHG-014 | P09 assumed climate/weather before P21 | Coupling recorded as DEP entry; P21 confirms the coupling |
| CHG-015 | P13 voter behavior needed P32 household economy | P13 defers voter evaluation to P33 (input from P32) |
| CHG-016 | P18 peace terms needed P34 legal model | P18 keeps provisional terms; legal effects owned by P34 |

## F3. Ambiguities resolved as recorded decisions (vetoable at checkpoints)

| CHG | Ambiguity | Resolution |
|---|---|---|
| CHG-017 | Player control during coups/revolutions undefined | Player-continuity rule added to Facts F; P14 item 13 designs suspension/restoration |
| CHG-018 | Occupation vs terminal defeat undefined | P02 note: final triggers locked at P40 gate; P34 item 11 handles loss of sovereignty consistently |
| CHG-019 | "Preferred party" phrase in Facts D | Replaced with incumbent-government wording; player has no party affiliation |
| CHG-020 | City-zoom gameplay purpose undefined | P04 item 13: inspection + district policy; feasibility gate tied to P28 frame budget |
| CHG-021 | Gold as commodity vs money | Facts E + P08 item 13 + P30 item 15 define the two roles |
| CHG-022 | Energy as commodity vs grid | Facts E + P08 item 13 define fuels vs electricity |
| CHG-023 | Global organization in pre-UN scenarios | Facts G + P16 item 14: era-dependent existence; founding during play supported |
| CHG-024 | AI-AI trade channel undefined | P12 item 16: both channels under player rules |
| CHG-025 | Difficulty settings unaddressed | Facts K: no AI cheats; difficulty only via scenario and assists |

## F4. Gaps filled

| CHG | Gap | Fix |
|---|---|---|
| CHG-026 | No audio/music design anywhere | P27 items 15-16 + required-output note |
| CHG-027 | No onboarding/tutorial design | P02 item 13 + P27 item 16 |
| CHG-028 | No prompt owned target platform/hardware | P01 charter questions + P28 item 9 first-obtain |
| CHG-029 | Victory/defeat finalization had no owner | P02 note + P40 deliverable 11 |

## F5. Housekeeping

| CHG | Item | Fix |
|---|---|---|
| CHG-030 | Filename v3 vs internal version 2.1 | This file: v3.0 / Version 3.0 |
| CHG-031 | P01 output duplicated Appendix E tracker | P01 confirms/updates Appendix E as single source |
| CHG-032 | P40 traceability had no escape hatch for process tasks | Foundational-task labeling added |
| CHG-033 | Registers-in-conversation risked context loss | Registers section allows a consolidated design-decisions file with user authorization |
| CHG-034 | Appendix A scenarios had no scheduled use | P39 item 16 makes A1-A7 mandatory evidence |
| CHG-035 | P40 lacked design-task and validation mandates | Section 3 bullets added |

**End of Prompt 40 and end of the 40-prompt design series (v3.0). Do not begin implementation.**
