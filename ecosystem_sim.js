const readline = require("readline");

const WIDTH = 28;
const HEIGHT = 14;
const TICK_MS = 180;
const INITIAL_GRASS = 90;
const INITIAL_RABBITS = 18;
const INITIAL_FOXES = 6;
const GRASS_GROWTH_CHANCE = 0.05;
const MAX_TICKS = 2000;

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

let running = true;
let paused = false;
let tick = 0;
let dayPhase = 0; // 0..99
let world = [];
let entities = [];
let idCounter = 1;

class Entity {
  constructor(type, x, y, energy, hp) {
    this.id = idCounter++;
    this.type = type;
    this.x = x;
    this.y = y;
    this.energy = energy;
    this.hp = hp;
    this.age = 0;
    this.dir = randomChoice([
      { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }
    ]);
    this.reproCooldown = rand(0, 8);
  }
}

function rand(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function chance(p) {
  return Math.random() < p;
}

function randomChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function inBounds(x, y) {
  return x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT;
}

function makeWorld() {
  world = [];
  for (let y = 0; y < HEIGHT; y++) {
    const row = [];
    for (let x = 0; x < WIDTH; x++) {
      row.push({ grass: false });
    }
    world.push(row);
  }
}

function spawnInitial() {
  entities = [];
  idCounter = 1;

  let placed = new Set();

  function place(type, energy, hp, count) {
    for (let i = 0; i < count; i++) {
      let x, y, key;
      do {
        x = rand(0, WIDTH - 1);
        y = rand(0, HEIGHT - 1);
        key = `${x},${y}`;
      } while (placed.has(key));
      placed.add(key);
      entities.push(new Entity(type, x, y, energy, hp));
    }
  }

  for (let i = 0; i < INITIAL_GRASS; i++) {
    let x, y;
    do {
      x = rand(0, WIDTH - 1);
      y = rand(0, HEIGHT - 1);
    } while (world[y][x].grass);
    world[y][x].grass = true;
  }

  place("rabbit", 10, 4, INITIAL_RABBITS);
  place("fox", 16, 6, INITIAL_FOXES);
}

function entityAt(x, y) {
  return entities.find(e => e.x === x && e.y === y && e.hp > 0);
}

function getEntitiesAt(x, y, type) {
  return entities.filter(e => e.x === x && e.y === y && e.hp > 0 && (!type || e.type === type));
}

function moveEntity(entity) {
  const dirs = [
    { x: 1, y: 0 }, { x: -1, y: 0 },
    { x: 0, y: 1 }, { x: 0, y: -1 },
    { x: 0, y: 0 }
  ];

  if (entity.type === "rabbit") {
    // Rabbits prefer nearby grass and avoid foxes.
    let best = null;
    let bestScore = -999;

    for (const d of dirs) {
      const nx = entity.x + d.x;
      const ny = entity.y + d.y;
      if (!inBounds(nx, ny)) continue;

      let score = 0;

      if (world[ny][nx].grass) score += 4;

      const foxNearby = entities.some(e =>
        e.type === "fox" &&
        e.hp > 0 &&
        Math.abs(e.x - nx) <= 1 &&
        Math.abs(e.y - ny) <= 1
      );
      if (foxNearby) score -= 8;

      score += rand(-1, 1);

      if (score > bestScore) {
        bestScore = score;
        best = d;
      }
    }

    entity.dir = best || entity.dir;
  }

  if (entity.type === "fox") {
    // Foxes chase nearest rabbit.
    let nearest = null;
    let nearestDist = Infinity;
    for (const r of entities) {
      if (r.type !== "rabbit" || r.hp <= 0) continue;
      const dist = Math.abs(r.x - entity.x) + Math.abs(r.y - entity.y);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = r;
      }
    }

    if (nearest) {
      const dx = Math.sign(nearest.x - entity.x);
      const dy = Math.sign(nearest.y - entity.y);

      if (Math.abs(nearest.x - entity.x) > Math.abs(nearest.y - entity.y)) {
        entity.dir = { x: dx, y: 0 };
      } else if (Math.abs(nearest.y - entity.y) > 0) {
        entity.dir = { x: 0, y: dy };
      }
    } else if (chance(0.35)) {
      entity.dir = randomChoice([
        { x: 1, y: 0 }, { x: -1, y: 0 },
        { x: 0, y: 1 }, { x: 0, y: -1 }
      ]);
    }
  }

  const nx = entity.x + entity.dir.x;
  const ny = entity.y + entity.dir.y;

  if (inBounds(nx, ny)) {
    entity.x = nx;
    entity.y = ny;
  }
}

function eat(entity) {
  if (entity.type === "rabbit") {
    if (world[entity.y][entity.x].grass) {
      world[entity.y][entity.x].grass = false;
      entity.energy += 5;
    }
  }

  if (entity.type === "fox") {
    const rabbit = entities.find(e =>
      e.type === "rabbit" &&
      e.hp > 0 &&
      e.x === entity.x &&
      e.y === entity.y
    );
    if (rabbit) {
      rabbit.hp = 0;
      entity.energy += 8;
    }
  }
}

function reproduce(entity, newborns) {
  entity.reproCooldown--;
  if (entity.reproCooldown > 0) return;

  if (entity.type === "rabbit" && entity.energy >= 16) {
    const baby = new Entity(
      "rabbit",
      clamp(entity.x + rand(-1, 1), 0, WIDTH - 1),
      clamp(entity.y + rand(-1, 1), 0, HEIGHT - 1),
      8,
      4
    );
    baby.dir = randomChoice([
      { x: 1, y: 0 }, { x: -1, y: 0 },
      { x: 0, y: 1 }, { x: 0, y: -1 }
    ]);
    newborns.push(baby);
    entity.energy -= 6;
    entity.reproCooldown = rand(10, 18);
  }

  if (entity.type === "fox" && entity.energy >= 22) {
    const baby = new Entity(
      "fox",
      clamp(entity.x + rand(-1, 1), 0, WIDTH - 1),
      clamp(entity.y + rand(-1, 1), 0, HEIGHT - 1),
      10,
      6
    );
    baby.dir = randomChoice([
      { x: 1, y: 0 }, { x: -1, y: 0 },
      { x: 0, y: 1 }, { x: 0, y: -1 }
    ]);
    newborns.push(baby);
    entity.energy -= 10;
    entity.reproCooldown = rand(14, 24);
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function update() {
  if (paused || !running) return;

  tick++;
  dayPhase = (dayPhase + 1) % 100;

  // Day/night affects grass growth slightly.
  const isNight = dayPhase >= 55;

  // Grow new grass.
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const growChance = isNight ? GRASS_GROWTH_CHANCE * 0.45 : GRASS_GROWTH_CHANCE;
      if (!world[y][x].grass && chance(growChance)) {
        world[y][x].grass = true;
      }
    }
  }

  const newborns = [];

  // Move and act.
  for (const e of entities) {
    if (e.hp <= 0) continue;

    e.age++;
    e.energy -= e.type === "fox" ? 1.4 : 0.8;

    moveEntity(e);
    eat(e);
    reproduce(e, newborns);

    // Some random wandering variation.
    if (chance(0.12)) {
      e.dir = randomChoice([
        { x: 1, y: 0 }, { x: -1, y: 0 },
        { x: 0, y: 1 }, { x: 0, y: -1 }
      ]);
    }

    if (e.energy <= 0) {
      e.hp = 0;
    }
  }

  // Remove dead.
  entities = entities.filter(e => e.hp > 0);

  // Add newborns.
  entities.push(...newborns);

  // Display.
  render();

  const rabbits = entities.filter(e => e.type === "rabbit").length;
  const foxes = entities.filter(e => e.type === "fox").length;
  if (tick >= MAX_TICKS || rabbits === 0 || foxes === 0) {
    running = false;
    console.log("\n=== SIMULATION ENDED ===");
    console.log(`Ticks: ${tick}`);
    console.log(`Rabbits: ${rabbits}`);
    console.log(`Foxes: ${foxes}`);
    console.log("\nPress Enter to exit...");
    rl.question("", () => rl.close());
    return;
  }

  setTimeout(update, TICK_MS);
}

function render() {
  console.clear();

  const isNight = dayPhase >= 55;
  const timeLabel = isNight ? "Night" : "Day";
  const progress = isNight ? dayPhase - 55 : dayPhase;

  const map = [];
  for (let y = 0; y < HEIGHT; y++) {
    let line = "";
    for (let x = 0; x < WIDTH; x++) {
      const e = entityAt(x, y);
      if (e) {
        if (e.type === "rabbit") line += "🐇";
        else if (e.type === "fox") line += "🦊";
        else line += "❓";
      } else if (world[y][x].grass) {
        line += "🌿";
      } else {
        line += "· ";
      }
    }
    map.push(line);
  }

  console.log("Ecosystem Simulator");
  console.log(`Tick: ${tick}/${MAX_TICKS} | ${timeLabel} ${progress}% | ${paused ? "PAUSED" : "RUNNING"}`);
  console.log("Legend: 🌿 grass  🐇 rabbit  🦊 fox");
  console.log("");

  for (const line of map) {
    console.log(line);
  }

  const rabbits = entities.filter(e => e.type === "rabbit").length;
  const foxes = entities.filter(e => e.type === "fox").length;
  const avgRabbitEnergy = avgEnergy("rabbit");
  const avgFoxEnergy = avgEnergy("fox");

  console.log("");
  console.log(`Rabbits: ${rabbits} | Foxes: ${foxes}`);
  console.log(`Avg rabbit energy: ${avgRabbitEnergy} | Avg fox energy: ${avgFoxEnergy}`);
  console.log("Controls: P = pause/resume | R = reset | Q = quit");
}

function avgEnergy(type) {
  const list = entities.filter(e => e.type === type && e.hp > 0);
  if (list.length === 0) return 0;
  return Math.round(list.reduce((s, e) => s + e.energy, 0) / list.length);
}

function reset() {
  tick = 0;
  dayPhase = 0;
  running = true;
  paused = false;
  makeWorld();
  spawnInitial();
  render();
  setTimeout(update, TICK_MS);
}

process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on("data", (buffer) => {
  const key = buffer.toString().toLowerCase();

  if (key === "q" || key === "\u0003") {
    console.log("\nBye!");
    process.exit(0);
  }

  if (key === "p") {
    paused = !paused;
    render();
    if (!paused && running) setTimeout(update, TICK_MS);
  }

  if (key === "r") {
    reset();
  }
});

makeWorld();
spawnInitial();
render();
setTimeout(update, TICK_MS);
