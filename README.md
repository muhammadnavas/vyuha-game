# Vyuha

**A battle of moves and minds.**

Vyuha is a responsive browser-based strategy board game inspired by traditional South Asian pit-and-ball games. It uses a 19-pit hourglass board, with white and orange marbles competing through step moves and captures.

## Play

Open [https://muhammadnavas.github.io/vyuha-game/](https://muhammadnavas.github.io/vyuha-game/) after enabling GitHub Pages, or deploy this repository to Vercel.

The game is a static site. There is no build step, package installation, backend, or environment variable required.

## Features

- 19-node hourglass board with SVG rendering
- Two-player local pass-and-play mode
- Player vs computer mode
- Easy, Medium, and Hard AI using minimax with alpha-beta pruning
- Legal step movement and straight-line jump captures
- Optional multi-jump continuation
- Captured-piece counters and turn indicators
- Undo (in AI mode, undo the human/computer exchange)
- Responsive layout for desktop and mobile
- Rules panel and end-game dialog

## Rules

- White moves first. Each player controls nine pieces.
- A normal move follows one connected edge to an empty pit.
- A capture jumps over one adjacent opponent piece to the empty pit immediately beyond it on the same straight line.
- The captured piece is removed immediately.
- After a capture, continue another available jump with the same piece or end the turn.
- Capture all opposing pieces to win.
- A player also loses when they begin a turn with no legal move.

## Run locally

Because this is a static app, you can open `index.html` directly in a browser. For a local server, run:

```bash
python -m http.server 8000
```

Then visit http://localhost:8000.

## Deploy to Vercel

1. Import this repository into Vercel.
2. Select **Other** as the framework preset if prompted.
3. Leave the build command and output directory empty (or use the repository root as the output directory).
4. Deploy.

## Project structure

```
vyuha-game/
├── index.html   # Complete game, styles, board renderer, rules and AI
└── README.md
```

## License

Not specified yet.
