
import { useState } from "react";
import Lobby from "./components/Lobby";
import WaitingRoom from "./components/WaitingRoom";
import Race from "./components/Race";
import { socket } from "./socket";

export default function App() {
  const [room, setRoom] = useState(null);
  const [racing, setRacing] = useState(false);

function leaveRoom() {
  if (!socket.connected) {
    setRoom(null);
    setRacing(false);
    return;
  }

  socket.emit("leave-room", (response) => {
    console.log("Leave room response:", response);

    setRoom(null);
    setRacing(false);
  });
}

  if (racing && room) {
    return (
      <Race
        initialRoom={room}
        onLeave={leaveRoom}
        onReturnToWaitingRoom={(updatedRoom) => {
          setRoom(updatedRoom);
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
        onRaceStart={(data) => {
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
