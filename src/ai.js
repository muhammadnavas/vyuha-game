(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./board"), require("./engine"));
  } else {
    root.Vyuha = root.Vyuha || {};
    Object.assign(root.Vyuha, factory(root.Vyuha, root.Vyuha));
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Board, Engine) {
  "use strict";

  var NODES = Board.NODES;
  var CENTER_NODE = Board.CENTER_NODE;
  var WHITE = Board.WHITE;
  var ORANGE = Board.ORANGE;

  var opponentOf = Engine.opponentOf;
  var countPieces = Engine.countPieces;
  var getSingleJumps = Engine.getSingleJumps;
  var getLegalMoves = Engine.getLegalMoves;
  var applyAction = Engine.applyAction;
  var getMobilityCount = Engine.getMobilityCount;
  var hasAnyLegalMove = Engine.hasAnyLegalMove;
  var getBoardKey = Engine.getBoardKey;

  var DIFFICULTY_CONFIG = {
    1: { label: "Easy", maxDepth: 2, nodeLimit: 4000, tolerance: 18 },
    2: { label: "Medium", maxDepth: 3, nodeLimit: 12000, tolerance: 0 },
    3: { label: "Hard", maxDepth: 6, nodeLimit: 45000, tolerance: 0 },
    4: { label: "Expert", maxDepth: 8, nodeLimit: 70000, tolerance: 0 }
  };

  // Ring weights favor the center hub (ring 0) and inner ring (ring 1) symmetrically.
  var RING_BONUS = [22, 9, 4, 0];

  function evaluateBoard(board, perspective, sideToMove) {
    var opponent = opponentOf(perspective);
    var myCount = countPieces(board, perspective);
    var theirCount = countPieces(board, opponent);

    if (theirCount === 0) {
      return 100000;
    }
    if (myCount === 0) {
      return -100000;
    }
    if (sideToMove && !hasAnyLegalMove(board, sideToMove)) {
      return sideToMove === perspective ? -90000 : 90000;
    }

    var positional = 0;
    var myJumps = 0;
    var theirJumps = 0;

    for (var i = 0; i < board.length; i++) {
      var cell = board[i];
      if (cell === perspective) {
        positional += RING_BONUS[NODES[i].ring];
        myJumps += getSingleJumps(board, i, perspective).length;
      } else if (cell === opponent) {
        positional -= RING_BONUS[NODES[i].ring];
        theirJumps += getSingleJumps(board, i, opponent).length;
      }
    }

    var mobility = getMobilityCount(board, perspective) - getMobilityCount(board, opponent);
    var threatBalance =
      sideToMove === opponent
        ? myJumps * 3 - theirJumps * 16
        : myJumps * 10 - theirJumps * 6;

    return (myCount - theirCount) * 150 + positional + mobility * 2 + threatBalance;
  }

  function orderMoves(moves, preferredMove) {
    var ordered = moves.slice().sort(function (a, b) {
      var capDiff = b.seq.length - a.seq.length;
      if (capDiff !== 0) {
        return capDiff;
      }
      var ringDiff = NODES[a.to].ring - NODES[b.to].ring;
      if (ringDiff !== 0) {
        return ringDiff;
      }
      if (a.to === CENTER_NODE && b.to !== CENTER_NODE) {
        return -1;
      }
      if (b.to === CENTER_NODE && a.to !== CENTER_NODE) {
        return 1;
      }
      return 0;
    });

    if (preferredMove) {
      for (var i = 0; i < ordered.length; i++) {
        if (isSameAction(ordered[i], preferredMove)) {
          var chosen = ordered.splice(i, 1)[0];
          ordered.unshift(chosen);
          break;
        }
      }
    }

    return ordered;
  }

  function isSameAction(a, b) {
    if (!a || !b || a.type !== b.type || a.from !== b.from || a.to !== b.to) {
      return false;
    }
    if (a.seq.length !== b.seq.length) {
      return false;
    }
    for (var i = 0; i < a.seq.length; i++) {
      if (a.seq[i].over !== b.seq[i].over || a.seq[i].to !== b.seq[i].to) {
        return false;
      }
    }
    return true;
  }

  function minimax(board, depth, alpha, beta, perspective, maximizing, context) {
    context.nodes++;
    var sideToMove = maximizing ? perspective : opponentOf(perspective);

    if (context.nodes > context.limit) {
      context.aborted = true;
      return evaluateBoard(board, perspective, sideToMove);
    }

    var myCount = countPieces(board, perspective);
    var theirCount = countPieces(board, opponentOf(perspective));

    if (myCount === 0) {
      return -100000 - depth;
    }
    if (theirCount === 0) {
      return 100000 + depth;
    }
    if (depth <= 0) {
      return evaluateBoard(board, perspective, sideToMove);
    }

    var moves = orderMoves(getLegalMoves(board, sideToMove), null);
    if (moves.length === 0) {
      return maximizing ? -90000 - depth : 90000 + depth;
    }

    if (maximizing) {
      var best = -Infinity;
      for (var i = 0; i < moves.length; i++) {
        var nextBoard = applyAction(board, moves[i], sideToMove);
        var val = minimax(nextBoard, depth - 1, alpha, beta, perspective, false, context);
        if (context.aborted) {
          return val;
        }
        if (val > best) {
          best = val;
        }
        if (best > alpha) {
          alpha = best;
        }
        if (beta <= alpha) {
          break;
        }
      }
      return best;
    }

    var worst = Infinity;
    for (var j = 0; j < moves.length; j++) {
      var oppNextBoard = applyAction(board, moves[j], sideToMove);
      var oppVal = minimax(oppNextBoard, depth - 1, alpha, beta, perspective, true, context);
      if (context.aborted) {
        return oppVal;
      }
      if (oppVal < worst) {
        worst = oppVal;
      }
      if (worst < beta) {
        beta = worst;
      }
      if (beta <= alpha) {
        break;
      }
    }
    return worst;
  }

  function adjustScoreForRepetition(rawScore, nextBoard, nextTurn, positionCounts) {
    if (!positionCounts || Math.abs(rawScore) >= 90000) {
      return rawScore;
    }
    var key = getBoardKey(nextBoard, nextTurn);
    var seen = positionCounts[key] || 0;
    if (seen >= Engine.REPETITION_DRAW_COUNT - 1) {
      // Threefold repetition triggers an immediate draw (value 0); slight -1 tiebreak avoids draws when ahead.
      return rawScore > 0 ? -1 : 0;
    }
    if (seen === 1 && Math.abs(rawScore) < 50000) {
      return rawScore - 4;
    }
    return rawScore;
  }

  function chooseAiMove(board, player, level, options) {
    var activePlayer = player || ORANGE;
    var opts = options || {};
    var config = DIFFICULTY_CONFIG[Number(level)] || DIFFICULTY_CONFIG[2];
    var legalMoves = getLegalMoves(board, activePlayer);
    if (legalMoves.length === 0) {
      return null;
    }
    if (legalMoves.length === 1) {
      return legalMoves[0];
    }

    var rng = typeof opts.rng === "function" ? opts.rng : Math.random;
    var nextPlayer = opponentOf(activePlayer);
    var preferredMove = null;
    var completedResults = null;

    // Each iterative-deepening pass receives a fresh node budget. An incomplete
    // pass is discarded, so the AI never ranks moves using a partially searched tree.
    for (var depth = 1; depth <= config.maxDepth; depth++) {
      var context = { nodes: 0, limit: config.nodeLimit, aborted: false };
      var orderedRoot = orderMoves(legalMoves, preferredMove);
      var depthResults = [];
      var depthAborted = false;
      var alpha = -Infinity;

      // Share alpha between root moves. This lets the opponent's minimax search
      // prune branches that cannot beat the best move already found.
      for (var i = 0; i < orderedRoot.length; i++) {
        var move = orderedRoot[i];
        var nextBoard = applyAction(board, move, activePlayer);
        var rawScore = minimax(nextBoard, depth - 1, alpha, Infinity, activePlayer, false, context);

        if (context.aborted) {
          depthAborted = true;
          break;
        }

        var adjusted = adjustScoreForRepetition(rawScore, nextBoard, nextPlayer, opts.positionCounts);
        depthResults.push({ move: move, score: adjusted });

        if (rawScore > alpha) {
          alpha = rawScore;
        }
      }

      if (depthAborted || depthResults.length !== orderedRoot.length) {
        break;
      }

      depthResults.sort(function (a, b) {
        return b.score - a.score;
      });
      completedResults = depthResults;
      preferredMove = depthResults[0].move;

      if (depthResults[0].score >= 90000) {
        break;
      }
    }

    if (!completedResults || completedResults.length === 0) {
      return legalMoves[0];
    }

    var bestScore = completedResults[0].score;
    var tolerance = Math.abs(bestScore) >= 50000 ? 0 : config.tolerance;
    var candidates = completedResults.filter(function (entry) {
      return entry.score >= bestScore - tolerance;
    });

    var picked = candidates[Math.floor(rng() * candidates.length)] || completedResults[0];
    return picked.move;
  }


  return {
    DIFFICULTY_CONFIG: DIFFICULTY_CONFIG,
    evaluateBoard: evaluateBoard,
    chooseAiMove: chooseAiMove
  };
});
