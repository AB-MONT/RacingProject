
import { useState } from "react";
import { socket } from "../socket";

export default function Lobby({ onJoin }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function connect() {
    if (!name.trim()) {
      setError("Please enter your racer name.");
      return false;
    }

    if (!socket.connected) {
      socket.connect();
    }

    return true;
  }

  function createRoom() {
    if (!connect()) return;

    setLoading(true);
    setError("");

    const create = () => {
      socket.emit("create-room", { name }, (response) => {
        setLoading(false);

        if (!response.success) {
          setError(response.message);
          return;
        }

        onJoin(response.room);
      });
    };

    if (socket.connected) {
      create();
    } else {
      socket.once("connect", create);
      socket.once("connect_error", () => {
        setLoading(false);
        setError("Could not connect to the game server.");
      });
    }
  }

  function joinRoom() {
    if (!connect()) return;

    if (code.length !== 6) {
      setError("Enter a valid six-character room code.");
      return;
    }

    setLoading(true);
    setError("");

    const join = () => {
      socket.emit("join-room", { code, name }, (response) => {
        setLoading(false);

        if (!response.success) {
          setError(response.message);
          return;
        }

        onJoin(response.room);
      });
    };

    if (socket.connected) {
      join();
    } else {
      socket.once("connect", join);
      socket.once("connect_error", () => {
        setLoading(false);
        setError("Could not connect to the game server.");
      });
    }
  }

  return (
    <main className="lobby-page">
      <div className="lobby-card">
        <h1>MONTANA<span>DRIFT</span></h1>

        <p className="lobby-subtitle">
          Race your friends. Become the fastest.
        </p>

        <label>Your racer name</label>

        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Enter your name"
          maxLength={20}
        />

        <button
          className="create-button"
          onClick={createRoom}
          disabled={loading}
        >
          {loading ? "CONNECTING..." : "CREATE PRIVATE ROOM"}
        </button>

        <div className="lobby-divider">
          <span>OR JOIN A FRIEND</span>
        </div>

        <input
          value={code}
          onChange={(e) =>
            setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
          }
          placeholder="ENTER ROOM CODE"
          maxLength={6}
        />

        <button
          className="join-button"
          onClick={joinRoom}
          disabled={loading}
        >
          JOIN ROOM
        </button>

        {error && <p className="error-message">{error}</p>}
      </div>
    </main>
  );
}
