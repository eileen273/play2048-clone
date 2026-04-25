(() => {
  const SIZE = 4;
  const STORAGE_KEY = "play2048_clone_v1";
  const NAME_KEY = "play2048_clone_name_v1";

  const els = {
    score: document.getElementById("score"),
    best: document.getElementById("best"),
    newGame: document.getElementById("newGame"),
    board: document.getElementById("board"),
    tiles: document.getElementById("tiles"),
    message: document.getElementById("message"),
    messageTitle: document.getElementById("messageTitle"),
    keepPlaying: document.getElementById("keepPlaying"),
    tryAgain: document.getElementById("tryAgain"),
    playerName: document.getElementById("playerName"),
    submitScore: document.getElementById("submitScore"),
    leaderboardHint: document.getElementById("leaderboardHint"),
    leaderboardList: document.getElementById("leaderboardList"),
  };

  /** @type {{grid:number[][], score:number, best:number, won:boolean, keepGoing:boolean}} */
  let state = null;

  function setHint(text) {
    if (els.leaderboardHint) els.leaderboardHint.textContent = text;
  }

  // Surface fatal JS errors in the UI (helps remote devices).
  window.addEventListener("error", (ev) => {
    try {
      setHint(`Error: ${ev.message}`);
    } catch {
      // ignore
    }
  });

  function emptyGrid() {
    return Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => 0));
  }

  function safeLocalStorageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeLocalStorageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // ignore
    }
  }

  function load() {
    try {
      const raw = safeLocalStorageGet(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.grid) || typeof parsed.best !== "number") return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function save() {
    try {
      safeLocalStorageSet(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }

  function cellsAvailable() {
    const cells = [];
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (state.grid[r][c] === 0) cells.push([r, c]);
      }
    }
    return cells;
  }

  function addRandomTile() {
    const avail = cellsAvailable();
    if (avail.length === 0) return null;
    const pick = avail[Math.floor(Math.random() * avail.length)];
    const r = pick[0];
    const c = pick[1];
    state.grid[r][c] = Math.random() < 0.9 ? 2 : 4;
    return { r, c, v: state.grid[r][c] };
  }

  function canMove() {
    if (cellsAvailable().length > 0) return true;
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const v = state.grid[r][c];
        if (r + 1 < SIZE && state.grid[r + 1][c] === v) return true;
        if (c + 1 < SIZE && state.grid[r][c + 1] === v) return true;
      }
    }
    return false;
  }

  function showMessage(kind) {
    if (els.message) els.message.hidden = false;
    if (els.keepPlaying) els.keepPlaying.hidden = kind !== "won";
    if (els.messageTitle) els.messageTitle.textContent = kind === "won" ? "You win!" : "Game over!";
    refreshLeaderboard();
  }

  function hideMessage() {
    if (els.message) els.message.hidden = true;
  }

  function isServerMode() {
    return window.location.protocol === "http:" || window.location.protocol === "https:";
  }

  async function refreshLeaderboard() {
    if (!els.leaderboardList) return;
    els.leaderboardList.innerHTML = "";

    if (!isServerMode()) {
      setHint("Ranking works when you run the server (http://127.0.0.1:5173).");
      return;
    }

    try {
      const res = await fetch("/api/leaderboard", { headers: { Accept: "application/json" } });
      const data = await res.json();
      if (!data || !data.ok) throw new Error((data && data.error) || "Failed to load leaderboard");

      setHint("Top 20 scores");
      const rows = Array.isArray(data.rows) ? data.rows : [];
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const li = document.createElement("li");
        const name = document.createElement("span");
        name.className = "leaderboard__name";
        name.textContent = String(row.name || "");
        const score = document.createElement("span");
        score.className = "leaderboard__score";
        score.textContent = String(row.score || 0);
        li.appendChild(name);
        li.appendChild(score);
        els.leaderboardList.appendChild(li);
      }
    } catch {
      setHint("Server not running. Start: node server.js");
    }
  }

  async function submitScore() {
    const name = (els.playerName && els.playerName.value ? els.playerName.value : "").trim();
    if (!name) return setHint("Please enter your name.");
    safeLocalStorageSet(NAME_KEY, name);

    if (!isServerMode()) return setHint("Open via server to submit (http://127.0.0.1:5173).");

    try {
      const res = await fetch("/api/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, score: state.score }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || "Submit failed");
      setHint("Submitted!");
      await refreshLeaderboard();
    } catch {
      setHint("Submit failed. Is server running?");
    }
  }

  function positionToTransform(r, c) {
    const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--gap")) || 15;
    const tilesW = els.tiles ? els.tiles.getBoundingClientRect().width || els.tiles.clientWidth || 0 : 0;
    const boardW = els.board ? els.board.getBoundingClientRect().width || els.board.clientWidth || 0 : 0;
    const rootSize = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--size")) || 500;
    const usableW = (tilesW > 0 ? tilesW : Math.max(0, (boardW || rootSize) - gap * 2)) - gap * 3;
    const cellSize = usableW / 4;
    const x = c * (cellSize + gap);
    const y = r * (cellSize + gap);
    return `translate(${x}px, ${y}px)`;
  }

  function render(opts) {
    const moved = opts && opts.moved ? true : false;
    const mergedSet = (opts && opts.mergedSet) || new Set();
    const spawned = (opts && opts.spawned) || null;

    if (els.score) els.score.textContent = String(state.score);
    if (els.best) els.best.textContent = String(state.best);

    if (els.tiles) els.tiles.innerHTML = "";
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const v = state.grid[r][c];
        if (!v) continue;
        const tile = document.createElement("div");
        tile.className = `tile t${v}`;
        tile.textContent = String(v);
        tile.style.transform = positionToTransform(r, c);

        if (spawned && spawned.r === r && spawned.c === c) tile.classList.add("tile--new");
        if (mergedSet.has(`${r},${c}`)) tile.classList.add("tile--merged");

        if (els.tiles) els.tiles.appendChild(tile);
      }
    }

    if (!state.keepGoing && state.won) showMessage("won");
    else if (!canMove()) showMessage("over");
    else if (moved) hideMessage();
  }

  function slideAndMergeLine(values) {
    const nonZero = values.filter((v) => v !== 0);
    const out = [];
    let gained = 0;
    const mergedIdx = [];

    for (let i = 0; i < nonZero.length; i++) {
      const cur = nonZero[i];
      const next = nonZero[i + 1];
      if (next && next === cur) {
        const merged = cur * 2;
        out.push(merged);
        gained += merged;
        mergedIdx.push(out.length - 1);
        i++;
      } else {
        out.push(cur);
      }
    }
    while (out.length < SIZE) out.push(0);
    return { line: out, gained, mergedIdx };
  }

  function move(dir) {
    if (!state.keepGoing && (state.won || !canMove())) return;

    const before = state.grid.map((row) => row.slice());
    let moved = false;
    let gainedTotal = 0;
    const mergedSet = new Set();

    const readCell = (r, c) => state.grid[r][c];
    const writeCell = (r, c, v) => (state.grid[r][c] = v);

    const forEachLine = (fn) => {
      if (dir === "left" || dir === "right") {
        for (let r = 0; r < SIZE; r++) fn({ type: "row", index: r });
      } else {
        for (let c = 0; c < SIZE; c++) fn({ type: "col", index: c });
      }
    };

    forEachLine(({ type, index }) => {
      const values = [];
      for (let i = 0; i < SIZE; i++) {
        const r = type === "row" ? index : i;
        const c = type === "row" ? i : index;
        values.push(readCell(r, c));
      }
      const reverse = dir === "right" || dir === "down";
      const oriented = reverse ? values.slice().reverse() : values;
      const res = slideAndMergeLine(oriented);
      const line = reverse ? res.line.slice().reverse() : res.line;

      gainedTotal += res.gained;
      for (let i = 0; i < SIZE; i++) {
        const r = type === "row" ? index : i;
        const c = type === "row" ? i : index;
        writeCell(r, c, line[i]);
      }

      for (let k = 0; k < res.mergedIdx.length; k++) {
        const mi = res.mergedIdx[k];
        const pos = reverse ? SIZE - 1 - mi : mi;
        const r = type === "row" ? index : pos;
        const c = type === "row" ? pos : index;
        mergedSet.add(`${r},${c}`);
      }
    });

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (before[r][c] !== state.grid[r][c]) {
          moved = true;
          break;
        }
      }
      if (moved) break;
    }
    if (!moved) return;

    state.score += gainedTotal;
    if (state.score > state.best) state.best = state.score;

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (state.grid[r][c] >= 2048) state.won = true;
      }
    }

    const spawned = addRandomTile();
    save();
    render({ moved: true, mergedSet, spawned });
  }

  function onKeyDown(e) {
    const key = e.key;
    if (key === "ArrowLeft") return (e.preventDefault(), move("left"));
    if (key === "ArrowRight") return (e.preventDefault(), move("right"));
    if (key === "ArrowUp") return (e.preventDefault(), move("up"));
    if (key === "ArrowDown") return (e.preventDefault(), move("down"));
  }

  function bindTouch() {
    if (!els.board) return;
    let startX = 0;
    let startY = 0;
    let tracking = false;

    const onStart = (x, y) => {
      tracking = true;
      startX = x;
      startY = y;
    };
    const onEnd = (x, y) => {
      if (!tracking) return;
      tracking = false;
      const dx = x - startX;
      const dy = y - startY;
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      const threshold = 12;
      if (Math.max(ax, ay) < threshold) return;
      if (ax > ay) move(dx > 0 ? "right" : "left");
      else move(dy > 0 ? "down" : "up");
    };

    els.board.addEventListener(
      "touchstart",
      (e) => {
        if (!e.touches || !e.touches[0]) return;
        onStart(e.touches[0].clientX, e.touches[0].clientY);
      },
      { passive: true },
    );
    els.board.addEventListener(
      "touchend",
      (e) => {
        if (!e.changedTouches || !e.changedTouches[0]) return;
        onEnd(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
      },
      { passive: true },
    );

    let pointerId = null;
    els.board.addEventListener("pointerdown", (e) => {
      pointerId = e.pointerId;
      onStart(e.clientX, e.clientY);
    });
    els.board.addEventListener("pointerup", (e) => {
      if (pointerId !== null && e.pointerId !== pointerId) return;
      pointerId = null;
      onEnd(e.clientX, e.clientY);
    });
  }

  function reset(newBest) {
    state = {
      grid: emptyGrid(),
      score: 0,
      best: typeof newBest === "number" ? newBest : 0,
      won: false,
      keepGoing: false,
    };
    const s1 = addRandomTile();
    const s2 = addRandomTile();
    save();
    hideMessage();
    requestAnimationFrame(() => render({ spawned: s2 || s1 || null }));
  }

  function init() {
    // Basic element presence check (if app.js is not loaded, buttons won't work)
    if (!els.newGame || !els.board || !els.tiles) return;

    const loaded = load();
    const best = loaded && typeof loaded.best === "number" ? loaded.best : 0;
    reset(best);

    const savedName = safeLocalStorageGet(NAME_KEY);
    if (savedName && els.playerName) els.playerName.value = savedName;

    document.addEventListener("keydown", onKeyDown);
    els.newGame.addEventListener("click", () => reset(state.best));
    if (els.tryAgain) els.tryAgain.addEventListener("click", () => reset(state.best));
    if (els.keepPlaying) {
      els.keepPlaying.addEventListener("click", () => {
        state.keepGoing = true;
        hideMessage();
        save();
      });
    }
    if (els.submitScore) els.submitScore.addEventListener("click", submitScore);
    if (els.playerName) {
      els.playerName.addEventListener("keydown", (e) => {
        if (e.key === "Enter") submitScore();
      });
    }

    bindTouch();

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => render({}));
      ro.observe(els.tiles);
    } else {
      window.addEventListener("resize", () => render({}), { passive: true });
    }
  }

  try {
    init();
  } catch (e) {
    setHint(`Init failed: ${String(e && e.message ? e.message : e)}`);
  }
})();

