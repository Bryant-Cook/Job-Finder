// src/components/Backdrop.tsx
// The tile layer: a map grid around your location across the top of the page,
// and groups of map tiles in the side margins further down. Decorative.

const COLS = 30;
const ROWS = 17;
const YOU = { x: 21, y: 4 };
// Jobs on the map, as column and row. Colored tiles fail contrast under the
// gray intro text. In rows 0 to 6, where the intro sits, every job is in
// column 19 or higher, which stays right of the intro from 1200px wide up.
const JOBS = new Set(["19,1", "25,2", "23,7", "18,7", "26,5", "19,6", "27,9", "20,10", "24,0", "28,3"]);

function MapTiles() {
  const tiles = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const dx = Math.abs(x - YOU.x);
      const dy = Math.abs(y - YOU.y);
      const kind = dx + dy === 0 ? "tile--you" : dx + dy === 1 ? "tile--near" : JOBS.has(`${x},${y}`) ? "tile--job" : (x + y) % 3 === 0 ? "tile--far" : "";
      // The map ripples out from your tile.
      const delay = `tile--d${Math.min(16, Math.max(dx, dy))}`;
      tiles.push(<span key={`${x},${y}`} className={["tile", delay, kind].filter(Boolean).join(" ")} />);
    }
  }
  return <div className="backdrop__grid">{tiles}</div>;
}

// Small groups of tiles in the side margins: shapes of 1 to 6 tiles, placed at
// random columns and rows. A fixed seed keeps the layout the same on every visit.
const SIDE_COLS = 8;
const SIDE_ROWS = 52;
type Cell = [number, number];
const SHAPES: Cell[][][] = [
  [[[0, 0]]],
  [[[0, 0], [1, 0]], [[0, 0], [0, 1]]],
  [[[0, 0], [1, 0], [2, 0]], [[0, 0], [1, 0], [0, 1]], [[0, 0], [0, 1], [0, 2]], [[1, 0], [0, 1], [1, 1]]],
  [[[0, 0], [1, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [2, 0], [1, 1]], [[0, 0], [0, 1], [1, 1], [1, 2]], [[0, 0], [1, 0], [2, 0], [3, 0]]],
  [[[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]], [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1]], [[0, 0], [0, 1], [1, 1], [2, 1], [2, 2]]],
  [[[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]], [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]], [[1, 0], [0, 1], [1, 1], [2, 1], [0, 2], [2, 2]]],
];

function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sideLayout(side: 0 | 1) {
  const rand = random(side ? 911 : 457);
  const kinds = new Map<string, string>();
  const taken = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (kinds.has(`${x + dx},${y + dy}`)) return true;
    return false;
  };
  // On the right, the map at the top of the page reaches into the margin, and
  // its tiles sit on a different grid. Right-side groups start below the map
  // (row 7, about 51rem down the page) so no tile sits between map tiles.
  for (let tries = 0, y = side ? 7 : 0; y < SIDE_ROWS && tries < 400; tries++) {
    const options = SHAPES[Math.floor(rand() * 6)];
    const shape = options[Math.floor(rand() * options.length)];
    const w = Math.max(...shape.map(([x]) => x)) + 1;
    const h = Math.max(...shape.map(([, yy]) => yy)) + 1;
    // Most groups sit near the content, where every screen shows them.
    const reach = Math.floor(Math.pow(rand(), 1.6) * (SIDE_COLS - w + 1));
    const x0 = side ? reach : SIDE_COLS - w - reach;
    if (y + h > SIDE_ROWS || shape.some(([dx, dy]) => taken(x0 + dx, y + dy))) {
      y += 1;
      continue;
    }
    const lit = rand() < 0.5 ? Math.floor(rand() * shape.length) : -1;
    // Tiles in a group draw in one after another: tile--d0 to tile--d5.
    shape.forEach(([dx, dy], i) => kinds.set(`${x0 + dx},${y + dy}`, `tile--d${i} ${i === lit ? "tile--job" : rand() < 0.5 ? "tile--far" : ""}`.trim()));
    // The next group starts zero to four rows lower, so groups sit side by side too.
    y += Math.floor(rand() * 5);
  }
  return kinds;
}

function Side({ side }: { side: 0 | 1 }) {
  const kinds = sideLayout(side);
  const tiles = [];
  for (let y = 0; y < SIDE_ROWS; y++) {
    for (let x = 0; x < SIDE_COLS; x++) {
      const kind = kinds.get(`${x},${y}`);
      tiles.push(<span key={`${x},${y}`} className={kind ? `tile ${kind}` : "tile tile--gap"} />);
    }
  }
  return <div className={`backdrop__grid backdrop__grid--${side ? "right" : "left"}`}>{tiles}</div>;
}

export default function Backdrop() {
  return (
    <>
      <div className="backdrop backdrop--map" aria-hidden="true">
        <MapTiles />
      </div>
      <div className="backdrop backdrop--sides" aria-hidden="true">
        <Side side={0} />
        <Side side={1} />
      </div>
    </>
  );
}
