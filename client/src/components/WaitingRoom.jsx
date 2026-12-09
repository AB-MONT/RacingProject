
import { useEffect, useState } from "react";
import { socket } from "../socket";
import { cars } from "./cars";

export default function WaitingRoom({initialRoom, onLeave, onRaceStart, }) {
  const [room, setRoom] = useState(initialRoom);
  const [countdown, setCountdown] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    function updateRoom(updatedRoom) {
      setRoom(updatedRoom);
    }

    function handleCountdown(data) {
      setCountdown(data.seconds);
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
  }, []);

  function startRace() {
    setError("");

    socket.emit("start-race", (response) => {
      if (!response.success) {
        setError(response.message);
      }
    });
  }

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

        <div className="player-list">
          {room.players.map((player) => (
            <div className="player-row" key={player.id}>
              <span>
                🏎️ {player.name}
                {" - "}
                {cars.find((car) => car.id === player.car)?.name || "No car"}
              </span>

              {player.id === room.host && (
                <span className="host-label">HOST</span>
              )}
            </div>
          ))}
        </div>

        <div className="car-selection">
          <h3>YOUR CAR</h3>

          {(() => {
            const player = room.players.find(
              (p) => p.id === socket.id
            );

            const selectedCar = cars.find(
              (car) => car.id === player?.car
            ) || cars[0];

            return (
              <>
                <img
                  src={selectedCar.image}
                  alt={selectedCar.name}
                  className="selected-car"
                  style={{
                    transform: `scaleX(${selectedCar.flip ? -1 : 1}) scale(${selectedCar.scale || 1})`
                  }}
                />

                <h3>{selectedCar.name}</h3>

                <button onClick={changeCar}>
                  CHANGE CAR
                </button>
              </>
            );
          })()}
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

        {countdown !== null && (
          <div className="countdown">
            {countdown}
          </div>
        )}

        <button className="leave-button" onClick={onLeave}>
          LEAVE ROOM
        </button>
      </div>
    </main>
  );
}
