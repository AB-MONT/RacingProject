
import { useEffect, useRef, useState } from "react";
import { socket } from "../socket";
import { cars } from "./cars";

// Formats a finishing position with its ordinal suffix (1st, 2nd, etc.).
function formatPlace(place) {
  const lastTwoDigits = place % 100;
  if (lastTwoDigits >= 11 && lastTwoDigits <= 13) {
    return `${place}th`;
  }

  switch (place % 10) {
    case 1:
      return `${place}st`;
    case 2:
      return `${place}nd`;
    case 3:
      return `${place}rd`;
    default:
      return `${place}th`;
  }
}

// Renders the live typing race, player progress, results, and rematch controls.
export default function Race({
  initialRoom,
  initialCountdown = null,
  onLeave,
  onReturnToWaitingRoom,
}) {
  const [players, setPlayers] = useState(initialRoom.players);
  const [passage, setPassage] = useState(initialRoom.passage || "");
  const [typed, setTyped] = useState("");
  const [countdown, setCountdown] = useState(initialCountdown);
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

  // Subscribes to server race events and updates the local race display.
  useEffect(() => {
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
      if (data.passage) {
        setPassage(data.passage);
      }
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

      setTimeout(() => setCountdown(null), 1000);
      setTimeout(() => inputRef.current?.focus(), 50);
    }

    function handleRaceResults(data) {
      setPlayers(data.players);
      setRematchPlayers(
        data.players.map((player) => ({
          id: player.id,
          name: player.name,
          rematch: player.isBot || false,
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

      setTimeout(() => inputRef.current?.focus(), 50);
    }

    const listeners = [
      ["race-progress", handleProgress],
      ["room-updated", handleRoomUpdated],
      ["typing-result", handleTypingResult],
      ["race-finished", handleFinished],
      ["race-countdown", handleCountdown],
      ["race-started", handleStarted],
      ["race-results-updated", handleRaceResults],
      ["rematch-updated", handleRematchUpdated],
      ["rematch-error", handleRematchError],
      ["rematch-starting", handleRematchStarting],
    ];

    listeners.forEach(([event, handler]) => socket.on(event, handler));
    return () => {
      listeners.forEach(([event, handler]) => socket.off(event, handler));
    };
  }, [onReturnToWaitingRoom]);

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

  // Finds the car configuration for a player, using the first car as a fallback.
  function getPlayerCar(player) {
    return cars.find((car) => String(car.id) === String(player.car)) ?? cars[0];
  }

  // Sends the latest typed character to the server for validation.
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

  // Requests another race after the current results are available.
  function requestRematch() {
    if (rematchRequested) return;

    setRaceError("");
    socket.emit("request-rematch", (response) => {
      if (!response.success) {
        setRaceError(response.message);
        return;
      }

      setRematchRequested(true);
    });
  }

  // Returns the room to its waiting state when the server allows it.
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

  const currentPlayer = players.find((player) => player.id === socket.id);
  const wpm = currentPlayer?.wpm || 0;

  // Renders each passage character with styling based on typing progress.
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

  const orderedResults = [...players].sort((a, b) => {
    if (a.finishPlace != null && b.finishPlace != null) {
      return a.finishPlace - b.finishPlace;
    }
    if (a.finishPlace != null) return -1;
    if (b.finishPlace != null) return 1;
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return (b.progress || 0) - (a.progress || 0);
  });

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
            {players.map((player) => {
              const car = getPlayerCar(player);
              const name =
                player.id === socket.id ? `YOU - ${car.name}` : `${player.name} - ${car.name}`;

              return (
                <div className="race-lane" key={player.id}>
                  <div className="race-player-name">
                    <span>{name}</span>
                    <strong>
                      {Math.round(player.progress || 0)}% · {player.wpm || 0} WPM
                    </strong>
                  </div>

                  <div className="race-road">
                    <div
                      className="race-car"
                      style={{
                        left: `${Math.min(94, Math.max(0, player.progress || 0))}%`,
                      }}
                    >
                      <img
                        src={car.image}
                        alt={car.name}
                        style={{
                          transform: `scaleX(${car.flip ? -1 : 1}) scale(${car.scale || 1})`,
                        }}
                      />
                    </div>
                    <div className="race-finish"></div>
                  </div>
                </div>
              );
            })}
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
              {orderedResults.map((player, index) => {
                const place = player.finishPlace ?? index + 1;
                const medal =
                  player.finished && place <= 3
                    ? ["🥇", "🥈", "🥉"][place - 1]
                    : "";

                return (
                  <div className="result-player" key={player.id}>
                    <span>
                      {medal} {player.name}
                    </span>
                    <strong>{player.finished ? `${formatPlace(place)} PLACE` : "DNF"}</strong>
                  </div>
                );
              })}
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
