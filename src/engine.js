(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./board"));
  } else {
    root.Vyuha = root.Vyuha || {};
    Object.assign(root.Vyuha, factory(root.Vyuha));
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Board) {
  "use strict";

  var WHITE = Board.WHITE;
  var ORANGE = Board.ORANGE;
  var EMPTY = Board.EMPTY;
  var NODE_COUNT = Board.NODE_COUNT;
  var PIECES_PER_PLAYER = Board.PIECES_PER_PLAYER;
  var ADJACENCY = Board.ADJACENCY;
  var LINES_BY_NODE = Board.LINES_BY_NODE;

  var NO_CAPTURE_DRAW_PLIES = 40;
  var REPETITION_DRAW_COUNT = 3;

  function createInitialBoard() {
    var board = Array(NODE_COUNT).fill(EMPTY);
    for (var i = 0; i < PIECES_PER_PLAYER; i++) {
      board[i] = WHITE;
    }
    for (var j = PIECES_PER_PLAYER + 1; j < NODE_COUNT; j++) {
      board[j] = ORANGE;
    }
    return board;
  }

  function cloneBoard(board) {
    return board.slice();
  }

  function opponentOf(player) {
    return player === WHITE ? ORANGE : WHITE;
  }

  function countPieces(board, player) {
    var total = 0;
    for (var i = 0; i < board.length; i++) {
      if (board[i] === player) {
        total++;
      }
    }
    return total;
  }

  function getStepMoves(board, from) {
    var neighbors = ADJACENCY[from];
    var steps = [];
    for (var i = 0; i < neighbors.length; i++) {
      var to = neighbors[i];
      if (board[to] === EMPTY) {
        steps.push({ type: "step", from: from, to: to, seq: [] });
      }
    }
    return steps;
  }

  function getSingleJumps(board, from, player) {
    var opponent = opponentOf(player);
    var entries = LINES_BY_NODE[from];
    var jumps = [];

    for (var i = 0; i < entries.length; i++) {
      var line = entries[i].line;
      var at = entries[i].index;

      for (var dir = -1; dir <= 1; dir += 2) {
        var mid = line[at + dir];
        var to = line[at + 2 * dir];
        if (mid === undefined || to === undefined) {
          continue;
        }
        if (board[mid] === opponent && board[to] === EMPTY) {
          jumps.push({ from: from, over: mid, to: to });
        }
      }
    }

    return jumps;
  }

  function applyJump(board, jump, player) {
    var next = cloneBoard(board);
    next[jump.from] = EMPTY;
    next[jump.over] = EMPTY;
    next[jump.to] = player;
    return next;
  }

  function applyAction(board, action, player) {
    var next = cloneBoard(board);
    if (action.type === "step") {
      next[action.from] = EMPTY;
      next[action.to] = player;
      return next;
    }

    for (var i = 0; i < action.seq.length; i++) {
      var jump = action.seq[i];
      next[jump.from] = EMPTY;
      next[jump.over] = EMPTY;
      next[jump.to] = player;
    }
    return next;
  }

  function collectCaptureChains(state, origin, pos, player, seq, out) {
    var jumps = getSingleJumps(state, pos, player);
    for (var i = 0; i < jumps.length; i++) {
      var jump = jumps[i];
      var nextState = applyJump(state, jump, player);
      var nextSeq = seq.concat([{ from: jump.from, over: jump.over, to: jump.to }]);
      out.push({
        type: "capture",
        from: origin,
        to: jump.to,
        seq: nextSeq
      });
      collectCaptureChains(nextState, origin, jump.to, player, nextSeq, out);
    }
  }

  function getPieceActions(board, from, player) {
    if (board[from] !== player) {
      return [];
    }
    var out = getStepMoves(board, from);
    collectCaptureChains(board, from, from, player, [], out);
    return out;
  }

  function getLegalMoves(board, player) {
    var out = [];
    for (var from = 0; from < board.length; from++) {
      if (board[from] !== player) {
        continue;
      }
      var steps = getStepMoves(board, from);
      for (var s = 0; s < steps.length; s++) {
        out.push(steps[s]);
      }
      collectCaptureChains(board, from, from, player, [], out);
    }
    return out;
  }

  function hasAnyLegalMove(board, player) {
    for (var i = 0; i < board.length; i++) {
      if (board[i] !== player) {
        continue;
      }
      if (getStepMoves(board, i).length > 0 || getSingleJumps(board, i, player).length > 0) {
        return true;
      }
    }
    return false;
  }

  function getMovablePieces(board, player) {
    var movable = new Set();
    for (var i = 0; i < board.length; i++) {
      if (board[i] !== player) {
        continue;
      }
      if (getStepMoves(board, i).length > 0 || getSingleJumps(board, i, player).length > 0) {
        movable.add(i);
      }
    }
    return movable;
  }

  function getMobilityCount(board, player) {
    var total = 0;
    for (var i = 0; i < board.length; i++) {
      if (board[i] === player) {
        total += getStepMoves(board, i).length + getSingleJumps(board, i, player).length;
      }
    }
    return total;
  }

  function getBoardKey(board, turn) {
    var chars = "";
    for (var i = 0; i < board.length; i++) {
      chars += board[i] === null ? "." : board[i];
    }
    return chars + ":" + turn;
  }

  function evaluateOutcome(board, nextTurn, options) {
    var opts = options || {};
    var whiteCount = countPieces(board, WHITE);
    var orangeCount = countPieces(board, ORANGE);

    if (whiteCount === 0) {
      return { status: "win", winner: ORANGE, reason: "capture" };
    }
    if (orangeCount === 0) {
      return { status: "win", winner: WHITE, reason: "capture" };
    }
    if (!hasAnyLegalMove(board, nextTurn)) {
      return { status: "win", winner: opponentOf(nextTurn), reason: "stalemate" };
    }

    if (opts.positionCounts) {
      var key = getBoardKey(board, nextTurn);
      if ((opts.positionCounts[key] || 0) >= REPETITION_DRAW_COUNT) {
        return { status: "draw", winner: null, reason: "repetition" };
      }
    }

    if (typeof opts.quietPlies === "number" && opts.quietPlies >= NO_CAPTURE_DRAW_PLIES) {
      return { status: "draw", winner: null, reason: "quiet" };
    }

    return { status: "ongoing", winner: null, reason: null };
  }

  return {
    NO_CAPTURE_DRAW_PLIES: NO_CAPTURE_DRAW_PLIES,
    REPETITION_DRAW_COUNT: REPETITION_DRAW_COUNT,
    createInitialBoard: createInitialBoard,
    cloneBoard: cloneBoard,
    opponentOf: opponentOf,
    countPieces: countPieces,
    getStepMoves: getStepMoves,
    getSingleJumps: getSingleJumps,
    applyJump: applyJump,
    applyAction: applyAction,
    getPieceActions: getPieceActions,
    getLegalMoves: getLegalMoves,
    hasAnyLegalMove: hasAnyLegalMove,
    getMovablePieces: getMovablePieces,
    getMobilityCount: getMobilityCount,
    getBoardKey: getBoardKey,
    evaluateOutcome: evaluateOutcome
  };
});

