#!/usr/bin/env node
// Shows how cost per agent moves as the fleet grows.
import { loadJson, validateCatalog, pack, onePerComputerCost, mdTable, money } from "./lib.mjs";

const USAGE = `Usage: node scale.mjs <computers.json> [options]

Options:
  --cpu N        CPU of the sample agent (default 0.25)
  --ram N        RAM in GB of the sample agent (default 1.2)
  --disk N       Disk in GB of the sample agent (default 6)
  --browser      The sample agent drives a browser
  --counts LIST  Fleet sizes, comma separated (default 1,2,5,10,25,50,100)
  --help`;

try {
  const argv = process.argv.slice(2);
  const o = { cpu: 0.25, ram: 1.2, disk: 6, browser: false, counts: [1, 2, 5, 10, 25, 50, 100], files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help") {
      console.log(USAGE);
      process.exit(0);
    } else if (a === "--cpu") o.cpu = Number(argv[++i]);
    else if (a === "--ram") o.ram = Number(argv[++i]);
    else if (a === "--disk") o.disk = Number(argv[++i]);
    else if (a === "--browser") o.browser = true;
    else if (a === "--counts") o.counts = argv[++i].split(",").map(Number);
    else if (a.startsWith("--")) throw new Error(`Unknown option ${a}`);
    else o.files.push(a);
  }
  if (o.files.length !== 1) {
    console.error(USAGE);
    process.exit(2);
  }
  if ([o.cpu, o.ram, o.disk, ...o.counts].some((n) => !(n > 0))) throw new Error("Every number must be positive");
  const catalog = loadJson(o.files[0]);
  const problems = validateCatalog(catalog);
  if (problems.length) {
    console.error("Input problems:\n- " + problems.join("\n- "));
    process.exit(2);
  }
  const rows = [];
  let first = null;
  for (const n of o.counts) {
    const fleet = {
      agents: Array.from({ length: n }, (_, i) => ({
        name: `agent-${i + 1}`,
        group: "default",
        cpu: o.cpu,
        ram_gb: o.ram,
        disk_gb: o.disk,
        browser: o.browser
      }))
    };
    const plan = pack(fleet, catalog);
    const base = onePerComputerCost(fleet, catalog);
    if (first === null) first = plan.perAgent;
    rows.push([
      n,
      plan.bins.length,
      money(plan.total),
      money(plan.perAgent),
      money(base.perAgent),
      `${Math.round((1 - plan.perAgent / first) * 100)}%`
    ]);
  }
  console.log(mdTable(["Agents", "Computers", "Total", "Per agent", "One per computer", "Saved vs first"], rows));
} catch (err) {
  console.error(err.message);
  process.exit(2);
}
