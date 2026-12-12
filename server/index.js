
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const allowedOrigins = (
  process.env.CLIENT_URL || "http://localhost:5173"
)
  .split(",")
  .map((origin) => origin.trim());

app.use(cors({ origin: allowedOrigins }));

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
  },
});

const rooms = new Map();

function generateRoomCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

async function fetchRacePassage() {
  const response = await fetch(
    "https://dummyjson.com/quotes/random",
    { signal: AbortSignal.timeout(10000) }
  );

  if (!response.ok) {
    throw new Error(
      `DummyJSON returned HTTP ${response.status}`
    );
  }

  const data = await response.json();
  const passage = data.quote?.trim();

  if (!passage) {
    throw new Error("Empty quote received");
  }

  return passage;
}

function beginRaceCountdown(roomCode, room) {
  room.status = "countdown";

  let count = 3;

  io.to(roomCode).emit("race-countdown", {
    seconds: count,
  });

  const countdownInterval = setInterval(() => {
    count--;

    if (count > 0) {
      io.to(roomCode).emit("race-countdown", {
        seconds: count,
      });
    } else {
      clearInterval(countdownInterval);

      if (rooms.get(roomCode) !== room) return;

      room.status = "racing";
      room.raceStartedAt = Date.now();

      io.to(roomCode).emit("race-started", {
        status: "racing",
        passage: room.passage,
        players: room.players.map((p) => ({
          id: p.id,
          name: p.name,
          car: p.car,
          progress: p.progress,
          finished: p.finished,
          wpm: p.wpm,
          accuracy: p.accuracy,
        })),
      });
    }
  }, 1000);
}

io.on("connection", (socket) => {
  console.log("Player connected:", socket.id);

  socket.on("change-car", (carId, callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    // Check if room exists
    if (!room) {
      return callback?.({
        success: false,
        message: "Room not found",
      });
    }

    // Only allow car changes while waiting
    if (room.status !== "waiting") {
      return callback?.({
        success: false,
        message: "Race already started",
      });
    }

    // Find player
    const player = room.players.find(
      (p) => p.id === socket.id
    );

    if (!player) {
      return callback?.({
        success: false,
        message: "Player not found",
      });
    }

    // Available cars
    const validCars = [
      "supra",
      "brz",
      "gr-corolla", 
      "gtr"
    ];

    // Validate car
    if (!validCars.includes(carId)) {
      return callback?.({
        success: false,
        message: "Invalid car",
      });
    }

    // Update player's car
    player.car = carId;

    // Notify everyone in the room
    io.to(roomCode).emit("room-updated", room);

    // Confirm success
    callback?.({
      success: true,
      car: player.car,
    });
  });

  socket.on("create-room", ({ name }, callback) => {
    const roomCode = generateRoomCode();

    const room = {
      code: roomCode,
      host: socket.id,
      status: "waiting",
      players: [
        {
          id: socket.id,
          name: String(name || "Player").slice(0, 20),
          progress: 0,
          typed: "",
          finished: false,
          wpm: 0,
          accuracy: 100,
          correctCharacters: 0,
          incorrectCharacters: 0,
          car: "supra",
          finishTime: null,
          rematch: false,
        },
      ],
    };

    rooms.set(roomCode, room);
    socket.join(roomCode);
    socket.data.roomCode = roomCode;

    callback({ success: true, room });
  });

  socket.on("join-room", ({ code, name }, callback) => {
    const roomCode = String(code || "").toUpperCase();
    const room = rooms.get(roomCode);

    if (!room) {
      return callback({
        success: false,
        message: "Room not found",
      });
    }

    if (room.status !== "waiting") {
      return callback({
        success: false,
        message: "Race already started",
      });
    }

    if (room.players.length >= 6) {
      return callback({
        success: false,
        message: "Room is full",
      });
    }

    const player = {
          id: socket.id,
          name: String(name || "Player").slice(0, 20),
          progress: 0,
          typed: "",
          finished: false,
          car: "supra",
          wpm: 0,
          accuracy: 100,
          correctCharacters: 0,
          incorrectCharacters: 0,
          finishTime: null,
          rematch: false,
        };

    room.players.push(player);
    socket.join(roomCode);
    socket.data.roomCode = roomCode;

    io.to(roomCode).emit("room-updated", room);

    callback({ success: true, room });
  });

  socket.on("start-race", async (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.host !== socket.id) {
      return callback?.({
        success: false,
        message: "Only the host can start the race",
      });
    }

    if (room.status !== "waiting" || room.players.length < 1) {
      return callback?.({
        success: false,
        message: "At least one player is needed",
      });
    }

    room.status = "preparing";
    io.to(roomCode).emit("room-updated", room);

    try {
      room.passage = await fetchRacePassage();
    } catch (error) {
      console.error("Failed to fetch race quote:", error);

      if (rooms.get(roomCode) === room) {
        room.status = "waiting";
        io.to(roomCode).emit("room-updated", room);
      }

      callback?.({
        success: false,
        message: "Could not load a quote from Quotable. Please try again.",
      });
      return;
    }

    if (
      rooms.get(roomCode) !== room ||
      room.host !== socket.id ||
      room.status !== "preparing" ||
      room.players.length < 1
    ) {
      if (rooms.get(roomCode) === room && room.status === "preparing") {
        room.status = "waiting";
        io.to(roomCode).emit("room-updated", room);
      }

      callback?.({
        success: false,
        message: "The race could not start. Please try again.",
      });
      return;
    }

    beginRaceCountdown(roomCode, room);
    callback?.({ success: true });
  });

  socket.on("type-character", ({ character }) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.status !== "racing") return;

    const player = room.players.find(
      (p) => p.id === socket.id
    );

    if (!player || player.finished) return;

    const nextIndex = player.typed.length;
    const expected = room.passage[nextIndex];

    // Reject incorrect characters
    if (character !== expected) {
      player.incorrectCharacters =
        (player.incorrectCharacters || 0) + 1;
      player.accuracy = player.correctCharacters
        ? Math.round(
            (player.correctCharacters /
              (player.correctCharacters + player.incorrectCharacters)) *
              100
          )
        : 0;

      socket.emit("typing-result", {
        accepted: false,
        typed: player.typed,
        accuracy: player.accuracy,
      });

      io.to(roomCode).emit("race-progress", {
        players: room.players.map((p) => ({
          id: p.id,
          name: p.name,
          car: p.car,
          progress: p.progress,
          finished: p.finished,
          wpm: p.wpm,
          accuracy: p.accuracy,
        })),
      });
      return;
    }

    player.typed += character;
    player.correctCharacters =
      (player.correctCharacters || 0) + 1;
    player.accuracy = Math.round(
      (player.correctCharacters /
        (player.correctCharacters + (player.incorrectCharacters || 0))) *
        100
    );

    player.progress =
      (player.typed.length / room.passage.length) * 100;

    // Calculate words per minute
    if (room.raceStartedAt) {
      const elapsedMilliseconds =
        Date.now() - room.raceStartedAt;
      const elapsedMinutes =
        Math.max(elapsedMilliseconds, 1000) / 60000;

      player.wpm =
        Math.round((player.typed.length / 5) / elapsedMinutes);
    }

    if (player.typed.length === room.passage.length) {
      player.finished = true;
      player.finishTime = Date.now();
    }

    io.to(roomCode).emit("race-progress", {
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        car: p.car,
        progress: p.progress,
        finished: p.finished,
        wpm: p.wpm,
        accuracy: p.accuracy,
      })),
    });

    socket.emit("typing-result", {
      accepted: true,
      typed: player.typed,
      accuracy: player.accuracy,
    });

    if (player.finished) {
      const finishedPlayers = room.players.filter(
        (p) => p.finished
      );

      if (finishedPlayers.length === 1) {
        io.to(roomCode).emit("race-finished", {
          winner: player.name,
        });
      }

      if (finishedPlayers.length === room.players.length) {
        room.status = "finished";

        io.to(roomCode).emit("race-results-updated", {
          players: room.players,
        });
      }
    }
  });

  socket.on("return-to-waiting-room", (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.status !== "finished") {
      return callback?.({
        success: false,
        message: "The race is not finished",
      });
    }

    room.status = "waiting";
    delete room.passage;
    delete room.raceStartedAt;

    room.players.forEach((player) => {
      player.progress = 0;
      player.typed = "";
      player.finished = false;
      player.wpm = 0;
      player.accuracy = 100;
      player.correctCharacters = 0;
      player.incorrectCharacters = 0;
      player.finishTime = null;
      player.rematch = false;
    });

    io.to(roomCode).emit("room-updated", room);
    callback?.({ success: true });
  });

  socket.on("disconnect", () => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room) return;

    room.players = room.players.filter(
      (player) => player.id !== socket.id
    );

    if (room.players.length === 0) {
      rooms.delete(roomCode);
    } else {
      if (room.host === socket.id) {
        room.host = room.players[0].id;
      }

      io.to(roomCode).emit("room-updated", room);
    }

    console.log("Player disconnected:", socket.id);
  });

  socket.on("leave-room", (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (roomCode && room) {
      room.players = room.players.filter(
        (player) => player.id !== socket.id
      );

      if (room.players.length === 0) {
        rooms.delete(roomCode);
      } else {
        if (room.host === socket.id) {
          room.host = room.players[0].id;
        }

        io.to(roomCode).emit("room-updated", room);
      }

      socket.leave(roomCode);
    }

    delete socket.data.roomCode;

    if (typeof callback === "function") {
      callback({ success: true });
    }
  });

  socket.on("request-rematch", async (callback) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);

    if (!room || room.status !== "finished") {
      return callback?.({
        success: false,
        message: "Race is not finished",
      });
    }

    const player = room.players.find(
      (p) => p.id === socket.id
    );

    if (!player) {
      return callback?.({
        success: false,
        message: "Player not found",
      });
    }

    player.rematch = true;

    io.to(roomCode).emit("rematch-updated", {
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        rematch: p.rematch,
      })),
    });

    callback?.({ success: true });

    // Wait until every player votes for a rematch.
    if (room.players.every((p) => p.rematch)) {
      room.status = "preparing";

      let passage;

      try {
        passage = await fetchRacePassage();
      } catch (error) {
        console.error("Failed to fetch rematch quote:", error);

        if (rooms.get(roomCode) === room) {
          room.status = "finished";
          room.players.forEach((p) => {
            p.rematch = false;
          });

          io.to(roomCode).emit("rematch-updated", {
            players: room.players.map((p) => ({
              id: p.id,
              name: p.name,
              rematch: p.rematch,
            })),
          });
          io.to(roomCode).emit("rematch-error", {
            message: "Could not load a quote from Quotable. Please try again.",
          });
        }
        return;
      }

      if (rooms.get(roomCode) !== room || room.status !== "preparing") return;

      room.players.forEach((p) => {
        p.progress = 0;
        p.typed = "";
        p.finished = false;
        p.wpm = 0;
        p.accuracy = 100;
        p.correctCharacters = 0;
        p.incorrectCharacters = 0;
        p.finishTime = null;
        p.rematch = false;
      });

      room.passage = passage;

      io.to(roomCode).emit("rematch-starting", {
        players: room.players,
        passage: room.passage,
      });

      beginRaceCountdown(roomCode, room);
    }
  });

});

app.get("/", (req, res) => {
  res.send("MontanaDrift multiplayer server is running!");
});

const port = process.env.PORT || 3001;

server.listen(port, () => {
  console.log(`MontanaDrift server running on port ${port}`);
});
