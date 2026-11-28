# Vyuha

**A battle of moves and minds.**

Vyuha is a responsive browser-based strategy board game inspired by traditional South Asian pit-and-ball games. It uses a 19-pit hourglass board, with white and orange marbles competing through step moves and straight-line captures.

## Play

Open [https://muhammadnavas.github.io/vyuha-game/](https://muhammadnavas.github.io/vyuha-game/) after enabling GitHub Pages, or deploy this repository to Vercel.

The game is a pure static site. There is no build step, package installation, backend, or environment variable required, and it works both over HTTP and when opening `index.html` directly from disk.

## Features

- 19-node collinear hourglass board with crisp SVG rendering and non-overlapping pits
- Two-player local pass-and-play mode and Player vs Computer mode
- Easy, Medium, Hard, and Expert AI using iterative-deepening minimax with alpha-beta pruning, per-depth search budgets, and shared root alpha bounds
- Legal step movement and straight-line jump captures via drag-and-drop, click, or keyboard
- Direct multi-jump chain continuation or early turn ending
- Last-move trail, capture-victim hover/drag preview, and visual captured-piece trays
- Recent-move history log and full lossless Undo (in AI mode, undoes the human/computer exchange; during a jump chain, cancels the partial chain)
- Responsive desktop, tablet, mobile portrait, and landscape layouts with touch-friendly targets
- Keyboard-accessible pits (`Tab`, `Enter`/`Space`, `Escape`) and ARIA live announcements
- Captured-piece counters, move counter, rules panel, and end-game dialog

## Rules

- White moves first. Each player controls nine pieces.
- A normal move follows one connected edge to an empty pit.
- A capture jumps over one adjacent opponent piece to the empty pit immediately beyond it on the same straight line.
- The captured piece is removed immediately.
- After a capture, continue jumping with the same piece by selecting another red highlighted pit, or click **End turn**.
- Capture all opposing pieces or leave the opponent with no legal move to win.
- Threefold position repetition or 40 consecutive turns without a capture ends the game in a draw.

## Run locally

Because this is a static app, you can open `index.html` directly in a browser, or run a local server:

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000`.

## Run tests

Requires Node.js (zero external dependencies):

```bash
node --test
```

## Deploy to Vercel

1. Import this repository into Vercel.
2. Select **Other** as the framework preset if prompted.
3. Leave the build command and output directory empty (or use the repository root as the output directory).
4. Deploy.

## Project structure

```text
vyuha-game/
├── index.html          # Semantic HTML shell and SVG board container
├── styles/
│   └── main.css        # Responsive styling, board theme, and accessibility states
├── src/
│   ├── board.js        # 19-node hourglass geometry, straight lines, and adjacency
│   ├── engine.js       # Pure game rules, move generation, chains, win/draw checks
│   ├── ai.js           # Iterative-deepening alpha-beta AI and evaluation
│   └── app.js          # DOM state controller, SVG rendering, and input handlers
├── tests/
│   └── game.test.js    # Unit and UI controller tests (node --test)
└── README.md
```

## License

Not specified yet.
