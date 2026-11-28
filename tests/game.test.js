"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");

var Board = require("../src/board");
var Engine = require("../src/engine");
var AI = require("../src/ai");
var initApp = require("../src/app");

function createEmptyBoard() {
  return Array(Board.NODE_COUNT).fill(Board.EMPTY);
}

function createMockDom() {
  var elements = {};

  function makeNode(tag, id) {
    var classSet = new Set();
    var listeners = {};
    var node = {
      tagName: tag,
      id: id || "",
      children: [],
      childNodes: [],
      dataset: {},
      style: {},
      disabled: false,
      value: "2",
      textContent: "",
      _innerHTML: "",
      attributes: {},
      set innerHTML(val) {
        this._innerHTML = val;
        if (val === "") {
          this.children = [];
          this.childNodes = [];
        }
      },
      get innerHTML() {
        return this._innerHTML;
      },
      set className(val) {
        classSet = new Set(String(val).split(/\s+/).filter(Boolean));
      },
      get className() {
        return Array.from(classSet).join(" ");
      },
      classList: {
        add: function (c) {
          classSet.add(c);
        },
        remove: function (c) {
          classSet.delete(c);
        },
        toggle: function (c, force) {
          if (force === undefined) {
            if (classSet.has(c)) classSet.delete(c);
            else classSet.add(c);
          } else if (force) {
            classSet.add(c);
          } else {
            classSet.delete(c);
          }
        },
        contains: function (c) {
          return classSet.has(c);
        }
      },
      setAttribute: function (k, v) {
        this.attributes[k] = String(v);
        if (k === "class") {
          this.className = v;
        } else if (k.indexOf("data-") === 0) {
          this.dataset[k.slice(5)] = String(v);
        }
      },
      appendChild: function (child) {
        child.parentNode = this;
        this.children.push(child);
        this.childNodes.push(child);
        return child;
      },
      addEventListener: function (type, fn) {
        listeners[type] = listeners[type] || [];
        listeners[type].push(fn);
      },
      dispatch: function (type, event) {
        var list = listeners[type] || [];
        for (var i = 0; i < list.length; i++) {
          list[i](event);
        }
      },
      contains: function (target) {
        if (target === this) return true;
        return this.children.some(function (c) {
          return c.contains(target);
        });
      },
      closest: function (selector) {
        if (selector === "[data-node]") {
          var cur = this;
          while (cur) {
            if (cur.dataset && cur.dataset.node !== undefined) return cur;
            cur = cur.parentNode;
          }
        }
        return null;
      },
      querySelector: function (selector) {
        var match = selector.match(/^\[data-node="(\d+)"\]$/);
        if (match) {
          var targetId = match[1];
          return (
            this.children.find(function (c) {
              return c.dataset && c.dataset.node === targetId;
            }) || null
          );
        }
        return null;
      },
      getBoundingClientRect: function () {
        return {
          left: 0,
          top: 0,
          width: Board.VIEWBOX.width,
          height: Board.VIEWBOX.height
        };
      },
      focus: function () {
        doc.activeElement = this;
      }
    };
    if (id) {
      elements[id] = node;
    }
    return node;
  }

  var ids = [
    "board",
    "edges",
    "lastMoveLayer",
    "pits",
    "dragLayer",
    "boardHint",
    "turnDot",
    "turnText",
    "moveCounter",
    "phaseText",
    "whiteCard",
    "orangeCard",
    "whiteCount",
    "whiteCaptured",
    "whiteTray",
    "orangeCount",
    "orangeCaptured",
    "orangeTray",
    "orangeName",
    "localMode",
    "aiMode",
    "difficultyGroup",
    "difficulty",
    "newGame",
    "undo",
    "chainBox",
    "endChain",
    "cancelChain",
    "message",
    "moveLog",
    "overlay",
    "resultTitle",
    "resultText",
    "playAgain",
    "reviewBoard"
  ];
  ids.forEach(function (id) {
    makeNode("div", id);
  });

  var docListeners = {};
  var doc = {
    activeElement: null,
    body: makeNode("body"),
    getElementById: function (id) {
      return elements[id];
    },
    createElement: function (tag) {
      return makeNode(tag);
    },
    createTextNode: function (text) {
      return { nodeType: 3, textContent: String(text) };
    },
    createElementNS: function (_ns, tag) {
      return makeNode(tag);
    },
    addEventListener: function (type, fn) {
      docListeners[type] = docListeners[type] || [];
      docListeners[type].push(fn);
    },
    dispatch: function (type, event) {
      var list = docListeners[type] || [];
      for (var i = 0; i < list.length; i++) {
        list[i](event);
      }
    }
  };

  var timers = {};
  var nextTimerId = 1;
  var win = {
    setTimeout: function (fn) {
      var tid = nextTimerId++;
      timers[tid] = fn;
      return tid;
    },
    clearTimeout: function (tid) {
      delete timers[tid];
    },
    flushTimers: function () {
      Object.keys(timers).forEach(function (tid) {
        var fn = timers[tid];
        delete timers[tid];
        fn();
      });
    },
    activeTimerCount: function () {
      return Object.keys(timers).length;
    }
  };

  return { doc: doc, win: win, elements: elements };
}

test("board geometry has 19 non-overlapping pits and strictly collinear lines", function () {
  assert.equal(Board.NODES.length, 19);
  assert.equal(Board.LINES.length, 9);

  Board.LINES.forEach(function (line) {
    for (var i = 0; i <= line.length - 3; i++) {
      var a = Board.NODES[line[i]];
      var b = Board.NODES[line[i + 1]];
      var c = Board.NODES[line[i + 2]];
      var cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      assert.equal(cross, 0, "Expected collinear nodes for " + line.join("-"));
    }
  });

  var minGap = Infinity;
  for (var i = 0; i < Board.NODES.length; i++) {
    for (var j = i + 1; j < Board.NODES.length; j++) {
      var dx = Board.NODES[i].x - Board.NODES[j].x;
      var dy = Board.NODES[i].y - Board.NODES[j].y;
      var gap = Math.hypot(dx, dy) - 2 * Board.PIT_RADIUS;
      if (gap < minGap) {
        minGap = gap;
      }
    }
  }
  assert.ok(minGap > 8, "Expected clear pit spacing > 8px, got " + minGap);
});

test("initial board setup and opening legal moves are accurate", function () {
  var board = Engine.createInitialBoard();
  assert.equal(Engine.countPieces(board, Board.WHITE), 9);
  assert.equal(Engine.countPieces(board, Board.ORANGE), 9);
  assert.equal(board[Board.CENTER_NODE], Board.EMPTY);

  var whiteMoves = Engine.getLegalMoves(board, Board.WHITE);
  assert.equal(whiteMoves.length, 3);
  assert.deepEqual(
    whiteMoves.map(function (m) {
      return [m.from, m.to];
    }),
    [
      [6, 9],
      [7, 9],
      [8, 9]
    ]
  );
  assert.ok(
    whiteMoves.every(function (m) {
      return m.type === "step";
    })
  );
});

test("captures jump only over adjacent enemy pieces along straight lines", function () {
  var board = createEmptyBoard();
  board[6] = Board.WHITE;
  board[9] = Board.ORANGE;
  board[7] = Board.WHITE;

  var jumps = Engine.getSingleJumps(board, 6, Board.WHITE);
  assert.equal(jumps.length, 1);
  assert.deepEqual(jumps[0], { from: 6, over: 9, to: 10 });

  board[10] = Board.ORANGE;
  var blockedJumps = Engine.getSingleJumps(board, 6, Board.WHITE);
  assert.equal(blockedJumps.length, 0);
});

test("multi-jump capture chains support both partial stopping and full chains", function () {
  var board = createEmptyBoard();
  board[0] = Board.WHITE;
  board[3] = Board.ORANGE;
  board[9] = Board.ORANGE;
  board[13] = Board.ORANGE;

  var actions = Engine.getPieceActions(board, 0, Board.WHITE);
  var captures = actions.filter(function (a) {
    return a.type === "capture";
  });

  assert.deepEqual(
    captures.map(function (c) {
      return c.to;
    }),
    [6, 10, 16]
  );

  var afterFullChain = Engine.applyAction(board, captures[2], Board.WHITE);
  assert.equal(afterFullChain[0], Board.EMPTY);
  assert.equal(afterFullChain[3], Board.EMPTY);
  assert.equal(afterFullChain[9], Board.EMPTY);
  assert.equal(afterFullChain[13], Board.EMPTY);
  assert.equal(afterFullChain[16], Board.WHITE);
  assert.equal(Engine.countPieces(afterFullChain, Board.ORANGE), 0);
});

test("outcome evaluation detects capture win, stalemate win, and draws", function () {
  var emptyOrange = createEmptyBoard();
  emptyOrange[0] = Board.WHITE;
  assert.deepEqual(Engine.evaluateOutcome(emptyOrange, Board.ORANGE), {
    status: "win",
    winner: Board.WHITE,
    reason: "capture"
  });

  var trapped = createEmptyBoard();
  trapped[18] = Board.ORANGE;
  trapped[17] = Board.WHITE;
  trapped[16] = Board.WHITE;
  trapped[15] = Board.WHITE;
  trapped[12] = Board.WHITE;
  assert.deepEqual(Engine.evaluateOutcome(trapped, Board.ORANGE), {
    status: "win",
    winner: Board.WHITE,
    reason: "stalemate"
  });

  var board = Engine.createInitialBoard();
  var key = Engine.getBoardKey(board, Board.WHITE);
  var counts = {};
  counts[key] = 3;
  assert.deepEqual(Engine.evaluateOutcome(board, Board.WHITE, { positionCounts: counts }), {
    status: "draw",
    winner: null,
    reason: "repetition"
  });

  assert.deepEqual(Engine.evaluateOutcome(board, Board.WHITE, { quietPlies: 40 }), {
    status: "draw",
    winner: null,
    reason: "quiet"
  });
});

test("AI chooses winning capture and completes full AI-vs-AI game cleanly", function () {
  var winBoard = createEmptyBoard();
  winBoard[10] = Board.ORANGE;
  winBoard[9] = Board.WHITE;
  [1, 2, 3, 4].forEach(function (level) {
    var move = AI.chooseAiMove(winBoard, Board.ORANGE, level, {
      rng: function () {
        return 0;
      }
    });
    assert.ok(move, "Expected a legal move for difficulty " + level);
    assert.equal(move.type, "capture");
    assert.equal(move.from, 10);
    assert.equal(move.to, 6);
  });

  var board = Engine.createInitialBoard();
  var turn = Board.WHITE;
  var counts = {};
  counts[Engine.getBoardKey(board, turn)] = 1;
  var quietPlies = 0;
  var outcome = { status: "ongoing" };
  var plies = 0;

  while (outcome.status === "ongoing" && plies < 200) {
    var level = turn === Board.WHITE ? 2 : 3;
    var move = AI.chooseAiMove(board, turn, level, {
      positionCounts: counts,
      rng: function () {
        return 0.25;
      }
    });
    assert.ok(move, "Expected legal move at ply " + plies);
    board = Engine.applyAction(board, move, turn);
    quietPlies = move.type === "capture" ? 0 : quietPlies + 1;
    turn = Engine.opponentOf(turn);
    var key = Engine.getBoardKey(board, turn);
    counts[key] = (counts[key] || 0) + 1;
    outcome = Engine.evaluateOutcome(board, turn, { positionCounts: counts, quietPlies: quietPlies });
    plies++;
  }

  assert.notEqual(outcome.status, "ongoing", "AI game should terminate cleanly");
});

test("UI controller supports chain continuation, stopping early, cancellation, keyboard, and timer safety", function () {
  var mock = createMockDom();
  var app = initApp(mock.doc, mock.win);
  var state = app.getState();

  function setCustomMultiJumpBoard() {
    state.board = createEmptyBoard();
    state.board[0] = Board.WHITE;
    state.board[3] = Board.ORANGE;
    state.board[9] = Board.ORANGE;
    state.board[18] = Board.ORANGE;
    state.turn = Board.WHITE;
    state.history = [];
    state.moveRecords = [];
    state.pending = null;
    state.selected = null;
    state.validSteps = [];
    state.validCaptures = [];
  }

  function clickPit(nodeId) {
    var pit = mock.elements.pits.querySelector('[data-node="' + nodeId + '"]');
    assert.ok(pit, "Pit " + nodeId + " should be rendered");
    mock.elements.board.dispatch("click", { target: pit });
  }

  setCustomMultiJumpBoard();
  clickPit(0);
  clickPit(6);
  assert.ok(state.pending, "Pending chain should remain active");
  assert.ok(mock.elements.chainBox.classList.contains("visible"), "Chain box should be visible");
  assert.equal(mock.elements.undo.disabled, false, "Undo should be enabled during a pending chain");

  clickPit(10);
  assert.equal(state.pending, null, "Chain should finalize when no further jump exists");
  assert.equal(state.turn, Board.ORANGE);
  assert.equal(state.board[10], Board.WHITE);
  assert.equal(state.moveRecords.length, 1);

  app.undoLastTurn();
  assert.equal(state.turn, Board.WHITE);
  assert.equal(state.board[0], Board.WHITE);
  assert.equal(state.board[3], Board.ORANGE);
  assert.equal(state.board[9], Board.ORANGE);
  assert.equal(state.moveRecords.length, 0);

  clickPit(0);
  clickPit(6);
  mock.elements.endChain.dispatch("click", {});
  assert.equal(state.pending, null);
  assert.equal(state.turn, Board.ORANGE);
  assert.equal(state.board[6], Board.WHITE);
  assert.equal(state.board[9], Board.ORANGE);

  app.undoLastTurn();
  clickPit(0);
  clickPit(6);
  mock.elements.cancelChain.dispatch("click", {});
  assert.equal(state.pending, null);
  assert.equal(state.turn, Board.WHITE);
  assert.equal(state.board[0], Board.WHITE);
  assert.equal(state.board[3], Board.ORANGE);

  var pit0 = mock.elements.pits.querySelector('[data-node="0"]');
  mock.elements.board.dispatch("keydown", {
    key: "Enter",
    target: pit0,
    preventDefault: function () {}
  });
  assert.equal(state.selected, 0);
  mock.doc.dispatch("keydown", { key: "Escape" });
  assert.equal(state.selected, null);

  app.setMode("ai");
  clickPit(7);
  clickPit(9);
  assert.equal(mock.win.activeTimerCount(), 1, "AI move timer should be queued");
  app.startNewGame();
  assert.equal(mock.win.activeTimerCount(), 0, "New game must cancel queued AI timer");
  mock.win.flushTimers();
  assert.equal(state.turn, Board.WHITE, "Cancelled AI timer must not alter new game");
});

test("pointer drag-and-drop moves pieces, previews captures, updates trays, and snaps back off-target", function () {
  var mock = createMockDom();
  var app = initApp(mock.doc, mock.win);
  var state = app.getState();

  function dragPit(fromId, toX, toY, viaMoveCheck) {
    var fromPit = mock.elements.pits.querySelector('[data-node="' + fromId + '"]');
    var fromNode = Board.NODES[fromId];

    mock.elements.board.dispatch("pointerdown", {
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      clientX: fromNode.x,
      clientY: fromNode.y,
      target: fromPit
    });

    mock.elements.board.dispatch("pointermove", {
      pointerId: 1,
      clientX: toX,
      clientY: toY
    });

    if (viaMoveCheck) {
      viaMoveCheck();
    }

    mock.elements.board.dispatch("pointerup", {
      pointerId: 1,
      clientX: toX,
      clientY: toY
    });
  }

  // 1. Off-target drop snaps piece back cleanly without making a move.
  dragPit(7, 45, 45, function () {
    assert.ok(mock.doc.body.classList.contains("is-dragging"), "Body should carry dragging cursor state");
    assert.ok(mock.elements.dragLayer.children.length > 0, "Floating drag elements should exist");
  });
  assert.equal(mock.doc.body.classList.contains("is-dragging"), false);
  assert.equal(mock.elements.dragLayer.children.length, 0);
  assert.equal(state.board[7], Board.WHITE);
  assert.equal(state.turn, Board.WHITE);

  // 2. Dragging White piece 7 to Center 9 executes step move.
  var center = Board.NODES[9];
  dragPit(7, center.x + 8, center.y - 6);
  assert.equal(state.board[7], Board.EMPTY);
  assert.equal(state.board[9], Board.WHITE);
  assert.equal(state.turn, Board.ORANGE);
  assert.equal(state.moveRecords.length, 1);

  // 3. Dragging Orange piece 11 over White 9 to pit 7 executes capture and updates trays + victim preview.
  var pit7 = Board.NODES[7];
  dragPit(11, pit7.x, pit7.y, function () {
    var victimEl = mock.elements.pits.querySelector('[data-node="9"]');
    var targetEl = mock.elements.pits.querySelector('[data-node="7"]');
    assert.ok(victimEl.classList.contains("capture-victim"), "Jumped piece should show capture preview");
    assert.ok(targetEl.classList.contains("drop-hover"), "Target pit should show drop-hover highlight");
  });
  assert.equal(state.board[9], Board.EMPTY);
  assert.equal(state.board[7], Board.ORANGE);
  assert.equal(state.turn, Board.WHITE);

  var filledOrangeTraySlots = mock.elements.orangeTray.children.filter(function (slot) {
    return slot.classList.contains("filled");
  });
  assert.equal(filledOrangeTraySlots.length, 1, "Orange tray should show 1 captured white marble");

  // 4. Document-level pointerup fallback cleans up active drag if pointer leaves board.
  var pit6 = mock.elements.pits.querySelector('[data-node="6"]');
  mock.elements.board.dispatch("pointerdown", {
    pointerId: 9,
    pointerType: "mouse",
    button: 0,
    clientX: Board.NODES[6].x,
    clientY: Board.NODES[6].y,
    target: pit6
  });
  mock.doc.dispatch("pointermove", {
    pointerId: 9,
    clientX: 10,
    clientY: 10
  });
  assert.ok(mock.doc.body.classList.contains("is-dragging"));
  mock.doc.dispatch("pointerup", {
    pointerId: 9,
    clientX: 10,
    clientY: 10
  });
  assert.equal(mock.doc.body.classList.contains("is-dragging"), false);

  // 5. Clicking a different pit immediately after an off-target drag snapback still registers.
  var pit8 = mock.elements.pits.querySelector('[data-node="8"]');
  mock.elements.board.dispatch("click", { target: pit8 });
  assert.equal(state.selected, 8);
});

test("AI detects stalemate wins at leaf depth and handles repetition draws accurately", function () {
  // White piece at 18 can be trapped by Orange moving 11 -> 12 (when Orange already holds 15, 16, 17).
  var stalemateSetup = createEmptyBoard();
  stalemateSetup[18] = Board.WHITE;
  stalemateSetup[17] = Board.ORANGE;
  stalemateSetup[16] = Board.ORANGE;
  stalemateSetup[15] = Board.ORANGE;
  stalemateSetup[11] = Board.ORANGE;
  // White has only pit 12 free; Orange at 11 moving to 12 leaves White with 0 legal moves!
  var bestEasy = AI.chooseAiMove(stalemateSetup, Board.ORANGE, 1, {
    rng: function () {
      return 0;
    }
  });
  assert.equal(bestEasy.from, 11);
  assert.equal(bestEasy.to, 12);

  // When heavily ahead, AI avoids repeating a 2x-seen position into a draw if an alternative winning move exists.
  var aheadBoard = createEmptyBoard();
  aheadBoard[9] = Board.ORANGE;
  aheadBoard[7] = Board.ORANGE;
  aheadBoard[0] = Board.WHITE;
  var counts = {};
  var repeatBoard = Engine.applyAction(aheadBoard, { type: "step", from: 9, to: 10, seq: [] }, Board.ORANGE);
  counts[Engine.getBoardKey(repeatBoard, Board.WHITE)] = 2;

  var move = AI.chooseAiMove(aheadBoard, Board.ORANGE, 2, {
    positionCounts: counts,
    rng: function () {
      return 0;
    }
  });
  assert.ok(!(move.from === 9 && move.to === 10), "AI ahead should avoid stepping into threefold repetition draw");
});
