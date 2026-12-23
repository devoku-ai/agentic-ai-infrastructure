# Agentic AI Infrastructure

<p align="center">
  <a href="https://www.devoku.com/">
    <img src="assets/banner.webp" alt="Agentic AI Infrastructure banner" />
  </a>
</p>

[Agentic AI infrastructure](https://www.devoku.com/agentic-ai-platform/infrastructure) is everything underneath an agent that is not the model: the computer it runs on, the place its files and logins live, the scheduler that wakes it, the watcher that restarts it, and the record of what it did. A demo agent needs none of this. A fleet of agents that works every night for a team needs all of it, and it is usually the part nobody budgets for.

This repo gives you a way to think about that layer and two small Node scripts to size it. `plan.mjs` packs a list of agents onto computers and prices the result. `scale.mjs` shows how the cost per agent moves as the fleet grows from 1 to 100. Both run on Node 18 or newer with no dependencies and call no model.

The examples also show where each layer lands on Devoku, the platform where every agent runs on an always on Devoku computer, and one computer can run many agents. The scripts do not depend on it, and the prices in the sample catalog are made up so you can swap in any provider's list.

## Contents

- [Quickstart](#quickstart)
- [Infrastructure for AI agents: seven layers](#infrastructure-for-ai-agents-seven-layers)
- [Scalable AI agents: the packing problem](#scalable-ai-agents-the-packing-problem)
- [Plan a fleet](#plan-a-fleet)
- [Watch the cost per agent as you scale](#watch-the-cost-per-agent-as-you-scale)
- [Agentic AI as a service: what you stop running](#agentic-ai-as-a-service-what-you-stop-running)
- [Agentic AI infrastructure as a service: questions for a vendor](#agentic-ai-infrastructure-as-a-service-questions-for-a-vendor)
- [Options](#options)
- [Common errors](#common-errors)
- [Run the tests](#run-the-tests)
- [FAQ](#faq)

## Quickstart

```bash
git clone https://github.com/devoku-ai/agentic-ai-infrastructure
cd agentic-ai-infrastructure
node plan.mjs fleet.example.json computers.example.json
node scale.mjs computers.example.json
```

The first command packs twelve sample agents belonging to two clients onto computers and prints the bill. The second prints the cost curve for a sample agent. Both exit with code 0 on success, 1 when an agent fits no size and 2 on bad input.

## Infrastructure for AI agents: seven layers

Infrastructure for AI agents is easier to plan when you split it into layers and ask of each one who runs it. A layer you run yourself is a layer someone has to be on call for.

| Layer | What it holds | What breaks without it |
|---|---|---|
| Compute | A machine with CPU, RAM and disk that stays up | The agent stops when a laptop sleeps or a tab closes |
| State | Files, installed tools, logins and what the agent learned | Every run starts from zero and repeats the same mistakes |
| Scheduling | Triggers that start a job on a clock or an event | Someone has to remember to ask |
| Supervision | A second agent that checks the first and restarts a stalled run | A stuck job is found a day later |
| Secrets and identity | An encrypted place for credentials and a way to say who may use them | Passwords end up pasted into chats |
| Model access | Your own key or a managed engine, plus a backup model | One provider outage ends every job |
| Observability and recovery | A run record, a live view, and restore points | Nobody can say what happened or go back |

Two more things sit beside the stack and decide whether it holds up. One is a browser for sites with no API, ideally one a person can watch and take over. The other is network control, so a job that needs a fixed exit address can have one.

You can build each layer yourself. Compute is a VPS, state is a disk and a git repo, scheduling is cron, supervision is a script you wrote at 2 a.m. That works for one agent and a person who likes it. The cost shows up around the fifth agent, when the scripts need a fleet view of their own.

## Scalable AI agents: the packing problem

Scalable AI agents are not about one agent getting faster. They are about adding the tenth agent without adding a tenth machine, a tenth set of logins to rotate and a tenth thing to check on Monday morning.

Most agents are idle most of the time. A job that runs for six minutes every hour uses a few CPU cores for a tenth of the day. So the useful question is how many agents one computer can carry before it starts to hurt. That is a packing problem with three limits per computer (CPU, RAM and disk) and one rule that matters to agencies: agents that work for different clients should not share a computer.

`plan.mjs` solves it with a simple, readable heuristic.

1. Convert each agent into a demand. A browser agent adds a fixed overhead for CPU and RAM.
2. Sort agents by their largest resource share and place each on the first computer of the same group that still has room.
3. Try that with every size in the catalog as the largest allowed computer, and keep the cheapest result. The biggest size is not always the best value.
4. Shrink each computer to the cheapest size that holds its load, with headroom left free.

It is a heuristic, not an optimiser. It is deterministic, it is easy to audit, and it is close enough to tell you whether you need 2 computers or 12.

## Plan a fleet

An agent is one JSON object.

```json
{ "name": "price-watcher", "group": "acme", "cpu": 0.5, "ram_gb": 1.0, "disk_gb": 10, "browser": true, "duty": 0.20 }
```

`duty` is the share of time the agent is busy, from 0 to 1. `group` keeps clients apart. Run the sample fleet:

```bash
node plan.mjs fleet.example.json computers.example.json
```

```text
| Computer | Group | Size | Agents | CPU | RAM | Disk | Price | Agents on it |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | acme | M | 3 | 73% | 69% | 23% | 70.0 | portal-reconciler, invoice-chaser, crm-updater |
| 2 | acme | M | 3 | 60% | 60% | 17% | 70.0 | price-watcher, quote-drafter, inbox-router |
| 3 | northco | M | 4 | 70% | 70% | 14% | 70.0 | lead-enricher, stock-reorderer, renewal-tracker, support-tagger |
| 4 | northco | M | 2 | 67% | 71% | 28% | 70.0 | research-digest, ads-reporter |

| Layout | Computers | Agents | Total | Per agent |
| --- | --- | --- | --- | --- |
| Packed | 4 | 12 | 280.0 | 23.3 |
| One agent per computer | 12 | 12 | 440.0 | 36.7 |
```

Three things to notice. The two groups never share a computer, so the plan has four machines where a single large one might have looked cheaper. Every machine sits near 70 percent on its tightest resource, which is the 25 percent headroom doing its job. And the packed layout costs 280 where one agent per computer costs 440, because the same machines carry several light agents each.

Now count only the time agents are busy:

```bash
node plan.mjs fleet.example.json computers.example.json --overcommit
```

```text
| Computer | Group | Size | Agents | CPU | RAM | Disk | Price | Agents on it |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | acme | S | 5 | 42% | 55% | 74% | 30.0 | portal-reconciler, price-watcher, invoice-chaser, quote-drafter, inbox-router |
| 2 | acme | S | 1 | 5% | 6% | 6% | 30.0 | crm-updater |
| 3 | northco | S | 4 | 44% | 62% | 72% | 30.0 | research-digest, lead-enricher, ads-reporter, support-tagger |
| 4 | northco | S | 2 | 2% | 2% | 12% | 30.0 | stock-reorderer, renewal-tracker |

| Layout | Computers | Agents | Total | Per agent |
| --- | --- | --- | --- | --- |
| Packed | 4 | 12 | 120.0 | 10.0 |
| One agent per computer | 12 | 12 | 360.0 | 30.0 |
```

With `--overcommit` the planner weights CPU and RAM by duty, so 12 agents fit on four of the smallest size. That is cheaper, and it is also riskier. If six of those agents wake at the same minute, the computer is overloaded. Use the default for jobs that can fire together and `--overcommit` for jobs you have staggered on purpose.

## Watch the cost per agent as you scale

```bash
node scale.mjs computers.example.json
```

```text
| Agents | Computers | Total | Per agent | One per computer | Saved vs first |
| --- | --- | --- | --- | --- | --- |
| 1 | 1 | 30.0 | 30.0 | 30.0 | 0% |
| 2 | 1 | 30.0 | 15.0 | 30.0 | 50% |
| 5 | 1 | 70.0 | 14.0 | 30.0 | 53% |
| 10 | 2 | 140.0 | 14.0 | 30.0 | 53% |
| 25 | 2 | 290.0 | 11.6 | 30.0 | 61% |
| 50 | 3 | 450.0 | 9.0 | 30.0 | 70% |
| 100 | 6 | 900.0 | 9.0 | 30.0 | 70% |
```

The curve drops while the first computers fill and flattens at 9 once the fleet is big enough to use the larger sizes, which cost less per unit of CPU and RAM. With made up prices the exact numbers mean little. The shape is the point, and you can check it against any real price list.

Browser agents bend the curve the wrong way, because each one carries a full browser:

```bash
node scale.mjs computers.example.json --browser --cpu 0.4 --counts 1,5,25
```

```text
| Agents | Computers | Total | Per agent | One per computer | Saved vs first |
| --- | --- | --- | --- | --- | --- |
| 1 | 1 | 30.0 | 30.0 | 30.0 | 0% |
| 5 | 5 | 150.0 | 30.0 | 30.0 | 0% |
| 25 | 25 | 750.0 | 30.0 | 30.0 | 0% |
```

With a browser attached, no sample agent fits two to a computer at this headroom, so scale gives you nothing until you lower the browser overhead or raise the size. Plan browser jobs separately from API jobs.

## Agentic AI as a service: what you stop running

Agentic AI as a service means the seven layers above are someone else's pager. You describe the job, and the provider runs the compute, the state, the schedule and the watcher. What you keep is the part only you can do: the rules for the job, the logins it needs and the decision about what it may touch.

The line to look for is where the provider stops. Some hosts give you a machine with an agent preinstalled, which removes setup but leaves supervision and oversight with you. Some give you a task sandbox that is wiped after each run, which removes state. A fuller service keeps the machine, the files and the schedule in place and gives a manager a view of every agent.

[Devoku](https://www.devoku.com/agentic-ai-platform/) is built as that fuller version, and its FAQ describes it like this:

| Layer | What Devoku lists | What you still decide |
|---|---|---|
| Compute | Every agent runs on an always on Devoku computer, and one computer can run many agents. Common sizes start in about 15 seconds from a warm pool | Which size, and how many agents share it |
| State | Files, installed tools, logins and learned steps stay between runs | What goes into Rules and Knowledge |
| Scheduling | The Automator repeats a job on a schedule, with a primary model and a backup model | The cadence, and what to do when a run fails |
| Supervision | A supervisor agent watches another one and restarts a stalled run | How often it checks |
| Secrets and identity | Secrets live in an encrypted vault built on OpenBao. Owner, Admin and Manager roles, SSO and spend caps for teams | Who gets which role |
| Model access | Devoku Jet, or your own Claude Code, Codex, Cursor or custom endpoint key with no AI markup | Which engine each job uses |
| Observability and recovery | A live view of the browser, a run record per turn, encrypted restore points | How long to keep them, and testing a restore |

The agents keep working with your laptop closed. The computer sizes, regions and limits change, so check the [pricing page](https://www.devoku.com/pricing/) before you plan around a number. The pricing page lists three computer sizes, checked 2026-12-21: Beginner with 2 vCPU, 4 GB and 50 GB of disk, Pro with 3 vCPU, 8 GB and 100 GB, and Beast with 6 vCPU, 32 GB and 200 GB. It also offers a Europe option that guarantees an EU server and costs more. The FAQ lists four regions (Frankfurt, San Jose, New York and Singapore) and a default of 5 computers per user that can be raised on request. Use [the job examples](https://www.devoku.com/use-cases/) to pick a first workload.

<p align="center">
  <img src="assets/two-agents-sidebar.png" alt="The Devoku workforce list showing two test agents, Price watcher and Price logger, with a usage strip below it showing CPU, memory and storage in use." width="380" />
</p>

*Two test agents in one workspace. The strip underneath shows CPU, memory and storage in use.*

<p align="center">
  <img src="assets/two-agents-runs.png" alt="A chat with the agent Price logger. Every 10 minutes an Automator triggered a message line appears, followed by the agent replying with the current time and the word ok." width="760" />
</p>

*One of the test agents on a 10 minute schedule. The Automator wakes it each time and it replies with the time.*

## Agentic AI infrastructure as a service: questions for a vendor

When you compare agentic AI infrastructure as a service, the demo is the least informative part. Put these questions to every vendor on the list and write the answers down.

1. **Where does an agent live between runs?** On a machine that keeps its files and logins, or in a sandbox that starts empty?
2. **How many agents can one computer carry, and how is it billed?** Per computer or per agent? One computer running many agents changes the maths.
3. **Who watches a stalled run?** Does a supervisor restart it on its own, and is the check logged?
4. **Can a manager see another person's agent?** Without asking the person who built it?
5. **Where are credentials stored?** In an encrypted vault, or in a chat or an environment file?
6. **What is the exit plan?** Can you download the workspace and the agent's notes, or pull them out over an API?
7. **Which region does the data stay in?** And does that choice change the price?
8. **Can you bring your own model key?** With or without a markup?
9. **What is the restore story?** Are restore points on by default, and have you tried one?
10. **What does a browser job cost?** A browser changes the sizing, as the scale test above shows.

Score each vendor out of ten, then run `plan.mjs` once per vendor price list with the same fleet. The cheapest plan and the best score are rarely the same vendor.

## Options

### `plan.mjs`

| Flag | Default | Effect |
|---|---|---|
| `--headroom N` | catalog value | Share of each computer kept free, from 0 to below 0.9 |
| `--overcommit` | off | Weight CPU and RAM by each agent's `duty` |
| `--format table\|json` | `table` | Markdown for people, JSON for scripts |
| `--help` | | Print usage |

### `scale.mjs`

| Flag | Default | Effect |
|---|---|---|
| `--cpu N` | 0.25 | CPU of the sample agent |
| `--ram N` | 1.2 | RAM in GB of the sample agent |
| `--disk N` | 6 | Disk in GB of the sample agent |
| `--browser` | off | Add the browser overhead from the catalog |
| `--counts LIST` | 1,2,5,10,25,50,100 | Fleet sizes to price |

### Input files

| Field | File | Notes |
|---|---|---|
| `agents[].name` | fleet | Must be unique |
| `agents[].group` | fleet | Agents in different groups never share a computer |
| `agents[].cpu`, `ram_gb`, `disk_gb` | fleet | What the agent needs while it runs |
| `agents[].browser` | fleet | Adds `browser_overhead` from the catalog |
| `agents[].duty` | fleet | 0 to 1, used by `--overcommit` |
| `headroom` | catalog | Share of each computer kept free, default 0.25 |
| `browser_overhead` | catalog | Extra `cpu` and `ram_gb` for a browser agent |
| `sizes[]` | catalog | `name`, `cpu`, `ram_gb`, `disk_gb` and `price` per month |

## Common errors

| Message | Cause | Fix |
|---|---|---|
| `Cannot read fleet.json: ENOENT` | The path is wrong | Check the path and the working directory |
| `fleet.json is not valid JSON` | A trailing comma or a cut off file | Fix the line the message points at |
| `Input problems: agent "x" needs a positive number for ram_gb` | A resource is zero, negative or a string | Use plain numbers above zero |
| `Too big for any size at 25% headroom: research-digest` | The agent needs more than the largest size offers | Split the job, add a bigger size, or lower `--headroom` |
| `Usage: node plan.mjs <fleet.json> <computers.json>` | Wrong number of file arguments | Pass the fleet first, then the catalog |

## Run the tests

```bash
node --test tests/
```

```text
ℹ tests 14
ℹ pass 14
ℹ fail 0
```

## Files

```text
agentic-ai-infrastructure/
  plan.mjs                      packs a fleet onto computers and prices it
  scale.mjs                     prints the cost per agent as the fleet grows
  lib.mjs                       packing, sizing and validation, used by both
  fleet.example.json            twelve agents across two clients
  computers.example.json        a catalog of four sizes with made up prices
  tests/infrastructure.test.mjs unit tests for the planner and both scripts
```

## FAQ

**Is the plan a quote?** No. The sample prices are invented. Put a real price list in the catalog before you trust a total.

**Why keep headroom?** Agents spike. A computer planned at 100 percent has no room for a long browser session or a retry, so the 25 percent default is a starting point you can move.

**Does one computer for many agents hurt isolation?** Agents on one computer share its files and processes, which is why the planner keeps clients apart with `group`. Use separate computers for anything that must not mix.

**Why Node?** It is on most machines already and needs no install step. The planning logic lives in one file of about 170 lines, so porting it to another language is quick.

## Related repositories

- [agentic-ai-solutions](https://github.com/devoku-ai/agentic-ai-solutions): rank business tasks for agent fit and simulate what a supervisor is worth.
- [ai-agent-automation](https://github.com/devoku-ai/ai-agent-automation): lint scheduled agent job specs and plan runs, skips and cost.
- [agentic-ai-governance](https://github.com/devoku-ai/agentic-ai-governance): check an agent action log against a permission policy and score the controls.
- [always-on-ai-agents](https://github.com/devoku-ai/always-on-ai-agents): count the runs your laptop or VPS cost you.
- [autonomous-ai-agents](https://github.com/devoku-ai/autonomous-ai-agents): rate which agent jobs have earned their autonomy.
- [ai-agent-dashboard](https://github.com/devoku-ai/ai-agent-dashboard): set up one screen for every agent, with a run board for late jobs.

## Contributing

Pull requests are welcome. Add a sample fleet, a resource the planner ignores such as GPU or network, or a layer to the table with the failure it answers. Keep the scripts free of dependencies.

## License

MIT. The code and analysis in this repo are original to it.
