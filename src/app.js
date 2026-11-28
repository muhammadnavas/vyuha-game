(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./board"), require("./engine"), require("./ai"));
  } else {
    root.Vyuha = root.Vyuha || {};
    root.Vyuha.initApp = factory(root.Vyuha, root.Vyuha, root.Vyuha);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Board, Engine, AI) {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var WHITE = Board.WHITE;
  var ORANGE = Board.ORANGE;
  var CENTER_NODE = Board.CENTER_NODE;
  var VIEWBOX = Board.VIEWBOX;
  var NODES = Board.NODES;
  var EDGES = Board.EDGES;
  var PIECES_PER_PLAYER = Board.PIECES_PER_PLAYER;
  var PIT_RADIUS = Board.PIT_RADIUS;
  var PIT_INNER_RADIUS = Board.PIT_INNER_RADIUS;
  var PIECE_RADIUS = Board.PIECE_RADIUS;

  var DRAG_THRESHOLD_PX = 6;
  var DROP_SNAP_RADIUS = PIT_RADIUS + 20;
  var MAGNET_RADIUS = 14;

  function createSvgElement(doc, tag, attrs) {
    var node = doc.createElementNS(SVG_NS, tag);
    var keys = Object.keys(attrs || {});
    for (var i = 0; i < keys.length; i++) {
      node.setAttribute(keys[i], String(attrs[keys[i]]));
    }
    return node;
  }

  function formatPit(nodeId) {
    return String(nodeId + 1);
  }

  function cloneCounts(counts) {
    return Object.assign({}, counts);
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function clientToSvgPoint(boardSvg, clientX, clientY) {
    if (typeof boardSvg.getScreenCTM === "function" && typeof boardSvg.createSVGPoint === "function") {
      var ctm = boardSvg.getScreenCTM();
      if (ctm) {
        var pt = boardSvg.createSVGPoint();
        pt.x = clientX;
        pt.y = clientY;
        var svgPt = pt.matrixTransform(ctm.inverse());
        return { x: svgPt.x, y: svgPt.y };
      }
    }
    if (typeof boardSvg.getBoundingClientRect === "function") {
      var rect = boardSvg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return {
          x: ((clientX - rect.left) / rect.width) * VIEWBOX.width,
          y: ((clientY - rect.top) / rect.height) * VIEWBOX.height
        };
      }
    }
    return { x: clientX, y: clientY };
  }

  function initApp(doc, win) {
    var documentRef = doc || document;
    var windowRef = win || window;
    var $ = function (id) {
      return documentRef.getElementById(id);
    };

    var state = {
      board: Engine.createInitialBoard(),
      turn: WHITE,
      mode: "local",
      selected: null,
      validSteps: [],
      validCaptures: [],
      history: [],
      moveRecords: [],
      pending: null,
      lastMove: null,
      quietPlies: 0,
      positionCounts: {},
      gameOver: false,
      aiThinking: false,
      aiTimerId: null,
      generation: 0
    };

    var drag = null;
    var suppressOriginClick = null;
    var hoveredCaptureVictim = null;

    function recordPosition(board, turn) {
      var key = Engine.getBoardKey(board, turn);
      state.positionCounts[key] = (state.positionCounts[key] || 0) + 1;
    }

    function setDraggingClass(isDragging) {
      if (documentRef.body && documentRef.body.classList) {
        documentRef.body.classList.toggle("is-dragging", isDragging);
      }
    }

    function clearCaptureVictimPreview() {
      if (hoveredCaptureVictim === null) {
        return;
      }
      var pitEl = $("pits").querySelector('[data-node="' + hoveredCaptureVictim + '"]');
      if (pitEl) {
        pitEl.classList.remove("capture-victim");
      }
      hoveredCaptureVictim = null;
    }

    function setCaptureVictimPreview(nodeId) {
      if (hoveredCaptureVictim === nodeId) {
        return;
      }
      clearCaptureVictimPreview();
      if (nodeId !== null) {
        var pitEl = $("pits").querySelector('[data-node="' + nodeId + '"]');
        if (pitEl) {
          pitEl.classList.add("capture-victim");
          hoveredCaptureVictim = nodeId;
        }
      }
    }

    function resetDragVisuals() {
      var dragLayer = $("dragLayer");
      if (dragLayer) {
        dragLayer.innerHTML = "";
      }
      setDraggingClass(false);
      clearCaptureVictimPreview();

      var pitLayer = $("pits");
      if (pitLayer && pitLayer.children) {
        for (var i = 0; i < pitLayer.children.length; i++) {
          pitLayer.children[i].classList.remove("drag-source");
          pitLayer.children[i].classList.remove("drop-hover");
        }
      }
    }

    function cancelActiveDrag() {
      if (!drag) {
        return;
      }
      var boardSvg = $("board");
      if (boardSvg && typeof boardSvg.releasePointerCapture === "function") {
        try {
          boardSvg.releasePointerCapture(drag.pointerId);
        } catch (_) {
          // Ignore when pointer capture was already released.
        }
      }
      drag = null;
      resetDragVisuals();
    }

    function clearAiTimer() {
      if (state.aiTimerId !== null) {
        windowRef.clearTimeout(state.aiTimerId);
        state.aiTimerId = null;
      }
      state.aiThinking = false;
    }

    function setMessage(html) {
      $("message").innerHTML = html;
    }

    function playerLabel(player) {
      if (player === WHITE) {
        return "White";
      }
      return state.mode === "ai" ? "Computer" : "Orange";
    }

    function buildPitAriaLabel(nodeId, isStep, isCapture) {
      var piece = state.board[nodeId];
      var base = "Pit " + formatPit(nodeId);
      if (piece === WHITE) {
        base += ", White piece";
      } else if (piece === ORANGE) {
        base += ", " + (state.mode === "ai" ? "Computer" : "Orange") + " piece";
      } else {
        base += ", empty";
      }

      if (nodeId === state.selected) {
        base += ", selected";
      } else if (isCapture) {
        base += ", capture target";
      } else if (isStep) {
        base += ", valid move";
      }
      return base;
    }

    function renderCapturedTrays(whiteCaptured, orangeCaptured) {
      var pairs = [
        { el: $("whiteTray"), count: whiteCaptured, pieceClass: "orange" },
        { el: $("orangeTray"), count: orangeCaptured, pieceClass: "white" }
      ];

      for (var p = 0; p < pairs.length; p++) {
        var tray = pairs[p].el;
        if (!tray) {
          continue;
        }
        tray.innerHTML = "";
        for (var i = 0; i < PIECES_PER_PLAYER; i++) {
          var slot = documentRef.createElement("span");
          slot.className = "tray-slot" + (i < pairs[p].count ? " filled " + pairs[p].pieceClass : "");
          tray.appendChild(slot);
        }
      }
    }

    function renderMoveLog() {
      var logEl = $("moveLog");
      if (!logEl) {
        return;
      }
      logEl.innerHTML = "";
      if (state.moveRecords.length === 0) {
        var emptyItem = documentRef.createElement("li");
        emptyItem.className = "move-empty";
        emptyItem.textContent = "No moves yet";
        logEl.appendChild(emptyItem);
        return;
      }

      for (var i = state.moveRecords.length - 1; i >= 0; i--) {
        var entry = state.moveRecords[i];
        var item = documentRef.createElement("li");

        var leftSpan = documentRef.createElement("span");
        var badge = documentRef.createElement("span");
        badge.className = "move-badge";
        badge.textContent = "#" + (i + 1) + " " + entry.actor + " ";
        leftSpan.appendChild(badge);
        leftSpan.appendChild(documentRef.createTextNode(entry.pathText));
        item.appendChild(leftSpan);

        if (entry.capturedCount > 0) {
          var capSpan = documentRef.createElement("span");
          capSpan.className = "move-capture-tag";
          capSpan.textContent = "×" + entry.capturedCount;
          item.appendChild(capSpan);
        }

        logEl.appendChild(item);
      }
    }

    function drawLastMove(layer) {
      layer.innerHTML = "";
      if (!state.lastMove) {
        return;
      }

      var points = [state.lastMove.from].concat(state.lastMove.path || [state.lastMove.to]);
      if (points.length >= 2) {
        var coords = points.map(function (id) {
          var n = NODES[id];
          return n.x + "," + n.y;
        });
        layer.appendChild(
          createSvgElement(documentRef, "polyline", {
            points: coords.join(" "),
            class: "last-move-path"
          })
        );
      }

      var captured = state.lastMove.captured || [];
      for (var i = 0; i < captured.length; i++) {
        var capNode = NODES[captured[i]];
        layer.appendChild(
          createSvgElement(documentRef, "circle", {
            cx: capNode.x,
            cy: capNode.y,
            r: PIT_INNER_RADIUS - 2,
            class: "last-captured-ring"
          })
        );
      }
    }

    function drawBoard() {
      var boardSvg = $("board");
      var edgeLayer = $("edges");
      var lastMoveLayer = $("lastMoveLayer");
      var pitLayer = $("pits");

      var activeEl = documentRef.activeElement;
      var focusedNodeId =
        activeEl && boardSvg.contains(activeEl) && activeEl.dataset && activeEl.dataset.node !== undefined
          ? Number(activeEl.dataset.node)
          : null;

      if (edgeLayer.childNodes.length === 0) {
        for (var e = 0; e < EDGES.length; e++) {
          var a = NODES[EDGES[e][0]];
          var b = NODES[EDGES[e][1]];
          edgeLayer.appendChild(
            createSvgElement(documentRef, "line", {
              x1: a.x,
              y1: a.y,
              x2: b.x,
              y2: b.y,
              class: "edge"
            })
          );
        }
      }

      drawLastMove(lastMoveLayer);
      pitLayer.innerHTML = "";
      hoveredCaptureVictim = null;

      var canInteract = !state.gameOver && !state.aiThinking && !(state.mode === "ai" && state.turn === ORANGE);
      var movable = canInteract && !state.pending ? Engine.getMovablePieces(state.board, state.turn) : new Set();

      for (var i = 0; i < NODES.length; i++) {
        var n = NODES[i];
        var isStep = state.validSteps.some(function (m) {
          return m.to === n.id;
        });
        var isCapture = state.validCaptures.some(function (m) {
          return m.to === n.id;
        });
        var isTarget = isStep || isCapture;

        var classes = ["pit"];
        if (n.id === CENTER_NODE) {
          classes.push("center-pit");
        }
        if (n.id === state.selected) {
          classes.push("selected");
        }
        if (isCapture) {
          classes.push("capture");
        } else if (isStep) {
          classes.push("valid");
        }
        if (movable.has(n.id) || (state.pending && n.id === state.selected && state.validCaptures.length > 0)) {
          classes.push("movable");
        }
        if (state.lastMove && !state.pending) {
          if (state.lastMove.from === n.id) {
            classes.push("last-from");
          }
          if (state.lastMove.to === n.id) {
            classes.push("last-to");
          }
        }
        if (drag && drag.active && drag.originNode === n.id) {
          classes.push("drag-source");
        }

        var g = createSvgElement(documentRef, "g", {
          class: classes.join(" "),
          "data-node": n.id,
          role: "button",
          tabindex: "0",
          "aria-label": buildPitAriaLabel(n.id, isStep, isCapture)
        });

        g.appendChild(
          createSvgElement(documentRef, "circle", {
            cx: n.x,
            cy: n.y,
            r: PIT_RADIUS,
            class: "pit-base"
          })
        );
        g.appendChild(
          createSvgElement(documentRef, "circle", {
            cx: n.x,
            cy: n.y,
            r: PIT_INNER_RADIUS,
            class: "pit-inner"
          })
        );

        if (isTarget) {
          g.appendChild(
            createSvgElement(documentRef, "circle", {
              cx: n.x,
              cy: n.y,
              r: isCapture ? 7 : 5.5,
              class: "target-dot " + (isCapture ? "capture" : "step")
            })
          );
        }

        var piece = state.board[n.id];
        if (piece) {
          g.appendChild(
            createSvgElement(documentRef, "circle", {
              cx: n.x,
              cy: n.y - 1,
              r: PIECE_RADIUS,
              class: "piece " + (piece === WHITE ? "white" : "orange")
            })
          );
          g.appendChild(
            createSvgElement(documentRef, "ellipse", {
              cx: n.x - 4.5,
              cy: n.y - 6.5,
              rx: 4.5,
              ry: 3,
              class: "piece-shine",
              transform: "rotate(-25 " + n.x + " " + n.y + ")"
            })
          );
        } else if (!isTarget) {
          var label = createSvgElement(documentRef, "text", {
            x: n.x,
            y: n.y,
            class: "pit-number"
          });
          label.textContent = formatPit(n.id);
          g.appendChild(label);
        }

        pitLayer.appendChild(g);
      }

      if (focusedNodeId !== null) {
        var nextFocus = pitLayer.querySelector('[data-node="' + focusedNodeId + '"]');
        if (nextFocus && typeof nextFocus.focus === "function") {
          nextFocus.focus();
        }
      }
    }

    function updateBoardHint() {
      var hintEl = $("boardHint");
      if (!hintEl) {
        return;
      }
      if (state.gameOver) {
        hintEl.textContent = "Game complete · Click Undo or New game";
      } else if (state.aiThinking) {
        hintEl.textContent = "Computer is evaluating the board…";
      } else if (state.pending) {
        hintEl.textContent = "Drag or click a red pit to jump again, or End turn";
      } else if (state.selected !== null) {
        hintEl.textContent = "Drop or click a green pit to move · red pit to capture";
      } else {
        hintEl.textContent = "Drag or click a piece · Green: step · Red: capture";
      }
    }

    function refresh() {
      var whiteCount = Engine.countPieces(state.board, WHITE);
      var orangeCount = Engine.countPieces(state.board, ORANGE);
      var whiteCaptured = PIECES_PER_PLAYER - orangeCount;
      var orangeCaptured = PIECES_PER_PLAYER - whiteCount;
      var moveNumber = state.history.length + 1;

      $("turnText").textContent =
        (state.turn === WHITE ? "White" : "Orange") +
        (state.mode === "ai" && state.turn === ORANGE ? " · Computer" : "") +
        "'s turn";
      $("turnDot").className = "turn-dot" + (state.turn === ORANGE ? " orange" : "");
      $("moveCounter").textContent = "Move " + moveNumber;

      if (state.gameOver) {
        $("phaseText").textContent = "Game over";
      } else if (state.aiThinking) {
        $("phaseText").textContent = "Thinking…";
      } else if (state.pending) {
        $("phaseText").textContent = "Capture chain";
      } else if (state.mode === "ai" && state.turn === WHITE) {
        $("phaseText").textContent = "Your move";
      } else {
        $("phaseText").textContent = "Make your move";
      }

      $("whiteCount").textContent = whiteCount;
      $("orangeCount").textContent = orangeCount;
      $("whiteCaptured").textContent = whiteCaptured;
      $("orangeCaptured").textContent = orangeCaptured;
      $("whiteCard").classList.toggle("active", !state.gameOver && state.turn === WHITE);
      $("orangeCard").classList.toggle("active", !state.gameOver && state.turn === ORANGE);
      $("orangeName").textContent = state.mode === "ai" ? "COMPUTER" : "ORANGE";

      $("undo").disabled = (!state.history.length && !state.pending) || state.aiThinking;
      $("chainBox").classList.toggle("visible", Boolean(state.pending) && !state.gameOver);
      $("localMode").classList.toggle("active", state.mode === "local");
      $("localMode").setAttribute("aria-pressed", String(state.mode === "local"));
      $("aiMode").classList.toggle("active", state.mode === "ai");
      $("aiMode").setAttribute("aria-pressed", String(state.mode === "ai"));
      $("difficulty").disabled = state.mode !== "ai";
      $("difficultyGroup").classList.toggle("disabled", state.mode !== "ai");

      renderCapturedTrays(whiteCaptured, orangeCaptured);
      renderMoveLog();
      updateBoardHint();
      drawBoard();
    }

    function showResultDialog(title, text) {
      $("resultTitle").textContent = title;
      $("resultText").textContent = text;
      $("overlay").classList.add("show");
      var playBtn = $("playAgain");
      if (playBtn && typeof playBtn.focus === "function") {
        playBtn.focus();
      }
    }

    function finishGame(outcome) {
      cancelActiveDrag();
      state.gameOver = true;
      state.pending = null;
      state.selected = null;
      state.validSteps = [];
      state.validCaptures = [];
      refresh();

      if (outcome.status === "draw") {
        var drawDetail =
          outcome.reason === "repetition"
            ? "The same position occurred three times. The battle ends in a draw."
            : "Forty consecutive turns passed with no capture. The battle ends in a draw.";
        showResultDialog("Draw", drawDetail);
        setMessage("<strong>Draw.</strong><br>" + drawDetail);
        return;
      }

      var winner = outcome.winner;
      var title =
        winner === WHITE
          ? "White wins!"
          : state.mode === "ai"
            ? "Computer wins"
            : "Orange wins!";

      var detail;
      if (outcome.reason === "stalemate") {
        detail =
          winner === WHITE && state.mode === "ai"
            ? "You trapped the computer with no legal moves."
            : playerLabel(winner) + " left the opponent with no legal moves.";
      } else if (winner === WHITE && state.mode === "ai") {
        detail = "You outplayed the computer and captured all opposing pieces.";
      } else {
        detail = playerLabel(winner) + " captured all opposing pieces. Start a new game for another challenge.";
      }

      showResultDialog(title, detail);
      setMessage("<strong>" + title + "</strong><br>" + detail);
    }

    function pushSnapshot(boardSnapshot, turnSnapshot, lastMoveSnapshot, quietSnapshot, countsSnapshot, moveRecordsCount) {
      state.history.push({
        board: Engine.cloneBoard(boardSnapshot),
        turn: turnSnapshot,
        lastMove: lastMoveSnapshot,
        quietPlies: quietSnapshot,
        positionCounts: countsSnapshot,
        moveRecordsCount: moveRecordsCount
      });
    }

    function completeTurn(originSnapshot, moveSummary, didCapture) {
      var previousTurn = state.turn;
      pushSnapshot(
        originSnapshot.board,
        previousTurn,
        originSnapshot.lastMove,
        originSnapshot.quietPlies,
        originSnapshot.positionCounts,
        state.moveRecords.length
      );

      state.moveRecords.push({
        actor: previousTurn === WHITE ? "W" : state.mode === "ai" ? "AI" : "O",
        pathText: moveSummary.pathText,
        capturedCount: moveSummary.captured.length
      });

      state.pending = null;
      state.selected = null;
      state.validSteps = [];
      state.validCaptures = [];
      state.lastMove = moveSummary;
      state.quietPlies = didCapture ? 0 : originSnapshot.quietPlies + 1;
      state.turn = Engine.opponentOf(previousTurn);
      recordPosition(state.board, state.turn);

      var outcome = Engine.evaluateOutcome(state.board, state.turn, {
        positionCounts: state.positionCounts,
        quietPlies: state.quietPlies
      });

      if (outcome.status !== "ongoing") {
        finishGame(outcome);
        return;
      }

      refresh();

      if (state.mode === "ai" && state.turn === ORANGE) {
        runAi();
      } else {
        var prefix = moveSummary.captured.length
          ? playerLabel(previousTurn) + " captured " + moveSummary.captured.length + " (" + moveSummary.pathText + "). "
          : playerLabel(previousTurn) + " moved " + moveSummary.pathText + ". ";
        setMessage(
          "<strong>" + playerLabel(state.turn) + " to move.</strong><br>" +
            prefix +
            "Drag or select one of your pieces."
        );
      }
    }

    function selectPiece(nodeId, silent) {
      state.selected = nodeId;
      state.validSteps = Engine.getStepMoves(state.board, nodeId);
      state.validCaptures = Engine.getSingleJumps(state.board, nodeId, state.turn);
      refresh();

      if (silent) {
        return;
      }

      if (!state.validSteps.length && !state.validCaptures.length) {
        setMessage("Pit " + formatPit(nodeId) + " has no legal moves. Choose another piece.");
      } else {
        setMessage(
          "<strong>" + playerLabel(state.turn) + " piece at pit " + formatPit(nodeId) + " selected.</strong><br>" +
            "Drop or click a green pit to step or a red pit to capture."
        );
      }
    }

    function executeStep(stepMove) {
      var originSnapshot = {
        board: Engine.cloneBoard(state.board),
        lastMove: state.lastMove,
        quietPlies: state.quietPlies,
        positionCounts: cloneCounts(state.positionCounts)
      };

      state.board = Engine.applyAction(state.board, stepMove, state.turn);
      completeTurn(
        originSnapshot,
        {
          from: stepMove.from,
          to: stepMove.to,
          path: [stepMove.to],
          captured: [],
          pathText: formatPit(stepMove.from) + " → " + formatPit(stepMove.to)
        },
        false
      );
    }

    function executeJump(jumpMove) {
      if (!state.pending) {
        state.pending = {
          originBoard: Engine.cloneBoard(state.board),
          originLastMove: state.lastMove,
          originQuietPlies: state.quietPlies,
          originPositionCounts: cloneCounts(state.positionCounts),
          from: jumpMove.from,
          path: [],
          captured: []
        };
      }

      state.board = Engine.applyJump(state.board, jumpMove, state.turn);
      state.pending.path.push(jumpMove.to);
      state.pending.captured.push(jumpMove.over);
      state.selected = jumpMove.to;
      state.validSteps = [];
      state.validCaptures = Engine.getSingleJumps(state.board, state.selected, state.turn);

      if (state.validCaptures.length > 0) {
        refresh();
        setMessage(
          "<strong>Capture at pit " + formatPit(jumpMove.over) + "!</strong><br>" +
            "Drag or click a red highlighted pit to keep jumping, or click <em>End turn</em>."
        );
        return;
      }

      finalizePendingCapture();
    }

    function finalizePendingCapture() {
      if (!state.pending) {
        return;
      }
      cancelActiveDrag();

      var pending = state.pending;
      var fullPath = [pending.from].concat(pending.path);
      var pathText = fullPath.map(formatPit).join(" → ");
      var summary = {
        from: pending.from,
        to: pending.path[pending.path.length - 1],
        path: pending.path.slice(),
        captured: pending.captured.slice(),
        pathText: pathText
      };

      completeTurn(
        {
          board: pending.originBoard,
          lastMove: pending.originLastMove,
          quietPlies: pending.originQuietPlies,
          positionCounts: pending.originPositionCounts
        },
        summary,
        true
      );
    }

    function cancelPendingCapture() {
      if (!state.pending || state.aiThinking) {
        return;
      }
      cancelActiveDrag();
      state.board = Engine.cloneBoard(state.pending.originBoard);
      state.lastMove = state.pending.originLastMove;
      state.quietPlies = state.pending.originQuietPlies;
      state.positionCounts = cloneCounts(state.pending.originPositionCounts);
      state.pending = null;
      state.selected = null;
      state.validSteps = [];
      state.validCaptures = [];
      refresh();
      setMessage("<strong>Capture move cancelled.</strong><br>Choose any of your pieces to move.");
    }

    function handlePitActivation(nodeId) {
      if (state.gameOver || state.aiThinking || (state.mode === "ai" && state.turn === ORANGE)) {
        return;
      }

      if (state.pending) {
        var nextJump = state.validCaptures.find(function (m) {
          return m.to === nodeId;
        });
        if (nextJump) {
          executeJump(nextJump);
        } else {
          setMessage(
            "<strong>Capture chain active.</strong><br>" +
              "Drag or click a red highlighted pit to continue jumping, or click <em>End turn</em>."
          );
        }
        return;
      }

      if (state.selected !== null) {
        var cap = state.validCaptures.find(function (m) {
          return m.to === nodeId;
        });
        if (cap) {
          executeJump(cap);
          return;
        }
        var step = state.validSteps.find(function (m) {
          return m.to === nodeId;
        });
        if (step) {
          executeStep(step);
          return;
        }
      }

      if (state.board[nodeId] === state.turn) {
        if (state.selected === nodeId) {
          state.selected = null;
          state.validSteps = [];
          state.validCaptures = [];
          refresh();
          setMessage("Selection cleared. Drag or select one of your pieces.");
        } else {
          selectPiece(nodeId, false);
        }
      } else if (state.selected !== null) {
        state.selected = null;
        state.validSteps = [];
        state.validCaptures = [];
        refresh();
        setMessage("Selection cleared. Drag or select one of your pieces.");
      }
    }

    function createFloatingDragElements(originNode) {
      var dragLayer = $("dragLayer");
      dragLayer.innerHTML = "";

      var previewLine = createSvgElement(documentRef, "line", {
        x1: NODES[originNode].x,
        y1: NODES[originNode].y,
        x2: NODES[originNode].x,
        y2: NODES[originNode].y,
        class: "drag-preview-line",
        style: "display:none"
      });

      var pieceColor = state.board[originNode] === WHITE ? "white" : "orange";
      var floatingGroup = createSvgElement(documentRef, "g", {
        class: "drag-marble",
        transform: "translate(" + NODES[originNode].x + " " + NODES[originNode].y + ")"
      });

      floatingGroup.appendChild(
        createSvgElement(documentRef, "circle", {
          cx: 0,
          cy: -1,
          r: PIECE_RADIUS * 1.16,
          class: "piece " + pieceColor
        })
      );
      floatingGroup.appendChild(
        createSvgElement(documentRef, "ellipse", {
          cx: -5,
          cy: -7.5,
          rx: 5.2,
          ry: 3.4,
          class: "piece-shine",
          transform: "rotate(-25 0 0)"
        })
      );

      dragLayer.appendChild(previewLine);
      dragLayer.appendChild(floatingGroup);
      return { previewLine: previewLine, floatingGroup: floatingGroup };
    }

    function findClosestDropTarget(svgX, svgY) {
      var bestId = null;
      var bestDist = DROP_SNAP_RADIUS;
      var bestIsCapture = false;
      var bestOver = null;

      for (var i = 0; i < state.validCaptures.length; i++) {
        var cap = state.validCaptures[i];
        var cn = NODES[cap.to];
        var cDist = Math.hypot(svgX - cn.x, svgY - cn.y);
        if (cDist <= bestDist) {
          bestDist = cDist;
          bestId = cap.to;
          bestIsCapture = true;
          bestOver = cap.over;
        }
      }

      for (var j = 0; j < state.validSteps.length; j++) {
        var step = state.validSteps[j];
        var sn = NODES[step.to];
        var sDist = Math.hypot(svgX - sn.x, svgY - sn.y);
        if (sDist <= bestDist) {
          bestDist = sDist;
          bestId = step.to;
          bestIsCapture = false;
          bestOver = null;
        }
      }

      if (bestId === null) {
        return null;
      }

      return {
        nodeId: bestId,
        dist: bestDist,
        isCapture: bestIsCapture,
        over: bestOver
      };
    }

    function onBoardPointerDown(e) {
      if (e.pointerType === "mouse" && e.button !== 0) {
        return;
      }
      if (state.gameOver || state.aiThinking || (state.mode === "ai" && state.turn === ORANGE)) {
        return;
      }

      var pit = e.target && e.target.closest ? e.target.closest("[data-node]") : null;
      if (!pit) {
        return;
      }

      var nodeId = Number(pit.dataset.node);
      var canDrag = state.pending
        ? nodeId === state.selected && state.validCaptures.length > 0
        : state.board[nodeId] === state.turn &&
          (Engine.getStepMoves(state.board, nodeId).length > 0 ||
            Engine.getSingleJumps(state.board, nodeId, state.turn).length > 0);

      if (!canDrag) {
        return;
      }

      cancelActiveDrag();
      drag = {
        pointerId: e.pointerId,
        originNode: nodeId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        hoverTarget: null,
        elements: null
      };

      var boardSvg = $("board");
      if (typeof boardSvg.setPointerCapture === "function") {
        try {
          boardSvg.setPointerCapture(e.pointerId);
        } catch (_) {
          // Ignore when synthetic pointerId cannot be captured.
        }
      }
    }

    function onBoardPointerMove(e) {
      if (!drag || e.pointerId !== drag.pointerId || e._vyuhaMoveHandled) {
        return;
      }
      e._vyuhaMoveHandled = true;

      var distMoved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (!drag.active) {
        if (distMoved < DRAG_THRESHOLD_PX) {
          return;
        }
        drag.active = true;
        setDraggingClass(true);

        if (!state.pending && state.selected !== drag.originNode) {
          selectPiece(drag.originNode, true);
        }

        var originEl = $("pits").querySelector('[data-node="' + drag.originNode + '"]');
        if (originEl) {
          originEl.classList.add("drag-source");
        }
        drag.elements = createFloatingDragElements(drag.originNode);
        setMessage(
          "<strong>Dragging piece from pit " + formatPit(drag.originNode) + ".</strong><br>" +
            "Drop onto a green pit to move or a red pit to capture."
        );
      }

      var boardSvg = $("board");
      var pt = clientToSvgPoint(boardSvg, e.clientX, e.clientY);
      var clampedX = clamp(pt.x, 24, VIEWBOX.width - 24);
      var clampedY = clamp(pt.y, 24, VIEWBOX.height - 24);
      var target = findClosestDropTarget(clampedX, clampedY);

      var nextHoverId = target ? target.nodeId : null;
      if (drag.hoverTarget !== nextHoverId) {
        if (drag.hoverTarget !== null) {
          var prevEl = $("pits").querySelector('[data-node="' + drag.hoverTarget + '"]');
          if (prevEl) {
            prevEl.classList.remove("drop-hover");
          }
        }
        if (nextHoverId !== null) {
          var nextEl = $("pits").querySelector('[data-node="' + nextHoverId + '"]');
          if (nextEl) {
            nextEl.classList.add("drop-hover");
          }
        }
        drag.hoverTarget = nextHoverId;
      }

      setCaptureVictimPreview(target && target.isCapture ? target.over : null);

      var drawX = clampedX;
      var drawY = clampedY;
      if (target && target.dist <= MAGNET_RADIUS) {
        drawX = NODES[target.nodeId].x;
        drawY = NODES[target.nodeId].y;
      }

      drag.elements.floatingGroup.setAttribute("transform", "translate(" + drawX + " " + drawY + ")");

      if (target) {
        var destNode = NODES[target.nodeId];
        drag.elements.previewLine.setAttribute("x2", destNode.x);
        drag.elements.previewLine.setAttribute("y2", destNode.y);
        drag.elements.previewLine.setAttribute(
          "class",
          "drag-preview-line" + (target.isCapture ? " capture" : "")
        );
        drag.elements.previewLine.style.display = "";
      } else {
        drag.elements.previewLine.style.display = "none";
      }
    }

    function finishBoardDrag(e, shouldCommit) {
      if (!drag || e.pointerId !== drag.pointerId) {
        return;
      }

      var finished = drag;
      drag = null;

      var boardSvg = $("board");
      if (typeof boardSvg.releasePointerCapture === "function") {
        try {
          boardSvg.releasePointerCapture(finished.pointerId);
        } catch (_) {
          // Ignore when pointer capture was already released.
        }
      }

      resetDragVisuals();

      if (!finished.active) {
        return;
      }

      suppressOriginClick = { nodeId: finished.originNode, until: Date.now() + 250 };

      if (shouldCommit && finished.hoverTarget !== null) {
        var cap = state.validCaptures.find(function (m) {
          return m.to === finished.hoverTarget;
        });
        if (cap) {
          executeJump(cap);
          return;
        }
        var step = state.validSteps.find(function (m) {
          return m.to === finished.hoverTarget;
        });
        if (step) {
          executeStep(step);
          return;
        }
      }

      if (state.pending) {
        setMessage(
          "<strong>Capture chain active.</strong><br>" +
            "Drop onto a red highlighted pit to continue jumping, or click <em>End turn</em>."
        );
      } else {
        setMessage(
          "<strong>Piece returned to pit " + formatPit(finished.originNode) + ".</strong><br>" +
            "Drop onto a green or red pit, or click a destination."
        );
      }
    }

    function runAi() {
      clearAiTimer();
      state.aiThinking = true;
      var expectedGen = state.generation;
      refresh();
      setMessage("<strong>Computer is thinking…</strong><br>Calculating a strategic move.");

      state.aiTimerId = windowRef.setTimeout(function () {
        state.aiTimerId = null;
        if (expectedGen !== state.generation || state.gameOver || state.mode !== "ai" || state.turn !== ORANGE) {
          return;
        }

        var level = Number($("difficulty").value);
        var move = AI.chooseAiMove(state.board, ORANGE, level, {
          positionCounts: state.positionCounts
        });

        state.aiThinking = false;
        if (!move) {
          finishGame({ status: "win", winner: WHITE, reason: "stalemate" });
          return;
        }

        var originSnapshot = {
          board: Engine.cloneBoard(state.board),
          lastMove: state.lastMove,
          quietPlies: state.quietPlies,
          positionCounts: cloneCounts(state.positionCounts)
        };

        state.board = Engine.applyAction(state.board, move, ORANGE);

        var path = move.type === "step"
          ? [move.to]
          : move.seq.map(function (j) {
              return j.to;
            });
        var captured = move.type === "step"
          ? []
          : move.seq.map(function (j) {
              return j.over;
            });
        var pathText = [move.from].concat(path).map(formatPit).join(" → ");

        pushSnapshot(
          originSnapshot.board,
          ORANGE,
          originSnapshot.lastMove,
          originSnapshot.quietPlies,
          originSnapshot.positionCounts,
          state.moveRecords.length
        );

        state.moveRecords.push({
          actor: "AI",
          pathText: pathText,
          capturedCount: captured.length
        });

        state.lastMove = {
          from: move.from,
          to: move.to,
          path: path,
          captured: captured,
          pathText: pathText
        };
        state.quietPlies = captured.length > 0 ? 0 : originSnapshot.quietPlies + 1;
        state.turn = WHITE;
        state.selected = null;
        state.validSteps = [];
        state.validCaptures = [];
        state.pending = null;
        recordPosition(state.board, state.turn);

        var outcome = Engine.evaluateOutcome(state.board, state.turn, {
          positionCounts: state.positionCounts,
          quietPlies: state.quietPlies
        });

        if (outcome.status !== "ongoing") {
          finishGame(outcome);
          return;
        }

        refresh();
        if (captured.length > 0) {
          setMessage(
            "<strong>Computer captured " + captured.length + " piece" + (captured.length > 1 ? "s" : "") + ".</strong><br>" +
              "Move: " + pathText + ". Your turn."
          );
        } else {
          setMessage("<strong>Computer moved " + pathText + ".</strong><br>Your turn — drag or select a white piece.");
        }
      }, 160);
    }

    function startNewGame() {
      cancelActiveDrag();
      clearAiTimer();
      state.generation++;
      state.board = Engine.createInitialBoard();
      state.turn = WHITE;
      state.selected = null;
      state.validSteps = [];
      state.validCaptures = [];
      state.history = [];
      state.moveRecords = [];
      state.pending = null;
      state.lastMove = null;
      state.quietPlies = 0;
      state.positionCounts = {};
      state.gameOver = false;
      recordPosition(state.board, state.turn);
      $("overlay").classList.remove("show");
      refresh();
      setMessage("<strong>New game started.</strong><br>White moves first. Drag or click a white piece.");
    }

    function undoLastTurn() {
      if (state.aiThinking) {
        return;
      }
      cancelActiveDrag();
      if (state.pending) {
        cancelPendingCapture();
        return;
      }
      if (!state.history.length) {
        return;
      }

      clearAiTimer();
      var snapshot = state.history.pop();
      if (state.mode === "ai" && snapshot.turn === ORANGE && state.history.length > 0) {
        snapshot = state.history.pop();
      }

      state.board = Engine.cloneBoard(snapshot.board);
      state.turn = snapshot.turn;
      state.lastMove = snapshot.lastMove;
      state.quietPlies = snapshot.quietPlies;
      state.positionCounts = cloneCounts(snapshot.positionCounts);
      state.moveRecords = state.moveRecords.slice(0, snapshot.moveRecordsCount);
      state.selected = null;
      state.validSteps = [];
      state.validCaptures = [];
      state.pending = null;
      state.gameOver = false;
      $("overlay").classList.remove("show");
      refresh();
      setMessage("<strong>Last turn undone.</strong><br>" + playerLabel(state.turn) + " to move.");
    }

    function setMode(nextMode) {
      if (state.mode === nextMode) {
        return;
      }
      state.mode = nextMode;
      startNewGame();
    }

    var boardEl = $("board");
    boardEl.addEventListener("pointerdown", onBoardPointerDown);
    boardEl.addEventListener("pointermove", onBoardPointerMove);
    boardEl.addEventListener("pointerup", function (e) {
      finishBoardDrag(e, true);
    });
    boardEl.addEventListener("pointercancel", function (e) {
      finishBoardDrag(e, false);
    });
    documentRef.addEventListener("pointermove", onBoardPointerMove);
    documentRef.addEventListener("pointerup", function (e) {
      finishBoardDrag(e, true);
    });
    documentRef.addEventListener("pointercancel", function (e) {
      finishBoardDrag(e, false);
    });
    boardEl.addEventListener("mouseover", function (e) {
      if (drag && drag.active) {
        return;
      }
      var pit = e.target && e.target.closest ? e.target.closest("[data-node]") : null;
      if (!pit) {
        clearCaptureVictimPreview();
        return;
      }
      var nodeId = Number(pit.dataset.node);
      var cap = state.validCaptures.find(function (m) {
        return m.to === nodeId;
      });
      setCaptureVictimPreview(cap ? cap.over : null);
    });
    boardEl.addEventListener("mouseleave", function () {
      if (!drag || !drag.active) {
        clearCaptureVictimPreview();
      }
    });

    boardEl.addEventListener("click", function (e) {
      var pit = e.target && e.target.closest ? e.target.closest("[data-node]") : null;
      if (!pit) {
        return;
      }
      var nodeId = Number(pit.dataset.node);
      if (suppressOriginClick && Date.now() <= suppressOriginClick.until && nodeId === suppressOriginClick.nodeId) {
        suppressOriginClick = null;
        return;
      }
      suppressOriginClick = null;
      handlePitActivation(nodeId);
    });

    boardEl.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") {
        return;
      }
      var pit = e.target && e.target.closest ? e.target.closest("[data-node]") : null;
      if (pit) {
        e.preventDefault();
        handlePitActivation(Number(pit.dataset.node));
      }
    });

    documentRef.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") {
        return;
      }
      if (drag && drag.active) {
        finishBoardDrag({ pointerId: drag.pointerId }, false);
        return;
      }
      if ($("overlay").classList.contains("show")) {
        $("overlay").classList.remove("show");
        $("newGame").focus();
        return;
      }
      if (state.selected !== null && !state.pending && !state.aiThinking) {
        state.selected = null;
        state.validSteps = [];
        state.validCaptures = [];
        refresh();
        setMessage("Selection cleared. Drag or select one of your pieces.");
      }
    });

    $("newGame").addEventListener("click", startNewGame);
    $("playAgain").addEventListener("click", startNewGame);
    $("reviewBoard").addEventListener("click", function () {
      $("overlay").classList.remove("show");
      $("newGame").focus();
    });
    $("undo").addEventListener("click", undoLastTurn);
    $("localMode").addEventListener("click", function () {
      setMode("local");
    });
    $("aiMode").addEventListener("click", function () {
      setMode("ai");
    });
    $("endChain").addEventListener("click", finalizePendingCapture);
    $("cancelChain").addEventListener("click", cancelPendingCapture);
    $("difficulty").addEventListener("change", function () {
      var level = Number($("difficulty").value);
      var config = AI.DIFFICULTY_CONFIG[level] || AI.DIFFICULTY_CONFIG[2];
      setMessage("<strong>AI difficulty: " + config.label + ".</strong><br>Applies immediately on the computer's next turn.");
    });

    recordPosition(state.board, state.turn);
    refresh();

    return {
      getState: function () {
        return state;
      },
      startNewGame: startNewGame,
      undoLastTurn: undoLastTurn,
      setMode: setMode
    };
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        initApp(document, window);
      });
    } else {
      initApp(document, window);
    }
  }

  return initApp;
});
