
import { useEffect, useRef, useState } from "react";
import { socket } from "../socket";
import { cars } from "./cars";

export default function Race({ initialRoom, onLeave, onReturnToWaitingRoom }) {
  const [players, setPlayers] = useState(initialRoom.players);
  const [passage, setPassage] = useState(initialRoom.passage || "");
  const [typed, setTyped] = useState("");
  const [countdown, setCountdown] = useState(null);
  const [winner, setWinner] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [results, setResults] = useState(false);
  const [rematchPlayers, setRematchPlayers] = useState([]);
  const [rematchRequested, setRematchRequested] = useState(false);
  const [raceError, setRaceError] = useState("");
  const [accuracy, setAccuracy] = useState(100);

  const inputRef = useRef(null);
  const pendingRef = useRef("");
  const startTimeRef = useRef(null);
  const finishTimeRef = useRef(null);

  
useEffect(() => {
  // Start the timer when the race screen first opens.
  startTimeRef.current = Date.now();

  function handleProgress(data) {
    setPlayers(data.players);

    const currentPlayer = data.players.find(
      (player) => player.id === socket.id
    );
    if (currentPlayer?.finished && finishTimeRef.current === null) {
      finishTimeRef.current = Date.now();
    }
  }

  function handleRoomUpdated(updatedRoom) {
    if (updatedRoom.status === "waiting") {
      onReturnToWaitingRoom(updatedRoom);
    }
  }

  function handleTypingResult(data) {
    if (!data.accepted) {
      setAccuracy(data.accuracy ?? 100);
      return;
    }

    setTyped(data.typed);
    pendingRef.current = data.typed;
    setAccuracy(data.accuracy ?? 100);
  }

  function handleFinished(data) {
    setWinner(data.winner);
  }

  function handleCountdown(data) {
    setCountdown(data.seconds);
  }

 function handleStarted(data) {
    startTimeRef.current = Date.now();
    finishTimeRef.current = null;

   if (data.passage) {
     setPassage(data.passage);
   }

    if (data.players) {
      setPlayers(data.players);
    }

    setCountdown("GO!");

    setTimeout(() => {
      setCountdown(null);
    }, 1000);

    setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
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

  function handleRematchError(data) {
    setRaceError(data.message);
    setRematchRequested(false);
  }

  function handleRematchStarting(data) {
    setPlayers(data.players);
    setPassage(data.passage);
    setTyped("");
    setWinner(null);
    setResults(false);
    setRematchRequested(false);
    setRaceError("");
    setCountdown(3);
    setSeconds(0);
    setAccuracy(100);

    pendingRef.current = "";
    startTimeRef.current = null;
    finishTimeRef.current = null;

    if (inputRef.current) {
      inputRef.current.value = "";
    }

    setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
  }

  socket.on("race-progress", handleProgress);
  socket.on("room-updated", handleRoomUpdated);
  socket.on("typing-result", handleTypingResult);
  socket.on("race-finished", handleFinished);
  socket.on("race-countdown", handleCountdown);
  socket.on("race-started", handleStarted);
  socket.on("race-results-updated", handleRaceResults);
  socket.on("rematch-updated", handleRematchUpdated);
  socket.on("rematch-error", handleRematchError);
  socket.on("rematch-starting", handleRematchStarting);

  return () => {
    socket.off("race-progress", handleProgress);
    socket.off("room-updated", handleRoomUpdated);
    socket.off("typing-result", handleTypingResult);
    socket.off("race-finished", handleFinished);
    socket.off("race-countdown", handleCountdown);
    socket.off("race-started", handleStarted);
    socket.off("race-results-updated", handleRaceResults);
    socket.off("rematch-updated", handleRematchUpdated);
    socket.off("rematch-error", handleRematchError);
    socket.off("rematch-starting", handleRematchStarting);
  };
}, []);

useEffect(() => {
  const timer = setInterval(() => {
    if (startTimeRef.current !== null) {
      setSeconds(
        Math.floor(
          ((finishTimeRef.current ?? Date.now()) - startTimeRef.current) /
            1000
        )
      );
    }
  }, 250);

  return () => clearInterval(timer);
}, []);

useEffect(() => {
  if (!results && countdown === null) {
    inputRef.current?.focus();
  }
}, [countdown, results]);

function getPlayerCar(player) {
  return cars.find(
    (car) => String(car.id) === String(player.car)
  );
}

  function handleTyping(e) {
    const value = e.target.value;

    if (!value || !passage) return;

    const character = value[value.length - 1];

    if (pendingRef.current.length >= passage.length) {
      e.target.value = "";
      return;
    }

    socket.emit("type-character", {
      character,
    });

    e.target.value = "";
  }

  
function requestRematch() {
  if (rematchRequested) return;

  setRaceError("");

  socket.emit("request-rematch", (response) => {
    if (!response.success) {
      console.error("Rematch error:", response.message);
      return;
    }

    setRematchRequested(true);
  });
}

function returnToWaitingRoom() {
  setRaceError("");

  socket.emit("return-to-waiting-room", (response) => {
    if (!response.success) {
      setRaceError(response.message);
    }
  });
}

  const correct = typed.length;
  const progress = Math.min(
    100,
    passage ? Math.round((correct / passage.length) * 100) : 0
  );

  const currentPlayer = players.find(
  (player) => player.id === socket.id
);

const wpm = currentPlayer?.wpm || 0;

  function renderPassage() {
    return passage.split("").map((character, index) => {
      let className = "";

      if (index < typed.length) {
        className = "correct";
      } else if (index === typed.length) {
        className = "current";
      }

      return (
        <span key={index} className={className}>
          {character === " " ? "\u00A0" : character}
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
              <strong>{accuracy}%</strong>
              <span>ACCURACY</span>
            </div>
          </div>

          <div className="typing-section">

            <div className="typing-heading">
              <span>TYPE THE PASSAGE BELOW</span>
              <span>{typed.length}/{passage.length}</span>
            </div>

            <div
              className="race-passage"
              onClick={() => inputRef.current?.focus()}
            >
              {renderPassage()}
            </div>

            <input
              ref={inputRef}
              className="race-input"
              type="text"
              onChange={handleTyping}
              disabled={results || countdown !== null || !passage}
              autoFocus
              autoComplete="off"
              autoCorrect="off"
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
              {raceError && <p className="error-message">{raceError}</p>}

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

              <button onClick={returnToWaitingRoom}>
                RETURN TO WAITING ROOM
              </button>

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
