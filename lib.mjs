// Shared planning logic. No dependencies.
import { readFileSync } from "node:fs";

export function loadJson(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    throw new Error(`Cannot read ${path}: ${err.code || err.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${path} is not valid JSON: ${err.message}`);
  }
}

export function validateCatalog(catalog) {
  const problems = [];
  if (!Array.isArray(catalog.sizes) || catalog.sizes.length === 0) {
    problems.push("catalog has no sizes");
  } else {
    for (const s of catalog.sizes) {
      for (const k of ["cpu", "ram_gb", "disk_gb", "price"]) {
        if (typeof s[k] !== "number" || s[k] <= 0) {
          problems.push(`size "${s.name}" needs a positive number for ${k}`);
        }
      }
    }
  }
  const h = catalog.headroom ?? 0.25;
  if (typeof h !== "number" || h < 0 || h >= 1) problems.push("headroom must be at least 0 and below 1");
  return problems;
}

export function validateFleet(fleet) {
  const problems = [];
  if (!Array.isArray(fleet.agents) || fleet.agents.length === 0) {
    problems.push("fleet has no agents");
    return problems;
  }
  const seen = new Set();
  for (const a of fleet.agents) {
    if (!a.name) problems.push("an agent has no name");
    if (seen.has(a.name)) problems.push(`duplicate agent name "${a.name}"`);
    seen.add(a.name);
    for (const k of ["cpu", "ram_gb", "disk_gb"]) {
      if (typeof a[k] !== "number" || a[k] <= 0) problems.push(`agent "${a.name}" needs a positive number for ${k}`);
    }
    if (a.duty !== undefined && (typeof a.duty !== "number" || a.duty <= 0 || a.duty > 1)) {
      problems.push(`agent "${a.name}" has a duty outside 0 to 1`);
    }
  }
  return problems;
}

// What one agent asks of a computer. With overcommit on, CPU and RAM are
// weighted by duty (the share of time the agent is busy), disk never is.
export function demand(agent, catalog, { overcommit = false } = {}) {
  const extra = agent.browser ? catalog.browser_overhead ?? { cpu: 0, ram_gb: 0 } : { cpu: 0, ram_gb: 0 };
  const w = overcommit ? agent.duty ?? 1 : 1;
  return {
    cpu: (agent.cpu + extra.cpu) * w,
    ram_gb: (agent.ram_gb + extra.ram_gb) * w,
    disk_gb: agent.disk_gb
  };
}

function usable(size, headroom) {
  return {
    cpu: size.cpu * (1 - headroom),
    ram_gb: size.ram_gb * (1 - headroom),
    disk_gb: size.disk_gb * (1 - headroom)
  };
}

function fits(load, size, headroom) {
  const cap = usable(size, headroom);
  return load.cpu <= cap.cpu + 1e-9 && load.ram_gb <= cap.ram_gb + 1e-9 && load.disk_gb <= cap.disk_gb + 1e-9;
}

function add(a, b) {
  return { cpu: a.cpu + b.cpu, ram_gb: a.ram_gb + b.ram_gb, disk_gb: a.disk_gb + b.disk_gb };
}

export function cheapestFit(load, catalog, headroom) {
  const sizes = [...catalog.sizes].sort((x, y) => x.price - y.price);
  return sizes.find((s) => fits(load, s, headroom)) ?? null;
}

// First fit decreasing on the largest resource share. Agents from different
// groups never share a computer. A computer may grow up to a size cap, and the
// planner tries every cap and keeps the cheapest result, because the biggest
// size is not always the best value per agent. Each computer is then right
// sized to the cheapest size that holds its load.
function packWithCap(items, catalog, headroom, cap) {
  const bins = [];
  const unplaceable = [];
  for (const it of items) {
    if (!cheapestFit(it.need, catalog, headroom)) {
      unplaceable.push(it.agent.name);
      continue;
    }
    const group = it.agent.group ?? "default";
    let placed = false;
    for (const bin of bins) {
      if (bin.group !== group) continue;
      const next = add(bin.load, it.need);
      if (fits(next, cap, headroom)) {
        bin.load = next;
        bin.agents.push(it.agent.name);
        placed = true;
        break;
      }
    }
    if (!placed) bins.push({ group, load: { ...it.need }, agents: [it.agent.name] });
  }
  for (const bin of bins) {
    bin.size = cheapestFit(bin.load, catalog, headroom);
    bin.util = {
      cpu: bin.load.cpu / bin.size.cpu,
      ram: bin.load.ram_gb / bin.size.ram_gb,
      disk: bin.load.disk_gb / bin.size.disk_gb
    };
  }
  const total = bins.reduce((s, b) => s + b.size.price, 0);
  return { bins, unplaceable, total };
}

export function pack(fleet, catalog, opts = {}) {
  const headroom = opts.headroom ?? catalog.headroom ?? 0.25;
  const biggest = [...catalog.sizes].sort((x, y) => y.ram_gb - x.ram_gb)[0];
  const items = fleet.agents.map((a) => ({ agent: a, need: demand(a, catalog, opts) }));
  const share = (n) => Math.max(n.cpu / biggest.cpu, n.ram_gb / biggest.ram_gb, n.disk_gb / biggest.disk_gb);
  items.sort((x, y) => share(y.need) - share(x.need) || x.agent.name.localeCompare(y.agent.name));

  let best = null;
  for (const cap of catalog.sizes) {
    const r = packWithCap(items, catalog, headroom, cap);
    if (best === null || r.total < best.total - 1e-9) best = { ...r, cap: cap.name };
  }
  best.bins.sort((x, y) => x.group.localeCompare(y.group) || y.agents.length - x.agents.length);
  const count = best.bins.reduce((s, b) => s + b.agents.length, 0);
  return { ...best, count, perAgent: count ? best.total / count : 0, headroom };
}

// Baseline for comparison: every agent on the cheapest computer that holds it alone.
export function onePerComputerCost(fleet, catalog, opts = {}) {
  const headroom = opts.headroom ?? catalog.headroom ?? 0.25;
  let total = 0;
  let count = 0;
  for (const a of fleet.agents) {
    const size = cheapestFit(demand(a, catalog, opts), catalog, headroom);
    if (size) {
      total += size.price;
      count += 1;
    }
  }
  return { total, count, perAgent: count ? total / count : 0 };
}

export function mdTable(headers, rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [line(headers), line(headers.map(() => "---")), ...rows.map(line)].join("\n");
}

export const pct = (x) => `${Math.round(x * 100)}%`;
export const money = (x) => (Math.round(x * 10) / 10).toFixed(1);
