(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Vyuha = root.Vyuha || {};
    Object.assign(root.Vyuha, factory());
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var WHITE = "W";
  var ORANGE = "O";
  var EMPTY = null;

  var NODE_COUNT = 19;
  var CENTER_NODE = 9;
  var PIECES_PER_PLAYER = 9;

  var VIEWBOX = { width: 600, height: 640 };
  var PIT_RADIUS = 22;
  var PIT_INNER_RADIUS = 16;
  var PIECE_RADIUS = 15;

  var CENTER_X = 300;
  var CENTER_Y = 320;
  var STEP_X = 60;
  var STEP_Y = 76;

  // Build symmetric 19-node hourglass coordinates so every diagonal line is strictly collinear
  // and adjacent pits maintain clear visual spacing even on the innermost rows.
  var NODES = [];
  var ROWS = [];
  var nextId = 0;

  for (var topRowIndex = 0; topRowIndex < 3; topRowIndex++) {
    var topDist = 3 - topRowIndex;
    var topY = CENTER_Y - topDist * STEP_Y;
    var topXs = [CENTER_X - topDist * STEP_X, CENTER_X, CENTER_X + topDist * STEP_X];
    var topRow = [];
    for (var tc = 0; tc < 3; tc++) {
      NODES.push({ id: nextId, x: topXs[tc], y: topY, row: topRowIndex, col: tc, ring: topDist });
      topRow.push(nextId++);
    }
    ROWS.push(topRow);
  }

  NODES.push({ id: CENTER_NODE, x: CENTER_X, y: CENTER_Y, row: 3, col: 1, ring: 0 });
  nextId++;

  for (var botRowIndex = 0; botRowIndex < 3; botRowIndex++) {
    var botDist = botRowIndex + 1;
    var botY = CENTER_Y + botDist * STEP_Y;
    var botXs = [CENTER_X + botDist * STEP_X, CENTER_X, CENTER_X - botDist * STEP_X];
    var botRow = [];
    for (var bc = 0; bc < 3; bc++) {
      NODES.push({ id: nextId, x: botXs[bc], y: botY, row: botRowIndex + 4, col: bc, ring: botDist });
      botRow.push(nextId++);
    }
    ROWS.push(botRow);
  }

  var LINES = ROWS.concat([
    [0, 3, 6, CENTER_NODE, 10, 13, 16],
    [1, 4, 7, CENTER_NODE, 11, 14, 17],
    [2, 5, 8, CENTER_NODE, 12, 15, 18]
  ]);

  var adjacencySets = Array.from({ length: NODE_COUNT }, function () {
    return new Set();
  });
  var EDGES = [];
  var edgeKeys = new Set();

  LINES.forEach(function (line) {
    for (var i = 0; i < line.length - 1; i++) {
      var a = line[i];
      var b = line[i + 1];
      adjacencySets[a].add(b);
      adjacencySets[b].add(a);
      var key = a < b ? a + "-" + b : b + "-" + a;
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        EDGES.push([a, b]);
      }
    }
  });

  var ADJACENCY = adjacencySets.map(function (set) {
    return Array.from(set);
  });

  var LINES_BY_NODE = NODES.map(function (node) {
    return LINES.reduce(function (acc, line) {
      var index = line.indexOf(node.id);
      if (index >= 0) {
        acc.push({ line: line, index: index });
      }
      return acc;
    }, []);
  });

  return {
    WHITE: WHITE,
    ORANGE: ORANGE,
    EMPTY: EMPTY,
    NODE_COUNT: NODE_COUNT,
    CENTER_NODE: CENTER_NODE,
    PIECES_PER_PLAYER: PIECES_PER_PLAYER,
    VIEWBOX: VIEWBOX,
    PIT_RADIUS: PIT_RADIUS,
    PIT_INNER_RADIUS: PIT_INNER_RADIUS,
    PIECE_RADIUS: PIECE_RADIUS,
    NODES: NODES,
    ROWS: ROWS,
    LINES: LINES,
    EDGES: EDGES,
    ADJACENCY: ADJACENCY,
    LINES_BY_NODE: LINES_BY_NODE
  };
});

