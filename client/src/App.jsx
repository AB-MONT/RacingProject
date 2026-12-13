import { useState } from "react";
import Lobby from "./components/Lobby";
import WaitingRoom from "./components/WaitingRoom";
import Race from "./components/Race";
import { socket } from "./socket";

// Chooses which screen to show and coordinates room and race state.
export default function App() {
  const [room, setRoom] = useState(null);
  const [racing, setRacing] = useState(false);
  const [raceCountdown, setRaceCountdown] = useState(null);

  // Resets local app state after the player leaves their current room.
  function clearRoom() {
    setRoom(null);
    setRacing(false);
    setRaceCountdown(null);
  }

  // Notifies the server that the player is leaving, then returns to the lobby.
  function leaveRoom() {
    if (!socket.connected) {
      clearRoom();
      return;
    }

    socket.emit("leave-room", clearRoom);
  }

  if (racing && room) {
    return (
      <Race
        initialRoom={room}
        initialCountdown={raceCountdown}
        onLeave={leaveRoom}
        onReturnToWaitingRoom={(updatedRoom) => {
          setRoom(updatedRoom);
          setRaceCountdown(null);
          setRacing(false);
        }}
      />
    );
  }

  if (room) {
    return (
      <WaitingRoom
        initialRoom={room}
        onLeave={leaveRoom}
        onRaceCountdown={(data, waitingRoom) => {
          setRoom({
            ...waitingRoom,
            status: "countdown",
            passage: data.passage || waitingRoom.passage || "",
          });
          setRaceCountdown(data.seconds);
          setRacing(true);
        }}
        onRaceStart={(data) => {
          setRaceCountdown(null);
          if (data?.players) {
            setRoom((currentRoom) => ({
              ...currentRoom,
              players: data.players,
              status: data.status,
              passage: data.passage,
            }));
          }
          setRacing(true);
        }}
      />
    );
  }

  return <Lobby onJoin={setRoom} />;
}
