import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { pack, onePerComputerCost, demand, cheapestFit, validateFleet, validateCatalog, loadJson } from "../lib.mjs";

const root = path.dirname(fileURLToPath(import.meta.url)) + "/..";
const catalog = loadJson(path.join(root, "computers.example.json"));
const fleet = loadJson(path.join(root, "fleet.example.json"));

const mk = (n, extra = {}) => ({
  agents: Array.from({ length: n }, (_, i) => ({ name: `a${i}`, group: "g", cpu: 0.25, ram_gb: 1, disk_gb: 4, ...extra }))
});

test("example inputs validate", () => {
  assert.deepEqual(validateCatalog(catalog), []);
  assert.deepEqual(validateFleet(fleet), []);
});

test("every agent lands on exactly one computer", () => {
  const plan = pack(fleet, catalog);
  const names = plan.bins.flatMap((b) => b.agents).sort();
  assert.deepEqual(names, fleet.agents.map((a) => a.name).sort());
});

test("groups never share a computer", () => {
  const plan = pack(fleet, catalog);
  const group = Object.fromEntries(fleet.agents.map((a) => [a.name, a.group]));
  for (const b of plan.bins) {
    assert.equal(new Set(b.agents.map((n) => group[n])).size, 1);
  }
});

test("no computer is loaded past its headroom", () => {
  const plan = pack(fleet, catalog);
  for (const b of plan.bins) {
    assert.ok(b.util.cpu <= 0.75 + 1e-9);
    assert.ok(b.util.ram <= 0.75 + 1e-9);
    assert.ok(b.util.disk <= 0.75 + 1e-9);
  }
});

test("packing never costs more than one agent per computer", () => {
  for (const n of [1, 3, 7, 20, 60]) {
    const f = mk(n);
    assert.ok(pack(f, catalog).total <= onePerComputerCost(f, catalog).total + 1e-9);
  }
});

test("cost per agent falls as the fleet grows", () => {
  const small = pack(mk(1), catalog).perAgent;
  const large = pack(mk(40), catalog).perAgent;
  assert.ok(large < small);
});

test("browser agents ask for more", () => {
  const plain = demand({ cpu: 0.5, ram_gb: 1, disk_gb: 1 }, catalog);
  const web = demand({ cpu: 0.5, ram_gb: 1, disk_gb: 1, browser: true }, catalog);
  assert.ok(web.cpu > plain.cpu && web.ram_gb > plain.ram_gb);
});

test("overcommit weights cpu and ram by duty but not disk", () => {
  const d = demand({ cpu: 1, ram_gb: 2, disk_gb: 10, duty: 0.5 }, catalog, { overcommit: true });
  assert.deepEqual(d, { cpu: 0.5, ram_gb: 1, disk_gb: 10 });
});

test("an agent too big for any size is reported, not hidden", () => {
  const f = { agents: [{ name: "huge", cpu: 40, ram_gb: 500, disk_gb: 10 }] };
  const plan = pack(f, catalog);
  assert.deepEqual(plan.unplaceable, ["huge"]);
  assert.equal(plan.bins.length, 0);
});

test("cheapestFit respects headroom", () => {
  const load = { cpu: 1.6, ram_gb: 1, disk_gb: 1 };
  assert.equal(cheapestFit(load, catalog, 0.25).name, "M");
  assert.equal(cheapestFit(load, catalog, 0).name, "S");
});

test("validation catches bad input", () => {
  assert.ok(validateFleet({ agents: [{ name: "x", cpu: -1, ram_gb: 1, disk_gb: 1 }] }).length > 0);
  assert.ok(validateCatalog({ sizes: [] }).length > 0);
});

test("plan.mjs prints a table and exits 0 on the example", () => {
  const out = execFileSync("node", [path.join(root, "plan.mjs"), path.join(root, "fleet.example.json"), path.join(root, "computers.example.json")], { encoding: "utf8" });
  assert.match(out, /Packed/);
  assert.match(out, /One agent per computer/);
});

test("plan.mjs exits 2 on a missing file", () => {
  const r = spawnSync("node", [path.join(root, "plan.mjs"), "nope.json", path.join(root, "computers.example.json")], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Cannot read nope.json/);
});

test("scale.mjs prints one row per fleet size", () => {
  const out = execFileSync("node", [path.join(root, "scale.mjs"), path.join(root, "computers.example.json"), "--counts", "1,10"], { encoding: "utf8" });
  assert.equal(out.trim().split("\n").length, 4);
});
