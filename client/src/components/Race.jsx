
import { useEffect, useRef, useState } from "react";
import { socket } from "../socket";
import { cars } from "./cars";

const PASSAGE =
  "The fastest way to become better at something is to practice every single day and never give up.";

export default function Race({ initialRoom, onLeave }) {
  const [players, setPlayers] = useState(initialRoom.players);
  const [typed, setTyped] = useState("");
  const [countdown, setCountdown] = useState(null);
  const [winner, setWinner] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [results, setResults] = useState(false);
  const [rematchPlayers, setRematchPlayers] = useState([]);
  const [rematchRequested, setRematchRequested] = useState(false);

  const inputRef = useRef(null);
  const pendingRef = useRef("");
  const startTimeRef = useRef(null);

  
useEffect(() => {
  // Start the timer when the race screen first opens.
  startTimeRef.current = Date.now();

  function handleProgress(data) {
    setPlayers(data.players);
  }

  function handleTypingResult(data) {
    pendingRef.current = data.typed;
    setTyped(data.typed);
  }

  function handleFinished(data) {
    setWinner(data.winner);
  }

  function handleCountdown(data) {
    setCountdown(data.seconds);
  }

 function handleStarted(data) {
    startTimeRef.current = Date.now();

    if (data.players) {
      setPlayers(data.players);
    }

    setCountdown("GO!");

    setTimeout(() => {
      setCountdown(null);
    }, 1000);
  }

  function handleRaceResults(data) {
    setPlayers(data.players);

    setRematchPlayers(
      data.players.map((player) => ({
        id: player.id,
        name: player.name,
        rematch: false,
      }))
    );

    setResults(true);
  }

  function handleRematchUpdated(data) {
    setRematchPlayers(data.players);
  }

  function handleRematchStarting(data) {
    setPlayers(data.players);
    setTyped("");
    setWinner(null);
    setResults(false);
    setRematchRequested(false);
    setCountdown(3);
    setSeconds(0);

    pendingRef.current = "";
    startTimeRef.current = null;

    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  socket.on("race-progress", handleProgress);
  socket.on("typing-result", handleTypingResult);
  socket.on("race-finished", handleFinished);
  socket.on("race-countdown", handleCountdown);
  socket.on("race-started", handleStarted);
  socket.on("race-results-updated", handleRaceResults);
  socket.on("rematch-updated", handleRematchUpdated);
  socket.on("rematch-starting", handleRematchStarting);

  return () => {
    socket.off("race-progress", handleProgress);
    socket.off("typing-result", handleTypingResult);
    socket.off("race-finished", handleFinished);
    socket.off("race-countdown", handleCountdown);
    socket.off("race-started", handleStarted);
    socket.off("race-results-updated", handleRaceResults);
    socket.off("rematch-updated", handleRematchUpdated);
    socket.off("rematch-starting", handleRematchStarting);
  };
}, []);

function getPlayerCar(player) {
  return cars.find(
    (car) => String(car.id) === String(player.car)
  );
}

  function handleTyping(e) {

    const value = e.target.value;
    const previous = pendingRef.current;

    // Ignore deletions and editing of previous characters.
    if (!value.startsWith(previous)) {
      e.target.value = previous;
      return;
    }

    const added = value.slice(previous.length);

    for (const character of added) {
      if (pendingRef.current.length >= PASSAGE.length) break;

      pendingRef.current += character;

      socket.emit("type-character", {
        character,
      });
    }

    setTyped(pendingRef.current);
    e.target.value = pendingRef.current;
  }

  
function requestRematch() {
  if (rematchRequested) return;

  socket.emit("request-rematch", (response) => {
    if (!response.success) {
      console.error("Rematch error:", response.message);
      return;
    }

    setRematchRequested(true);
  });
}


  const correct = typed.length;
  const progress = Math.min(
    100,
    Math.round((correct / PASSAGE.length) * 100)
  );

  const currentPlayer = players.find(
  (player) => player.id === socket.id
);

const wpm = currentPlayer?.wpm || 0;

  function renderPassage() {
    return PASSAGE.split("").map((character, index) => {
      let className = "";

      if (index < typed.length) {
        className = "correct";
      } else if (index === typed.length) {
        className = "current";
      }

      return (
        <span key={index} className={className}>
          {character}
        </span>
      );
    });
  }

  return (
    <main className="race-page">
      <div className="race-container">

        <header className="race-header">
          <h1>
            MONTANA<span>DRIFT</span>
          </h1>
          <div className="race-status">
            <span className="live-dot"></span>
            LIVE RACE
          </div>
        </header>

        <section className="race-title">
          <h2>THE RACE IS ON.</h2>
          <p>Type fast. Drive faster. Win the race.</p>
        </section>

        <section className="race-game">

          <div className="race-game-header">
            <span>RACE TRACK</span>
            <span>{players.length} RACERS</span>
          </div>

          <div className="race-track">
            {players.map((player, index) => (
              <div className="race-lane" key={player.id}>

                <div className="race-player-name">
                  <span>
                    {player.id === socket.id
                      ? `YOU - ${getPlayerCar(player).name}`
                      : `${player.name} - ${getPlayerCar(player).name}`}
                  </span>

                  <strong>
                    {Math.round(player.progress || 0)}% · {player.wpm || 0} WPM
                  </strong>
                </div>

                <div className="race-road">
                  <div
                    className="race-car"
                    style={{
                      left: `${Math.min(
                        94,
                        Math.max(0, player.progress || 0)
                      )}%`,
                    }}
                  >
                    <img
                      src={getPlayerCar(player).image}
                      alt={getPlayerCar(player).name}
                      style={{
                        transform: `scaleX(${getPlayerCar(player).flip ? -1 : 1}) scale(${getPlayerCar(player).scale || 1})`
                      }}
                    />
                  </div>

                  <div className="race-finish"></div>
                </div>

              </div>
            ))}
          </div>

          <div className="race-stats">
            <div>
              <strong>{wpm}</strong>
              <span>WPM</span>
            </div>

            <div>
              <strong>{progress}%</strong>
              <span>PROGRESS</span>
            </div>

            <div>
              <strong>{seconds}s</strong>
              <span>TIME</span>
            </div>

            <div>
              <strong>{typed.length}</strong>
              <span>CHARACTERS</span>
            </div>
          </div>

          <div className="typing-section">

            <div className="typing-heading">
              <span>TYPE THE PASSAGE BELOW</span>
              <span>{typed.length}/{PASSAGE.length}</span>
            </div>

            <div
              className="race-passage"
              onClick={() => inputRef.current?.focus()}
            >
              {renderPassage()}
            </div>

            <textarea
              ref={inputRef}
              className="race-input"
              placeholder="Start typing here..."
              onChange={handleTyping}
              disabled={results}
              autoFocus
              rows={3}
              spellCheck={false}
            />

            <div className="typing-footer">
              <span>Correct characters only. No backspacing.</span>
              <span>{wpm} WPM</span>
            </div>

          </div>
        </section>

        {results && (
          <section className="race-result">

            <h2>🏆 RACE RESULTS</h2>

            <h3>{winner} WINS!</h3>

            <div className="results-list">
              {[...players]
                .sort((a, b) => {
                  if (a.finishTime && b.finishTime) {
                    return a.finishTime - b.finishTime;
                  }
                  if (a.finished) return -1;
                  if (b.finished) return 1;
                  return b.progress - a.progress;
                })
                .map((player, index) => (
                  <div className="result-player" key={player.id}>
                    <span>
                      {index === 0 ? "🥇" : index === 1 ? "🥈" : "🥉"}
                      {" "}{player.name}
                    </span>

                    <strong>
                      {player.finished ? "FINISHED" : "DNF"}
                    </strong>
                  </div>
                ))}
            </div>

            <div className="rematch-section">

              <h2>READY FOR ANOTHER RACE?</h2>

              {rematchPlayers.map((player) => (
                <div className="result-player" key={player.id}>
                  <span>{player.name}</span>
                  <strong>
                    {player.rematch ? "READY ✓" : "WAITING..."}
                  </strong>
                </div>
              ))}

              <button
                onClick={requestRematch}
                disabled={rematchRequested}
              >
                {rematchRequested
                  ? "WAITING FOR OTHER RACERS..."
                  : "🏎️ REMATCH"}
              </button>

              <p>
                Everyone must agree before the next race begins.
              </p>

            </div>

          </section>
        )}

        {countdown !== null && (
          <div className="race-countdown">
            {countdown}
          </div>
        )}

        <button className="race-leave" onClick={onLeave}>
          RETURN TO LOBBY
        </button>

      </div>
    </main>
  );
}
