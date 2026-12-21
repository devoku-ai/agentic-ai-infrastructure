#!/usr/bin/env node
// Packs a fleet of agents onto computers and prices it.
import { loadJson, validateCatalog, validateFleet, pack, onePerComputerCost, mdTable, pct, money } from "./lib.mjs";

const USAGE = `Usage: node plan.mjs <fleet.json> <computers.json> [options]

Options:
  --headroom N      Share of each computer kept free, 0 to 0.9 (default: from the catalog)
  --overcommit      Weight CPU and RAM by each agent's duty (share of time busy)
  --format table|json
  --help`;

function parseArgs(argv) {
  const out = { files: [], format: "table", overcommit: false, headroom: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help") out.help = true;
    else if (a === "--overcommit") out.overcommit = true;
    else if (a === "--headroom") out.headroom = Number(argv[++i]);
    else if (a === "--format") out.format = argv[++i];
    else if (a.startsWith("--")) throw new Error(`Unknown option ${a}`);
    else out.files.push(a);
  }
  return out;
}

try {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (args.files.length !== 2) {
    console.error(USAGE);
    process.exit(2);
  }
  if (!["table", "json"].includes(args.format)) throw new Error("--format must be table or json");
  const fleet = loadJson(args.files[0]);
  const catalog = loadJson(args.files[1]);
  const problems = [...validateFleet(fleet), ...validateCatalog(catalog)];
  if (problems.length) {
    console.error("Input problems:\n- " + problems.join("\n- "));
    process.exit(2);
  }
  const opts = { overcommit: args.overcommit };
  if (args.headroom !== undefined) {
    if (!(args.headroom >= 0 && args.headroom < 0.9)) throw new Error("--headroom must be at least 0 and below 0.9");
    opts.headroom = args.headroom;
  }
  const plan = pack(fleet, catalog, opts);
  const base = onePerComputerCost(fleet, catalog, opts);

  if (args.format === "json") {
    console.log(JSON.stringify({ plan, baseline: base }, null, 2));
  } else {
    const rows = plan.bins.map((b, i) => [
      i + 1,
      b.group,
      b.size.name,
      b.agents.length,
      pct(b.util.cpu),
      pct(b.util.ram),
      pct(b.util.disk),
      money(b.size.price),
      b.agents.join(", ")
    ]);
    console.log(mdTable(["Computer", "Group", "Size", "Agents", "CPU", "RAM", "Disk", "Price", "Agents on it"], rows));
    console.log("");
    console.log(
      mdTable(
        ["Layout", "Computers", "Agents", "Total", "Per agent"],
        [
          ["Packed", plan.bins.length, plan.count, money(plan.total), money(plan.perAgent)],
          ["One agent per computer", base.count, base.count, money(base.total), money(base.perAgent)]
        ]
      )
    );
    if (plan.unplaceable.length) {
      console.log(`\nToo big for any size at ${pct(plan.headroom)} headroom: ${plan.unplaceable.join(", ")}`);
    }
  }
  process.exit(plan.unplaceable.length ? 1 : 0);
} catch (err) {
  console.error(err.message);
  process.exit(2);
}
