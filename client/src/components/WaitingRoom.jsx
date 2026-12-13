
import { useEffect, useRef, useState } from "react";
import { socket } from "../socket";
import { cars } from "./cars";

// Shows room members and gives the host controls to prepare a race.
export default function WaitingRoom({
  initialRoom,
  onLeave,
  onRaceStart,
  onRaceCountdown,
}) {
  const [room, setRoom] = useState(initialRoom);
  const [error, setError] = useState("");
  const roomRef = useRef(initialRoom);

  // Keeps the room view synchronized with server updates and race events.
  useEffect(() => {
    function updateRoom(updatedRoom) {
      roomRef.current = updatedRoom;
      setRoom(updatedRoom);
    }

    function handleCountdown(data) {
      onRaceCountdown(data, roomRef.current);
    }

    function handleStarted(data) {
      onRaceStart(data);
    }

    socket.on("room-updated", updateRoom);
    socket.on("race-countdown", handleCountdown);
    socket.on("race-started", handleStarted);

    return () => {
      socket.off("room-updated", updateRoom);
      socket.off("race-countdown", handleCountdown);
      socket.off("race-started", handleStarted);
    };
  }, [onRaceCountdown, onRaceStart]);

  // Asks the server to load a passage and begin the race countdown.
  function startRace() {
    setError("");

    socket.emit("start-race", (response) => {
      if (!response.success) {
        setError(response.message);
      }
    });
  }

  // Adds a server-managed bot to the room.
  function addBot() {
    setError("");

    socket.emit("add-bot", (response) => {
      if (!response.success) {
        setError(response.message);
      }
    });
  }

  // Removes the selected bot from the waiting room.
  function removeBot(botId) {
    setError("");

    socket.emit("remove-bot", { botId }, (response) => {
      if (!response.success) {
        setError(response.message);
      }
    });
  }

  // Updates the selected bot's typing speed.
  function changeBotWpm(botId, wpm) {
    setError("");

    socket.emit("set-bot-wpm", { botId, wpm: Number(wpm) }, (response) => {
      if (!response.success) {
        setError(response.message);
      }
    });
  }

  // Cycles the current player to the next available car.
  function changeCar() {
    const currentPlayer = room.players.find(
      (player) => player.id === socket.id
    );

    const currentIndex = cars.findIndex(
      (car) => car.id === currentPlayer?.car
    );

    const nextCar = cars[(currentIndex + 1) % cars.length];

    socket.emit("change-car", nextCar.id, (response) => {
      if (!response.success) {
        setError(response.message);
      }
    });
  }

  const currentPlayer = room.players.find(
    (player) => player.id === socket.id
  );
  const selectedCar =
    cars.find((car) => car.id === currentPlayer?.car) || cars[0];

  return (
    <main className="lobby-page">
      <div className="lobby-card waiting-card">
        <h1>MONTANA<span>DRIFT</span></h1>

        <p className="lobby-subtitle">Waiting for racers...</p>

        <div className="room-code">
          <span>YOUR ROOM CODE</span>
          <h2>{room.code}</h2>
          <button
            onClick={() => navigator.clipboard.writeText(room.code)}
          >
            COPY CODE
          </button>
        </div>

        <h3>RACERS ({room.players.length}/6)</h3>

        {room.host === socket.id && (
          <button
            className="add-bot-button"
            disabled={room.players.length >= 6 || room.status !== "waiting"}
            onClick={addBot}
          >
            ADD BOT
          </button>
        )}

        <div className="player-list">
          {room.players.map((player) => (
            <div
              className={`player-entry${player.isBot ? " bot-entry" : ""}`}
              key={player.id}
            >
              <div className="player-row">
                <span>
                  🏎️ {player.name}
                  {" - "}
                  {cars.find((car) => car.id === player.car)?.name || "No car"}
                </span>

                {player.id === room.host && (
                  <span className="host-label">HOST</span>
                )}
              </div>

              {player.isBot && (
                <div className="bot-controls">
                  <label className="bot-speed-control">
                    <span>{player.botWpm} WPM</span>
                    <input
                      type="range"
                      min="10"
                      max="200"
                      step="1"
                      value={player.botWpm}
                      aria-label={`${player.name} typing speed in words per minute`}
                      disabled={room.host !== socket.id || room.status !== "waiting"}
                      onChange={(event) =>
                        changeBotWpm(player.id, event.target.value)
                      }
                    />
                  </label>
                  {room.host === socket.id && (
                    <button
                      className="remove-bot-button"
                      disabled={room.status !== "waiting"}
                      onClick={() => removeBot(player.id)}
                    >
                      REMOVE BOT
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="car-selection">
          <h3>YOUR CAR</h3>
          <img
            src={selectedCar.image}
            alt={selectedCar.name}
            className="selected-car"
            style={{
              transform: `scaleX(${selectedCar.flip ? -1 : 1}) scale(${selectedCar.scale || 1})`,
            }}
          />

          <h3>{selectedCar.name}</h3>

          <button onClick={changeCar}>CHANGE CAR</button>
        </div>

        {room.host === socket.id ? (
          <button
            className="create-button"
            disabled={room.players.length < 1 || room.status !== "waiting"}
            onClick={startRace}
          >
            START RACE
          </button>
        ) : (
          <p className="lobby-subtitle">
            Waiting for the host to start...
          </p>
        )}

        {error && <p className="error-message">{error}</p>}

        <button className="leave-button" onClick={onLeave}>
          LEAVE ROOM
        </button>
      </div>
    </main>
  );
}
